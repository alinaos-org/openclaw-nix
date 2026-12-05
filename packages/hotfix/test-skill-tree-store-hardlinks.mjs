import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { withStoreSkill } from "./skill-hardlink-fixtures.mjs";

// Every entry under dir, through real directories only. A plugin graft links
// node_modules/openclaw back to the tree, and readdirSync's recursive mode follows
// directory links, round that cycle until the heap runs out.
const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);

const [root] = process.argv.slice(2);
const dist = path.join(root, "dist");
const chunks = entriesUnder(dist)
  .filter((entry) => entry.isFile() && /\.[cm]?js$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name))
  .filter((file) => fs.readFileSync(file, "utf8").includes("async function readSkillBundleTree("));
assert(chunks.length, "no skill tree reader found");

const outside = fs.mkdtempSync(path.join(os.tmpdir(), "skill-hardlink-"));
try {
  fs.writeFileSync(path.join(outside, "SKILL.md"), "hardlink probe\n");
  fs.linkSync(path.join(outside, "SKILL.md"), path.join(outside, "second.md"));
  await withStoreSkill(root, async (directory, relative) => {
    for (const file of chunks) {
      const text = fs.readFileSync(file, "utf8");
      const name = path.relative(dist, file);
      // The standalone recovery and older SQLite worker inline a private reader.
      // Check their patched call below. The live bundle and worker export the reader.
      if (/^(?:bundle-[^/]+|worker\/worker-chunk-[^/]+)\.mjs$/.test(name)) {
        const exports = /export\s*\{([^}]*)\}\s*;?\s*$/.exec(text)?.[1] ?? "";
        const alias = /\breadSkillBundleTree as ([\w$]+)/.exec(exports)?.[1];
        assert(alias, `${name}: readSkillBundleTree export missing`);
        const mod = await import(pathToFileURL(file).href);
        if (name.startsWith("worker/")) {
          const init = /,\s*([\w$]+)\s*=\s*[\w$]+\(\(\(\)\s*=>\s*\{[^}]*SkillTreeDirectoryError\s*=\s*class/.exec(text)?.[1];
          const initExport = exports.split(",").map((pair) => pair.trim().split(" as ")).find(([local]) => local === init);
          assert(initExport, `${name}: worker initializer missing`);
          mod[initExport[1] ?? init]();
        }
        const read = mod[alias];
        const files = await read(directory);
        const companion = files.find((entry) => entry.path === relative);
        assert(companion, `${name}: store companion missing from bundle`);
        assert.deepEqual(Buffer.from(companion.content, companion.encoding), fs.readFileSync(path.join(directory, relative)));
        await assert.rejects(read(outside), /error=hardlink: hardlinked path not allowed/);
      }
      assert.equal([...text.matchAll(/hardlinks:\s*isImmutableNixStoreRoot\([\w$]+\.rootReal\) \? "allow" : "reject"/g)].length, 1,
        `${name}: skill tree reader does not check the store root`);
    }
  });
} finally {
  fs.rmSync(outside, { recursive: true, force: true });
}
const receipt = JSON.parse(fs.readFileSync(path.join(root, ".skill-tree-store-hardlinks-hotfix.json"), "utf8"));
assert.equal(receipt.id, "openclaw-nix-skill-tree-store-hardlinks-v1");
assert.deepEqual(receipt.patchedFiles.toSorted(), chunks.map((file) => path.relative(dist, file)).sort());
console.log(`Skill tree: store hardlinks allowed, others refused (${receipt.patchedFiles.join(", ")})`);
