// The crabbox plugin probes the configured binary (`<binary> --version`) and, when it is
// older than CRABBOX_MIN_VERSION (0.85.1 on 2026.12.12) or the probe is indeterminate,
// ensureManagedCrabboxBinary quietly runs something else instead: the deployment's
// PATH discovery (fallbackBinary), a managed binary cached under
// <state>/tools/crabbox/<version>/, or a fresh download of upstream's release from
// GitHub into that directory. Every runtime caller goes through it: the cloud-worker
// provider's binary resolver, the sandbox backend, `openclaw crabbox model-run` and the
// CLI runtime's lazy wrapper. On a Nix-deployed gateway that bypasses the binary the
// host configured: alinaos points cloud workers at its crabbox-aws-guarded wrapper
// (account, AMI, subnet, security group, CIDR and SSH-port checks, no static AWS
// credentials, single-instance and lease guards) over alina-team's patched crabbox.
// nova's prod logged exactly that on 2026.12.3 and ran upstream's 0.83.2 from its state
// directory.
//
// So the gateway runs only the Crabbox it is configured with. After the preferred
// probe, a rejected candidate throws, naming the rejected probe in upstream's own words
// ("Crabbox configured binary ... was not used (probe status ...)"), before any
// fallback, cache lookup or download; the rest of the function stays as dead code. No
// escape hatch: provisioning a newer Crabbox is a Nix change.
//
// doctor's crabbox/cloud-worker-profiles check is the one other path that installs the
// managed binary: its repair calls ensureManagedCrabboxBinary on the managed path, and
// `openclaw doctor --fix` runs unattended (the config overlay runs it on the first start
// of each release). Its detection also executes a cached managed binary
// (findManagedCrabboxBinary probes it) and then reports the profile healthy. Patch
// both: detection no longer consults the managed cache and says the gateway will refuse
// the binary, and the repair is skipped with that reason instead of installing.
// installManagedBinary has no other caller; findManagedCrabboxBinary is left exported
// (only the now-dead tail of ensureManagedCrabboxBinary still calls it).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Every entry under dir, through real directories only. A plugin graft links
// node_modules/openclaw back to the tree, and readdirSync's recursive mode follows
// directory links, round that cycle until the heap runs out.
const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);

const [root, version] = process.argv.slice(2);
// Qualified from this release on; anchors below fail if upstream moves the code.
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
assert(root && atLeast(version, "2026.12.3"), "crabbox no-managed-fallback hotfix is qualified from 2026.12.3");

const ID = "openclaw-nix-crabbox-no-managed-fallback-v1";
const MARKER = `/* ${ID} */`;
const V = "[\\w$]+";
const count = (text, needle) => text.split(needle).length - 1;
const matches = (text, pattern) => [...text.matchAll(pattern)].length;

// dist-runtime holds re-export shims or aliases dist in the npm layout.
const files = ["dist", "dist-runtime"]
  .filter((top) => fs.existsSync(path.join(root, top)))
  .filter((top) => top === "dist" || fs.realpathSync(path.join(root, top)) !== fs.realpathSync(path.join(root, "dist")))
  .flatMap((top) => entriesUnder(path.join(root, top)))
  .filter((entry) => entry.isFile() && /\.[cm]?js$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name));
const read = (file) => fs.readFileSync(file, "utf8");
const rel = (file) => path.relative(root, file);
const withText = (needle) => files.filter((file) => read(file).includes(needle));

// --- ensureManagedCrabboxBinary: one implementation, no worker copy ---------------------
const impls = withText("async function installManagedBinary(");
assert.equal(impls.length, 1, `expected one managed Crabbox implementation, found: ${impls.map(rel).join(", ")}`);
assert.deepEqual(withText("crabbox-managed-release").map(rel), impls.map(rel), "the managed release download moved or was copied");
const [impl] = impls;
// Any other definition must be a lazy delegate to the implementation's module.
for (const file of withText("function ensureManagedCrabboxBinary(")) {
  if (file === impl) continue;
  assert.match(read(file), /async function ensureManagedCrabboxBinary\(([\w$]+)\)\{return\(await import\(`[^`]+`\)\)\.ensureManagedCrabboxBinary\(\1\)\}/,
    `${rel(file)}: a second ensureManagedCrabboxBinary that is not a delegate`);
}

let text = read(impl);
assert.equal(count(text, ID), 0, `${rel(impl)} is already patched`);
assert.equal(count(text, "async function ensureManagedCrabboxBinary("), 1, `${rel(impl)}: ensureManagedCrabboxBinary header`);
// The thrown message reads both by their top-level names.
assert.equal(matches(text, /(?:^|[;\n])const CRABBOX_MIN_VERSION\s*=/g), 1, `${rel(impl)}: CRABBOX_MIN_VERSION is not a top-level const`);
assert.equal(count(text, "function describeRejectedProbe("), 1, `${rel(impl)}: describeRejectedProbe is not a top-level function`);
const start = text.indexOf("async function ensureManagedCrabboxBinary(");
const body = text.slice(start);
// groups: probe, candidate. The preferred probe and its supported return, then the
// fallback chain, which must start right there with the rejection report.
const preferred = new RegExp(`(const (${V})\\s*=\\s*await probeCrabboxVersion\\((${V}),\\s*${V},\\s*${V}\\);\\s*if\\s*\\(\\2\\.status\\s*===\\s*\`supported\`\\)\\s*return\\s*\\{\\s*binary:\\s*\\3,\\s*version:\\s*\\2\\.version\\s*\\};)(\\s*const report\\s*=)`, "g");
const found = [...body.matchAll(preferred)];
assert.equal(found.length, 1, `anchor changed in ${rel(impl)}: preferred probe and supported return`);
assert.equal(matches(text, preferred), 1, `${rel(impl)}: preferred-probe anchor outside ensureManagedCrabboxBinary`);
const [, before, probe, candidate] = found[0];
const tail = body.slice(found[0].index + before.length);
// What the throw must come before: every substitute the function would run.
for (const step of ["fallbackBinary", "findManagedCrabboxBinary(", "installManagedBinary("]) {
  assert(tail.includes(step), `${rel(impl)}: ${step} no longer follows the preferred probe`);
}
assert.equal(count(body.slice(0, found[0].index), "installManagedBinary("), 0, `${rel(impl)}: an install before the preferred probe`);
assert.equal(count(body.slice(0, found[0].index), "findManagedCrabboxBinary("), 0, `${rel(impl)}: a managed lookup before the preferred probe`);
const refusal = `${MARKER}throw new Error(\`Crabbox configured binary "\${${candidate}}" was not used (\${describeRejectedProbe(${probe})}); this Nix-deployed gateway runs only the Crabbox it is configured with and does not fall back to another binary, a cached managed Crabbox or a download. Provision Crabbox \${CRABBOX_MIN_VERSION} or newer at that path.\`);`;
text = text.slice(0, start) + body.replace(preferred, (_, kept, _p, _c, next) => `${kept}${refusal}${next}`);
assert.equal(count(text, MARKER), 1, `${rel(impl)}: refusal not inserted`);
fs.writeFileSync(impl, text);

// --- doctor: crabbox/cloud-worker-profiles ---------------------------------------------
const doctors = withText("function createCrabboxCloudWorkerProfileCheck(");
assert.equal(doctors.length, 1, `expected one Crabbox doctor check, found: ${doctors.map(rel).join(", ")}`);
const [doctor] = doctors;
let doc = read(doctor);
assert.equal(count(doc, ID), 0, `${rel(doctor)} is already patched`);
// The new texts read the floor through the module's own import binding.
assert.match(doc, /\bimport\{[^}]*\bt as CRABBOX_MIN_VERSION\b[^}]*\}from"[^"]*crabbox-managed-binary-[^"]+"/, `${rel(doctor)}: CRABBOX_MIN_VERSION is not imported`);
const check = (() => {
  const from = doc.indexOf("function createCrabboxCloudWorkerProfileCheck(");
  const to = doc.indexOf("function createCrabboxSetupSecretsCheck(", from);
  assert(from >= 0 && to > from, `${rel(doctor)}: cloud-worker profile check bounds moved`);
  return [from, to];
})();
let region = doc.slice(...check);
// Detection: a cached managed binary (executed by the probe) made the profile healthy.
const managedSkip = new RegExp(`try\\{(${V})\\?\\?=findManagedCrabboxBinary\\(\\{env:${V}\\.env\\}\\);if\\(await \\1\\)continue\\}catch\\(${V}\\)\\{${V}\\.push\\(\\{[^{}]*\\}\\);continue\\}`, "g");
const message = /\. OpenClaw will install its managed Crabbox before use\.`/g;
const fixHint = new RegExp(`fixHint:\`Run \\\\\`openclaw doctor --fix\\\\\` to install the managed Crabbox now, or provision Crabbox \\$\\{CRABBOX_MIN_VERSION\\} or newer using \\\\\`\\$\\{(${V})\\.ocPath\\}\\\\\`\\. The existing executable and configuration are preserved\\.\``, "g");
// Repair: after the empty/dry-run guard, before the managed install.
const repair = new RegExp(`(async repair\\((${V}),(${V})\\)\\{if\\(\\3\\.length===0\\|\\|\\2\\.dryRun\\)return\\{status:\`skipped\`,changes:\\[\\]\\};)(try\\{const\\{binary:${V}\\}=await ensureManagedCrabboxBinary\\(\\{binary:resolveManagedCrabboxBinaryPath\\(\\2\\.env\\),env:\\2\\.env\\}\\);)`, "g");
for (const [label, anchor] of [["managed-cache skip", managedSkip], ["finding message", message], ["fix hint", fixHint], ["repair install", repair]]) {
  assert.equal(matches(region, anchor), 1, `anchor changed in ${rel(doctor)}: ${label}`);
  assert.equal(matches(doc, anchor), 1, `${rel(doctor)}: ${label} also outside the check`);
}
const nixReason = `Crabbox comes from Nix on this gateway: provision Crabbox \${CRABBOX_MIN_VERSION} or newer through the gateway's configuration; doctor does not install a managed Crabbox.`;
region = region
  .replace(managedSkip, () => MARKER)
  .replace(message, () => `. This Nix-deployed gateway refuses it and does not install a managed Crabbox.\` ${MARKER}`)
  .replace(fixHint, (_, target) => `fixHint:\`Provision Crabbox \${CRABBOX_MIN_VERSION} or newer through Nix and point \\\`\${${target}.ocPath}\\\` at it. \\\`openclaw doctor --fix\\\` does not install a managed Crabbox on this gateway.\``)
  .replace(repair, (_, guard, _ctx, _findings, install) => `${guard}return{status:\`skipped\`,changes:[],reason:\`${nixReason}\`};${MARKER}${install}`);
doc = doc.slice(0, check[0]) + region + doc.slice(check[1]);
assert.equal(count(doc, MARKER), 3, `${rel(doctor)}: expected the detection, message and repair edits`);
assert.equal(count(region, "findManagedCrabboxBinary("), 0, `${rel(doctor)}: detection still consults the managed cache`);
assert.equal(count(region, "will install its managed Crabbox"), 0, `${rel(doctor)}: a finding still promises a managed install`);
fs.writeFileSync(doctor, doc);

const minimum = /(?:^|[;\n])const CRABBOX_MIN_VERSION\s*=\s*[`"']([^`"']+)[`"']/.exec(text)?.[1];
assert(minimum, `${rel(impl)}: CRABBOX_MIN_VERSION is not a literal`);
fs.writeFileSync(path.join(root, ".crabbox-no-managed-fallback-hotfix.json"), JSON.stringify({
  id: ID, upstreamVersion: version, crabboxMinVersion: minimum,
  patchedFiles: [rel(impl), rel(doctor)],
  delegates: withText("function ensureManagedCrabboxBinary(").filter((file) => file !== impl).map(rel),
}, null, 2) + "\n");
console.log(`Crabbox: a rejected configured binary fails closed (no fallback, cached or downloaded Crabbox) in ${rel(impl)}; doctor no longer installs one (${rel(doctor)})`);
