// skills_read checks the prepared directory identity before opening a companion.
// Use that same fs-safe root's canonical path to recognize an immutable store skill.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Every entry under dir, through real directories only. A plugin graft links
// node_modules/openclaw back to the tree, and readdirSync's recursive mode follows
// directory links, round that cycle until the heap runs out.
const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);

const [root, version] = process.argv.slice(2);
assert(root && /^\d{4}\.\d+\.\d+$/.test(version) && version.localeCompare("2026.12.1", "en", { numeric: true }) >= 0,
  "skill companion hotfix is qualified from 2026.12.1");
const dist = path.join(root, "dist");
const id = "openclaw-nix-skill-companion-store-hardlinks-v1";
const marker = `/* ${id} */`;
const identityError = "Skill resource directory changed after preparation";
const expected = "skills/runtime/discovery.worker.js";
const readCall = /await ([\w$]+)\.read\(([\w$]+)\.relativePath,\{maxBytes:\2\.maxBytes,symlinks:`reject`,hardlinks:`reject`\}\)/g;
const candidates = [];
for (const entry of entriesUnder(dist)) {
  if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name)) continue;
  const file = path.join(entry.parentPath, entry.name);
  const text = fs.readFileSync(file, "utf8");
  assert(!text.includes(marker), `${file} is already patched`);
  if (text.includes(identityError) || text.match(readCall)) candidates.push(path.relative(dist, file));
}
assert.deepEqual(candidates, [expected], `unexpected companion readers: ${candidates.join(", ")}`);

const file = path.join(dist, expected);
const text = fs.readFileSync(file, "utf8");
const calls = [...text.matchAll(readCall)];
assert.equal(calls.length, 1, `${expected}: expected one companion read`);
const [call, safeRoot, request] = calls[0];
const opening = `if(${request}.kind===\`companion\`)return(async()=>{const ${safeRoot}=await root(${request}.directoryPath);`;
const start = text.indexOf(opening);
assert(start >= 0 && start === text.lastIndexOf(opening), "expected one companion root");
const body = text.slice(start, calls[0].index);
assert(body.includes(`if(${safeRoot}.rootReal!==${request}.identity.realPath||`)
  && body.includes(`throw new Error(\`${identityError}\`);const{buffer:`) && !body.includes("})()"),
  "companion read must follow its prepared directory identity check");
const replacement = call.replace("hardlinks:`reject`",
  () => `hardlinks:${safeRoot}.rootReal.startsWith("/nix/store/")?"allow":"reject"${marker}`);
fs.writeFileSync(file, text.replace(call, () => replacement));
fs.writeFileSync(path.join(root, ".skill-companion-store-hardlinks-hotfix.json"),
  JSON.stringify({ id, upstreamVersion: version, patchedFiles: candidates }, null, 2) + "\n");
console.log(`Skill companion: store hardlinks allowed in ${expected}`);
