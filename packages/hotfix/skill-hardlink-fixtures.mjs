import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

// During a Nix build the output is writable and can hold a real two-link fixture.
// A scratch replay uses the same version's immutable gateway as fixture data only.
export async function withStoreSkill(root, run) {
  const inStore = fs.realpathSync(root).startsWith("/nix/store/");
  let fixture;
  if (inStore) {
    try {
      fixture = fs.mkdtempSync(path.join(root, "skill-hardlink-"));
    } catch (error) {
      // A finalised output can supply an existing store skill just like a scratch replay.
      if (!["EROFS", "EACCES", "EPERM"].includes(error.code)) throw error;
    }
  }
  if (fixture) {
    const directory = path.join(fixture, "skill");
    try {
      fs.mkdirSync(path.join(directory, "references"), { recursive: true });
      const relative = "references/learning.md";
      const file = path.join(directory, relative);
      fs.writeFileSync(file, "companion bytes\n");
      fs.linkSync(file, path.join(directory, "SKILL.md"));
      fs.symlinkSync("skill/" + relative, path.join(fixture, "linked.md"));
      await run(directory, relative, fixture, "linked.md");
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
    return;
  }
  let pkg = root;
  if (!inStore) {
    const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    pkg = process.env.OPENCLAW_STORE_SKILL_ROOT;
    assert(pkg && fs.realpathSync(pkg).startsWith("/nix/store/"), "scratch replay needs OPENCLAW_STORE_SKILL_ROOT");
    assert.equal(JSON.parse(fs.readFileSync(path.join(pkg, "package.json"), "utf8")).version, version);
  }
  const directory = path.join(pkg, "skills/1password");
  const relative = "references/cli-examples.md";
  assert(fs.lstatSync(path.join(directory, relative)).nlink > 1, "store fixture must be hardlinked");
  // Any link inside the tree. The npm gateway has no dist-runtime, but npm's own command links.
  const link = fs.existsSync(path.join(pkg, "dist-runtime"))
    ? "dist-runtime/extensions/knowledge/ontologies/knowledge-default.yaml"
    : `node_modules/.bin/${fs.readdirSync(path.join(pkg, "node_modules/.bin"))[0]}`;
  await run(directory, relative, pkg, link);
}
