// Exercise the actual packaged orchestration without importing/booting OpenClaw,
// accessing state, sending signals, or using the network.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const root = process.argv[2];
const receipt = JSON.parse(fs.readFileSync(root + "/.stop-budget-hotfix.json", "utf8"));
const source = fs.readFileSync(root + "/dist/" + receipt.patchedFile, "utf8");
const seconds = (ms) => `${ms / 1e3}e3`;
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
// From 2026.11.5 on there is no stop drain and no budget resolver: the clamp
// lives in runAcceptedRequest's armForceExitTimer. Evaluate the packaged timer
// (patched, and a baseline with the clamp reverted) against fixtures for every
// free name it reads, so the minified locals need not be known in advance.
if (atLeast(receipt.upstreamVersion, "2026.11.5")) {
  const hardExitMs = receipt.stopHardExitMs;
  assert(Number.isFinite(hardExitMs) && hardExitMs > 0 && hardExitMs < 325000, "receipt lacks the stop clamp");
  assert.equal(receipt.stopDrainOwner, "none");
  assert.equal(source.split(receipt.clampedLine).length, 2, "clamped deadline not in the packaged run loop");
  const headers = [...source.matchAll(/const runAcceptedRequest\s*=\s*\(?([\w$]+)\)?\s*=>\s*\{\s*const\s*\{\s*action:\s*([\w$]+),\s*restartIntent:\s*([\w$]+)\s*\}\s*=\s*\1;/g)];
  assert.equal(headers.length, 1, "expected one runAcceptedRequest header");
  const [head] = headers;
  const [, , actionName, intentName] = head;
  const declarationAt = (pattern, from) => {
    pattern.lastIndex = from;
    return pattern.exec(source)?.index ?? -1;
  };
  const start = declarationAt(/\bconst armForceExitTimer\s*=/g, head.index);
  const end = declarationAt(/\bconst clearForceExitTimer\s*=/g, start);
  assert(start > head.index && end > start, "armForceExitTimer not found");
  const patchedSrc = source.slice(start, end);
  assert(patchedSrc.includes(receipt.clampedLine), "armForceExitTimer is unpatched");
  const isRestartName = source.slice(head.index, start).match(new RegExp(`const ([\\w$]+)\\s*=\\s*${actionName.replace(/\$/g, "\\$")}\\s*!==\\s*["\\x60]stop["\\x60];`))[1];
  // 12.15 passes a phase, closes over the refreshed budget and hoists
  // ownsProcessLifecycle to a boolean in runGatewayLoop.
  const v1215 = atLeast(receipt.upstreamVersion, "2026.12.15");
  const timerName = v1215
    ? patchedSrc.match(/if\s*\(([\w$]+)\s*\|\|\s*\(getManagedUpdateOwner\(\)\s*\?\s*[\w$]+\s*===\s*["\x60]admission["\x60]\s*:\s*([\w$]+)\.waitingForStop\)\)\s*return;/)
    : patchedSrc.match(/if\s*\(([\w$]+)\s*\|\|\s*([\w$]+)\.waitingForStop\s*&&\s*!getManagedUpdateOwner\(\)\)\s*return;/);
  const deadlineName = patchedSrc.match(/([\w$]+)\s*=\s*performance\$1\.now\(\)\s*\+\s*[\w$]+;/);
  const paramsName = v1215
    ? patchedSrc.match(/if\s*\(([\w$]+)\)\s*\{\s*[\w$]+\.unref\(\);/)
    : patchedSrc.match(/if\s*\(([\w$]+)\.ownsProcessLifecycle\s*===\s*true\)/);
  assert(timerName && deadlineName && paramsName, "armForceExitTimer shape changed");
  if (v1215) {
    const owner = source.match(/function runGatewayLoop\(([\w$]+)\)\s*\{\s*const ([\w$]+)\s*=\s*\1\.ownsProcessLifecycle\s*===\s*true;/);
    assert.equal(owner?.[2], paramsName[1], "watchdog guard lost lifecycle ownership");
  }
  const exitCode = v1215
    ? patchedSrc.match(/const [\w$]+\s*=\s*([\w$]+)\.nativeStopBudget\s*&&\s*!([\w$]+)\s*&&\s*!([\w$]+)\s*\?\s*0\s*:\s*1;/)
    : patchedSrc.match(/const [\w$]+\s*=\s*([\w$]+)\.nativeStopBudget\s*&&\s*!([\w$]+)\s*&&\s*!([\w$]+);/);
  const retainer = v1215
    ? patchedSrc.match(/([\w$]+)\.retain\(forceExitAfterStabilityBundle\(([\w$]+)\s*\?\s*["\x60]gateway\.restart_shutdown_timeout["\x60]\s*:\s*["\x60]gateway\.stop_shutdown_timeout["\x60],\s*[\w$]+,\s*([\w$]+)\)\)/)
    : patchedSrc.match(/([\w$]+)\.retain\(forceExitAfterStabilityBundle\(([\w$]+)\s*\?\s*["\x60]gateway\.restart_shutdown_timeout["\x60]\s*:\s*["\x60]gateway\.stop_shutdown_timeout["\x60]/);
  const wrappedWatchdog = atLeast(receipt.upstreamVersion, "2026.11.10");
  const wrapper = wrappedWatchdog ? source.match(/function armGatewayShutdownHardExitWatchdog\([^{}]+\)\s*\{\s*return armShutdownHardExitWatchdog\(\{[^{}]*onError:[^{}]*=>\{[^}]*\$\{formatErrorMessage\([\w$]+\)\}[^}]*\}\}\)\s*;?\}/)?.[0] : "";
  assert(!wrappedWatchdog || wrapper, "packaged hard-exit watchdog wrapper moved");
  const watchdogName = v1215
    ? patchedSrc.match(/([\w$]+)\s*=\s*armGatewayShutdownHardExitWatchdog\([\w$]+\s*\+\s*HARD_EXIT_WATCHDOG_GRACE_MS,\s*gatewayLog\$1\)/)
    : patchedSrc.match(wrappedWatchdog ? /([\w$]+)\s*=\s*armGatewayShutdownHardExitWatchdog\(/ : /([\w$]+)\s*=\s*armShutdownHardExitWatchdog\(\{/);
  assert(exitCode && retainer && watchdogName && retainer[2] === isRestartName, "hard-exit callback shape changed");
  if (v1215) assert.equal(retainer[3], exitCode[3], "hard exit lost shutdown failure");
  const timeoutExpr = v1215 ? `${exitCode[1]}.timeoutMs` : patchedSrc.match(/^const armForceExitTimer\s*=\s*\(?([\w$]+)\)?\s*=>/)[1];
  const baselineSrc = patchedSrc.replace(` : !${isRestartName} ? Math.min(${timeoutExpr}, ${seconds(hardExitMs)}) /* openclaw-nix-stop-budget-v1 */ : `, " : ");
  assert(!baselineSrc.includes("openclaw-nix-stop-budget-v1") && baselineSrc.includes(`Math.min(${timeoutExpr}, 1e4) : ${timeoutExpr};`), "baseline reversal failed");

  // 2026.11.6 hands the hard-exit watchdog upstream's pending-close-steps
  // formatter (describePending), read when the watchdog is armed, so it must be
  // a fixture; the watchdog must receive exactly that formatter from 11.6 on.
  const v116 = atLeast(receipt.upstreamVersion, "2026.11.6");
  const describePending = () => "fixture pending steps";
  // One timer instance per accepted request, as upstream builds it.
  const arm = (src, action, budgetMs, restartIntent, { managed = false, native = false } = {}) => {
    const exitWork = {}, retained = [];
    const timers = [], watchdogs = [], describers = [], warnings = [], exits = [], pending = [], vars = {
      [actionName]: action, [intentName]: restartIntent, [isRestartName]: action !== "stop",
      [timerName[1]]: null, [timerName[2]]: { waitingForStop: false }, [deadlineName[1]]: undefined,
      [paramsName[1]]: v1215 ? true : { ownsProcessLifecycle: true },
      [exitCode[1]]: { timeoutMs: budgetMs, nativeStopBudget: native }, [exitCode[2]]: false, [exitCode[3]]: undefined,
      [retainer[1]]: { retain: (x) => { retained.push(x); return x; } }, [watchdogName[1]]: null,
      gatewayLog$1: { warn: (line) => warnings.push(line) }, formatErrorMessage: String,
      forceExitAfterStabilityBundle: (reason, code) => { exits.push([reason, code]); return exitWork; },
      getManagedUpdateOwner: () => managed ? {} : null, performance$1: { now: () => 1000 }, HARD_EXIT_WATCHDOG_GRACE_MS: 2000,
      formatGatewayPendingCloseSteps: describePending,
      setTimeout: (f, ms) => { const t = { f, ms, unref() {} }; timers.push(t); return t; },
      armShutdownHardExitWatchdog: ({ delayMs, describePending }) => { watchdogs.push(delayMs); describers.push(describePending); return { reportPending: () => pending.push(delayMs) }; },
    };
    const scope = new Proxy(vars, { has: (_, k) => k in vars, get: (t, k) => t[k], set: (t, k, v) => { t[k] = v; return true; } });
    const fn = vm.runInNewContext(`(function () { with (scope) { ${wrapper}\n${src}\nreturn armForceExitTimer; } })()`, { scope, Math });
    if (v1215) {
      fn("admission");
      if (managed) {
        assert.equal(timers.length, 0, "managed admission armed a timer");
        assert.equal(watchdogs.length, 0, "managed admission armed a watchdog");
        assert.equal(vars[deadlineName[1]], undefined, "managed admission set a deadline");
      }
      if (action === "restart" || action === "external-restart") fn("shutdown");
    } else {
      fn(budgetMs);
    }
    assert.equal(timers.length, 1, "no hard-exit timer armed");
    assert.deepEqual(watchdogs, [timers[0].ms + 2000], "watchdog not aligned with the hard exit");
    assert.deepEqual(describers, [v116 ? describePending : undefined], "watchdog pending-steps formatter not upstream's");
    assert.equal(vars[deadlineName[1]], 1000 + timers[0].ms, "shutdown deadline (cleanup budget) not aligned with the hard exit");
    assert(vars[watchdogName[1]], "watchdog handle not kept");
    // Fire the deadline: the clamped timer must be the stop's hard exit (the
    // only "gateway.stop_shutdown_timeout"), and from 11.6 it asks the watchdog
    // to report pending close steps first.
    timers[0].f();
    assert.deepEqual(exits, [[action === "stop" ? "gateway.stop_shutdown_timeout" : "gateway.restart_shutdown_timeout", native ? 0 : 1]], "hard exit reason");
    if (v1215) {
      assert.equal(retained.length, 1, "cleanup must retain the hard exit once");
      assert.equal(retained[0], exitWork, "cleanup lost the hard exit");
    }
    assert(warnings.length === 1 && warnings[0].includes("pending close steps: fixture pending steps"), "deadline warning lost the pending close steps");
    assert.deepEqual(pending, v116 ? [timers[0].ms + 2000] : [], "deadline did not report pending close steps through the watchdog");
    return timers[0].ms;
  };
  const cases = [
    // [action, budget, restartIntent, expected patched]
    ["stop", 325000, undefined, hardExitMs],          // prod/studio: TimeoutStopSec=360s
    ["stop", 85000, undefined, 85000],
    ["stop", 11250, undefined, 11250],                // merlin/rescue: TimeoutStopSec=15s
    ["stop", 325000, { requireFreshProcess: true }, 10000],
    ["restart", 325000, undefined, 325000],
    ["restart", 325000, { requireFreshProcess: true }, 10000],
    ["external-restart", 325000, undefined, 325000],
  ];
  for (const [action, budgetMs, intent, expected] of cases) {
    const patched = arm(patchedSrc, action, budgetMs, intent);
    const base = arm(baselineSrc, action, budgetMs, intent);
    assert.equal(patched, expected, `${action} ${budgetMs}: patched hard exit`);
    assert.equal(patched, action === "stop" ? Math.min(hardExitMs, base) : base, `${action} ${budgetMs}: clamp must be min(clamp, upstream) on stop, upstream on restart`);
    assert(patched <= base);
  }
  if (v1215) {
    assert.equal(arm(patchedSrc, "stop", 325000, undefined, { native: true }), hardExitMs);
    for (const src of [patchedSrc, baselineSrc]) {
      assert.equal(arm(src, "restart", 325000, undefined, { managed: true }), 325000);
    }
  }
  assert.equal(arm(baselineSrc, "stop", 325000, undefined), 325000, "baseline is not upstream's native budget");
  console.log(`PASS ${receipt.upstreamVersion} armForceExitTimer: stop hard exit ${hardExitMs / 1e3}s, only ever lowered; restart policy unchanged`);
  process.exit(0);
}
// The clamp comes from the patch's receipt, so changing it is one edit in the patch.
const drainMs = receipt.stopDrainMs, hardExitMs = receipt.stopHardExitMs;
assert(Number.isFinite(drainMs) && Number.isFinite(hardExitMs) && drainMs <= hardExitMs, "receipt lacks the stop clamp");
// 9.6 moved every shutdown budget into the pure resolveGatewayShutdownDrainBudget,
// so exercise that function directly instead of driving the whole orchestration:
// evaluate the packaged patched copy beside a baseline with the patch reverted,
// and prove the clamp binds the stop path, never raises a budget, and leaves
// every restart value byte-identical to upstream.
// Qualified from this release on; anchors below fail if upstream moves the code.
if (atLeast(receipt.upstreamVersion, "2026.9.6")) {
  const head = source.indexOf("function resolveGatewayShutdownDrainBudget(params) {");
  assert(head >= 0, "9.6 drain-budget resolver not found");
  const tail = source.indexOf("\nfunction ", head + 10);
  assert(tail > head, "9.6 drain-budget resolver end not found");
  const patchedSrc = source.slice(head, tail);
  assert(patchedSrc.includes("openclaw-nix-stop-budget-v1"), "patch receipt present but resolver is unpatched");
  const v97 = atLeast(receipt.upstreamVersion, "2026.9.7");
  // From 2026.10.6 the stop drain is upstream's own (STOP_DRAIN_TIMEOUT_MS) and
  // only the hard exit is clamped, with the marker after it.
  const v106 = atLeast(receipt.upstreamVersion, "2026.10.6");
  assert.equal(receipt.stopDrainOwner ?? "openclaw-nix", v106 ? "upstream" : "openclaw-nix");
  // 2026.10.10 also gives an external restart with interruptAfterDrain the whole budget.
  const externalRestartBudget = atLeast(receipt.upstreamVersion, "2026.10.10")
    ? "(budget.nativeStopBudget || params.interruptAfterDrain)"
    : "budget.nativeStopBudget";
  const baselineSrc = (v106
    ? patchedSrc.replace("restartTimeoutMs(restartDrainTimeoutMs) /* openclaw-nix-stop-budget-v1 */", "restartTimeoutMs(restartDrainTimeoutMs)")
    : patchedSrc.replace(`Math.min(${seconds(drainMs)}, Math.max(0, budget.timeoutMs - budget.reserveMs)), /* openclaw-nix-stop-budget-v1 */`,
                         "Math.max(0, budget.timeoutMs - budget.reserveMs),"))
    .replace(v97 ? `forceExitMs: !isRestart ? Math.min(budget.timeoutMs, ${seconds(hardExitMs)}) : action === "external-restart" && ${externalRestartBudget} ?`
                 : `forceExitMs: !isRestart ? Math.min(budget.timeoutMs, ${seconds(hardExitMs)}) :`,
             v97 ? `forceExitMs: !isRestart || action === "external-restart" && ${externalRestartBudget} ?`
                 : "forceExitMs: !isRestart ? budget.timeoutMs :");
  assert(!baselineSrc.includes("openclaw-nix-stop-budget-v1"), "baseline reversal failed");

  // The slice can end on a `//#region` line comment, so start the trailing
  // expression on its own line or it is swallowed by that comment.
  // Freeze Date.now as well: restartTimeoutMs() is deadline - Date.now(), so
  // a real clock let the patched and baseline calls straddle a millisecond
  // (189999 !== 190000, 2026-10-04).
  const load = (src) => vm.runInNewContext(`${src}\n;resolveGatewayShutdownDrainBudget`,
    { GATEWAY_SHUTDOWN_TIMEOUT_MS: 325000, STOP_DRAIN_TIMEOUT_MS: v106 ? drainMs : undefined,
      performance$1: { now: () => 1000 }, Date: { now: () => 5e6 }, Math, Infinity });
  const patchedFn = load(patchedSrc);
  const baseFn = load(baselineSrc);
  // 9.7 reads params.action ("stop" | "restart" | "external-restart") and
  // ignores isRestart; pass both so each release sees the path under test.
  const call = (fn, budget, isRestart, action = isRestart ? "restart" : "stop") => fn({
    budget, isRestart, action, forceRestart: false, restartWithoutSupervisor: false,
    acceptedAtMs: 1000, requestedRestartDrainTimeoutMs: isRestart ? 180000 : 0,
  });

  // A long native stop budget: both stop values must be clamped.
  const long = { timeoutMs: 325000, reserveMs: 10000, nativeStopBudget: true };
  assert(drainMs < 315000 && hardExitMs < 325000, "the clamp must bind below upstream's stop budget");
  const longStop = call(patchedFn, long, false);
  assert.equal(longStop.drainTimeoutMs, drainMs);
  assert.equal(longStop.forceExitMs, hardExitMs);
  assert.equal(call(baseFn, long, false).drainTimeoutMs, v106 ? drainMs : 315000);
  assert.equal(call(baseFn, long, false).forceExitMs, 325000);
  console.log(`PASS 9.6 resolver: stop drain ${drainMs / 1e3}s / hard exit ${hardExitMs / 1e3}s`);

  // Across budgets the clamp may only ever lower a stop value, never raise one,
  // and must land exactly on min(clamp, upstream).
  for (const budget of [{ timeoutMs: 20000, reserveMs: 10000, nativeStopBudget: true },
                        { timeoutMs: 85000, reserveMs: 10000, nativeStopBudget: true },
                        { timeoutMs: 325000, reserveMs: 10000, nativeStopBudget: false }]) {
    const p = call(patchedFn, budget, false);
    const b = call(baseFn, budget, false);
    assert.equal(p.drainTimeoutMs, Math.min(drainMs, b.drainTimeoutMs));
    assert.equal(p.forceExitMs, Math.min(hardExitMs, b.forceExitMs));
    assert(p.drainTimeoutMs <= b.drainTimeoutMs && p.forceExitMs <= b.forceExitMs);
  }
  // A budget already inside the clamp is left exactly alone.
  const tiny = { timeoutMs: 20000, reserveMs: 10000, nativeStopBudget: true };
  assert.equal(call(patchedFn, tiny, false).drainTimeoutMs, call(baseFn, tiny, false).drainTimeoutMs);
  assert.equal(call(patchedFn, tiny, false).forceExitMs, call(baseFn, tiny, false).forceExitMs);
  console.log("PASS 9.6 resolver: clamp only ever lowers a stop budget");

  // Restart must be indistinguishable from upstream, including the lazily
  // computed timeouts.
  for (const budget of [long, { timeoutMs: 325000, reserveMs: 10000, nativeStopBudget: false }]) {
    const p = call(patchedFn, budget, true);
    const b = call(baseFn, budget, true);
    assert.equal(p.drainTimeoutMs, b.drainTimeoutMs);
    assert.equal(p.forceExitMs, b.forceExitMs);
    assert.equal(p.restartDrainDeadlineAt === void 0, b.restartDrainDeadlineAt === void 0);
    assert.equal(p.restartTimeoutMs(), b.restartTimeoutMs());
    assert.equal(p.closeDrainTimeoutMs(), b.closeDrainTimeoutMs());
  }
  if (v97) {
    // The upstream baseline must reproduce the exact 9.7 source, or every
    // comparison above is against a fabricated function.
    assert(baselineSrc.includes(`forceExitMs: !isRestart || action === "external-restart" && ${externalRestartBudget} ? budget.timeoutMs :`), "9.7 baseline reversal mismatch");
    for (const budget of [long, { timeoutMs: 325000, reserveMs: 10000, nativeStopBudget: false }]) {
      const p = call(patchedFn, budget, true, "external-restart");
      const b = call(baseFn, budget, true, "external-restart");
      assert.equal(p.drainTimeoutMs, b.drainTimeoutMs);
      assert.equal(p.forceExitMs, b.forceExitMs);
      assert.equal(p.restartTimeoutMs(), b.restartTimeoutMs());
      assert.equal(p.closeDrainTimeoutMs(), b.closeDrainTimeoutMs());
    }
    assert.equal(call(patchedFn, long, true, "external-restart").forceExitMs, 325000, "external restart must keep the full native budget");
  }
  console.log("PASS 9.6 resolver: restart policy unchanged");
  process.exit(0);
}

const start = source.indexOf("const runAcceptedRequest =");
const end = source.indexOf("const flushPendingStartupRequest =", start);
assert(start >= 0 && end > start);
// 9.5 imports the shared policy; fixture its default while executing the
// packaged orchestration, just like the accepted native budget below.
const constant = receipt.upstreamVersion === "2026.9.5"
  ? ["const GATEWAY_SHUTDOWN_TIMEOUT_MS = 325000;"]
  : source.match(/const SHUTDOWN_TIMEOUT_MS = ([^;]+);/);
assert(constant);
const body = `${constant[0]}\n${source.slice(start, end)}\nglobalThis.invoke = runAcceptedRequest;`;

const scenarios = ["idle", "busy", "drain-error", "close-error", "hung-close", "sigint", "restart", "forced-restart"];
if (receipt.upstreamVersion === "2026.9.5") scenarios.push("native-stop", "short-native-stop");
for (const scenario of scenarios) {
  const acceptedStopBudget = scenario === "native-stop" ? 85000 : scenario === "short-native-stop" ? 20000 : 325000;
  const events = [];
  const timers = [];
  const errors = [];
  let finish;
  const finished = new Promise((resolve) => { finish = resolve; });
  const snapshot = { idle: scenario === "idle", counts: { totalActive: 2, embeddedRuns: 1, activeTasks: 1 } };
  const wait = async (ms) => {
    events.push(["drain", ms]);
    if (scenario === "drain-error") throw Error("fixture drain failure");
    return { drained: scenario === "idle", snapshot };
  };
  const lifecycle = { abortActiveCronTaskRuns() {}, listActiveEmbeddedRunSessionIds: () => [], waitForGatewayActiveWork: wait, createGatewayActiveWorkSnapshot: () => snapshot,
    abortEmbeddedAgentRun: () => events.push(["restart-abort"]) };
  const startupOperations = { close: () => events.push(["admission-close"]), drain: async () => events.push(["startup-drain"]) };
  const context = {
    startupOperations, failureWork: null, activeRestartRequest: null,
    nativeStopBudget: scenario.includes("native-stop"), acceptedShutdownTimeoutMs: acceptedStopBudget,
    RESTART_CLOSE_REPLY_DRAIN_SHUTDOWN_RESERVE_MS: 10000,
    logShutdownBudget() {}, formatShutdownReason: () => "test stop",
    formatDrainCounts: () => "2 active", writeStabilityBundle() {},
    forceActiveRestartExit: null, RESTART_DRAIN_STILL_PENDING_WARN_MS: 30000,
    HARD_EXIT_WATCHDOG_GRACE_MS: 2000,
    gatewayLog: { info() {}, warn() {}, error: (s) => errors.push(s) },
    gatewayLog$1: { info() {}, warn() {}, error: (s) => errors.push(s) },
    params: { ownsProcessLifecycle: true, completeBoot: (r) => events.push(["complete", r.outcome]) },
    startGatewayRestartTrace() {}, markGatewayRestartTrace() {}, markRestartDraining() {},
    measureGatewayRestartTrace: async (_name, f) => f(),
    formatErrorMessage: String, eagerLifecycleRuntime: lifecycle,
    loadGatewayLifecycleRuntimeModule: async () => lifecycle,
    resolveRestartDrainTimeoutMs: () => 180000, getManagedUpdateOwner: () => null,
    setTimeout: (f, ms) => { const timer = { f, ms, cleared: false }; timers.push(timer); return timer; },
    clearTimeout: (timer) => { if (timer) timer.cleared = true; },
    armShutdownHardExitWatchdog: ({ delayMs }) => {
      events.push(["watchdog", delayMs]);
      return { cancel: () => events.push(["watchdog-cancel"]) };
    },
    forceExitAfterStabilityBundle: (why) => events.push(["forced-exit", why]),
    server: { close: async (options) => {
      events.push(["server-close", options.reason]);
      if (scenario === "close-error") throw Error("fixture cleanup failure");
      if (scenario === "hung-close") return new Promise(() => {});
    } },
    hostLifecycle: { retire: async () => events.push(["retire"]) },
    releaseLockIfHeld: async () => events.push(["unlock"]),
    exitProcessAfterLogFlush: async (code) => { events.push(["exit", code]); finish(); },
    handleRestartAfterServerClose: async () => { events.push(["restart-handoff"]); finish(); },
  };
  vm.runInNewContext(body, context);
  const restarting = scenario.includes("restart");
  context.invoke({ action: restarting ? "restart" : "stop", signal: scenario === "sigint" ? "SIGINT" : "SIGTERM",
    restartIntent: { force: scenario === "forced-restart" } });
  // Flush deterministic promise jobs, not wall-clock timers.
  for (let i = 0; i < 40; i++) await Promise.resolve();
  const expectedExitBudget = restarting ? 505000 : Math.min(hardExitMs, acceptedStopBudget);
  assert.equal(timers[0].ms, expectedExitBudget);
  assert(events.some((e) => e[0] === "watchdog" && e[1] === expectedExitBudget + 2000));
  if (scenario === "hung-close") {
    assert.equal(timers[0].cleared, false);
    timers[0].f();
    assert(events.some((e) => e[0] === "forced-exit" && e[1] === "gateway.stop_shutdown_timeout"));
    assert.equal(events.some((e) => e[0] === "complete"), false);
    assert.equal(errors.length, receipt.upstreamVersion === "2026.9.5" ? 0 : 1);
  } else {
    await finished;
    assert.equal(timers[0].cleared, true);
    assert(events.some((e) => e[0] === "watchdog-cancel"));
    assert.equal(events.some((e) => e[0] === "forced-exit"), false);
    if (!restarting) {
      assert.deepEqual(events.filter((e) => e[0] === "drain"), [["drain", Math.min(drainMs, acceptedStopBudget - 10000)]]);
      assert(events.findIndex((e) => e[0] === "startup-drain") < events.findIndex((e) => e[0] === "server-close"));
      assert(events.some((e) => e[0] === "complete" && e[1] === (scenario === "close-error" ? "forced_stop" : "clean_stop")));
      assert(events.some((e) => e[0] === "exit" && e[1] === (scenario === "close-error" ? 1 : 0)));
    } else {
      assert(events.some((e) => e[0] === "restart-handoff"));
      const drains = events.filter((e) => e[0] === "drain");
      if (scenario === "forced-restart") assert.equal(drains.length, 0);
      else assert(drains.length === 1 && drains[0][1] > 179000 && drains[0][1] <= 180000);
    }
  }
  console.log(`PASS packaged lifecycle: ${scenario}`);
}
