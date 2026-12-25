// Turn a runtime plugin copied into the npm gateway into the shape OpenClaw bundles.
// usage: bundle-plugin.mjs <openclaw root> <plugin id>
//
// 1. The npm plugin packages keep their code in dist/ and link their entries (index.js,
//    setup-entry.js, runtime-api.js) to it. OpenClaw refuses a link in a bundled plugin:
//    its identity cannot be computed, so the system agent rejects the plugin's models,
//    and a cloud-worker package cannot be built. Re-export instead, as OpenClaw's own
//    bundled acpx does.
// 2. A cloud worker shares one copy of each dependency between OpenClaw and the plugin
//    and refuses two pins. Take OpenClaw's within the same major version, and drop the
//    plugin's own copy so the gateway runs what a worker runs.
import fs from "node:fs";
import path from "node:path";

const [root, id] = process.argv.slice(2);
const dir = path.join(root, "dist/extensions", id);
const fail = (message) => {
  console.error(`bundle-plugin: ${id}: ${message}`);
  process.exit(1);
};

for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
  if (!entry.isSymbolicLink()) continue;
  const file = path.join(dir, entry.name);
  const target = fs.readlinkSync(file);
  if (target !== `dist/${entry.name}` || !fs.statSync(file).isFile() || !entry.name.endsWith(".js")) {
    fail(`unexpected link ${entry.name} -> ${target}`);
  }
  const code = fs.readFileSync(file, "utf8");
  const hasDefault = /\bexport\s+default\b|\bexport\s*\{[^}]*\b(?:as\s+)?default\b[^}]*\}/.test(code);
  const specifier = JSON.stringify(`./${target}`);
  fs.rmSync(file);
  fs.writeFileSync(file, `export * from ${specifier};\n`
    + (hasDefault ? `import * as entry from ${specifier};\nexport default entry.default;\n` : ""));
}

const manifestFile = path.join(dir, "package.json");
const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
const shared = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).dependencies;
const exact = /^(\d+)\.\d+\.\d+$/;
let changed = false;
for (const [name, version] of Object.entries(manifest.dependencies ?? {})) {
  const wanted = shared[name];
  if (wanted === undefined || wanted === version) continue;
  const [, ours] = exact.exec(version) ?? [];
  const [, theirs] = exact.exec(wanted) ?? [];
  if (ours === undefined || ours !== theirs) fail(`${name} ${version} does not match OpenClaw's ${wanted}`);
  manifest.dependencies[name] = wanted;
  fs.rmSync(path.join(dir, "node_modules", name), { recursive: true, force: true });
  changed = true;
  console.log(`bundle-plugin: ${id}: ${name} ${version} -> OpenClaw's ${wanted}`);
}
if (changed) fs.writeFileSync(manifestFile, `${JSON.stringify(manifest, null, 2)}\n`);
