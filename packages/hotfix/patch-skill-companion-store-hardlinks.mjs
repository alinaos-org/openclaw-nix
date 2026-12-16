// skills_read checks the prepared directory identity before opening a companion.
// Use that same fs-safe root's canonical path to recognize an immutable store skill.
//
// Until 2026.12.8 the discovery worker opens the root and checks its identity inline.
// From 2026.12.9 (#214255) openSkillReadRoot in the resource-root chunk does both and
// returns the checked root, which the worker reads from directly; the patch binds that
// returned root so the gate reads the same rootReal the identity check compared.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Every entry under dir, through real directories only. A plugin graft links
// node_modules/openclaw back to the tree, and readdirSync's recursive mode follows
// directory links, round that cycle until the heap runs out.
const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const [root, version] = process.argv.slice(2);
assert(root && /^\d{4}\.\d+\.\d+$/.test(version) && atLeast(version, "2026.12.1"),
  "skill companion hotfix is qualified from 2026.12.1");
const selectedRoot = atLeast(version, "2026.12.9");
const dist = path.join(root, "dist");
const id = "openclaw-nix-skill-companion-store-hardlinks-v1";
const marker = `/* ${id} */`;
const identityError = "Skill resource directory changed after preparation";
const expected = "skills/runtime/discovery.worker.js";
const gate = (safeRoot) => `${safeRoot}.rootReal.startsWith("/nix/store/")?"allow":"reject"${marker}`;
const readCall = selectedRoot
  // await(await openSkillReadRoot(request)).read(request.relativePath,{...})
  ? /await\(await ([\w$]+)\(([\w$]+)\)\)\.read\(\2\.relativePath,\{maxBytes:\2\.maxBytes,symlinks:`reject`,hardlinks:`reject`\}\)/g
  : /await ([\w$]+)\.read\(([\w$]+)\.relativePath,\{maxBytes:\2\.maxBytes,symlinks:`reject`,hardlinks:`reject`\}\)/g;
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
let replacement;
const call = calls[0][0];
if (!selectedRoot) {
  const [, safeRoot, request] = calls[0];
  const opening = `if(${request}.kind===\`companion\`)return(async()=>{const ${safeRoot}=await root(${request}.directoryPath);`;
  const start = text.indexOf(opening);
  assert(start >= 0 && start === text.lastIndexOf(opening), "expected one companion root");
  const body = text.slice(start, calls[0].index);
  assert(body.includes(`if(${safeRoot}.rootReal!==${request}.identity.realPath||`)
    && body.includes(`throw new Error(\`${identityError}\`);const{buffer:`) && !body.includes("})()"),
    "companion read must follow its prepared directory identity check");
  replacement = call.replace("hardlinks:`reject`", () => `hardlinks:${gate(safeRoot)}`);
} else {
  const [, opener, request] = calls[0];
  // The read is the companion branch's whole body.
  const opening = `if(${request}.kind===\`companion\`)return(async()=>{const{buffer:`;
  const start = text.indexOf(opening);
  assert(start >= 0 && start === text.lastIndexOf(opening), "expected one companion branch");
  assert.match(text.slice(start + opening.length, calls[0].index), /^[\w$]+\}=$/,
    "companion read must be the companion branch's first statement");

  // The opener is the resource-root chunk's openSkillReadRoot: it opens an fs-safe
  // root, checks the root's realpath, dev and ino against the prepared identity, and
  // returns that same root.
  const imports = [...text.matchAll(/import\{([^}]*)\}from"([^"]+)"/g)].flatMap(([, specifiers, from]) =>
    specifiers.split(",").map((specifier) => {
      const [exported, local = exported] = specifier.split(" as ");
      return { exported, local, from };
    }).filter(({ local }) => local === opener));
  assert.equal(imports.length, 1, `${expected}: expected one import of ${opener}`);
  const [{ exported, from }] = imports;
  assert.match(from, /^\.\.\/\.\.\/resource-root-[\w-]+\.mjs$/, `${opener} must come from the resource-root chunk`);
  const chunk = path.resolve(path.dirname(file), from);
  const source = fs.readFileSync(chunk, "utf8");
  assert(!source.includes(marker), `${chunk} is already patched`);
  const exports = [...source.matchAll(/export\{([^}]*)\}/g)];
  assert.equal(exports.length, 1, `${from}: expected one export list`);
  const bindings = exports[0][1].split(",").map((specifier) => {
    const [local, name = local] = specifier.split(" as ");
    return { local, name };
  }).filter(({ name }) => name === exported);
  assert.equal(bindings.length, 1, `${from}: expected one export ${exported}`);
  const fn = bindings[0].local;
  const fsSafeRoot = [...source.matchAll(/import\{([^}]*)\}from"@openclaw\/fs-safe\/root"/g)]
    .flatMap(([, specifiers]) => specifiers.split(",").map((specifier) => specifier.split(" as ").at(-1)));
  assert.equal(fsSafeRoot.length, 1, `${from}: expected one fs-safe root import`);
  const check = new RegExp(`async function ${escape(fn)}\\(([\\w$]+)\\)\\{if\\(\`error\`in \\1\\.identity\\)throw new Error\\([\\w$]+\\);`
    + `let ([\\w$]+);let ([\\w$]+);try\\{\\2=await ${escape(fsSafeRoot[0])}\\(\\1\\.directoryPath\\);\\3=await \\2\\.stat\\(\`\\.\`\\)\\}catch\\{throw new Error\\([\\w$]+\\)\\}`
    + `if\\(\\2\\.rootReal!==\\1\\.identity\\.realPath\\|\\|\\3\\.exactIdentity\\?\\.dev\\.toString\\(\\)!==\\1\\.identity\\.dev\\|\\|\\3\\.exactIdentity\\.ino\\.toString\\(\\)!==\\1\\.identity\\.ino\\)`
    + `throw new [\\w$]+\\(\`path-mismatch\`,[\\w$]+\\);return \\2\\}`, "g");
  assert.equal([...source.matchAll(check)].length, 1,
    `${from}: ${fn} must return the fs-safe root it checked against the prepared directory identity`);

  // Bind the returned root so the gate reads its canonical rootReal.
  const safeRoot = "openclawNixSkillRoot";
  assert(!text.includes(safeRoot), `${expected} already uses ${safeRoot}`);
  replacement = `await(${safeRoot}=>${safeRoot}.read(${request}.relativePath,{maxBytes:${request}.maxBytes,symlinks:\`reject\`,`
    + `hardlinks:${gate(safeRoot)}}))(await ${opener}(${request}))`;
}
fs.writeFileSync(file, text.replace(call, () => replacement));
fs.writeFileSync(path.join(root, ".skill-companion-store-hardlinks-hotfix.json"),
  JSON.stringify({ id, upstreamVersion: version, patchedFiles: candidates }, null, 2) + "\n");
console.log(`Skill companion: store hardlinks allowed in ${expected}`);
