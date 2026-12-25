import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
import path from "node:path";
import { packedWorker } from "./worker-fixture.mjs";

const root = process.argv[2];
const upstreamVersion = process.argv[3];
// Qualified from this release on; anchors below fail if upstream moves the code.
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
if (!root || !atLeast(upstreamVersion, "2026.9.3")) {
  throw new Error("usage: patch-mcp-close-rejection.mjs OPENCLAW_ROOT UPSTREAM_VERSION");
}
const dist = path.join(root, "dist");
const files = fs.readdirSync(dist).filter((name) => /^mcp-client-lifecycle-.*\.mjs$/.test(name));
if (files.length !== 1) throw new Error(`expected one MCP lifecycle chunk, found ${files.length}`);
using packed = await packedWorker(root);
const workerDir = packed?.path ?? path.join(dist, "worker");
const workerPrefix = packed ? `${packed.archive}#` : "worker/";
if (atLeast(upstreamVersion, "2026.10.1")) {
  // From 10.1 connectMcpClient also appears in a worker-chunk-*.mjs and,
  // through 2026.11.9, in worker/sqlite-store.worker.mjs. Verify each copy.
  const workerCopies = fs.readdirSync(workerDir).filter((name) => /\.m?js$/.test(name)).sort()
    .filter((name) => fs.readFileSync(path.join(workerDir, name), "utf8").includes("async function connectMcpClient("))
    .map((name) => workerPrefix + name);
  if (workerCopies.length === 0) throw new Error("no worker copy of connectMcpClient found");
  if (upstreamVersion === "2026.12.20") assert.equal(workerCopies.length, 2, "connectMcpClient worker copies changed");
  files.push(...workerCopies);
} else {
  files.push("worker/worker.mjs");
}
const marker = "openclaw-mcp-observe-close-rejection-v1";
for (const name of files) {
  const file = name.startsWith(workerPrefix) ? path.join(workerDir, name.slice(workerPrefix.length)) : path.join(dist, name);
  const source = fs.readFileSync(file, "utf8");
  if (source.includes(marker)) throw new Error(`MCP close hotfix already applied: ${name}`);
  if (atLeast(upstreamVersion, "2026.9.5")) {
    // 9.5 observes SDK-discarded close rejections upstream and still returns
    // the original promise, so explicit cleanup callers retain the failure.
    // The worker minifies identifiers and comma-returns the observed promise.
    // Exercise both actual packaged implementations without importing the
    // Gateway, touching state, starting a transport, or guessing local names.
    const start = source.indexOf("async function connectMcpClient(");
    const end = source.indexOf("async function disposeMcpClient(", start);
    assert(start >= 0 && end > start, `MCP lifecycle extraction failed: ${name}`);
    assert.equal(source.lastIndexOf("async function connectMcpClient("), start, `repeated connectMcpClient: ${name}`);
    let failures = 0;
    let timeoutChecks = 0;
    let slice = source.slice(start, end);
    // 10.1's worker chunks minify these imported helpers too (`.catch(() => l())`,
    // `t.aborted || de(n)`), so take their local names from the call shape.
    const cleanupName = /\.catch\(\(\)\s*=>\s*([A-Za-z_$][\w$]*)\(\)\)/.exec(slice)?.[1] ?? "recordAgentCleanupFailure";
    const timeoutName = /\.aborted\s*\|\|\s*([A-Za-z_$][\w$]*)\(/.exec(slice)?.[1] ?? "isMcpRequestTimeoutError";
    // 10.5 races the connect against its abort signal (racePromiseWithAbortSignal);
    // the fixture never aborts, so the race is the connect itself.
    const raceName = /await\s+([A-Za-z_$][\w$]*)\(\(async\s*\(\)\s*=>/.exec(slice)?.[1];
    // From 2026.11.5 on the catch block loads the timeout helper lazily:
    // `const { isMcpRequestTimeoutError: r } = await import("./mcp-error-*.mjs")`
    // (a worker chunk imports a worker-chunk-*.mjs; the single-file worker inlines
    // it as `Promise.resolve().then(() => (init_mcp_error(), mcp_error_exports))`).
    // A vm script cannot import without --experimental-vm-modules, so point that one
    // load at a stub module in the context. Only this verification copy changes.
    const lazyTimeoutHelper = /(\{\s*isMcpRequestTimeoutError\s*:\s*[A-Za-z_$][\w$]*\s*\}\s*=\s*await\s+)(?:import\(\s*(["'`])(\.\/[^"'`]+)\2\s*\)|Promise\.resolve\(\)\.then\(\(\)\s*=>\s*\(\s*[A-Za-z_$][\w$]*\(\)\s*,\s*([A-Za-z_$][\w$]*)\s*\)\))/g;
    const lazyLoads = [...slice.matchAll(lazyTimeoutHelper)];
    if (atLeast(upstreamVersion, "2026.11.5")) {
      assert.equal(lazyLoads.length, 1, `expected one lazy MCP timeout helper load in ${name}, found ${lazyLoads.length}`);
      const [, , , specifier, inlinedExports] = lazyLoads[0];
      // The stubbed load must be the module that exports the real helper.
      const target = specifier ? fs.readFileSync(path.join(path.dirname(file), specifier), "utf8") : source;
      const exportsHelper = specifier
        ? /export\s*\{[^}]*\bisMcpRequestTimeoutError\b[^}]*\}/.test(target)
        : new RegExp(`\\b${inlinedExports.replace(/\$/g, "\\$")}\\s*=\\s*(?:\\/\\*[^*]*\\*\\/\\s*)?[\\w$]+\\(\\{[^}]*\\bisMcpRequestTimeoutError\\s*:`).test(target);
      assert(exportsHelper, `lazy MCP timeout helper load does not reach isMcpRequestTimeoutError: ${name}`);
      slice = slice.replace(lazyTimeoutHelper, (_match, binding) => `${binding}__openclawNixMcpErrorModule`);
    } else {
      assert.equal(lazyLoads.length, 0, `unexpected lazy MCP timeout helper load before 2026.11.5: ${name}`);
    }
    const timeoutStub = () => (timeoutChecks++, false);
    const connect = vm.runInNewContext(
      slice + ";connectMcpClient",
      { AbortSignal, Error, Promise, [cleanupName]: () => failures++, [timeoutName]: timeoutStub,
        __openclawNixMcpErrorModule: { isMcpRequestTimeoutError: timeoutStub },
        ...(raceName ? { [raceName]: (promise) => promise } : {}) },
    );
    const initializationError = new Error("fixture initialization failure");
    const closeError = new Error("fixture unconfirmed descendant cleanup");
    let closing;
    const close = () => (closing = Promise.reject(closeError));
    const client = {
      close,
      async connect() {
        assert.equal(this.close(), closing, "awaited cleanup must retain its original rejecting promise");
        throw initializationError;
      },
    };
    await assert.rejects(connect({ client, transport: {}, timeoutMs: 1000 }),
      (error) => error === initializationError);
    assert.equal(failures, 1, `SDK-discarded cleanup failure must be observed: ${name}`);
    assert.equal(timeoutChecks, 1, `initialize failure must reach the timeout classification once: ${name}`);
    assert.equal(client.close, close, `original close method must be restored: ${name}`);
    continue;
  }
  const anchor = /async function connectMcpClient\(([A-Za-z_$][\w$]*)\)\s*\{/g;
  const matches = [...source.matchAll(anchor)];
  if (matches.length !== 1) throw new Error(`expected one connectMcpClient in ${name}, found ${matches.length}`);
  const param = matches[0][1];
  // SDK 1.30.0 calls `void this.close()` when initialize fails. An owned
  // process can reject close when descendant extinction is unconfirmed.
  // Observe that rejection without replacing the returned promise: explicit
  // cleanup callers must still receive the failure and report "uncertain".
  const insertion = `
    /* ${marker} */
    const closeWithOriginalReceiver = ${param}.client.close.bind(${param}.client);
    ${param}.client.close = () => {
      const pendingClose = closeWithOriginalReceiver();
      pendingClose.catch(() => {});
      return pendingClose;
    };
  `;
  fs.writeFileSync(file, source.replace(anchor, (match) => match + insertion));
}
// A crashed gateway leaves registrations for children systemd has killed.
// The reaper already takes a targeted, identity-checked snapshot. Do not run
// two whole-host process scans (with a shared two-second deadline) merely
// to rediscover that a registered child is absent or its PID was reused.
const codexRelativeDir = packed ? "extensions/codex/dist/.setup"
  : atLeast(upstreamVersion, "2026.9.5") ? "extensions/codex/.setup" : "extensions/codex";
const codexDir = path.join(dist, codexRelativeDir);
const codexFiles = fs.readdirSync(codexDir).filter((name) => /^transport-stdio-.*\.(?:mjs|js)$/.test(name));
if (codexFiles.length !== 1) throw new Error(`expected one Codex transport chunk, found ${codexFiles.length}`);
const codexFile = path.join(codexDir, codexFiles[0]);
const codexSource = fs.readFileSync(codexFile, "utf8");
const codexMarker = "openclaw-codex-stale-registration-v1";
if (codexSource.includes(codexMarker)) throw new Error(`Codex stale-registration hotfix already applied: ${codexFiles[0]}`);
const codexAnchor = "\t\tconst child = snapshot.find((row) => row.pid === registration.child.pid);";
if (codexSource.split(codexAnchor).length !== 2) throw new Error("Codex orphan snapshot anchor changed");
// The sweep is async and upstream awaits every store.delete; a floating delete
// would turn a store failure into an unhandled rejection.
fs.writeFileSync(codexFile, codexSource.replace(codexAnchor, codexAnchor + `
    /* ${codexMarker} */
    if (!child || child.startedAt !== registration.child.startedAt || isDeadProcessState(child.state)) {
      await store.delete(entry.key);
      continue;
    }
`));
files.push(codexRelativeDir + "/" + codexFiles[0]);
fs.writeFileSync(path.join(root, ".mcp-close-hotfix.json"), JSON.stringify({
  id: marker,
  upstreamVersion,
  patchedFiles: atLeast(upstreamVersion, "2026.9.5") ? files.slice(-1) : files,
  verifiedUpstreamFiles: atLeast(upstreamVersion, "2026.9.5") ? files.slice(0, -1) : [],
  cleanupFailuresRemainObservable: true,
  closeRejectionImplementation: atLeast(upstreamVersion, "2026.9.5") ? "upstream" : "downstream",
  orphanRegistrationHotfix: codexMarker,
}, null, 2) + "\n");
console.log(atLeast(upstreamVersion, "2026.9.5")
  ? `Verified upstream MCP rejection handling in ${files.length - 1} entries; patched Codex stale-registration cleanup`
  : `MCP close rejection hotfix applied to ${files.length} runtime entries`);
