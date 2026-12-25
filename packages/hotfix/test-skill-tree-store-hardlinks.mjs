// Behavioural check, on the installed tree, of upstream's worker skill-delivery hardlink
// fix (#213446, 25a74331a0, first in 2026.12.9; openclaw-nix patched readSkillBundleTree
// for 2026.9.8 through 2026.12.3). Nix store optimisation hardlinks every identical store
// file, so a skill tree read with hardlinks rejected fails every cloud-worker turn.
// Upstream's readSkillResourceFiles now passes readSkillBundleTree an allowHardlinks hook:
// bundled skills, bundled-plugin skill trees, and /nix/store roots in Nix mode accept
// hard links; every other root still refuses them.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { withStoreSkill } from "./skill-hardlink-fixtures.mjs";
import { packedWorker } from "./worker-fixture.mjs";

// Every entry under dir, through real directories only. A plugin graft links
// node_modules/openclaw back to the tree, and readdirSync's recursive mode follows
// directory links, round that cycle until the heap runs out.
const entriesUnder = (dir) => fs.readdirSync(dir, { withFileTypes: true })
  .flatMap((entry) => entry.isDirectory() ? [entry, ...entriesUnder(path.join(dir, entry.name))] : [entry]);

const [root] = process.argv.slice(2);
const dist = path.join(root, "dist");
const sources = new Map(entriesUnder(dist)
  .filter((entry) => entry.isFile() && /\.[cm]?js$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name))
  .map((file) => [path.relative(dist, file), fs.readFileSync(file, "utf8")]));
using packed = await packedWorker(root);
if (packed) {
  for (const file of fs.readdirSync(packed.path).filter((name) => name.endsWith(".mjs"))) {
    sources.set(`worker/${file}`, fs.readFileSync(path.join(packed.path, file), "utf8"));
  }
}
const withText = (needle) => [...sources].filter(([, text]) => text.includes(needle));
const count = (text, pattern) => [...text.matchAll(pattern)].length;
const exportsOf = (text) => /export\s*\{([^}]*)\}\s*;?\s*$/.exec(text)?.[1] ?? "";

// Every copy of the tree reader takes its hardlink mode from the hook, once.
const readers = withText("async function readSkillBundleTree(");
assert(readers.some(([name]) => name.startsWith("worker/")), "no worker skill tree reader");
assert(readers.some(([name]) => /^bundle-[^/]+\.mjs$/.test(name)), "no top-level skill tree reader");
for (const [name, text] of readers) {
  assert.equal(count(text, /[\w$]+\?\.allowHardlinks\?\.\([\w$]+\.rootReal\)\s*\?\s*["`]allow["`]\s*:\s*["`]reject["`]/g), 1,
    `${name}: readSkillBundleTree no longer decides hard links from the opened root`);
}
// Every copy of worker skill delivery passes the shipped-skill policy as that hook.
const delivery = withText("async function readSkillResourceFiles(");
assert(delivery.some(([name]) => name.startsWith("worker/")), "no worker skill delivery");
assert(delivery.some(([name]) => !name.includes("/")), "no top-level readSkillResourceFiles");
for (const [name, text] of delivery) {
  assert.equal(count(text, /allowHardlinks:\s*\(?([\w$]+)\)?\s*=>\s*allowsShippedSkillHardlinks\([\w$]+,\s*\1\)/g), 1,
    `${name}: readSkillResourceFiles no longer passes allowsShippedSkillHardlinks`);
  assert.equal(count(text, /function allowsShippedSkillHardlinks\(([\w$]+),\s*([\w$]+)\)\s*\{\s*if\s*\([\w$]+\(\1\)\s*===\s*["`]bundled["`]\)\s*return\s*(?:!0|true)[\s\S]{0,300}?(?:return\s*|:\s*)!\s*[\w$]+\(\{\s*origin:\s*["`]workspace["`],\s*rootDir:\s*\2\s*\}\)/g), 1,
    `${name}: allowsShippedSkillHardlinks changed shape`);
}

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "skill-hardlink-"));
const savedEnv = { ...process.env };
try {
  // Keep the gateway modules away from any real state while they load.
  Object.assign(process.env, { HOME: path.join(scratch, "home"), OPENCLAW_STATE_DIR: path.join(scratch, "state") });
  const writable = path.join(scratch, "writable");
  fs.mkdirSync(path.join(writable, "references"), { recursive: true });
  fs.writeFileSync(path.join(writable, "SKILL.md"), "hardlink probe\n");
  fs.linkSync(path.join(writable, "SKILL.md"), path.join(writable, "references", "second.md"));

  const [mainName, mainText] = delivery.find(([name]) => !name.includes("/"));
  const deliveryAlias = /\breadSkillResourceFiles as ([\w$]+)/.exec(exportsOf(mainText))?.[1];
  assert(deliveryAlias, `${mainName}: readSkillResourceFiles export missing`);
  const readSkill = (await import(pathToFileURL(path.join(dist, mainName)).href))[deliveryAlias];
  const deliver = (baseDir, source, nixMode) => {
    if (nixMode === undefined) delete process.env.OPENCLAW_NIX_MODE;
    else process.env.OPENCLAW_NIX_MODE = nixMode;
    return readSkill({ name: "probe", baseDir, filePath: path.join(baseDir, "SKILL.md"), source }, { allowMissingRoot: false });
  };
  const refused = /error=hardlink: hardlinked path not allowed/;

  await withStoreSkill(root, async (directory, relative) => {
    assert(fs.realpathSync(directory).startsWith("/nix/store/"), "store fixture is not under /nix/store");
    const expected = fs.readFileSync(path.join(directory, relative));
    const companion = (files) => {
      const file = files.find((entry) => entry.path === relative);
      assert(file, `store companion ${relative} missing from the delivery`);
      assert.deepEqual(Buffer.from(file.content, file.encoding), expected);
    };
    // A store root in Nix mode: delivered, whatever the skill's source.
    companion(await deliver(directory, "openclaw-extra", "1"));
    companion(await deliver(directory, "openclaw-workspace", "1"));
    // A bundled skill: delivered in and out of Nix mode.
    companion(await deliver(directory, "openclaw-bundled", "0"));
    companion(await deliver(directory, "openclaw-bundled", undefined));
    // A non-bundled store root outside Nix mode stays strict upstream.
    await assert.rejects(deliver(directory, "openclaw-extra", "0"), refused);

    // The worker copies of the tree reader honour the hook the same way.
    for (const [name, text] of readers.filter(([name]) => name.startsWith("worker/"))) {
      const exports = exportsOf(text);
      const alias = /\breadSkillBundleTree as ([\w$]+)/.exec(exports)?.[1];
      if (!alias) continue;
      const file = packed ? path.join(packed.path, path.basename(name)) : path.join(dist, name);
      const mod = await import(pathToFileURL(file).href);
      const init = /,\s*([\w$]+)\s*=\s*[\w$]+\(\(\(\)\s*=>\s*\{[^}]*SkillTreeDirectoryError\s*=\s*class/.exec(text)?.[1];
      if (init) {
        const initExport = exports.split(",").map((pair) => pair.trim().split(" as ")).find(([local]) => local === init);
        assert(initExport, `${name}: worker initializer missing`);
        mod[initExport[1] ?? init]();
      }
      const read = mod[alias];
      const files = await read(directory, undefined, { allowHardlinks: (rootReal) => rootReal.startsWith("/nix/store/") });
      companion(files);
      await assert.rejects(read(directory), refused);
      await assert.rejects(read(writable, undefined, { allowHardlinks: (rootReal) => rootReal.startsWith("/nix/store/") }), refused);
    }
  });

  // A writable root with a hard link is refused in Nix mode unless it is a bundled skill.
  await assert.rejects(deliver(writable, "openclaw-workspace", "1"), refused);
  await assert.rejects(deliver(writable, "openclaw-extra", "1"), refused);
} finally {
  for (const key of Object.keys(process.env)) if (!(key in savedEnv)) delete process.env[key];
  Object.assign(process.env, savedEnv);
  fs.rmSync(scratch, { recursive: true, force: true });
}
console.log(`Skill delivery: store hard links delivered by upstream's hook, writable ones refused (${delivery.map(([name]) => name).join(", ")})`);
