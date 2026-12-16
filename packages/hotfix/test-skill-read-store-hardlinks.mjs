// Drive the packaged read tool's captureReadFilePage with a prepared skill read root:
// a hardlinked file under a /nix/store skill root reads; a hardlinked file under a
// writable skill root, or under a /nix/store/.. path that resolves to one, is still
// refused; and no bundled copy keeps the unconditional refusal.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { withStoreSkill } from "./skill-hardlink-fixtures.mjs";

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

const read = (directory, relative) => captureReadFilePage(path.join(directory, relative),
  { skillRoot: { ...captureSkillReadRoot(directory), relativePath: relative } });

await withStoreSkill(root, async (directory, relative) => {
  assert(fs.realpathSync(directory).startsWith("/nix/store/"), "store fixture must resolve into /nix/store");
  assert(fs.lstatSync(path.join(directory, relative)).nlink > 1, "store fixture must be hardlinked");
  const result = await read(directory, relative);
  assert.deepEqual(Buffer.from(result.buffer), fs.readFileSync(path.join(directory, relative)));
});

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "skill-read-"));
try {
  const file = path.join(scratch, "SKILL.md");
  fs.writeFileSync(file, "writable skill\n");
  assert.deepEqual(Buffer.from((await read(scratch, "SKILL.md")).buffer), fs.readFileSync(file));
  fs.linkSync(file, path.join(scratch, "copy.md"));
  await assert.rejects(read(scratch, "SKILL.md"), /hardlink/i);
  const disguised = "/nix/store/" + path.relative("/nix/store", fs.realpathSync(scratch));
  assert(disguised.startsWith("/nix/store/../"), disguised);
  await assert.rejects(read(disguised, "SKILL.md"), /hardlink/i);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(`Skill read: store hardlinks read at ${receipt.sites} site(s); writable and disguised roots refused`);
