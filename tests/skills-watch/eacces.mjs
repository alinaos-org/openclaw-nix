// Guard, no patch: an unreadable directory appearing inside a watched skills root
// must not stop the gateway.
//
// Node's recursive fs.watch on Linux is JavaScript (internal/fs/recursive_watch). When
// a new subdirectory appears it watches it from inside the change event, and an
// EACCES there is thrown, not emitted, so nothing can catch it. Through 2026.11.x the
// gateway ran that watch in its own process on Linux, and on 2026-11-22 a NixOS
// activation that re-copied ~/.local/share/openclaw/nix-skills (rsync creates each
// new directory root-owned until its contents are in) stopped all four nova gateways
// with "uncaught exception: EACCES ... watch '.../aws-cdk-blocks'".
//
// From 2026.12.1 every directory watch runs in the directory-watch host child: the
// throw kills only that child, observeOwnedDirectory reports the loss and re-arms on
// its repair timer. This test (checks.skills-watch-eacces) reproduces the incident
// against the hotfixed tree and fails if a release brings the in-process watch back or
// stops re-arming; 2026.11.6 fails it with the incident's own stack. It is a flake
// check, not a hotfix-layer test, so adding it left the gateway's store path alone.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const [root] = process.argv.slice(2);
const dist = path.join(root, "dist");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(what, predicate, ms) {
  for (const deadline = Date.now() + ms; Date.now() < deadline; await sleep(100)) if (predicate()) return;
  assert.fail(`timed out after ${ms} ms waiting for ${what}`);
}

if (process.platform !== "linux" || process.getuid?.() === 0) {
  // Root reads an unreadable directory, so the incident cannot be staged.
  console.log("Skills watch: needs Linux and a non-root builder; skipped");
  process.exit(0);
}

const chunk = fs.readdirSync(dist).filter((name) => name.endsWith(".mjs")).find((name) =>
  /\bobserveOwnedDirectory as [\w$]+/.test(fs.readFileSync(path.join(dist, name), "utf8")));
assert(chunk, "no dist chunk exports observeOwnedDirectory");
const alias = /\bobserveOwnedDirectory as ([\w$]+)/.exec(fs.readFileSync(path.join(dist, chunk), "utf8"))[1];

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "skills-watch-"));
// A directory the builder cannot read, created outside the watched root and moved in,
// so the watcher first meets it already unreadable. Moving a directory writes its
// "..", so it keeps write and search: 0300.
function lockedDir(name) {
  const dir = path.join(scratch, "staging", name);
  fs.mkdirSync(path.join(dir, "inner"), { recursive: true });
  fs.chmodSync(dir, 0o300);
  return dir;
}

// 1. This Node throws the watch EACCES uncaught (otherwise there is nothing to guard).
const probeRoot = path.join(scratch, "probe");
fs.mkdirSync(probeRoot);
const probeLocked = lockedDir("probe-locked");
const probe = spawnSync(process.execPath, ["-e", `
  const fs = require("node:fs");
  fs.watch(${JSON.stringify(probeRoot)}, { recursive: true }, () => {});
  setTimeout(() => fs.renameSync(${JSON.stringify(probeLocked)}, ${JSON.stringify(path.join(probeRoot, "locked"))}), 200);
  setTimeout(() => process.exit(0), 3000);
`], { encoding: "utf8", timeout: 20000 });
fs.chmodSync(path.join(probeRoot, "locked"), 0o755);
const nodeThrows = probe.status !== 0 && /EACCES: permission denied, watch/.test(probe.stderr);
assert(nodeThrows || probe.status === 0, `watch probe failed some other way: ${probe.status} ${probe.stderr}`);

// 2. The gateway's own observer, in this process.
process.on("uncaughtException", (error) => {
  const label = error?.syscall === "watch" ? "the watcher error reached the gateway process" : "failed";
  console.error(`Skills watch: ${label}: ${error?.stack ?? error}`);
  process.exit(1);
});
const observeOwnedDirectory = (await import(pathToFileURL(path.join(dist, chunk)).href))[alias];
const watched = path.join(scratch, "nix-skills");
fs.mkdirSync(path.join(watched, "catalog", "skill"), { recursive: true });
const events = [];
const observation = observeOwnedDirectory(watched, (filename, event) => events.push({ filename, event }), { recursive: true });

// The directory-watch host children of this process (none if the watch is in-process).
function watchHosts() {
  return fs.readdirSync("/proc").filter((pid) => /^\d+$/.test(pid)).filter((pid) => {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      return Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]) === process.pid &&
        fs.readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("directory-watch-host");
    } catch { return false; }
  });
}
// isWatching() turns true as soon as the observer attaches, before the host child has
// armed its fs.watch. The host does report arming: the listeners get one call with no
// filename and event "change". But a watch that fell back to the wrong directory (see
// step 4) reports arming the same way, and the listeners also get no-filename calls on
// every repair tick and when a host is lost. So "the watch works" is proved end to end:
// rewrite a file until an event names it. Only an event naming that file counts.
async function seenChange(file, what, ms) {
  const name = path.relative(watched, file);
  events.length = 0;
  const deadline = Date.now() + ms;
  for (let n = 0; Date.now() < deadline; n++) {
    fs.writeFileSync(file, `---\nname: probe-${n}\n---\n`);
    for (const settle = Math.min(Date.now() + 1000, deadline); Date.now() < settle; await sleep(50))
      if (events.some((event) => event.filename === name)) return;
  }
  assert.fail(`timed out after ${ms} ms waiting for a change event ${what} (events: ${JSON.stringify(events)})`);
}
await until("the watch to arm", () => observation.isWatching(), 10000);
await seenChange(path.join(watched, "catalog", "skill", "SKILL.md"), "before the incident", 60000);
const hosts = watchHosts();

// 3. The incident: an unreadable directory lands mid-copy, then becomes readable. An
// in-process watch (2026.11.x) dies here, in uncaughtException above; the 1 s sleep
// gives it the time to, so it fails with the incident's own stack.
const locked = path.join(watched, "catalog", "aws-cdk-blocks");
fs.renameSync(lockedDir("aws-cdk-blocks"), locked);
await sleep(1000);
if (nodeThrows) {
  assert.equal(hosts.length, 1, "the recursive watch does not run in a directory-watch host child");
  await until("the watch host to die on the EACCES", () => !watchHosts().includes(hosts[0]), 30000);
}
fs.chmodSync(locked, 0o755);

// 4. Re-armed: on a repair tick (every 30 s, on the wall clock) the observer attaches a
// new host, and a skill edit inside the once-unreadable directory is seen again.
//
// The worst case takes two ticks. If a tick lands between the old host's death and the
// chmod above (the 1 s sleep makes that window about 1 s), the new host's initial
// recursive scan still meets the 0300 directory and Node throws EACCES. The host answers
// "path unavailable", and the observer falls back to a non-recursive watch of the
// parent (scratch). isWatching() is true and there is one host, but nothing under
// nix-skills is watched until the next tick re-attaches the real path, 30 s later. The
// old 10 s wait for the event ran out there (the CI flake). So each wait below can take
// up to a tick (30 s) plus a host start; the 60 s budgets leave a tick of margin for a
// loaded builder. Do not tighten them below about two ticks.
await until("the watch to re-arm", () => observation.isWatching() && watchHosts().length === 1, 60000);
await seenChange(path.join(locked, "inner", "SKILL.md"), "after re-arming", 60000);

observation.close();
fs.rmSync(scratch, { recursive: true, force: true });
console.log(nodeThrows
  ? "Skills watch: an unreadable skills subdirectory killed only the watch host; the watch re-armed"
  : "Skills watch: this Node does not throw on an unreadable subdirectory; the watch kept working");
