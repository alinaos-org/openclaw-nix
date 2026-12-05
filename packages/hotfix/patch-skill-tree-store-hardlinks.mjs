// 9.8 cloud-worker turns ship the agent's skills to the worker. readSkillBundleTree
// refuses any file with more than one hard link, which keeps a writable skill folder
// from smuggling a hardlink to a private file into the bundle. Nix store optimisation
// hardlinks every identical store file, so the bundled skills (lib/openclaw/skills)
// all have nlink > 1 and every worker turn failed with "hardlinked path not allowed".
// Allow hard links only when the skill root's real path is in /nix/store: store files
// are immutable and world-readable, and their links come only from deduplication.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// Every entry under dir, through real directories only. A plugin graft links
// node_modules/openclaw back to the tree, and readdirSync's recursive mode follows
// directory links, round that cycle until the heap runs out.
const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);

const [root, version] = process.argv.slice(2);
// Qualified from this release on; anchors below fail if upstream moves the code.
const atLeast = (version, minimum) => { const a = String(version).split(".").map(Number), b = minimum.split(".").map(Number); for (let i = 0; i < b.length; i++) if ((a[i] || 0) !== b[i]) return (a[i] || 0) > b[i]; return true; };
assert(root && atLeast(version, "2026.9.8"), "skill-tree store hardlink hotfix is qualified from 2026.9.8");
const dist = path.join(root, "dist");

const MARKER = "/* openclaw-nix-skill-tree-store-hardlinks-v1 */";
const header = /async function readSkillBundleTree\(([\w$]+),\s*[\w$]+,\s*([\w$]+)\)\s*\{/g;
const readCall = /(?:const|let) ([\w$]+)\s*=\s*await ([\w$]+)\.read\(([\w$]+)\.relativePath,\s*\{\s*hardlinks:\s*(?:"reject"|\x60reject\x60),\s*symlinks(?::\s*([\w$]+))?,\s*maxBytes:\s*([\w$]+)\s*\}\)/g;
const helper = [
  `function isImmutableNixStoreRoot(rootReal) { ${MARKER}`,
  "\treturn typeof rootReal === \"string\" && rootReal.startsWith(\"/nix/store/\");",
  "}",
].join("\n");
const escape = (name) => name.replace(/\$/g, "\\$");
const once = (text, pattern, name) => {
  const hits = [...text.matchAll(pattern)];
  assert.equal(hits.length, 1, `${name}: expected one ${pattern}`);
  return hits[0];
};

const edits = new Map();
for (const source of entriesUnder(dist)) {
  if (!source.isFile() || !/\.[cm]?js$/.test(source.name)) continue;
  const file = path.join(source.parentPath, source.name);
  const name = path.relative(dist, file);
  const text = fs.readFileSync(file, "utf8");
  assert(!text.includes(MARKER), `${name} is already patched`);
  if (!text.includes("async function readSkillBundleTree(") && !text.includes("Skill tree file could not be read:")) continue;
  const match = once(text, header, name);
  const [signature, directory, options] = match;
  const nested = name.includes("/");
  // Keep the legacy top-level anchors. Inlined workers reuse short names for
  // unrelated functions, so scope their binding checks to the tree reader.
  let body = text;
  if (nested) {
    const end = text.indexOf("Skill tree link target is not an included regular file:", match.index);
    assert(end > match.index, `${name}: expected guarded file read in readSkillBundleTree`);
    body = text.slice(match.index, end);
  }
  const [call, read, safeRoot, entry, symlinks = "symlinks", limit] = once(body, readCall, name);
  const walked = once(body, new RegExp(`for\\s*\\((?:const|let) ${escape(entry)} of ([\\w$]+)\\.entries\\)\\s*\\{`, "g"), name)[1];
  const walk = nested ? "[\\w$]+" : "walkDirectory";
  const open = nested ? "[\\w$]+" : "root";
  const pathModule = nested ? "[\\w$]+" : "path";
  if (!nested) assert.equal(limit, "SKILL_LIBRARY_MAX_FILE_BYTES", `${name}: skill file byte limit changed`);
  for (const shape of [
    `(?:const |let |,\\s*)${escape(walked)}\\s*=\\s*await ${walk}\\(${escape(directory)},`,
    `(?:const|let) ${escape(symlinks)}\\s*=\\s*${escape(options)}\\?\\.symlinks\\s*\\?\\?\\s*(?:"reject"|\\x60reject\\x60)[,;]`,
    `(?:const|let) ${escape(safeRoot)}\\s*=\\s*await ${open}\\(${escape(directory)}\\)\\.catch\\(`,
    `${pathModule}\\.relative\\(${escape(safeRoot)}\\.rootReal,\\s*${escape(read)}\\.realPath\\)`,
  ]) once(body, new RegExp(shape, "g"), name);
  assert(!text.includes("function isImmutableNixStoreRoot("), `${name}: helper name already taken`);
  const replacement = call.replace(/hardlinks:\s*["\x60]reject["\x60],/,
    () => `hardlinks: isImmutableNixStoreRoot(${safeRoot}.rootReal) ? "allow" : "reject", ${MARKER}`);
  const patched = body.replace(signature, () => `${helper}\n${signature}`).replace(call, () => replacement);
  edits.set(name, nested ? text.slice(0, match.index) + patched + text.slice(match.index + body.length) : patched);
}
const patchedFiles = [...edits.keys()].sort();
const topLevel = patchedFiles.filter((name) => !name.includes("/"));
assert(topLevel.some((name) => /^bundle-.*\.mjs$/.test(name)), "skill bundle chunk not patched");
// 9.8-9.9 also bundle a top-level copy into the update-recovery runtime.
const recoveryCopy = !atLeast(version, "2026.10.1");
if (recoveryCopy) assert(topLevel.includes("package-update-activation-recovery.mjs"), "update-recovery copy not patched");
assert.equal(topLevel.length, recoveryCopy ? 2 : 1, `unexpected top-level skill tree readers: ${topLevel.join(", ")}`);
if (atLeast(version, "2026.12.1")) {
  assert.equal(patchedFiles.filter((name) => /^worker\/worker-chunk-[^/]+\.mjs$/.test(name)).length, 1,
    "expected one bundled worker copy of readSkillBundleTree");
}
for (const [name, patched] of edits) fs.writeFileSync(path.join(dist, name), patched);

fs.writeFileSync(path.join(root, ".skill-tree-store-hardlinks-hotfix.json"), JSON.stringify({
  id: "openclaw-nix-skill-tree-store-hardlinks-v1", upstreamVersion: version, patchedFiles,
}, null, 2) + "\n");
console.log(`Skill tree: store hardlinks allowed in ${patchedFiles.join(", ")}`);
