// Drive every patched copy of OpenClaw's MCP OAuth provider through the packaged
// auth() it calls (@modelcontextprotocol/sdk, or @modelcontextprotocol/client 2.x from
// 2026.11.5), over OpenClaw's own store mutations and row
// parser in memory and a fake resource and authorization server; no state, no
// network. A saved client and token set without an issuer is not presented to the
// authorization server: a gateway refresh asks for a login, and a login registers
// again and stores stamped values, which the next refresh uses. A set stamped for
// this server refreshes; one stamped for another server reaches the SDK, which
// discards it. The same unstamped set through the provider with the patch reverted
// is refreshed, so the test fails if the patch stops taking effect. From 2026.12.13
// OpenClaw binds the stored values itself (#217676) and the patch stands down
// (receipt.upstreamNative): the same scenarios then run on upstream's provider
// copies, without the patch's marker or the reverted baseline.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {pathToFileURL} from "node:url";
import { packedWorker } from "./worker-fixture.mjs";

const [root] = process.argv.slice(2);
const receipt = JSON.parse(fs.readFileSync(path.join(root, ".mcp-oauth-issuer-binding-hotfix.json"), "utf8"));
assert.equal(receipt.id, "openclaw-nix-mcp-oauth-issuer-binding-v1");
const MARKER = `/* ${receipt.id} */`;
const native = receipt.upstreamNative === true;
const callbackRelay = receipt.upstreamVersion.localeCompare("2026.12.21", "en", { numeric: true }) >= 0;
const providerFiles = native ? receipt.providerFiles : receipt.patchedFiles;
assert(Array.isArray(providerFiles) && providerFiles.length > 0, "receipt lists no MCP OAuth provider copies");
const HELPER = "openclawNixMcpOAuthIssuerBound";
// The SDK's issuer binding, as literals that survive minification: sdk 1.31 on
// refuses client information stamped for another authorization server; client 2.x
// (SEP-2352) warns inside the stamp check that discards a mismatched value.
const BINDINGS = ["is bound to authorization server", "SEP-2352: stored OAuth credential has no 'issuer' stamp"];
const dist = path.join(root, "dist");
const read = (file) => fs.readFileSync(file, "utf8");
const count = (text, needle) => text.split(needle).length - 1;
const escape = (name) => name.replace(/\$/g, "\\$");

// A scoped package specifier (@modelcontextprotocol/sdk/client/auth.js,
// @modelcontextprotocol/client) as node resolves an ESM import of it from `from`:
// its exports entry for the subpath, or the "./*" pattern, under "import".
function resolvePackage(from, spec) {
  const [scope, name, ...rest] = spec.split("/");
  assert(scope.startsWith("@") && name, `${spec}: not a scoped package`);
  const subpath = rest.length ? `./${rest.join("/")}` : ".";
  const pick = (target) => (typeof target === "string" || target == null ? target : pick(target.import ?? target.default));
  for (let dir = path.dirname(from); ; dir = path.dirname(dir)) {
    const pkg = path.join(dir, "node_modules", scope, name);
    if (fs.existsSync(path.join(pkg, "package.json"))) {
      const exports = JSON.parse(read(path.join(pkg, "package.json"))).exports;
      let target = pick(exports?.[subpath]);
      if (target === undefined && subpath !== ".") {
        const pattern = pick(exports?.["./*"]);
        target = typeof pattern === "string" && pattern.includes("*") ? pattern.replace("*", subpath.slice(2)) : undefined;
      }
      assert(typeof target === "string", `${scope}/${name} exports no import for ${subpath}`);
      return path.join(pkg, target);
    }
    assert.notEqual(path.dirname(dir), dir, `${scope}/${name} is not resolvable from ${from}`);
  }
}
const importsOf = (source) => [...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']/g)].map(([, names, from]) => ({
  from, names: names.split(",").map((s) => s.trim().split(/\s+as\s+/)).filter(([name]) => name).map(([name, local]) => ({name, local: local ?? name})),
}));
const importTarget = (file, from) => from.startsWith(".") ? path.resolve(path.dirname(file), from) : resolvePackage(file, from);

// The file that defines what `file` exports as `name`, through re-exporting chunks
// (export{ue as auth} of an imported ue).
function definingFile(file, name, depth = 0) {
  assert(depth < 8, `${file}: ${name} re-exported too deep`);
  const source = read(file);
  let local = name;
  for (const [, list] of source.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const entry of list.split(",")) {
      const [inner, outer = inner] = entry.trim().split(/\s+as\s+/);
      if (outer === name) local = inner;
    }
  }
  if (new RegExp(`function ${escape(local)}\\(`).test(source)) return file;
  for (const {from, names} of importsOf(source)) {
    const hit = names.find((entry) => entry.local === local);
    if (hit) return definingFile(importTarget(file, from), hit.name, depth + 1);
  }
  return file;
}

// Where the auth() bound to `callee` is defined. From 2026.11.5 it is taken lazily
// inside the caller (const {auth: l} = await import("@modelcontextprotocol/client"),
// a worker chunk, or the bundler's inlined module), which shadows any module-level
// import of the same minified name; before, a static import or a bundled function.
function authSource(file, source, callee) {
  const lazy = new RegExp(String.raw`\{\s*auth\s*:\s*${escape(callee)}\s*\}\s*=\s*await\s+(?:import\(\s*(["'\x60])([^"'\x60]+)\1\s*\)|Promise\.resolve\(\)\.then\(\(\)\s*=>\s*\([\w$]+\(\)\s*,\s*[\w$]+\)\))`, "g");
  const specs = new Set([...source.matchAll(lazy)].map((m) => m[2] ?? ""));
  if (specs.size > 0) {
    assert.equal(specs.size, 1, `${file}: ${callee} is taken from more than one module`);
    const [spec] = specs;
    if (spec) return definingFile(importTarget(file, spec), "auth");
    assert(/function auth\(/.test(source), `${file}: the inlined auth() module is not bundled here`);
    return file;
  }
  for (const {from, names} of importsOf(source)) {
    const hit = names.find(({local}) => local === callee);
    if (hit) return definingFile(importTarget(file, from), hit.name);
  }
  return new RegExp(`function ${escape(callee)}\\(`).test(source) ? file : undefined;
}

// The SDK auth() each copy calls (an import, or bundled in the same file) must carry
// the issuer binding this patch relies on; every call site reaches the same one.
// By 2026.12.12 a worker copy holds only the provider and exports its factory; the
// one chunk that imports that factory makes the auth() calls.
function pairedSdk(file, source) {
  const callees = new Set([...source.matchAll(/await\s+([\w$]+)\(\s*[\w$]+\s*,\s*\{\s*serverUrl:/g)].map((m) => m[1]));
  if (callees.size === 0) {
    const alias = [...source.matchAll(/export\s*\{([^}]*)\}/g)].flatMap(([, list]) => list.split(","))
      .map((entry) => entry.trim().split(/\s+as\s+/)).find(([inner]) => inner === "createMcpOAuthClientProvider");
    assert(alias, `${file}: no SDK auth() call sites and the provider factory is not exported`);
    const exportedAs = alias[1] ?? alias[0];
    const dir = path.dirname(file);
    const callers = fs.readdirSync(dir).filter((f) => /\.m?js$/.test(f)).map((f) => path.join(dir, f)).filter((other) =>
      other !== file && importsOf(read(other)).some(({from, names}) =>
        path.resolve(dir, from) === file && names.some(({name}) => name === exportedAs)));
    assert.equal(callers.length, 1, `${file}: chunks importing its createMcpOAuthClientProvider (${callers.map((f) => path.basename(f)).join(", ")})`);
    return pairedSdk(callers[0], read(callers[0]));
  }
  const targets = new Set([...callees].map((callee) => authSource(file, source, callee)).filter(Boolean));
  assert.equal(targets.size, 1, `${file}: SDK auth() call sites changed (${[...callees].join(", ")})`);
  return { sdk: [...targets][0], caller: file };
}

// OpenClaw's store: its mutations and the row parser that validates each write.
const sourceName = providerFiles.find((name) => /^dist\/mcp-oauth-[^/]+\.mjs$/.test(name));
assert(sourceName, "receipt lacks the MCP OAuth provider chunk");
const sourceFile = path.join(root, sourceName);
async function exported(prefix, name) {
  const hits = fs.readdirSync(dist).filter((f) => f.startsWith(prefix) && f.endsWith(".mjs")).flatMap((f) => {
    const alias = read(path.join(dist, f)).match(new RegExp(`\\b${name} as ([\\w$]+)`))?.[1];
    return alias ? [[f, alias]] : [];
  });
  assert.equal(hits.length, 1, `${name}: one exporting chunk`);
  const fn = (await import(pathToFileURL(path.join(dist, hits[0][0])).href))[hits[0][1]];
  assert.equal(typeof fn, "function", name);
  return fn;
}
const applyMutation = await exported("mcp-oauth-store.mutations-", "applyMcpOAuthMutation");
const parseStore = await exported("mcp-oauth-store.kernel-", "parseMcpOAuthStoreJson");
const stringCoerce = importsOf(read(sourceFile)).find(({names}) => names.some(({local}) => local === "normalizeOptionalString"));
assert(stringCoerce, "normalizeOptionalString import moved");
const normalizeOptionalString = (await import(pathToFileURL(importTarget(sourceFile, stringCoerce.from)).href))[
  stringCoerce.names.find(({local}) => local === "normalizeOptionalString").name];
// From 2026.11.5 the provider's authorization-required error comes from the store's
// mcpOAuthAuthorizationRequiredError (a minified import in the worker copies); before,
// it was built inline.
const requiredError = importsOf(read(sourceFile)).find(({names}) => names.some(({local}) => local === "mcpOAuthAuthorizationRequiredError"));
const mcpOAuthAuthorizationRequiredError = requiredError && (await import(pathToFileURL(importTarget(sourceFile, requiredError.from)).href))[
  requiredError.names.find(({local}) => local === "mcpOAuthAuthorizationRequiredError").name];
// By 2026.12.12 clientInformation() asks the store's projectMcpOAuthCredentialsStatus
// whether a login is replacing an authorized set (a minified import in the worker
// copies) before it drops a client registered for another callback.
const credentialsStatus = importsOf(read(sourceFile)).find(({names}) => names.some(({local}) => local === "projectMcpOAuthCredentialsStatus"));
const projectMcpOAuthCredentialsStatus = credentialsStatus && (await import(pathToFileURL(importTarget(sourceFile, credentialsStatus.from)).href))[
  credentialsStatus.names.find(({local}) => local === "projectMcpOAuthCredentialsStatus").name];
// From 2026.12.13 the provider's own issuer check (hasMcpOAuthIssuer, from the status
// module; a minified import in the worker copies).
const issuerCheck = importsOf(read(sourceFile)).find(({names}) => names.some(({local}) => local === "hasMcpOAuthIssuer"));
const hasMcpOAuthIssuer = issuerCheck && (await import(pathToFileURL(importTarget(sourceFile, issuerCheck.from)).href))[
  issuerCheck.names.find(({local}) => local === "hasMcpOAuthIssuer").name];
assert(!native || typeof hasMcpOAuthIssuer === "function", "hasMcpOAuthIssuer not found in the provider chunk's imports");
const {sdk: sdkAuthFile, caller: authCaller} = pairedSdk(sourceFile, read(sourceFile));
// A 2.x package may re-export auth under its public name from a private chunk.
const authImport = read(authCaller).match(/await\s+import\((["'\x60])(@modelcontextprotocol\/client)\1\)/);
const publicSdk = authImport ? resolvePackage(authCaller, authImport[2]) : sdkAuthFile;
assert.equal(definingFile(publicSdk, "auth"), sdkAuthFile, "SDK entry point resolves a different auth()");
const {auth} = await import(pathToFileURL(publicSdk).href);
assert.equal(typeof auth, "function", "the SDK's auth()");

function memoryStore(rows) {
  const get = (key) => (rows.has(key) ? parseStore(key, rows.get(key)) : {});
  const put = (key, store) => {
    const json = JSON.stringify(store);
    parseStore(key, json);
    rows.set(key, json);
  };
  return {
    get,
    readMcpOAuthStore: async (key) => get(key),
    mutateMcpOAuthStore: async ({storeKey}, mutation, authority) => {
      const result = applyMutation(get(storeKey), structuredClone(mutation));
      await authority?.beforeCommit?.();
      put(storeKey, result.store);
      return result;
    },
  };
}

// The provider's region of a copy (resolveTokenExpiresAt through the factory), in a
// VM context with the in-memory store; `baseline` reverts this patch's two edits.
function providerFactory(name, source, store, {baseline = false} = {}) {
  const start = source.indexOf("function resolveTokenExpiresAt(");
  const factory = source.indexOf("async function createMcpOAuthClientProvider(");
  assert(start >= 0 && factory > start, `${name}: provider region moved`);
  let region;
  for (let at = factory; !region && (at = source.indexOf("}", at + 1)) !== -1 && at - factory < 60000;) {
    try { new vm.Script(source.slice(start, at + 1)); region = source.slice(start, at + 1); } catch {}
  }
  assert(region, `${name}: provider factory end not found`);
  if (!native) assert(region.includes(MARKER), `${name}: the issuer helper is outside the provider region`);
  assert(!(native && baseline), `${name}: no baseline without the patch`);
  // Upstream's tokens() ends `return <issuer check>(store.tokens) && canReuseStoredTokens(store) ? ...`.
  const issuer = native ? region.match(/return\s+([\w$]+)\(\s*[\w$]+\.tokens\s*\)\s*&&\s*canReuseStoredTokens\(/)?.[1] : undefined;
  assert(!native || issuer, `${name}: upstream's issuer check in tokens() not found`);
  const issuerDefined = issuer && new RegExp(`function ${escape(issuer)}\\(`).test(region);
  if (baseline) {
    let edits = 0;
    region = region.replace(new RegExp(`${HELPER}\\(([\\w$]+)\\.(clientInformation, assertAuthorizationRedirectAllowed|tokens)\\)`, "g"), (match, local, field) => {
      edits += 1;
      return `${local}.${field.split(",")[0]}`;
    });
    assert.equal(edits, 2, `${name}: baseline reversal failed`);
  }
  const nos = region.match(callbackRelay ? /([\w$]+)\([\w$]+\.clientMetadataUrl\)/ : /clientMetadataUrl:\s*([\w$]+)\(/)?.[1];
  const uuid = region.match(callbackRelay
    ? /([\w$]+)\(\)\s*;?\s*\}\s*,\s*async clientInformation\(\)/
    : /return\s+([\w$]+)\(\)\s*;?\s*\}\s*,\s*async clientInformation\(\)/)?.[1];
  assert(nos && uuid, `${name}: provider helper names not found`);
  // The callback-relay module is outside the provider region. Its two synchronous
  // helpers run even when the login does not enable the relay.
  const relayHelpers = {};
  if (callbackRelay) {
    const metadataId = region.match(/saveClientInformation\(([\w$]+)\)\s*\{[^}]*\}\s*\)\s*[;,]\s*[\w$]+\s*=\s*([\w$]+)\(\1\)/)?.[2];
    const registered = region.match(/!([\w$]+)\(\s*[\w$]+\.redirect_uris\s*,/)?.[1];
    assert(metadataId && registered, `${name}: callback relay helper names not found`);
    relayHelpers[metadataId] = (client) => client && !("redirect_uris" in client) ? client.client_id : undefined;
    relayHelpers[registered] = (uris, redirect) => {
      if (uris.includes(redirect)) return true;
      const url = URL.parse(redirect);
      return url?.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)
        && uris.includes(redirect.replace(/^(http:\/\/[^/?#]+):\d+(?=[/?#]|$)/iu, "$1"));
    };
  }
  // From 2026.10.10 a worker copy imports the store reads and mutations under minified
  // names (readMcpOAuthStore as D, mutateMcpOAuthStore as h): take them from the
  // provider's own readStore and updateStore.
  const reader = region.match(/readStore\s*=\s*async\s*\(\)\s*=>\s*\{[^}]*?await\s+([\w$]+)\(/)?.[1];
  const mutator = region.match(/updateStore\s*=\s*async[\s\S]*?await\s+([\w$]+)\(\s*\{\s*storeKey\b/)?.[1];
  assert(reader && mutator, `${name}: store helper names not found`);
  const required = region.match(/allowAuthorizationRedirect\s*!==\s*(?:true|!0)\s*\)\s*\{?\s*throw\s+(?!(?:new\s+)?Error\()([\w$]+)\(/)?.[1];
  assert(!required || typeof mcpOAuthAuthorizationRequiredError === "function", `${name}: mcpOAuthAuthorizationRequiredError not found`);
  const status = region.match(/allowAuthorizationRedirect\s*[!=]==\s*(?:true|!0)\s*(?:\|\||&&)\s*([\w$]+)\(\s*[\w$]+\s*\)\.state\s*[!=]==/)?.[1];
  assert(!status || typeof projectMcpOAuthCredentialsStatus === "function", `${name}: projectMcpOAuthCredentialsStatus not found`);
  // By 2026.12.12 redirectToAuthorization() refuses an authorization URL longer than
  // a module constant set outside the region (MAX_AUTHORIZATION_URL_LENGTH=8192; in a
  // worker copy, a minified name assigned in the chunk's init).
  const urlLimit = region.match(/\.href\.length\s*>\s*([A-Za-z_$][\w$]*)/)?.[1];
  const urlLimitValue = urlLimit && Number(source.match(new RegExp(`(?<![\\w$.])${escape(urlLimit)}\\s*=\\s*(\\d+)\\b`))?.[1]);
  assert(!urlLimit || urlLimitValue > 0, `${name}: authorization URL limit ${urlLimit} not found`);
  return vm.runInNewContext(`${region}\n;createMcpOAuthClientProvider`, {
    ...relayHelpers,
    ...(required ? {[required]: mcpOAuthAuthorizationRequiredError} : {}),
    ...(status ? {[status]: projectMcpOAuthCredentialsStatus} : {}),
    ...(urlLimit ? {[urlLimit]: urlLimitValue} : {}),
    ...(issuer && !issuerDefined ? {[issuer]: hasMcpOAuthIssuer} : {}),
    URL, AbortSignal, structuredClone,
    readMcpOAuthStore: store.readMcpOAuthStore,
    mutateMcpOAuthStore: store.mutateMcpOAuthStore,
    [reader]: store.readMcpOAuthStore,
    [mutator]: store.mutateMcpOAuthStore,
    [nos]: normalizeOptionalString,
    [uuid]: () => crypto.randomUUID(),
  });
}

// A resource server whose metadata names AS, and AS itself.
const SERVER = "https://mcp.issuer-test.example/mcp";
const AS = "https://auth.issuer-test.example";
const OTHER_AS = "https://elsewhere.issuer-test.example";
function network() {
  const requests = [];
  let registered = 0;
  const json = (status, value) => new Response(JSON.stringify(value), {status, headers: {"content-type": "application/json"}});
  const fetchFn = async (input, init = {}) => {
    const url = new URL(String(input?.url ?? input));
    const method = init.method ?? "GET";
    const body = init.body == null ? "" : String(init.body);
    requests.push({method, url: url.href, body, headers: JSON.stringify([...new Headers(init.headers)])});
    if (url.href === "https://mcp.issuer-test.example/.well-known/oauth-protected-resource/mcp") return json(200, {resource: SERVER, authorization_servers: [AS]});
    if (url.href === `${AS}/.well-known/oauth-authorization-server`) {
      return json(200, {
        issuer: AS, authorization_endpoint: `${AS}/authorize`, token_endpoint: `${AS}/token`, registration_endpoint: `${AS}/register`,
        response_types_supported: ["code"], code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"],
      });
    }
    if (url.href === `${AS}/register` && method === "POST") return json(201, {...JSON.parse(body), client_id: `registered-${++registered}`, client_id_issued_at: 1});
    if (url.href === `${AS}/token` && method === "POST") {
      const grant = new URLSearchParams(body).get("grant_type");
      if (grant === "refresh_token") return json(200, {access_token: "refreshed-access", token_type: "Bearer", expires_in: 3600, refresh_token: "rotated-refresh"});
      if (grant === "authorization_code") return json(200, {access_token: "login-access", token_type: "Bearer", expires_in: 3600, refresh_token: "login-refresh"});
    }
    return new Response("not found", {status: 404});
  };
  const posts = (where) => requests.filter((r) => r.method === "POST" && r.url === where);
  const sent = (secret) => requests.some((r) => r.url.includes(secret) || r.body.includes(secret) || r.headers.includes(secret));
  return {fetchFn, requests, posts, sent};
}

const KEY = "issuer-test";
const REDIRECT = "http://127.0.0.1:8989/oauth/callback";
const saved = (prefix, issuer) => {
  const stamp = issuer ? {issuer} : {};
  return {
    clientInformation: {client_id: `${prefix}-client`, redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", ...stamp},
    tokens: {access_token: `${prefix}-access`, token_type: "Bearer", refresh_token: `${prefix}-refresh`, ...stamp},
    tokenExpiresAt: 1,
    // OpenClaw's own binding of the refresh token holds, so only the SDK's stamp is tested.
    tokensAuthorizationServerUrl: AS,
    discoveryState: {authorizationServerUrl: AS},
  };
};
const sameIssuer = (a, b) => String(a).replace(/\/$/, "") === String(b).replace(/\/$/, "");
const lease = {assertOwned: async () => {}, signal: new AbortController().signal};
const open = (create, redirect) => create({
  identity: {storeKey: KEY, serverName: KEY, serverUrl: SERVER}, config: {}, lease, storeContext: {},
  ...(redirect ? {allowAuthorizationRedirect: true} : {}),
});
const scenario = (initial) => {
  const rows = new Map();
  if (initial) rows.set(KEY, JSON.stringify(initial));
  return {store: memoryStore(rows), net: network()};
};
const warnings = [];
const quietly = async (run) => {
  const warn = console.warn;
  console.warn = (...args) => warnings.push(args.join(" "));
  try { return await run(); } finally { console.warn = warn; }
};

// The receipt lists installed chunks. Exercise the sealed worker's copies too.
using packed = await packedWorker(root);
const providers = new Map(providerFiles.map((name) => [name, path.join(root, name)]));
if (packed) {
  const workers = fs.readdirSync(packed.path).filter((file) => file.endsWith(".mjs")
    && read(path.join(packed.path, file)).includes("async function createMcpOAuthClientProvider("));
  assert(workers.length > 0, "no MCP OAuth provider in packaged worker");
  for (const file of workers) providers.set(`dist/${packed.archive}#${file}`, path.join(packed.path, file));
}
if (receipt.upstreamVersion === "2026.12.20") assert.equal(providers.size, 3, "expected the main provider and two worker copies");
for (const [name, file] of providers) {
  const source = read(file);
  assert.equal(count(source, "async function createMcpOAuthClientProvider("), 1, `${name}: expected one provider`);
  if (native) {
    assert.equal(count(source, MARKER), 0, `${name}: patched although upstream binds the issuer`);
  } else {
    assert.equal(count(source, MARKER), 1, `${name}: marker`);
    assert.equal(count(source, `${HELPER}(`), 3, `${name}: helper and its two uses`);
  }
  const {sdk} = pairedSdk(file, source);
  assert(BINDINGS.some((binding) => read(sdk).includes(binding)), `${name}: its SDK auth() (${path.relative(root, sdk)}) lacks the issuer binding`);

  // Unstamped, gateway refresh: nothing reaches the authorization server.
  {
    const {store, net} = scenario(saved("unstamped"));
    const provider = await open(providerFactory(name, source, store), false);
    assert.equal(await provider.tokens(), undefined, `${name}: unstamped tokens were returned`);
    await assert.rejects(auth(provider, {serverUrl: SERVER, fetchFn: net.fetchFn}),
      new RegExp(`MCP server "${KEY}" requires OAuth authorization\\.`), `${name}: refresh did not ask for a login`);
    assert(!net.sent("unstamped-refresh") && !net.sent("unstamped-client"), `${name}: unstamped credentials were sent`);
    assert.equal(net.requests.filter((r) => r.method === "POST").length, 0, `${name}: a refresh registered or posted`);
    assert.equal(store.get(KEY).clientInformation.client_id, "unstamped-client");
  }
  // The same without the patch: the SDK refreshes with the unstamped set.
  if (!native) {
    const {store, net} = scenario(saved("unstamped"));
    const provider = await open(providerFactory(name, source, store, {baseline: true}), false);
    assert.equal(await quietly(() => auth(provider, {serverUrl: SERVER, fetchFn: net.fetchFn})), "AUTHORIZED", `${name}: baseline did not refresh`);
    assert(net.posts(`${AS}/token`).some((r) => r.body.includes("unstamped-refresh")), `${name}: baseline did not send the unstamped refresh token`);
  }
  // Unstamped, login: a new registration and authorization, stored stamped; the
  // next gateway refresh uses them.
  {
    const {store, net} = scenario(saved("unstamped"));
    assert.equal(await auth(await open(providerFactory(name, source, store), true), {serverUrl: SERVER, fetchFn: net.fetchFn}), "REDIRECT");
    assert.equal(net.posts(`${AS}/register`).length, 1, `${name}: login did not register again`);
    assert(!net.sent("unstamped-refresh") && !net.sent("unstamped-client"), `${name}: login sent unstamped credentials`);
    let current = store.get(KEY);
    assert.equal(current.clientInformation.client_id, "registered-1");
    assert(sameIssuer(current.clientInformation.issuer, AS), `${name}: registered client stored without its issuer`);
    assert.equal(new URL(current.lastAuthorizationUrl).searchParams.get("client_id"), "registered-1");
    assert.equal(await auth(await open(providerFactory(name, source, store), true), {serverUrl: SERVER, authorizationCode: "code-1", fetchFn: net.fetchFn}), "AUTHORIZED");
    assert(net.posts(`${AS}/token`).some((r) => r.body.includes("grant_type=authorization_code") && r.body.includes("registered-1")));
    current = store.get(KEY);
    assert.equal(current.tokens.access_token, "login-access");
    assert(sameIssuer(current.tokens.issuer, AS), `${name}: login tokens stored without their issuer`);
    const before = net.posts(`${AS}/register`).length;
    assert.equal(await auth(await open(providerFactory(name, source, store), false), {serverUrl: SERVER, fetchFn: net.fetchFn}), "AUTHORIZED", `${name}: refresh after login failed`);
    assert(net.posts(`${AS}/token`).some((r) => r.body.includes("login-refresh") && r.body.includes("registered-1")), `${name}: refresh after login did not use the stamped set`);
    assert.equal(net.posts(`${AS}/register`).length, before, `${name}: refresh after login registered again`);
    assert(sameIssuer(store.get(KEY).tokens.issuer, AS) && store.get(KEY).tokens.access_token === "refreshed-access");
  }
  // Stamped for this authorization server: refreshed.
  {
    const {store, net} = scenario(saved("bound", AS));
    const provider = await open(providerFactory(name, source, store), false);
    assert.equal(await auth(provider, {serverUrl: SERVER, fetchFn: net.fetchFn}), "AUTHORIZED", `${name}: a stamped set was not refreshed`);
    assert(net.posts(`${AS}/token`).some((r) => r.body.includes("bound-refresh") && r.body.includes("bound-client")));
    assert.equal(net.posts(`${AS}/register`).length, 0);
    assert(sameIssuer(store.get(KEY).tokens.issuer, AS));
  }
  // Stamped for another authorization server: passed through, discarded by the SDK.
  {
    const {store, net} = scenario(saved("elsewhere", OTHER_AS));
    const provider = await open(providerFactory(name, source, store), true);
    assert.equal((await provider.clientInformation())?.issuer, OTHER_AS, `${name}: a stamped client was hidden`);
    assert.equal((await provider.tokens())?.issuer, OTHER_AS, `${name}: stamped tokens were hidden`);
    assert.equal(await auth(provider, {serverUrl: SERVER, fetchFn: net.fetchFn}), "REDIRECT");
    assert(!net.sent("elsewhere-refresh") && !net.sent("elsewhere-client"), `${name}: credentials stamped for ${OTHER_AS} were sent to ${AS}`);
    assert.equal(net.posts(`${AS}/register`).length, 1);
  }
}
assert(native || warnings.some((w) => w.includes("no 'issuer' property") || w.includes("no 'issuer' stamp")), "the SDK did not flag the baseline's unstamped tokens");
console.log(`MCP OAuth issuer binding${native ? " (upstream's, from 2026.12.13)" : ""}: unstamped credentials refused, stamped ones used, mismatches discarded by the SDK in ${[...providers.keys()].join(", ")}`);
