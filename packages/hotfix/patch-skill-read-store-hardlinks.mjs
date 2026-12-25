// From 2026.12.9 the read tool resolves a path inside a known skill folder to that
// skill's prepared read root (openSkillReadRoot, the same identity check skills_read
// uses) and opens it with hardlinks rejected. Nix store optimisation hardlinks every
// identical store file, so every bundled skill file (SKILL.md included) has nlink > 1
// and the read tool refuses it. Accept hardlinks when the skill root's prepared
// canonical path is in /nix/store, which is immutable; writable skill roots keep
// upstream's refusal.
//
// The gate reads skillRoot.identity.realPath: captureSkillReadRoot records it with
// realpath, and openSkillReadRoot refuses unless the root it opens has exactly that
// rootReal, dev and ino, so a path string that merely starts with /nix/store/ cannot
// pass. Patch every loose copy. Check the same anchors in the sealed npm
// worker without changing the archive or counting its sites as patched.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { packedWorker } from "./worker-fixture.mjs";

const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };

const [root, version] = process.argv.slice(2);
assert(root && /^\d{4}\.\d+\.\d+$/.test(version), "usage: patch-skill-read-store-hardlinks.mjs OPENCLAW_ROOT VERSION");
const id = "openclaw-nix-skill-read-store-hardlinks-v1";
const marker = `/* ${id} */`;
const dist = path.join(root, "dist");
// open(<skillRoot>?.relativePath??<basename>(<path>),{symlinks:`follow-parents-within-root`,hardlinks:<t>.skillRoot?`reject`:`allow`})
const call = /\.open\(([\w$]+)\.skillRoot\?\.relativePath\?\?[\w$]+\([\w$]+\),\{symlinks:`follow-parents-within-root`,hardlinks:\1\.skillRoot\?`reject`:`allow`\}\)/g;
const loose = /skillRoot\?`reject`/g;

const patchedFiles = [];
using packed = await packedWorker(root);
const archivedFiles = [];
let sites = 0;
for (const entry of [...entriesUnder(dist), ...(packed ? entriesUnder(packed.path) : [])]) {
  if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue;
  const file = path.join(entry.parentPath, entry.name);
  const text = fs.readFileSync(file, "utf8");
  assert(!text.includes(marker), `${file} is already patched`);
  const looseCount = (text.match(loose) || []).length;
  if (looseCount === 0) continue;
  const calls = [...text.matchAll(call)];
  // Every skill-root hardlink refusal must have the exact shape gated below.
  assert.equal(calls.length, looseCount, `${path.relative(root, file)}: a skill-root hardlink refusal has an unexpected shape`);
  const next = text.replace(call, (match, options) => match.replace(
    `hardlinks:${options}.skillRoot?\`reject\`:\`allow\``,
    () => `hardlinks:${options}.skillRoot&&!String(${options}.skillRoot.identity?.realPath??"").startsWith("/nix/store/")?\`reject\`:\`allow\`${marker}`,
  ));
  assert.equal((next.match(loose) || []).length, 0, `${path.relative(root, file)}: an unpatched refusal remains`);
  if (entry.parentPath === packed?.path) {
    archivedFiles.push(entry.name);
    continue;
  }
  fs.writeFileSync(file, next);
  patchedFiles.push(path.relative(root, file));
  sites += calls.length;
}
if (atLeast(version, "2026.12.9")) {
  assert(patchedFiles.some((name) => /^dist\/read-file-page-[\w-]+\.mjs$/.test(name)),
    `the read tool's skill-root read was not found (patched: ${patchedFiles.join(", ") || "none"})`);
}
if (version === "2026.12.20") {
  const workers = packed ? archivedFiles : patchedFiles.filter((name) => name.startsWith("dist/worker/")).map((name) => path.basename(name));
  assert(workers.includes("file-tool-read.worker.mjs") && workers.length === 3, "expected the file-tool reader and two worker chunks");
  assert.equal(sites, packed ? 2 : 5, "skill read site count changed");
}
if (packed) console.warn(`Skill read: sealed worker still refuses store hardlinks in ${archivedFiles.join(", ")}`);
fs.writeFileSync(path.join(root, ".skill-read-store-hardlinks-hotfix.json"),
  JSON.stringify({ id, upstreamVersion: version, sites, patchedFiles, ...(packed ? { archivedFiles } : {}) }, null, 2) + "\n");
console.log(`Skill read: store hardlinks allowed at ${sites} site(s) in ${patchedFiles.join(", ") || "no files"}`);
