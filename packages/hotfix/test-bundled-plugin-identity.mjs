// Every bundled plugin has an identity: OpenClaw hashes its files and refuses a link
// among them. Without one the plugin still loads, with a warning, but the system agent
// and Model Setup reject its models. Runs OpenClaw's own function on the final tree.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const root = fs.realpathSync(process.argv[2]);
const infra = path.join(root, "dist/infra");
const providers = fs.readdirSync(infra).filter((name) => /\.m?js$/.test(name)
  && /export\s*\{[^}]*\bcaptureBundledPluginRuntimeIdentity\b[^}]*\}/.test(fs.readFileSync(path.join(infra, name), "utf8")));
assert.equal(providers.length, 1, `expected one plugin identity module, found: ${providers.join(", ") || "none"}`);
const { captureBundledPluginRuntimeIdentity } = await import(pathToFileURL(path.join(infra, providers[0])).href);
const extensions = path.join(root, "dist/extensions");
const ids = fs.readdirSync(extensions).filter((id) => fs.existsSync(path.join(extensions, id, "openclaw.plugin.json")));
assert(ids.length > 50, `only ${ids.length} bundled plugins found`);
const failed = ids.flatMap((id) => {
  const { digest, warning } = captureBundledPluginRuntimeIdentity(id, path.join(extensions, id));
  return digest ? [] : [`${id}: ${warning}`];
});
assert.deepEqual(failed, [], "bundled plugins without an identity");
console.log(`Bundled plugin identity: ${ids.length} plugins`);
