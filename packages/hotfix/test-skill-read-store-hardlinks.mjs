// Drive the packaged read tool's captureReadFilePage with a prepared skill read root:
// a hardlinked file under a /nix/store skill root reads; a hardlinked file under a
// writable skill root, or under a /nix/store/.. path that resolves to one, is still
// refused. The sealed npm worker retains the upstream refusal. Exercise it too.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";
import v8 from "node:v8";
import { withStoreSkill } from "./skill-hardlink-fixtures.mjs";
import { packedWorker } from "./worker-fixture.mjs";

const [root] = process.argv.slice(2);
const dist = path.join(root, "dist");
const receipt = JSON.parse(fs.readFileSync(path.join(root, ".skill-read-store-hardlinks-hotfix.json"), "utf8"));
assert(receipt.sites > 0, "no skill-root read was patched");

const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);
let marked = 0;
for (const entry of entriesUnder(dist)) {
  if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue;
  const text = fs.readFileSync(path.join(entry.parentPath, entry.name), "utf8");
  assert(!/skillRoot\?`reject`/.test(text), `${entry.name}: an unconditional skill-root hardlink refusal remains`);
  marked += (text.match(/openclaw-nix-skill-read-store-hardlinks-v1/g) || []).length;
}
assert.equal(marked, receipt.sites, "marker count differs from the receipt");

const pageFile = fs.readdirSync(dist).find((name) => /^read-file-page-[\w-]+\.mjs$/.test(name));
const rootFile = fs.readdirSync(dist).find((name) => /^resource-root-[\w-]+\.mjs$/.test(name));
assert(pageFile && rootFile, "read-file-page or resource-root chunk not found");
const page = await import(pathToFileURL(path.join(dist, pageFile)).href);
const roots = await import(pathToFileURL(path.join(dist, rootFile)).href);
const exportOf = (module, source, name) => {
  const list = source.match(/export\{([^}]*)\}/)[1].split(",").map((s) => s.split(" as "));
  const hit = list.find(([local]) => local === name);
  assert(hit, `${name} is not exported`);
  return module[hit[1] ?? hit[0]];
};
const captureReadFilePage = exportOf(page, fs.readFileSync(path.join(dist, pageFile), "utf8"), "captureReadFilePage");
const captureSkillReadRoot = exportOf(roots, fs.readFileSync(path.join(dist, rootFile), "utf8"), "captureSkillReadRoot");
assert.equal(typeof captureReadFilePage, "function");
assert.equal(typeof captureSkillReadRoot, "function");

const inProcess = (directory, relative) => captureReadFilePage(path.join(directory, relative),
  { skillRoot: { ...captureSkillReadRoot(directory), relativePath: relative } });
// The read tool sends hardlinked files (nlink != 1) to an isolated reader, so the
// file-tool worker is the copy a bundled SKILL.md read actually runs.
using packed = await packedWorker(root);
const workerFile = path.join(packed?.path ?? path.join(dist, "worker"), "file-tool-read.worker.mjs");
assert(fs.existsSync(workerFile), "worker/file-tool-read.worker.mjs not found");
const inWorker = async (directory, relative) => {
  const options = { skillRoot: { ...captureSkillReadRoot(directory), relativePath: relative } };
  const run = spawnSync(process.execPath, [workerFile, path.join(directory, relative), "page", JSON.stringify(options)],
    { maxBuffer: 64 << 20, timeout: 60_000 });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, `file-tool worker exited ${run.status}: ${run.stderr}`);
  const result = v8.deserialize(run.stdout);
  if (result.error) throw result.error;
  return result;
};

for (const [name, read] of [["in-process", inProcess], ["file-tool worker", inWorker]]) {
  await withStoreSkill(root, async (directory, relative) => {
    assert(fs.realpathSync(directory).startsWith("/nix/store/"), "store fixture must resolve into /nix/store");
    assert(fs.lstatSync(path.join(directory, relative)).nlink > 1, "store fixture must be hardlinked");
    if (packed && read === inWorker) {
      if (receipt.upstreamVersion.localeCompare("2026.12.21", "en", { numeric: true }) >= 0) {
        const imports = fs.readFileSync(workerFile, "utf8").matchAll(/\bimport\(\s*(["'\x60])\.\/(worker-chunk-[\w-]+\.mjs)\1\s*\)/g);
        assert([...imports].some(([, , file]) => receipt.archivedFiles.includes(file)), "sealed reader chunk missing from receipt");
      } else {
        assert(receipt.archivedFiles.includes(path.basename(workerFile)), "sealed reader missing from receipt");
      }
      await assert.rejects(read(directory, relative), /hardlink/i, "sealed worker store refusal changed");
      console.warn("Skill read: confirmed the unpatched npm file-tool worker refuses hardlinked store skills");
      return;
    }
    const result = await read(directory, relative);
    assert.deepEqual(Buffer.from(result.buffer), fs.readFileSync(path.join(directory, relative)), `${name}: store read`);
  });

  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "skill-read-"));
  try {
    const file = path.join(scratch, "SKILL.md");
    fs.writeFileSync(file, "writable skill\n");
    assert.deepEqual(Buffer.from((await read(scratch, "SKILL.md")).buffer), fs.readFileSync(file), `${name}: plain read`);
    fs.linkSync(file, path.join(scratch, "copy.md"));
    await assert.rejects(read(scratch, "SKILL.md"), /hardlink/i, `${name}: writable hardlink`);
    const disguised = "/nix/store/" + path.relative("/nix/store", fs.realpathSync(scratch));
    assert(disguised.startsWith("/nix/store/../"), disguised);
    await assert.rejects(read(disguised, "SKILL.md"), /hardlink/i, `${name}: disguised root`);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}
console.log(`Skill read: store hardlinks read at ${receipt.sites} site(s); writable and disguised roots refused`);
