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
    const gateway = fs.readdirSync("/nix/store").find((name) =>
      name.includes(`-openclaw-gateway-${version}-nix.`) && /-nix\.\d+$/.test(name));
    assert(gateway, `scratch replay needs the ${version} gateway in /nix/store for a hardlinked skill`);
    pkg = path.join("/nix/store", gateway, "lib/openclaw");
  }
  const directory = path.join(pkg, "skills/1password");
  const relative = "references/cli-examples.md";
  assert(fs.lstatSync(path.join(directory, relative)).nlink > 1, "store fixture must be hardlinked");
  await run(directory, relative, pkg, "dist-runtime/extensions/knowledge/ontologies/knowledge-default.yaml");
}
