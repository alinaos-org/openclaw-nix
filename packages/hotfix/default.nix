# Post-build fixes for bugs upstream has not fixed yet, applied to a copy of the
# built gateway tree. A real copy (not symlinks) keeps worker-relative imports
# and bundled-plugin trust boundaries intact; the copy is self-contained
# (../copy-layer.nix).
#
# Each patch-*.mjs checks the exact code it replaces, found exactly once, and a
# matching test-*.mjs exercises the result; a release that moves or fixes that
# code fails the build there. Then drop the patch (upstream fixed it) or
# re-port its anchors (upstream moved it).
{
  lib,
  stdenvNoCC,
  gateway,
  # Bump when the patch set changes for the same gateway.
  revision ? "hotfix.17",
}: let
  # A correction release (2026.7.1-2) is its base release's code, so the patches'
  # release gates read the base.
  upstreamVersion = lib.head (lib.splitString "-" gateway.passthru.upstreamVersion);
  # The gateway's own Node, which the patched tree runs on.
  node = "${gateway.passthru.node}/bin/node";
  root = "$out/lib/openclaw";
  # Keep sibling imports of the worker and skill fixtures beside these scripts.
  mcpClosePatch = "${./.}/${baseNameOf ./patch-mcp-close-rejection.mjs}";
  skillReadPatch = "${./.}/${baseNameOf ./patch-skill-read-store-hardlinks.mjs}";
  missingPluginPatch = "${./.}/${baseNameOf ./patch-missing-plugin-auto-install.mjs}";
  mcpOAuthTest = "${./.}/${baseNameOf ./test-mcp-oauth-issuer-binding.mjs}";
  skillTreeTest = "${./.}/${baseNameOf ./test-skill-tree-store-hardlinks.mjs}";
  skillCompanionTest = "${./.}/${baseNameOf ./test-skill-companion-store-hardlinks.mjs}";
  skillReadTest = "${./.}/${baseNameOf ./test-skill-read-store-hardlinks.mjs}";
  copyLayer = import ../copy-layer.nix {inherit lib;};
in
  assert lib.assertMsg (lib.versionAtLeast upstreamVersion "2026.10.1")
  "openclaw-nix hotfixes are qualified from 2026.10.1 (got ${upstreamVersion})";
    stdenvNoCC.mkDerivation {
      pname = "openclaw-gateway";
      version = "${gateway.version}-${revision}";
      dontUnpack = true;
      phases = ["installPhase"];
      # The finished tree leads to no tree it was copied from.
      disallowedRequisites = copyLayer.pathsOf (copyLayer.treesOf gateway);
      installPhase = ''
        ${copyLayer.copyTree gateway}

        # MCP: observe close() rejections so a failed transport close cannot
        # surface as an unhandled rejection and stop the gateway.
        ${node} ${mcpClosePatch} "${root}" "${upstreamVersion}"

        # Shutdown: clamp a stop's hard exit (and, through 2026.10.5, its drain);
        # every restart keeps upstream's budget.
        ${node} ${./patch-stop-budget.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-stop-budget.mjs} "${root}"

        # Cloud workers: make the Nix layout packable as the node bootstrap,
        # give node enrollment its own gateway URL
        # (OPENCLAW_CLOUD_WORKER_GATEWAY_URL), and clamp skill descriptions to the
        # worker protocol's 1024-character limit. Shipped skill trees deliver with
        # Nix-store hard links (upstream's own fix from 2026.12.9; a check, no patch).
        ${node} ${./patch-node-bootstrap-layout.mjs} "${root}" "${gateway.passthru.upstreamSource}" "${upstreamVersion}"
        ${node} ${./patch-cloud-worker-gateway-url.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-cloud-worker-gateway-url.mjs} "${root}"
        ${node} ${skillTreeTest} "${root}"
        # Knowledge's bundled ontology loads when hardlinked (upstream's own fix
        # from 2026.12.3; a check, no patch).
        ${node} ${./test-knowledge-bundled-ontology-hardlinks.mjs} "${root}"
        ${node} ${./patch-skill-companion-store-hardlinks.mjs} "${root}" "${upstreamVersion}"
        ${node} ${skillCompanionTest} "${root}"
        # Read tool (2026.12.9 on): a hardlinked file under a skill root in the
        # immutable Nix store reads; writable skill roots keep the refusal.
        ${node} ${skillReadPatch} "${root}" "${upstreamVersion}"
        ${node} ${skillReadTest} "${root}"
        ${node} ${./patch-skill-delivery-description.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-skill-delivery-description.mjs} "${root}"
        ${node} ${./test-node-bootstrap-layout.mjs} "${root}"
        # Every bundled plugin has an identity (a check, no patch).
        ${node} ${./test-bundled-plugin-identity.mjs} "${root}"

        # Codex: listed agents (OPENCLAW_CODEX_DAYBREAK_BLUE_AGENTS) request Daybreak
        # Blue per turn; through 2026.11.4 also the cyber-failover retry and its
        # gpt-6-sol default, which 2026.11.5 does natively.
        ${node} ${./patch-codex-cyber-access-program.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-codex-cyber-access-program.mjs} "${root}"

        # Plugin-owned runs: carry the authenticated initiating plugin into the
        # run's prepared generation without widening generation-scoped hooks.
        ${node} ${./patch-plugin-runtime-owner-generation.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-plugin-runtime-owner-generation.mjs} "${root}" ${./patch-plugin-runtime-owner-generation.mjs}

        # Configured plugins: never download a configured plugin that Nix does not
        # provide (doctor --fix, update, model selection); report it instead.
        # OPENCLAW_NIX_ALLOW_RUNTIME_PLUGIN_INSTALL=1 restores upstream's installs.
        ${node} ${missingPluginPatch} "${root}" "${upstreamVersion}"
        ${node} ${./test-missing-plugin-auto-install.mjs} "${root}"

        # MCP OAuth: a saved client or token set without the authorization
        # server's issuer stamp reads as absent (CVE-2026-104850), so it is never
        # presented to an authorization server the SDK cannot bind it to.
        ${node} ${./patch-mcp-oauth-issuer-binding.mjs} "${root}" "${upstreamVersion}"
        ${node} ${mcpOAuthTest} "${root}"
        # Every @modelcontextprotocol/sdk copy has that binding (1.31.0 or later), and
        # every @modelcontextprotocol/client copy is 2.3.1 or later.
        ${node} ${./test-mcp-sdk-floor.mjs} "${root}"

        # sessions_spawn: an owner's cross-agent child gets the MCP servers the config
        # scopes to the target agent (codex.agents) and not to the requester, instead of
        # losing them to the requester's inherited deny and allowlist.
        ${node} ${./patch-spawn-target-owned-mcp.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-spawn-target-owned-mcp.mjs} "${root}"

        # Crabbox: run only the configured Crabbox. A configured binary below the
        # plugin's floor (or one whose version probe fails) is refused, never replaced
        # by PATH discovery, a cached managed Crabbox or a download from GitHub; doctor
        # neither runs the cached one nor installs one.
        ${node} ${./patch-crabbox-no-managed-fallback.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-crabbox-no-managed-fallback.mjs} "${root}"

        # Boot check: accept the NO_REPLY its prompt asks for, instead of running the
        # check again on the fallback model.
        ${node} ${./patch-boot-check-silent-reply.mjs} "${root}" "${upstreamVersion}"
        ${node} ${./test-boot-check-silent-reply.mjs} "${root}"
      '';
      passthru =
        (gateway.passthru or {})
        // {
          hotfixes = {
            mcpCloseRejection = "openclaw-mcp-observe-close-rejection-v1";
            stopBudget = "openclaw-nix-stop-budget-v1";
            nodeBootstrapLayout = "openclaw-nix-node-bootstrap-layout-v1";
            cloudWorkerGatewayUrl = "openclaw-nix-cloud-worker-gateway-url-v1";
            skillCompanionStoreHardlinks = "openclaw-nix-skill-companion-store-hardlinks-v1";
            skillReadStoreHardlinks = "openclaw-nix-skill-read-store-hardlinks-v1";
            skillDeliveryDescription = "openclaw-nix-skill-delivery-description-v1";
            codexCyberAccessProgram = "openclaw-nix-codex-cyber-access-program-v1";
            pluginRuntimeOwnerGeneration = "openclaw-nix-plugin-runtime-owner-generation-v1";
            missingPluginAutoInstall = "openclaw-nix-missing-plugin-auto-install-v1";
            mcpOAuthIssuerBinding = "openclaw-nix-mcp-oauth-issuer-binding-v1";
            spawnTargetOwnedMcp = "openclaw-nix-spawn-target-owned-mcp-v1";
            crabboxNoManagedFallback = "openclaw-nix-crabbox-no-managed-fallback-v1";
            bootCheckSilentReply = "openclaw-nix-boot-check-silent-reply-v1";
          };
          # Layers that change dist/extensions afterwards (a plugin graft)
          # rerun these on their final tree.
          hotfixTests = {
            nodeBootstrapLayout = ./test-node-bootstrap-layout.mjs;
            bundledPluginIdentity = ./test-bundled-plugin-identity.mjs;
            cloudWorkerGatewayUrl = ./test-cloud-worker-gateway-url.mjs;
            skillTreeStoreHardlinks = skillTreeTest;
            knowledgeBundledOntologyHardlinks = ./test-knowledge-bundled-ontology-hardlinks.mjs;
            skillCompanionStoreHardlinks = skillCompanionTest;
            skillReadStoreHardlinks = skillReadTest;
            skillDeliveryDescription = ./test-skill-delivery-description.mjs;
            codexCyberAccessProgram = ./test-codex-cyber-access-program.mjs;
            pluginRuntimeOwnerGeneration = ./test-plugin-runtime-owner-generation.mjs;
            missingPluginAutoInstall = ./test-missing-plugin-auto-install.mjs;
            mcpOAuthIssuerBinding = mcpOAuthTest;
            mcpSdkFloor = ./test-mcp-sdk-floor.mjs;
            spawnTargetOwnedMcp = ./test-spawn-target-owned-mcp.mjs;
            crabboxNoManagedFallback = ./test-crabbox-no-managed-fallback.mjs;
            bootCheckSilentReply = ./test-boot-check-silent-reply.mjs;
          };
          # What each patch fixes, its test, upstream status and removal condition.
          hotfixRegister = import ./register.nix;
          unpatchedGateway = gateway;
          # A later layer that changes the tree (a plugin graft) can extend this
          # copy instead of making another one.
          copyLayerOf = gateway;
        };
      meta = gateway.meta or {};
    }
