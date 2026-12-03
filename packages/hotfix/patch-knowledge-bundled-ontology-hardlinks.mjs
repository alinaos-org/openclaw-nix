// Knowledge reads its bundled default ontology (dist/extensions/knowledge/ontologies/
// knowledge-default.yaml) through fs-safe with hardlinks: "reject". Nix store
// optimisation links every store file to /nix/store/.links, so the file has nlink > 1
// and the read always fails: knowledge_status reports no ontology fingerprint, every
// typed write is refused and every page drops out of retrieval. Allow hard links for
// that one read, as upstream does on main (openclaw/openclaw#211357, 0a26106); the
// root stays the plugin's own ontologies directory, symlinks stay refused and every
// vault read keeps rejecting hard links.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const [root, version] = process.argv.slice(2);
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
assert(root && atLeast(version, "2026.12.1"), "Knowledge bundled-ontology hardlink hotfix is qualified from 2026.12.1");
const dist = path.join(root, "dist");

const knowledge = path.join(dist, "extensions", "knowledge");
assert(fs.statSync(path.join(knowledge, "index.js")).isFile(), "Knowledge dist entry missing");
assert(fs.lstatSync(path.join(knowledge, "ontologies", "knowledge-default.yaml")).isFile(),
  "bundled Knowledge ontology must be a regular file");

const MARKER = "/* openclaw-nix-knowledge-bundled-ontology-hardlinks-v1 */";
// The call upstream's fix rewrites (it adds a third argument); 0 hits means upstream
// fixed it or moved it, and this patch must be dropped or re-ported.
const callBefore = "readText(ontologyRoot(),`knowledge-default.yaml`)";
const callAfter = `readBundledOntologyText(ontologyRoot(),\`knowledge-default.yaml\`)${MARKER}`;
const bundledRead = /async function bundledOntology\(([\w$]+)\)\{const ([\w$]+)=`bundled:knowledge-default\.yaml`;try\{return parseOntology\(\2,await readText\(ontologyRoot\(\),`knowledge-default\.yaml`\),\1\)\}/g;
// files.ts' safeRoot: symlinks and hardlinks rejected, default byte cap. Local names
// are mangled per build, so match the shape.
const safeRootShape = /const safeRoot=\((\w+),(\w+)=AUXILIARY_MAX_BYTES\)=>root\(\1,\{maxBytes:\2,symlinks:`reject`,hardlinks:`reject`\}\);/g;
const readTextShape = /async function readText\((\w+),(\w+),(\w+)=AUXILIARY_MAX_BYTES\)\{const (\w+)=await\(await safeRoot\(\1,\3\)\)\.read\(\2\);return new TextDecoder\(`utf-8`,\{fatal:true\}\)\.decode\(\4\.buffer\)\}/g;
const helper = [
  `async function readBundledOntologyText(rootPath,relative){${MARKER}`,
  "const read=await(await safeRoot(rootPath)).read(relative,{hardlinks:`allow`});",
  "return new TextDecoder(`utf-8`,{fatal:true}).decode(read.buffer)}",
].join("");
const count = (text, needle) => text.split(needle).length - 1;
const countRe = (text, re) => (text.match(re) ?? []).length;

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(file);
    else if (entry.isFile() && /\.(m?js|cjs)$/.test(entry.name)) yield file;
  }
}

const hits = [];
for (const file of walk(dist)) {
  const text = fs.readFileSync(file, "utf8");
  if (text.includes("async function bundledOntology(") || text.includes(callBefore) || text.includes(MARKER)) hits.push(file);
}
assert.equal(hits.length, 1, `bundled ontology read expected in exactly one dist file, found ${hits.length}: ${hits.join(", ")} (upstream fixed or moved it?)`);
const file = hits[0];
const name = path.relative(dist, file);
const text = fs.readFileSync(file, "utf8");
assert.equal(count(text, MARKER), 0, `${name} is already patched`);
assert.equal(count(text, callBefore), 1, `bundled ontology read repeated in ${name}`);
assert.equal(countRe(text, bundledRead), 1, `${name}: bundledOntology call site changed`);
assert.equal(count(text, "//!extensions/knowledge/src/files.ts"), 1, `${name}: Knowledge files.ts section missing`);
assert.equal(countRe(text, safeRootShape), 1, `${name}: Knowledge safeRoot shape changed`);
assert.equal(countRe(text, readTextShape), 1, `${name}: Knowledge readText shape changed`);
assert(!/\breadBundledOntologyText\b/.test(text), `${name}: helper name already taken`);

fs.writeFileSync(file, text.replace(bundledRead, (match) => helper + match.replace(callBefore, callAfter)));
fs.writeFileSync(path.join(root, ".knowledge-bundled-ontology-hardlinks-hotfix.json"), JSON.stringify({
  id: "openclaw-nix-knowledge-bundled-ontology-hardlinks-v1", upstreamVersion: version, patchedFiles: [name],
}, null, 2) + "\n");
console.log(`Knowledge: bundled ontology read allows hard links in ${name}`);
