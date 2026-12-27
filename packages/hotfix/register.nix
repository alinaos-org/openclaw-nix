# The hotfix layer's register: every patch openclaw-nix applies to upstream's build
# output, what it fixes, how the build proves it, where it stands upstream and when it
# goes. checks.hotfix-register fails a patch file with no entry here, an entry with no
# test (or a recorded reason there is none), a test file nobody registers, and a
# marker the package advertises that the register does not know.
#
# Policy (README, "Hotfix layer"): a patch is a last resort for a bug that breaks a
# supported deployment. It checks the exact code it replaces, found exactly once, so a
# release that moves or fixes that code fails the build; a test exercises the patched
# code in the build; and it is reported upstream, then removed when upstream's fix
# ships in a release openclaw-nix pins.
#
# From 2026.11.5 upstream's build mangles local names in dist (tsdown keepNames,
# toplevel false), so an anchor on a local variable name holds only for one build:
# anchors match the code's shape, or carry a release-gated set of the minified names,
# and each must still occur exactly once. Entries name the dist/worker bundle copies
# of patched code that a patch leaves alone, where the port found them.
{
  mcpCloseRejection = {
    patch = ./patch-mcp-close-rejection.mjs;
    marker = "openclaw-mcp-observe-close-rejection-v1";
    since = "2026.9.3";
    fixes = ''
      MCP: a rejected close() during a failed initialize surfaced as an unhandled
      rejection and could stop the gateway. Upstream observes it itself since 2026.9.5;
      on those releases this file only verifies upstream's fix in the packaged code.
      Its one edit there is the Codex stale-registration fix
      (openclaw-codex-stale-registration-v1): drop a registered child that is gone or
      whose PID was reused, instead of two whole-host process scans after a crash.

      From 2026.11.5 upstream loads isMcpRequestTimeoutError lazily in
      connectMcpClient's catch block. The verification points that one load (an
      import() of the mcp-error chunk, or the worker's inlined
      init_mcp_error()/mcp_error_exports) at a stub module, after checking that the
      load reaches a module exporting the helper. The Codex edit now awaits
      store.delete and refuses a second application.
    '';
    test = null;
    untested = ''
      The MCP part runs upstream's packaged connectMcpClient in the main chunk,
      a worker chunk and, through 2026.11.9, sqlite-store.worker.mjs.
      Each copy runs in a VM context with the lazy mcp-error load stubbed from
      2026.11.5 on. It asserts that the close rejection is observed, the timeout check
      runs once and close is restored. The Codex stale-registration edit has no test.
    '';
    upstream = null;
    upstreamStatus = "not reported: the MCP part is fixed upstream since 2026.9.5; the Codex stale-registration part is still downstream";
    removeWhen = ''
      Split the Codex stale-registration edit into its own patch with a test; the MCP
      verification then becomes a regression test. Remove the Codex patch when upstream
      skips stale registrations itself.
    '';
  };

  stopBudget = {
    patch = ./patch-stop-budget.mjs;
    marker = "openclaw-nix-stop-budget-v1";
    since = "2026.9.4";
    fixes = ''
      Shutdown: a plain stop's hard exit is upstream's whole native budget (about 325 s
      under a 6 min TimeoutStopSec). Clamp only the stop path's hard exit to 180 s;
      every restart keeps upstream's. Until 2026.10.6 this also clamped the drain
      (120 s; 30 s until 2026.10.4, which cut running agent turns at a stop). 10.6
      bounded the stop drain upstream (20 s), and 2026.11.5 removed the drain:
      shutdown aborts active work. From 11.5 the clamp sits in runAcceptedRequest's
      armForceExitTimer, which also bounds the cleanup deadline and the hard-exit
      watchdog. It applies to requests accepted as a stop; a SIGTERM that lands while
      a restart is already running finishes under the restart's own timer, as on
      2026.11.4. The receipt records stopDrainMs null, stopDrainOwner "none" and the
      clamped line.
      2026.11.6 leaves the clamp's path unchanged (the stop hard exit is still
      armForceExitTimer(budget.timeoutMs)); it only adds upstream's pending-close-steps
      reporting to that timer (describePending on the watchdog, reportPending in the
      deadline), which the test's fixture now supplies and checks. On 2026.11.10
      the test exercises the packaged armGatewayShutdownHardExitWatchdog wrapper
      alongside the compact timer, including the formatter it passes through.
      2026.12.15 passes "admission" or "shutdown" to armForceExitTimer and reads
      budget.timeoutMs from the accepted request. A branch gated from 12.15 clamps
      that shared deadline to 180 s for stops, keeping the 10 s fresh-process limit
      and every restart budget. The test exercises managed admission and shutdown,
      cleanup retention, numeric exit codes and the watchdog.
    '';
    test = ./test-stop-budget.mjs;
    upstream = null;
    upstreamStatus = "drain bounded upstream from 2026.10.6 (openclaw/openclaw#171308) and removed in 2026.11.5 (stop aborts active work); 2026.12.15 still uses the native budget (up to 325 s) for the stop hard exit; not reported";
    removeWhen = "Upstream bounds a stop's hard exit below the native budget (or makes it configurable).";
  };

  nodeBootstrapLayout = {
    patch = ./patch-node-bootstrap-layout.mjs;
    marker = "openclaw-nix-node-bootstrap-layout-v1";
    since = "2026.9.8";
    fixes = ''
      Cloud workers: the node bootstrap packer assumes the npm layout, so every
      environments.create failed on the Nix gateway ("Unsafe package dist path").
      Skip the plugin node_modules symlinks it already omits. Copy the root runtime
      files it selects from the pinned source: through 2026.11.4, BOOTSTRAP_LAUNCHER_FILES
      and the scripts/ entries of package.json files; from 2026.11.5 on, every literal
      files entry under scripts/ or ending in .[cm]?[jt]s (53 files on 11.5).

      Not covered, as before: dist/worker/worker-chunk-*.mjs and
      (through 2026.11.9) sqlite-store.worker.mjs carry a copy of collectRelativeFiles that the
      node bootstrap path does not use (its build chunk imports package-dist-inventory).
      On 2026.12.1 the compact filter selects 57 runtime files. The additions since
      2026.11.10 are release-launcher-forward.mjs and release-launcher-forward.d.mts.
      The inventory, managed handoff and update-recovery modules each contain one
      symlink check. The npm layout already packs on 2026.12.20. Verify the
      same anchors and the installed runtime files against the pinned source,
      then test the native packer with an upstreamNative receipt.
    '';
    test = ./test-node-bootstrap-layout.mjs;
    upstream = null;
    upstreamStatus = "not reported; still needed on 2026.12.1 (a symlink is rejected before the omission check in collectRelativeFiles)";
    removeWhen = "Upstream's packer accepts a non-npm install layout, or the Nix gateway installs package.json files at the package root.";
  };

  cloudWorkerGatewayUrl = {
    patch = ./patch-cloud-worker-gateway-url.mjs;
    marker = "openclaw-nix-cloud-worker-gateway-url-v1";
    since = "2026.9.8";
    fixes = ''
      Cloud workers: node enrollment reuses the phone-pairing URL, so a gateway that
      keeps pairing on a private network leaves workers unable to reach it. Give
      enrollment its own URL (OPENCLAW_CLOUD_WORKER_GATEWAY_URL), with the same
      validation. From 2026.11.5 the anchors match the bundler's shortened local
      names. On 2026.11.10 the node-enrollment module ends at the next source
      label or EOF. Both URL calls must still occur exactly once inside it.
    '';
    test = ./test-cloud-worker-gateway-url.mjs;
    upstream = null;
    upstreamStatus = "not reported";
    removeWhen = "Upstream configures the enrollment URL separately from pairing.";
  };

  # Not a patch since 2026.12.12: upstream's fix, checked on the final tree.
  skillTreeStoreHardlinks = {
    patch = null;
    marker = null;
    since = "2026.9.8";
    fixes = ''
      Cloud workers: skill bundles refused hardlinked files, and Nix store optimisation
      hardlinks every identical store file, so every worker turn failed. openclaw-nix
      allowed hard links under /nix/store in readSkillBundleTree from 2026.9.8 through
      2026.12.3. Upstream's fix (#213446, 25a74331a0, first in 2026.12.9) adds an
      allowHardlinks hook that readSkillResourceFiles fills from the opened root:
      bundled skills, bundled-plugin skill trees and /nix/store roots in Nix mode
      accept hard links; other roots, library imports and published revisions stay
      strict. So this is a check that upstream's delivery (and every worker copy of
      the reader) still accepts a hardlinked store skill and refuses a hardlinked
      writable one.

      Narrower than the old patch: a non-bundled store skill root outside Nix mode
      (OPENCLAW_NIX_MODE=0, as on nova's prod, merlin and studio) and a skill library
      import from a store directory now refuse hard links. Neither occurs on nova on
      2026-12-15: its custom skill catalogs (nix-skills, nix-openclaw/skills) and
      runtime plugins (~/.openclaw-*/runtime-plugins) are single-link copies. A host
      that loads a skill straight from /nix/store outside Nix mode needs the patch back.
    '';
    test = ./test-skill-tree-store-hardlinks.mjs;
    upstream = "https://github.com/openclaw/openclaw/pull/213446";
    upstreamStatus = "fixed in 2026.12.9 (25a74331a0); not in 2026.12.4-2026.12.8";
    removeWhen = "Never needed as a patch again; drop the check if readSkillResourceFiles stops reading skill trees from disk.";
  };

  # Not a patch since 2026.12.3: upstream's fix, checked on the final tree.
  knowledgeBundledOntologyHardlinks = {
    patch = null;
    marker = null;
    since = "2026.12.1";
    fixes = ''
      Knowledge loses its default ontology and refuses typed writes when store
      optimisation hardlinks knowledge-default.yaml. openclaw-nix patched a
      dedicated bundled reader for 2026.12.1 and 2026.12.2; 2026.12.3 ships
      upstream's fix (990496474, the backport of #211357), so this is a check that
      a hardlinked bundled ontology loads while symlinks and hardlinked vault files
      stay refused.
    '';
    test = ./test-knowledge-bundled-ontology-hardlinks.mjs;
    upstream = "https://github.com/openclaw/openclaw/pull/211357";
    upstreamStatus = "fixed in 2026.12.3 (990496474)";
    removeWhen = "Never needed as a patch again; drop the check if Knowledge stops shipping a bundled ontology file.";
  };

  skillReadStoreHardlinks = {
    patch = ./patch-skill-read-store-hardlinks.mjs;
    marker = "openclaw-nix-skill-read-store-hardlinks-v1";
    since = "2026.12.9";
    fixes = ''
      From 2026.12.9 the read tool opens a path inside a known skill folder through
      the skill's prepared read root with hardlinks rejected. Store optimisation
      hardlinks every bundled skill file, so reading any bundled SKILL.md failed with
      "hardlinked path not allowed". Hardlinks are accepted when the root's prepared
      canonical path is in /nix/store. Writable roots keep the refusal. The compiled
      layout patches the main read-file-page chunk, the spawn-broker and file-tool
      workers, and two worker chunks. On npm 2026.12.20 only the main and spawn-broker
      copies are loose. The sealed file-tool worker and two chunks retain the
      refusal. The test exercises the archived reader and reports this gap.
    '';
    test = ./test-skill-read-store-hardlinks.mjs;
    upstream = null;
    upstreamStatus = "not reported";
    removeWhen = "The pinned OpenClaw release reads hardlinked files under immutable skill roots through the read tool while still refusing them under writable roots.";
  };

  skillCompanionStoreHardlinks = {
    patch = ./patch-skill-companion-store-hardlinks.mjs;
    marker = "openclaw-nix-skill-companion-store-hardlinks-v1";
    since = "2026.12.1";
    fixes = ''
      skills_read refuses companion files such as references/learning.md when
      store optimisation hardlinks them. The discovery worker accepts hardlinks
      under a canonical Nix store skill root and still rejects symlinks.
    '';
    test = ./test-skill-companion-store-hardlinks.mjs;
    upstream = null;
    upstreamStatus = "not reported";
    removeWhen = "The pinned OpenClaw release accepts hardlinked companions under immutable skill roots while rejecting symlinks and hardlinks under writable roots.";
  };

  skillDeliveryDescription = {
    patch = ./patch-skill-delivery-description.mjs;
    marker = "openclaw-nix-skill-delivery-description-v1";
    since = "2026.9.8";
    fixes = ''
      Cloud workers: one skill description over the protocol's 1024 characters failed
      the whole catalog, so no worker turn ran. Clamp each description when the
      delivery is built. From 2026.11.5 upstream mangles local names in dist, so the
      anchors match the builder's shape with any identifiers there; each shape must
      still occur exactly once. On 2026.11.10 the compact object still carries
      description, revision and files in that order. From 2026.12.9 files is built
      inline (`files:<bundle>.files.map(...)`), so that release on uses its own anchor.

      Not covered, as before: the copies of prepareSkillResourceDelivery in
      dist/worker/worker-chunk-*.mjs and, through 2026.11.9, sqlite-store.worker.mjs (reached only with
      librarySelections, whose bundle imports already refuse long descriptions).
    '';
    test = ./test-skill-delivery-description.mjs;
    upstream = null;
    upstreamStatus = "not reported";
    removeWhen = "Upstream clamps or validates descriptions per skill.";
  };

  codexCyberAccessProgram = {
    patch = ./patch-codex-cyber-access-program.mjs;
    marker = "openclaw-nix-codex-cyber-access-program-v1";
    since = "2026.10.4";
    fixes = ''
      Codex: OpenAI retired the gpt-daybreak-blue-latest / -red-latest aliases on
      2026-10-28 and made Daybreak a per-request choice. Through 2026.11.4 OpenClaw
      never sends it: turn/start carries cyberAccessProgram "daybreakBlue" for the
      agents listed in OPENCLAW_CODEX_DAYBREAK_BLUE_AGENTS and for the cyber-failover
      retry, the failover default moves to gpt-6-sol, and a plain refusal on that
      model is retried once with Daybreak. From 2026.11.5 upstream sends
      cyberAccessProgram itself and its failover retries the same model with
      daybreak_blue, so only the per-agent default remains. A listed agent's Access
      resolves to daybreak_blue where it would be Standard; a session choice, the
      failover retry and an explicit daybreak_red setting still win. Upstream's own
      setting (params.accessPrograms on the model or agent) would move the turn off
      the Codex runtime, because any authored params entry is a request transport
      override that Codex declares it cannot reproduce.

      Known: on 2026.11.5 a listed agent's native-settings (supervision) turn, which
      has no runtime plan, also requests daybreak_blue; nothing on nova uses
      supervision bindings. 11.5 checks the program's entitlement before turn/start.
      The bundled Codex plugin on 2026.12.1 keeps spaced function bodies and
      identifies its access, harness and failover modules with plain path comments.
    '';
    test = ./test-codex-cyber-access-program.mjs;
    upstream = null;
    upstreamStatus = "not reported (worth reporting: hasAuthoredProviderRequestParams should exempt a valid accessPrograms value, as docs/providers/openai/models.md says native Codex accepts it)";
    removeWhen = ''
      Upstream lets params.accessPrograms.cyber on a Codex-runtime model keep the Codex
      harness (accessPrograms no longer counts as an authored request transport
      override); then set agents.entries.reverser.models."openai/gpt-6-sol".params.accessPrograms.cyber
      = "daybreak_blue" in alinaos and drop the env var.
    '';
  };

  pluginRuntimeOwnerGeneration = {
    patch = ./patch-plugin-runtime-owner-generation.mjs;
    marker = "openclaw-nix-plugin-runtime-owner-generation-v1";
    since = "2026.10.5";
    fixes = ''
      Plugin hooks: the Gateway authenticates an in-process plugin owner and persists
      that authority on the session, but agent admission omitted the owner when it
      selected the run's prepared model-runtime generation. The generation therefore
      contained the model provider but not the initiating plugin's llm_input or
      llm_output hooks. Carry only that authenticated owner into the admitted run's
      prepared registry; generation isolation remains authoritative.

      From 2026.11.5 the bundle renames every local binding, so the patch carries a
      second anchor set for the minified bindings, gated from 2026.11.5. The 11.5
      bundle also decides the configured-workspace fallback in three places
      (readPublishedModelRuntimeSnapshot, projectPublishedModelRuntimeOwner,
      projectNormalizedModelRuntimeOwner). 11.5's new borrowed-generation fast path
      goes through preparedPluginGenerationSupportsSelections and so needs the owner.
      On 2026.12.1 the compact anchors capture the local bindings within six labelled
      source modules in four chunks. The projected fallback occurs twice; each of
      the other thirteen edits occurs once. The admission chunk must import
      normalizeOptionalString or declare it as a top-level function. From 2026.12.6
      admission loads the published runtime through params.context.loadReplyDispatchRuntime
      (2026.12.12 also awaits waitForPendingAgentModel first in the same try block), so
      the owner is declared just before that load, gated from 2026.12.6.
      From 2026.12.15 prepareWorkspacePluginRegistries awaits loadRuntimeRegistry;
      the workspace-owner-load anchor requires and keeps that await while adding the
      authenticated owner to the base plugin IDs. The test exercises the async loader
      and checks that the resolved registry is retained and returned.
    '';
    test = ./test-plugin-runtime-owner-generation.mjs;
    upstream = "https://github.com/openclaw/openclaw/pull/177903";
    upstreamStatus = "PR last checked open on 2026-12-18; 2026.12.15 still omits the authenticated owner at admission";
    removeWhen = "An OpenClaw release carries the authenticated runtime plugin owner into the run-prepared generation.";
  };

  missingPluginAutoInstall = {
    patch = ./patch-missing-plugin-auto-install.mjs;
    marker = "openclaw-nix-missing-plugin-auto-install-v1";
    since = "2026.10.5";
    fixes = ''
      Configured plugins: doctor's repair downloads (npm or ClawHub) every configured
      plugin, channel or provider plugin it cannot discover, and writes the package and
      an install record into the state directory, beside the plugins Nix provides (stray
      records broke merlin once). Every caller goes through the two candidate loops of
      missing-configured-plugin-install (also bundled in a worker chunk and,
      through 2026.11.9, in sqlite-store.worker.mjs):
      - `openclaw doctor --fix`: config repair, plugin convergence before state
        migrations, and the release install backfill. The config overlay runs it, with
        OPENCLAW_NIX_MODE=0, on the first start of each new release;
      - `openclaw update`: post-core plugin convergence;
      - model selection: the codex/copilot runtime repair after `openclaw models set`, a
        provider login (CLI, or the Gateway's models.auth.login) or a promotion claim;
      - plain doctor, doctor lint and the triage after a failed Gateway start read the
        detection loop only. The Gateway's own startup preflight only verifies payloads.
      Upstream nix-openclaw skips the loops only with OPENCLAW_NIX_MODE=1; prod and merlin
      run with 0. Both loops now skip every candidate unless
      OPENCLAW_NIX_ALLOW_RUNTIME_PLUGIN_INSTALL=1. The repair warns "plugin <id> is
      configured but not provided by Nix; add it to the gateway's runtime plugins" and
      reports the plugin failed, as for a failed download, so doctor keeps its config
      entry; detection reports it as not provided by Nix instead of offering an install.
      Recorded installs (updateNpmInstalledPlugins) and `openclaw plugins install` are
      unchanged. On npm 2026.12.20 the patch checks the anchors in both archived
      worker chunks and leaves them intact. Their detection and repair loops can
      still offer and install missing plugins.
    '';
    test = ./test-missing-plugin-auto-install.mjs;
    upstream = null;
    upstreamStatus = "not reported: upstream intends these installs; nix-openclaw disables them only with OPENCLAW_NIX_MODE=1";
    removeWhen = "Upstream (or nix-openclaw) can turn configured-plugin auto-install off independently of Nix mode, or these gateways run with OPENCLAW_NIX_MODE=1.";
  };

  mcpOAuthIssuerBinding = {
    patch = ./patch-mcp-oauth-issuer-binding.mjs;
    marker = "openclaw-nix-mcp-oauth-issuer-binding-v1";
    since = "2026.10.5";
    fixes = ''
      MCP OAuth (CVE-2026-104850, GHSA-6qxp-vccf-f47h): @modelcontextprotocol/sdk
      stamps the client information and tokens it saves with their authorization
      server (`issuer`) and discards a stamped value read back for another server, but
      still presents an unstamped one, saved by an earlier SDK, to whichever server
      discovery names. OpenClaw's provider (dist/mcp-oauth-*.mjs, its worker-chunk
      copy and, through 2026.11.9, sqlite-store.worker.mjs) handed stored values
      to the SDK unchanged. Its clientInformation() and
      tokens() now read a value without an issuer as absent: a login registers again
      and stores stamped values (OpenClaw's store keeps the SDK's stamp), and a
      gateway refresh fails with `MCP server "<server>" requires OAuth authorization.
      <sign-in hint>` (before 2026.11.5: "... Run openclaw mcp login <server>")
      instead of registering in the background. A fresh access token still goes to
      its own MCP server until it expires. Servers whose credentials predate the stamp
      need `openclaw mcp logout <server>` and then `openclaw mcp login <server>` once
      (login alone returns early while the old access token is unexpired); both run
      only with the gateway stopped, so on a running gateway use the Control UI's
      Settings, MCP sign-in. On nova (2026-10-22) every prod MCP OAuth store is
      already stamped.

      From 2026.11.5 the provider calls @modelcontextprotocol/client 2.x auth()
      (SEP-2352). It also uses an unstamped value: it warns, stamps the value with the
      issuer it resolved (metadata.issuer, else the AS URL) and refreshes or registers
      with it. Upstream's new bindTokensIssuer mutation only binds OpenClaw's own
      tokensAuthorizationServerUrl, and only when discoveryState exists, so this
      hotfix is still needed. The 11.5 tokens() has a refreshClaim guard before its
      return, and the patch anchors past it. On 2026.11.10 the test calls auth
      through the client's public export and follows the re-export to verify the
      issuer binding in its defining chunk.

      Fixed upstream in 2026.12.13 (#217676, e950b2a7dd): the provider reads a client
      or token set without an issuer as absent (hasMcpOAuthIssuer), and also checks it
      in state(), the credentials status projection and reauth. From 2026.12.13 the
      patch writes its receipt with upstreamNative and changes nothing (its tokens()
      anchor no longer matches), and the test runs the same scenarios on upstream's
      provider copies, without the marker or the reverted baseline.
    '';
    test = ./test-mcp-oauth-issuer-binding.mjs;
    upstream = "https://github.com/openclaw/openclaw/pull/217676";
    upstreamStatus = "fixed in 2026.12.13 (e950b2a7dd); patched through 2026.12.12";
    removeWhen = "The release table has no release below 2026.12.13: then drop the patch and keep the test as a check on upstream's binding (patch = null).";
  };

  # Not a patch: a check on the final tree, rerun after a plugin graft.
  bundledPluginIdentity = {
    patch = null;
    marker = null;
    since = "2026.12.20";
    fixes = ''
      Bundled plugins: OpenClaw hashes a bundled plugin's files and refuses a link among
      them. The plugin still loads, with only a warning, but the system agent and Model
      Setup reject its models. The npm gateway copies in plugin packages whose entries
      are links (packages/gateway-upstream/bundle-plugin.mjs replaces them); the build
      fails if any bundled plugin, a grafted one included, has no identity.
    '';
    test = ./test-bundled-plugin-identity.mjs;
    upstream = null;
    upstreamStatus = "not an upstream bug: how openclaw-nix bundles the plugin packages";
    removeWhen = "OpenClaw no longer computes an identity for bundled plugins.";
  };

  # Not a patch: a check on the final tree, rerun after a plugin graft.
  mcpSdkFloor = {
    patch = null;
    marker = null;
    since = "2026.10.5";
    fixes = ''
      MCP OAuth (CVE-2026-104850, GHSA-6qxp-vccf-f47h): the build fails if any copy of
      @modelcontextprotocol/sdk in the final tree is older than 1.31.0, the line that
      binds saved OAuth client information and tokens to their authorization server and
      that mcpOAuthIssuerBinding (through 2026.12.12) and upstream's hasMcpOAuthIssuer
      check (from 2026.12.13) rely on. A copy is any node_modules/@modelcontextprotocol/sdk
      package: the pnpm store, plugin node_modules under dist/extensions and
      dist-runtime/extensions, and grafted plugins, following module links out of the
      tree. 2026.10.5 ships 1.32.0 (2026.9.x shipped 1.30.0, without the binding).
      It now also requires every @modelcontextprotocol/client copy to be 2.3.1 or
      later (the version qualified for 2026.11.5, whose MCP OAuth provider calls it),
      and fails if a package the tree's package.json depends on, sdk or client, has no
      copy, so a layout change is caught. 2026.12.1 ships client 2.4.0 and sdk 1.32.2.
      Bundled copies carry no version; the ones OpenClaw's provider calls are checked
      by test-mcp-oauth-issuer-binding.mjs.
    '';
    test = ./test-mcp-sdk-floor.mjs;
    upstream = null;
    upstreamStatus = "not applicable: a floor on a dependency, not an upstream bug";
    removeWhen = "OpenClaw's lockfile itself requires @modelcontextprotocol/sdk >= 1.31.0 and @modelcontextprotocol/client >= 2.3.1 for every package that depends on them; until then raise the floor for a later SDK advisory rather than drop it.";
  };

  spawnTargetOwnedMcp = {
    patch = ./patch-spawn-target-owned-mcp.mjs;
    marker = "openclaw-nix-spawn-target-owned-mcp-v1";
    since = "2026.10.8";
    fixes = ''
      sessions_spawn: a child inherits the requester's explicit deny list and, under a
      restrictive profile such as "coding", the concrete names of the requester's own
      tools, which never include MCP tools. A host that keeps an MCP server to one agent
      (codex.agents plus a `<server>__*` deny on every other agent) therefore gave a
      child of that agent none of it: on nova a DISSECT spawned by main had none of its
      88 REA tools, while sessions_send to DISSECT's own session had all of them. For a
      cross-agent spawn by the owner (not sender-restricted), servers the config scopes
      to the target and not to the requester follow the target agent: their
      `<server>__*` deny is not inherited and they join an inherited allowlist. The
      target agent's own tool policy still applies; everything else is inherited as
      before. Hidden children and visible sessions both.

      From 2026.11.5 upstream's build shortens local names and spawnSubagentDirect
      first applies a plugin subagent profile into a const ctx; the patch captures the
      shortened names, makes that binding a let, and never releases a server the
      profile denies. A rewritten hidden-spawn context keeps the parent's execution
      identity (upstream keys it on the context object), which the earlier object copy
      dropped. Not covered, as before: the copies of spawnSubagentDirect and
      maybeSpawnVisibleSession in dist/worker/ (a spawn from a turn on a cloud worker).
      From 2026.11.6 upstream splits the spawn code: the hidden path is in
      subagent-spawn-*.mjs, which imports only readParentExecutionIdentity, and the
      visible path in sessions-spawn-visible-*.mjs; the hidden chunk's import of the
      execution-identity carrier gains its write half (withParentExecutionIdentity). Tool
      inheritance is unchanged upstream.

      From 2026.11.10 the dist is compacted (no whitespace inside code): a compact
      branch matches the same anchors with every name captured, puts the injected
      hidden statement and the rewritten visible policy on their own lines, and checks
      that the visible path's config, requester and target are each declared once before
      the call site (compacted code reuses short names in inner scopes, so the spaced
      rebinding check would refuse valid output). The test also checks the hidden
      path's const-to-let edit, which only fails at run time. 11.10's new independent
      sessions_create spawn goes through the same visible path. From 2026.12.1 the
      visible policy also carries upstream's telegramPostingRestrictions (kept as upstream
      reads it, from the spawn options) and its delegated policy is a member expression
      (P.policy); the compact branch accepts both.
      From 2026.12.15 visible spawns read the inherited deny list from the prepared
      delegation, which can append fallback denies. The patch matches the preparation
      and the policy together and filters the prepared list, keeping the grant and
      Telegram restrictions intact. Hidden spawns already rewrite the context before
      delegation.
    '';
    test = ./test-spawn-target-owned-mcp.mjs;
    upstream = null;
    upstreamStatus = "not reported: upstream keeps a child within its requester by design. 2026.10.10 adds an operator grant, agents.entries.<id>.subagents.delegateToolsTo, that waives the requester's own tools.deny for named native targets, but only for deny-only requesters on a Gateway-native surface (an inherited allowlist refuses the spawn), and it waives the whole local deny, not only the target's MCP servers. 2026.12.1: still inherits ctx.inheritedToolAllowlist/Denylist unchanged. 2026.12.15 adds delegateToolsWithoutOwnAllowlist (openclaw/openclaw#218452), which waives a requester-local tools.allow for named targets, but a restrictive profile such as coding still refuses the grant, and it has no per-MCP-server filter";
    removeWhen = "Upstream lets a cross-agent child keep the target agent's own scoped MCP servers (or the host moves to delegateToolsTo and its restrictions fit), or nova stops scoping MCP servers to single agents.";
  };

  crabboxNoManagedFallback = {
    patch = ./patch-crabbox-no-managed-fallback.mjs;
    marker = "openclaw-nix-crabbox-no-managed-fallback-v1";
    since = "2026.12.3";
    fixes = ''
      Crabbox: when the configured binary's `--version` probe is below the plugin's
      CRABBOX_MIN_VERSION (0.83.2 on 2026.12.3, 0.85.1 on 2026.12.12) or fails,
      ensureManagedCrabboxBinary runs something else: PATH discovery (fallbackBinary),
      a managed Crabbox cached under <state>/tools/crabbox/<version>/, or upstream's
      release downloaded from GitHub into that directory. Every runtime caller goes
      through it (the cloud-worker provider's binary resolver, the sandbox backend,
      `openclaw crabbox model-run`, the CLI runtime's lazy delegate). nova's prod on
      2026.12.3 logged 'Crabbox configured binary "/run/current-system/sw/bin/crabbox-aws-guarded"
      was not used (probe status "outdated": version 0.67.0 ...); using managed binary
      ".../tools/crabbox/0.83.2/linux-amd64/crabbox"', which bypasses alinaos's guarded
      wrapper (account, AMI, subnet, security group, CIDR and SSH-port checks, no static
      credentials, single-instance and lease guards) and alina-team's crabbox patches.

      The patch throws right after the preferred probe, with upstream's own wording
      plus the reason ('Crabbox configured binary "<path>" was not used (probe status
      ...); this Nix-deployed gateway runs only the Crabbox it is configured with ...'),
      before any fallback probe, cache lookup or download. No escape hatch. doctor's
      crabbox/cloud-worker-profiles check is the other unattended install path (its
      repair installs the managed binary, and the config overlay runs `doctor --fix` on
      the first start of each release): detection no longer probes (executes) a cached
      managed binary and so no longer passes a profile because of one, its finding and
      fix hint say the gateway refuses the binary, and the repair returns skipped with
      that reason. Left as is: findManagedCrabboxBinary and installManagedBinary stay
      defined (only the dead tail of ensureManagedCrabboxBinary reaches them), and an
      operator can still point a profile's settings.binary at any executable, including
      an old managed download in the state directory. One implementation chunk
      (dist/crabbox-managed-binary-*.mjs, no worker copy on 2026.12.3 or 2026.12.12);
      cli-runtime-api-*.mjs and a second crabbox-managed-binary-*.mjs only re-export or
      lazily delegate to it, which the patch checks.
    '';
    test = ./test-crabbox-no-managed-fallback.mjs;
    upstream = null;
    upstreamStatus = "not reported: upstream intends the managed fallback; 2026.12.12 still falls back to the deployment, the cache and a download";
    removeWhen = "Upstream can turn the managed Crabbox fallback and download off (a config switch or Nix mode that operators control), or these gateways stop running the crabbox plugin.";
  };

  bootCheckSilentReply = {
    patch = ./patch-boot-check-silent-reply.mjs;
    marker = "openclaw-nix-boot-check-silent-reply-v1";
    since = "2026.12.20";
    fixes = ''
      The bundled boot-md hook tells the agent to end with NO_REPLY when nothing needs
      attention, but starts the turn as an ordinary command, whose reply is
      "result-required", so NO_REPLY counts as a missing answer. On the Codex harness
      the recovery step then fails too: the hook stores no prompt
      (suppressPromptPersistence) while a transcript recorder exists, so the evidence is
      rejected (provenance_rejected, "Codex settled-turn finalization context is
      unavailable") and the whole check runs again on the fallback model. On nova this
      was every such failure logged since 2026-11-06. The patch passes
      replyExpectation "optional" with the hook's agent command. Left as is: the evidence
      rule itself, which other turns with an unstored prompt can still hit.
    '';
    test = ./test-boot-check-silent-reply.mjs;
    upstream = null;
    upstreamStatus = "not reported; openclaw/openclaw#195397 (open) is the same reply rule for runs started over the gateway. src/gateway/boot.ts on main still passes no expectation (checked 2026-12-26)";
    removeWhen = "Upstream's boot check passes an optional reply expectation, or its turns accept NO_REPLY.";
  };
}
