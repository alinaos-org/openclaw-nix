// Send companion requests directly to the packaged Node worker. Each request
// carries the directory identity recorded by discovery and the caller's byte cap.
import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Worker } from "node:worker_threads";
import { withStoreSkill } from "./skill-hardlink-fixtures.mjs";

const [root] = process.argv.slice(2);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "skill-companion-"));
const worker = new Worker(path.resolve(root, "dist/skills/runtime/discovery.worker.js"), {
  env: { ...process.env, OPENCLAW_HOME: scratch, OPENCLAW_STATE_DIR: path.join(scratch, "state") },
});
let taskId = 0;
async function read(directoryPath, relativePath, overrides = {}) {
  const stat = fs.statSync(directoryPath, { bigint: true });
  const identity = { realPath: fs.realpathSync(directoryPath), dev: String(stat.dev), ino: String(stat.ino) };
  const reply = once(worker, "message", { signal: AbortSignal.timeout(30_000) });
  worker.postMessage({
    taskId: ++taskId, taskContext: { deletedAgentDatabaseFences: [] }, nativeSections: new SharedArrayBuffer(4),
    input: { kind: "companion", directoryPath, identity, relativePath, maxBytes: 65536, ...overrides },
  });
  const [message] = await reply;
  assert.equal(message.taskId, taskId);
  if (message.status === "failed") throw new Error(message.error);
  assert.equal(message.status, "ok");
  assert.equal(message.value.kind, "companion");
  return Buffer.from(message.value.buffer);
}

try {
  await withStoreSkill(root, async (directory, relative, linkRoot, linkPath) => {
    const bytes = fs.readFileSync(path.join(directory, relative));
    assert.deepEqual(await read(directory, relative), bytes);
    assert(fs.lstatSync(path.join(linkRoot, linkPath)).isSymbolicLink());
    await assert.rejects(read(linkRoot, linkPath), /symlink/i);
    // 2026.12.9 moved the identity check into openSkillReadRoot with a user-facing message.
    await assert.rejects(read(directory, relative, { identity: { realPath: directory, dev: "0", ino: "0" } }),
      /Skill resource directory changed after preparation|This skill's folder changed while it was in use/);
    await assert.rejects(read(directory, relative, { maxBytes: 1 }), /too large|exceed/i);
  });
  const file = path.join(scratch, "reference.md");
  fs.writeFileSync(file, "reference\n");
  assert.deepEqual(await read(scratch, "reference.md"), fs.readFileSync(file));
  fs.symlinkSync("reference.md", path.join(scratch, "linked.md"));
  await assert.rejects(read(scratch, "linked.md"), /symlink/i);
  fs.linkSync(file, path.join(scratch, "second.md"));
  await assert.rejects(read(scratch, "reference.md"), /hardlinked path not allowed/);
  // The gate must use the root's realpath: a path string that starts with
  // /nix/store/ but resolves to this writable scratch directory stays refused.
  const disguised = "/nix/store/" + path.relative("/nix/store", fs.realpathSync(scratch));
  assert(disguised.startsWith("/nix/store/../"), disguised);
  await assert.rejects(read(disguised, "reference.md"), /hardlinked path not allowed/);
} finally {
  await worker.terminate();
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log("Skill companion: store hardlink read, symlink and non-store hardlink refused");
