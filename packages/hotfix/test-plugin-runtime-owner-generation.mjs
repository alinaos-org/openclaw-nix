// Exercise the packaged owner-selection and hook-dispatch contract. A run must
// reject a prepared generation that lacks its authenticated owner, then dispatch
// only through the scoped generation once that owner is present.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire, registerHooks } from "node:module";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// The loader hook sees the canonical URL even when lib/openclaw is a symlink.
const root = fs.realpathSync(process.argv[2]);
const receipt = JSON.parse(
  fs.readFileSync(path.join(root, ".plugin-runtime-owner-generation-hotfix.json"), "utf8"),
);
assert.equal(receipt.id, "openclaw-nix-plugin-runtime-owner-generation-v1");

function fileForChange(id) {
  const files = receipt.changes.find((change) => change.id === id)?.files;
  assert.equal(files?.length, 1, `${id}: expected one file in receipt`);
  return path.join(root, files[0]);
}

const changedFiles = new Set(receipt.changes.flatMap((change) => change.files));
const admission = fileForChange("admission-owner");
const admissionSource = fs.readFileSync(admission, "utf8");
// A static export must resolve the same local name the injected call uses.
const { parse } = createRequire(path.resolve(admission))("acorn");
parse(admissionSource + "\nexport { normalizeOptionalString as openclawNixAdmissionNormalizer };", {
  ecmaVersion: "latest", sourceType: "module",
});
assert(admissionSource.includes(receipt.id), `${admission}: admission marker missing`);
assert(
  admissionSource.includes("runtimePluginOwnerIds: [runtimePluginOwnerId]"),
  `${admission}: authenticated owner is not passed to prepared runtime acquisition`,
);
// The owner must be declared once, before its use, in a block that encloses the
// runtime acquisition. From 2026.12.6 the declaration sits before the published
// runtime load rather than right after `try {` (2026.12.12 first awaits
// waitForPendingAgentModel in the same try block).
{
  const declarations = [];
  const uses = [];
  (function walk(node, blocks) {
    if (node.type === "VariableDeclarator" && node.id.name === "runtimePluginOwnerId") {
      declarations.push({ node, block: blocks.at(-1) });
    }
    if (node.type === "Property" && node.key?.name === "runtimePluginOwnerIds"
      && node.value.type === "ArrayExpression" && node.value.elements[0]?.name === "runtimePluginOwnerId") {
      uses.push({ node, blocks });
    }
    const inner = node.type === "BlockStatement" ? [...blocks, node] : blocks;
    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child.type === "string") walk(child, inner);
      }
    }
  })(parse(admissionSource, { ecmaVersion: "latest", sourceType: "module" }), []);
  assert.equal(declarations.length, 1, `${admission}: expected one runtimePluginOwnerId declaration`);
  assert.equal(uses.length, 1, `${admission}: expected one owner selection`);
  const [declaration] = declarations;
  assert(declaration.block, `${admission}: owner declared outside a block`);
  assert(uses[0].blocks.includes(declaration.block), `${admission}: owner selection is outside the declaring block`);
  assert(declaration.node.start < uses[0].node.start, `${admission}: owner selected before it is declared`);
}

// For a release qualification run, pass the patch script as a second argument
// to exercise its build-time guard on a private copy of the admission chunk.
const patchScript = process.argv[3];
if (patchScript) {
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "oc-owner-binding-"));
  try {
    const injected = /^\t\tconst runtimePluginOwnerId = normalizeOptionalString\([^\n]+?\); \/\* openclaw-nix-plugin-runtime-owner-generation-v1 \*\/\n/gm;
    assert.equal([...admissionSource.matchAll(injected)].length, 1, "expected one injected admission call");
    const unbound = admissionSource.replace(injected, "").replaceAll("normalizeOptionalString", "renamedNormalizer")
      + "\nfunction decoy() { function normalizeOptionalString() {} }\n";
    const file = path.join(fixture, "dist", path.basename(admission));
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, unbound);
    fs.symlinkSync(path.resolve(root, "node_modules"), path.join(fixture, "node_modules"));
    const result = spawnSync(process.execPath, [patchScript, fixture, receipt.upstreamVersion], { encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /normalizeOptionalString is not bound at top level/);
    assert.equal(fs.readFileSync(file, "utf8"), unbound);
    assert(!fs.existsSync(path.join(fixture, ".plugin-runtime-owner-generation-hotfix.json")));
    console.log("ok - unbound admission normalizer refused before writing the chunk or receipt");
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
}

const generationFile = [...changedFiles].find(
  (file) => file.startsWith("dist/prepared-model-runtime.plugin-generation-") && file.endsWith(".mjs"),
);
assert(generationFile, "main prepared plugin-generation module missing from receipt");

// Resolve a bundled export by its source name: the minified alias letters move
// between releases, the names in the bundle's export clause do not.
function exportAlias(source, name, where) {
  const clause = source.match(/\bexport\s*\{([^}]*)\};?\s*$/);
  assert(clause, `${where}: export clause missing`);
  const entry = clause[1]
    .split(",")
    .map((part) => part.trim().split(/\s+as\s+/))
    .find(([local]) => local === name);
  assert(entry, `${where}: ${name} is no longer exported`);
  return entry[1] ?? entry[0];
}
async function importNamed(file, names) {
  const source = fs.readFileSync(file, "utf8");
  const module = await import(pathToFileURL(file));
  return Object.fromEntries(
    names.map((name) => {
      const value = module[exportAlias(source, name, path.basename(file))];
      assert.equal(typeof value, "function", `${path.basename(file)}: ${name} is not a function`);
      return [name, value];
    }),
  );
}

const { preparedPluginGenerationSupportsSelections: supportsSelections } = await importNamed(
  path.join(root, generationFile),
  ["preparedPluginGenerationSupportsSelections"],
);

const pluginRecord = (id) => ({
  id,
  name: id,
  status: "loaded",
  source: "hotfix-test",
  hookCount: 1,
});
const supportInput = { config: {}, runtimePluginOwnerIds: ["factory-runtime"] };
const generation = {
  pluginMetadataSnapshot: {},
  pluginRegistry: {
    plugins: [pluginRecord("provider")],
    hooks: [],
    typedHooks: [],
    trustedToolPolicies: [],
  },
};
assert.equal(
  supportsSelections(generation, supportInput),
  false,
  "a prepared generation without the authenticated owner was incorrectly accepted",
);
generation.pluginRegistry.plugins.push(pluginRecord("factory-runtime"));
assert.equal(
  supportsSelections(generation, supportInput),
  true,
  "a prepared generation containing the authenticated owner was rejected",
);

const factsFile = fileForChange("workspace-owner-key");
const { preparedModelRuntimeWorkspaceFactsKey: factsKey } = await importNamed(factsFile, ["preparedModelRuntimeWorkspaceFactsKey"]);
const workspace = { config: {}, env: {} };
assert.notEqual(
  factsKey({ ...workspace, runtimePluginOwnerIds: ["a"] }),
  factsKey({ ...workspace, runtimePluginOwnerIds: ["b"] }),
  "workspace facts key ignores the authenticated owner",
);

const factsSource = fs.readFileSync(factsFile, "utf8");
assert.match(factsSource, /([\w$]+)\.readOnly && !\1\.loadRuntimePlugins && !\1\.runtimePluginOwnerIds && !\1\.runtimePluginSelections/,
  "read-only preparation ignores the owner");
const asyncRegistry = receipt.upstreamVersion.localeCompare("2026.12.15", "en", { numeric: true }) >= 0;
assert.match(factsSource, asyncRegistry
  ? /([\w$]+)\.runtimePluginOwnerIds \|\| \1\.runtimePluginSelections \|\| ![\w$]+ \? await [\w$]+\(\{\s*\.\.\.\1\.loadRuntimePlugins \? \{ basePluginIds: \1\.runtimePluginOwnerIds \?\? \[\]/
  : /([\w$]+)\.runtimePluginOwnerIds \|\| \1\.runtimePluginSelections \|\| ![\w$]+ \? [\w$]+\(\{\s*\.\.\.\1\.loadRuntimePlugins \? \{ basePluginIds: \1\.runtimePluginOwnerIds \?\? \[\]/,
  "workspace registry load ignores the owner");

if (asyncRegistry) {
  // Expose the private workspace function on a separate import of the packaged chunk.
  const url = pathToFileURL(factsFile).href + "?owner-test";
  const hook = registerHooks({
    load(specifier, context, next) {
      if (specifier !== url) return next(specifier, context);
      return { format: "module", shortCircuit: true, source: factsSource + "\nexport { prepareWorkspacePluginRegistries };" };
    },
  });
  const { prepareWorkspacePluginRegistries } = await import(url).finally(() => hook.deregister());
  const base = { plugins: [pluginRecord("provider")] };
  for (const loadRuntimePlugins of [false, true]) {
    const retained = [];
    const loaded = generation.pluginRegistry;
    const result = await prepareWorkspacePluginRegistries(
      { ...workspace, ...supportInput, readOnly: true, loadRuntimePlugins },
      generation.pluginMetadataSnapshot, (registry) => retained.push(registry),
      undefined, false, { pluginRegistry: base }, undefined, undefined,
      async ({ basePluginIds }) => {
        assert.deepEqual(basePluginIds, loadRuntimePlugins ? ["factory-runtime"] : ["provider", "factory-runtime"]);
        return loaded;
      },
    );
    assert.equal(result.runtimePluginRegistry, loaded);
    assert.equal(retained.at(-1), loaded, "registry must be resolved before retention");
  }
}

const ownerSource = fs.readFileSync(fileForChange("owner-identity"), "utf8");
assert.match(ownerSource, /runtimePluginOwnerIds:\s*([\w$]+)\.runtimePluginOwnerIds,\s*runtimePluginSelections:\s*\1\.runtimePluginSelections,\s*config:\s*\1\.readOnly/,
  "owner key ignores the owner");
assert.match(ownerSource, /([\w$]+)\.input\.allowGatewaySubagentBinding === ([\w$]+)\.allowGatewaySubagentBinding\) && \(\2\.runtimePluginOwnerIds === void 0 \|\| JSON\.stringify\(\1\.input\.runtimePluginOwnerIds\) === JSON\.stringify\(\2\.runtimePluginOwnerIds\)\)/,
  "published-owner filter ignores the owner");
const fallbacks = ownerSource.matchAll(/([\w$]+)\.workspaceDir === void 0 \|\| \1\.agentId === void 0 \|\| \1\.runtimePluginOwnerIds === void 0 && \1\.runtimePluginSelections === void 0/g);
const splitProjection = receipt.upstreamVersion.localeCompare("2026.11.5", "en", { numeric: true }) >= 0;
assert.equal([...fallbacks].length, splitProjection ? 3 : 2, "configured-workspace fallback ignores the owner");
assert.match(ownerSource, /([\w$]+)\.allowGatewaySubagentBinding === ([\w$]+)\.allowGatewaySubagentBinding && JSON\.stringify\(\1\.runtimePluginOwnerIds\) === JSON\.stringify\(\2\.runtimePluginOwnerIds\) && JSON\.stringify\(\1\.runtimePluginSelections\) === JSON\.stringify\(\2\.runtimePluginSelections\)/,
  "lifecycle input ignores the owner");
assert.match(ownerSource, /runtimePluginOwnerIds:\s*void 0,\s*runtimePluginSelections:\s*void 0\s*\}\) === ownerKey\(\{/,
  "catalog owner identity keeps the owner");
assert.match(ownerSource, /runtimePluginOwnerIds:\s*void 0,\s*runtimePluginSelections:\s*void 0\s*\}\) \? [\w$]+ : [\w$]+;/,
  "catalog input identity keeps the owner");

// Find a dist module by a name in its export clause, not by its contents: 2026.11.4
// moved resolveHookRegistry into hook-runner-global-state, beside the hook runner.
function moduleExporting(prefix, name) {
  const matches = fs
    .readdirSync(path.join(root, "dist"))
    .filter((file) => file.startsWith(prefix) && file.endsWith(".mjs"))
    .map((file) => path.join(root, "dist", file))
    .filter((file) =>
      new RegExp(`\\bexport\\s*\\{[^}]*\\b${name} as `, "m").test(fs.readFileSync(file, "utf8")),
    );
  assert.equal(matches.length, 1, `${prefix}*.mjs exporting ${name}: found ${matches.length}`);
  return matches[0];
}

const hooks = await importNamed(moduleExporting("hook-runner-global-", "initializeGlobalHookRunner"), [
  "initializeGlobalHookRunner",
  "getGlobalHookRunner",
  "resetGlobalHookRunner",
]);
const generationScope = await importNamed(
  moduleExporting("generation-state-", "withPluginRuntimeGenerationRegistryScope"),
  ["withPluginRuntimeGenerationRegistryScope"],
);
const calls = [];
const registration = (pluginId, label) => ({
  pluginId,
  hookName: "llm_output",
  handler: () => calls.push(label),
  priority: 0,
  source: "hotfix-test",
});
const registry = (typedHooks) => ({
  hooks: [],
  typedHooks,
  plugins: [...new Set(typedHooks.map((hook) => hook.pluginId))].map(pluginRecord),
  trustedToolPolicies: [],
});
const rootRegistry = registry([
  registration("root-only", "root-only"),
  registration("provider", "root-provider"),
]);
const runRegistry = registry([
  registration("factory-runtime", "generation-owner"),
  registration("provider", "generation-provider"),
]);

hooks.initializeGlobalHookRunner(rootRegistry);
try {
  await generationScope.withPluginRuntimeGenerationRegistryScope(runRegistry, () =>
    hooks.getGlobalHookRunner().runLlmOutput(
      {
        runId: "run-1",
        sessionId: "session-1",
        provider: "test-provider",
        model: "test-model",
        assistantTexts: [],
        usage: { input: 1, output: 1, total: 2 },
      },
      {
        agentId: "worker",
        sessionId: "session-1",
        sessionKey: "agent:worker:test",
        runId: "run-1",
      },
    ),
  );
  assert.deepEqual(calls, ["generation-owner", "generation-provider"]);
} finally {
  hooks.resetGlobalHookRunner();
}

console.log(
  "plugin-runtime-owner-generation: authenticated owner required and generation isolation retained",
);
