// Behavioural check for patch-crabbox-no-managed-fallback.mjs on the packaged chunks,
// against a scratch state directory and fake Crabbox probes. Never a real Crabbox, never
// the network: every module the managed install or download would load is replaced by a
// tripwire, and so is fetch.
// - ensureManagedCrabboxBinary returns a supported configured binary unchanged;
// - an outdated or unprobeable configured binary throws, naming the rejected probe,
//   without probing the fallback, without reading or running a cached managed binary
//   (one is present, and would be supported), and without starting a download;
// - doctor's cloud-worker profile check reports the outdated binary without executing
//   the cached managed binary, and its repair installs nothing.
// The chunks are found by their code, not the receipt, so an unpatched tree fails here.
import assert from "node:assert/strict";
import fs from "node:fs";
import module from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

assert(process.argv[2], "usage: test-crabbox-no-managed-fallback.mjs <gateway lib/openclaw>");
// The resolve hook compares the loader's canonical parent URL.
const root = fs.realpathSync(process.argv[2]);
const ID = "openclaw-nix-crabbox-no-managed-fallback-v1";

const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);
const dist = path.join(root, "dist");
const scripts = entriesUnder(dist)
  .filter((entry) => entry.isFile() && /\.[cm]?js$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name));
const holding = (needle) => scripts.filter((file) => fs.readFileSync(file, "utf8").includes(needle));
const [impl, ...extraImpls] = holding("async function installManagedBinary(");
assert(impl && extraImpls.length === 0, "expected one managed Crabbox implementation");
const [doctor, ...extraDoctors] = holding("function createCrabboxCloudWorkerProfileCheck(");
assert(doctor && extraDoctors.length === 0, "expected one Crabbox doctor check");
const implSource = fs.readFileSync(impl, "utf8");
const exported = (source, name) => {
  const alias = source.match(new RegExp(`\\b${name} as ([\\w$]+)`))?.[1];
  assert(alias, `${name} is no longer exported`);
  return alias;
};

// Tripwires: whatever the managed install or download loads from the implementation
// chunk, and fetch itself. The install loads file-access-runtime before it writes or
// downloads anything; the download loads extension-shared and ssrf-runtime.
const attempts = [];
globalThis.__openclawNixCrabboxTripwire = (what) => { attempts.push(what); throw new Error(`tripwire: ${what}`); };
globalThis.fetch = async (url) => globalThis.__openclawNixCrabboxTripwire(`fetch ${url}`);
const guarded = /(?:^|\/)plugin-sdk\/(?:file-access-runtime|extension-shared|ssrf-runtime|archive|file-lock)\.js$/;
const implUrl = pathToFileURL(impl).href;
module.registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === implUrl && guarded.test(specifier)) {
      const body = `globalThis.__openclawNixCrabboxTripwire(${JSON.stringify(`import ${specifier}`)});`;
      return { url: `data:text/javascript,${encodeURIComponent(body)}`, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

// Never the operator's state: a scratch state directory and home.
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "crabbox-no-managed-fallback-test-"));
const stateDir = path.join(scratch, "state");
fs.mkdirSync(stateDir, { mode: 0o700 });
Object.assign(process.env, { HOME: scratch, OPENCLAW_STATE_DIR: stateDir });
const env = { ...process.env, PATH: "" };
try {
  const mod = await import(implUrl);
  const ensure = mod[exported(implSource, "ensureManagedCrabboxBinary")];
  const MIN = mod[exported(implSource, "CRABBOX_MIN_VERSION")];
  const managedPath = mod[exported(implSource, "resolveManagedCrabboxBinaryPath")](env);
  assert.match(MIN, /^\d+\.\d+\.\d+$/);
  assert(managedPath.startsWith(stateDir + path.sep), `managed path ${managedPath} is outside the scratch state`);
  const managedVersionDir = path.dirname(path.dirname(managedPath));

  // A cached managed binary that would be supported: the fake marks every run, so the
  // doctor check below can see whether anything executed it.
  const ranManaged = path.join(scratch, "managed-ran");
  fs.mkdirSync(path.dirname(managedPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(managedPath, `#!/bin/sh\necho run >> '${ranManaged}'\necho "crabbox ${MIN}"\n`, { mode: 0o700 });
  const cachedBefore = entriesUnder(managedVersionDir).map((entry) => path.join(entry.parentPath, entry.name)).sort();

  // Fake probes, by binary path.
  const versions = new Map([
    ["/fake/supported", MIN],
    ["/fake/outdated", "0.67.0"],
    ["/fake/deployed", MIN],
    [managedPath, MIN],
  ]);
  const probed = [];
  const runCommand = async (argv) => {
    probed.push(argv[0]);
    assert.deepEqual(argv.slice(1), ["--version"], `only version probes may run: ${argv.join(" ")}`);
    if (argv[0] === "/fake/broken") throw Object.assign(new Error("spawn /fake/broken ENOENT"), { code: "ENOENT" });
    const version = versions.get(argv[0]);
    assert(version, `unexpected probe of ${argv[0]}`);
    return { termination: "exit", code: 0, signal: null, stdout: `crabbox ${version}\n`, stderr: "", outputLimitExceeded: false };
  };
  const refused = async (params, probe) => {
    probed.length = 0;
    const before = attempts.length;
    await assert.rejects(ensure({ ...params, env, runCommand }), (error) => {
      assert.match(error.message, new RegExp(`^Crabbox configured binary "${params.binary}" was not used \\(${probe}.*?\\); this Nix-deployed gateway runs only the Crabbox it is configured with`));
      return true;
    }, `${params.binary} was replaced instead of refused`);
    assert.deepEqual(probed, [params.binary], `probed more than the configured binary: ${probed.join(", ")}`);
    assert.deepEqual(attempts.slice(before), [], `a managed install or download started: ${attempts.join(", ")}`);
  };

  // Supported: returned as configured, nothing else probed or reported.
  probed.length = 0;
  assert.deepEqual(await ensure({ binary: "/fake/supported", fallbackBinary: "/fake/deployed", env, runCommand }), { binary: "/fake/supported", version: MIN });
  assert.deepEqual(probed, ["/fake/supported"]);

  // Outdated, with a supported fallback and a supported cached managed binary: refused.
  await refused({ binary: "/fake/outdated", fallbackBinary: "/fake/deployed" }, `probe status "outdated": version 0\\.67\\.0 is older than the required ${MIN.replace(/\./g, "\\.")}`);
  // Outdated, cache present, no fallback: refused (upstream returns the cached binary).
  await refused({ binary: "/fake/outdated" }, `probe status "outdated"`);
  // Probe failure: refused the same way.
  await refused({ binary: "/fake/broken", fallbackBinary: "/fake/deployed" }, `probe status "indeterminate": `);
  // No cache at all: refused, and nothing is created under the state directory
  // (upstream's install would create the version directory and a staging directory).
  fs.rmSync(path.join(stateDir, "tools"), { recursive: true, force: true });
  await refused({ binary: "/fake/outdated" }, `probe status "outdated"`);
  assert.deepEqual(fs.readdirSync(stateDir), [], "the refusal wrote into the state directory");

  // Doctor: a real (fake) executable at the configured path, and the cached managed
  // binary restored. Detection must report the profile without running the cache, and
  // the repair must not install.
  fs.mkdirSync(path.dirname(managedPath), { recursive: true, mode: 0o700 });
  fs.writeFileSync(managedPath, `#!/bin/sh\necho run >> '${ranManaged}'\necho "crabbox ${MIN}"\n`, { mode: 0o700 });
  fs.rmSync(ranManaged, { force: true });
  const outdated = path.join(scratch, "bin", "crabbox-outdated");
  fs.mkdirSync(path.dirname(outdated), { recursive: true });
  fs.writeFileSync(outdated, "#!/bin/sh\necho \"crabbox 0.67.0\"\n", { mode: 0o755 });
  const doctorSource = fs.readFileSync(doctor, "utf8");
  const doctorMod = await import(pathToFileURL(doctor).href);
  const register = doctorMod[Object.keys(doctorMod).find((name) => /^register\w*DoctorChecks$/.test(name))];
  assert.equal(typeof register, "function", `${doctor} exports no doctor registration`);
  const checks = new Map();
  register({
    openclawRoot: root,
    inspectSetupSecrets: async () => [],
    getHealthCheck: (id) => checks.get(id),
    registerHealthCheck: (check) => checks.set(check.id, check),
    listPluginStateEntries: async () => [],
  });
  const check = checks.get(doctorMod.CRABBOX_CLOUD_WORKER_PROFILE_CHECK_ID ?? "crabbox/cloud-worker-profiles");
  assert(check, "the cloud-worker profile check is not registered");
  const ctx = { cfg: { cloudWorkers: { profiles: { aws: { provider: "crabbox", settings: { binary: outdated } } } } }, env };
  const findings = await check.detect(ctx);
  assert(!fs.existsSync(ranManaged), "doctor detection executed the cached managed Crabbox");
  assert.equal(findings.length, 1, `expected one finding for the outdated profile: ${JSON.stringify(findings)}`);
  const [finding] = findings;
  assert.equal(finding.target, "aws");
  assert.match(finding.message, /uses outdated Crabbox 0\.67\.0\. This Nix-deployed gateway refuses it and does not install a managed Crabbox\./);
  assert.doesNotMatch(finding.fixHint, /to install the managed Crabbox/);
  assert.match(finding.fixHint, new RegExp(`Provision Crabbox ${MIN.replace(/\./g, "\\.")} or newer through Nix and point \`cloudWorkers\\.profiles\\.aws\\.settings\\.binary\` at it\\.`));
  const before = attempts.length;
  const result = await check.repair({ ...ctx, dryRun: false }, findings);
  assert.equal(result.status, "skipped", `repair did not skip: ${JSON.stringify(result)}`);
  assert.deepEqual(result.changes, []);
  assert.match(result.reason, /doctor does not install a managed Crabbox/);
  assert.equal(result.effects, undefined, "repair reported an install effect");
  assert(!fs.existsSync(ranManaged), "doctor repair executed the cached managed Crabbox");
  assert.deepEqual(attempts.slice(before), [], `doctor repair started an install: ${attempts.join(", ")}`);
  assert.deepEqual(entriesUnder(managedVersionDir).map((entry) => path.join(entry.parentPath, entry.name)).sort(), cachedBefore, "the managed directory changed");

  // Static: the receipt names what was patched, and the marker sits where the test ran.
  const receipt = JSON.parse(fs.readFileSync(path.join(root, ".crabbox-no-managed-fallback-hotfix.json"), "utf8"));
  assert.equal(receipt.id, ID);
  assert.equal(receipt.crabboxMinVersion, MIN);
  assert.deepEqual(receipt.patchedFiles, [path.relative(root, impl), path.relative(root, doctor)]);
  assert.equal(implSource.split(`/* ${ID} */`).length - 1, 1, "implementation: expected one refusal");
  assert.equal(doctorSource.split(`/* ${ID} */`).length - 1, 3, "doctor: expected the detection, message and repair edits");
  console.log(`Crabbox no-managed-fallback: supported binary kept; outdated and unprobeable binaries refused without fallback, cache or download; doctor installs nothing (${MIN})`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
