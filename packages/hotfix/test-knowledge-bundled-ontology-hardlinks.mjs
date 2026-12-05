// Behavioural check, on the installed tree, of upstream's bundled-ontology hardlink fix
// (2026.12.3; openclaw-nix patched it for 2026.12.1 and 2026.12.2). Knowledge's own SampleVault scans an empty vault with the plugin-files location
// pointed at a scratch package whose knowledge-default.yaml is (a) hardlinked: the
// bundled ontology must load; (b) a symlink: still refused; and a hardlinked vault
// ontology.yaml is still refused (vault reads keep rejecting hard links). The build's
// copy of the tree has nlink 1, so the test makes the hard link itself.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Every entry under dir, through real directories only. A plugin graft links
// node_modules/openclaw back to the tree, and readdirSync's recursive mode follows
// directory links, round that cycle until the heap runs out.
const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);

const [root] = process.argv.slice(2);
const dist = path.join(root, "dist");
// Discover the reader independently so the same test runs on a pristine package.
const chunks = entriesUnder(dist)
  .filter((entry) => entry.isFile() && /\.[cm]?js$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name))
  .filter((file) => fs.readFileSync(file, "utf8").includes("async function bundledOntology("));
assert.equal(chunks.length, 1, "expected one bundledOntology implementation");
const [chunkPath] = chunks;
const chunk = path.relative(dist, chunkPath);
const text = fs.readFileSync(chunkPath, "utf8");
const exportsOf = (source) => /export\{([^}]*)\}\s*;?\s*$/.exec(source.trimEnd())?.[1] ?? "";
const alias = (source, local) => new RegExp(`(?:^|,)${local} as (\\w+)(?:,|$)`).exec(exportsOf(source))?.[1];
const sampleVaultAlias = alias(text, "SampleVault");
assert(sampleVaultAlias, `${chunk} no longer exports SampleVault`);
const pluginFilesChunk = /import\{[^}]*\bas ontologyRoot\b[^}]*\}from"\.\/(plugin-files-[^"]+\.mjs)"/.exec(text)?.[1];
assert(pluginFilesChunk, `${chunk} no longer imports ontologyRoot from a plugin-files chunk`);
const pluginFilesText = fs.readFileSync(path.join(path.dirname(chunkPath), pluginFilesChunk), "utf8");
const useAlias = alias(pluginFilesText, "usePluginFilesLocation");
const getAlias = alias(pluginFilesText, "pluginFilesLocation");
assert(useAlias && getAlias, `${pluginFilesChunk} no longer exports the plugin-files location`);

const SampleVault = (await import(pathToFileURL(chunkPath).href))[sampleVaultAlias];
const pluginFiles = await import(pathToFileURL(path.join(path.dirname(chunkPath), pluginFilesChunk)).href);
const shipped = path.join(dist, "extensions", "knowledge", "ontologies", "knowledge-default.yaml");
assert(fs.lstatSync(shipped).isFile(), "dist/extensions/knowledge/ontologies/knowledge-default.yaml is not a regular file");

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "knowledge-ontology-"));
const original = pluginFiles[getAlias]();
async function scan(pkg, vault) {
  pluginFiles[useAlias]({ root: pkg, extension: ".js" });
  return new SampleVault(vault, { visibility: "private" }).scan();
}
function pkgWith(name, place) {
  const dir = path.join(scratch, name, "ontologies");
  fs.mkdirSync(dir, { recursive: true });
  place(path.join(dir, "knowledge-default.yaml"));
  return path.dirname(dir);
}
const describe = (data) => JSON.stringify({ ontology: data.ontology?.chain ?? null, issues: data.issues.map((i) => `${i.path}:${i.code}:${i.message}`) });
try {
  const emptyVault = path.join(scratch, "vault-empty");
  fs.mkdirSync(emptyVault);

  // (a) hardlinked bundled ontology loads, with no issues.
  const hard = pkgWith("hard", (file) => {
    fs.copyFileSync(shipped, file);
    fs.linkSync(file, path.join(path.dirname(file), ".second-link"));
  });
  assert(fs.statSync(path.join(hard, "ontologies", "knowledge-default.yaml")).nlink > 1);
  const loaded = await scan(hard, emptyVault);
  assert(loaded.ontology, `hardlinked bundled ontology refused: ${describe(loaded)}`);
  assert.equal(loaded.ontology.name, "knowledge-default");
  assert.match(loaded.ontology.fingerprint, /^[a-f0-9]{64}$/);
  assert.deepEqual(loaded.issues, [], describe(loaded));

  // (b) a symlinked bundled ontology is still refused.
  const sym = pkgWith("sym", (file) => {
    fs.copyFileSync(shipped, path.join(path.dirname(file), "regular.yaml"));
    fs.symlinkSync("regular.yaml", file);
  });
  const refused = await scan(sym, emptyVault);
  assert.equal(refused.ontology, null, `symlinked bundled ontology accepted: ${describe(refused)}`);
  assert(refused.issues.some((i) => i.path === "bundled:knowledge-default.yaml" && i.code === "invalid-ontology"), describe(refused));

  // (c) a hardlinked vault ontology.yaml is still refused (vault reads unchanged).
  const hardVault = path.join(scratch, "vault-hard");
  fs.mkdirSync(hardVault);
  const local = fs.readFileSync(shipped, "utf8").replace(/^name:\s*knowledge-default\s*$/m, "name: knowledge-default-local");
  assert.notEqual(local, fs.readFileSync(shipped, "utf8"), "could not rename the vault ontology fixture");
  fs.writeFileSync(path.join(hardVault, "ontology.yaml"), local);
  const plain = await scan(hard, hardVault);
  assert.equal(plain.ontology?.name, "knowledge-default-local", describe(plain));
  fs.linkSync(path.join(hardVault, "ontology.yaml"), path.join(scratch, "vault-hard-second-link"));
  const vaultRefused = await scan(hard, hardVault);
  assert(vaultRefused.issues.some((i) => i.path === "ontology.yaml" && i.code === "invalid-ontology"), `hardlinked vault ontology.yaml accepted: ${describe(vaultRefused)}`);
  assert.equal(vaultRefused.ontology, null, describe(vaultRefused));
} finally {
  pluginFiles[useAlias](original);
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(`Knowledge: hardlinked bundled ontology loads, symlinks and hardlinked vault files refused (${chunk})`);
