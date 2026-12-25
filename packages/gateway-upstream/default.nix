# Upstream nix-openclaw's gateway, assembled from OpenClaw's published npm
# package instead of compiled from source, with the attributes our layers read
# (packages/hotfix, custom, state-fence, the workstation module).
#
# How this tree differs from packages/gateway, for a layer over it:
# - `lib/openclaw` is a link to `lib/node_modules/openclaw`, with OpenClaw's
#   dependencies beside it (npm's hoisted layout, no pnpm virtual store);
# - there is no `dist-runtime`, as in the npm package itself;
# - the npm package carries 83 of the 187 plugins the source build bundles; the
#   rest (Codex and the chat channels among them) are npm packages of their own.
#   `bundledPlugins` adds the ones a host needs trusted, from the release's lock
#   set, as real directories under dist/extensions like upstream's own acpx: so
#   discovery trusts them, the Codex hotfixes find theirs and no instance needs a
#   load path for them.
{
  lib,
  stdenvNoCC,
  fetchFromGitHub,
  openclawNix,
}: let
  inherit (openclawNix) release runtimePluginLocks buildRuntimePlugin;
  source = (import ../../releases.nix).${release.current};
  pin = source.upstreamGateway;
  hash = builtins.replaceStrings ["+" "/" "="] ["%2B" "%2F" "%3D"] pin.narHash;
  upstream = builtins.getFlake "github:openclaw/nix-openclaw/${pin.rev}?narHash=${hash}";
  upstreamPackages = upstream.packages.${stdenvNoCC.hostPlatform.system};
  gateway = upstreamPackages.openclaw-gateway;
  # The hotfixes need files the npm package omits. Fetch the pristine source
  # directly so the npm gateway never has to evaluate our source recipe.
  upstreamSource = fetchFromGitHub {
    owner = "openclaw";
    repo = "openclaw";
    inherit (source) rev;
    hash = source.sourceHash;
  };
  # Plugins nova needs trusted that npm leaves out (prod and merlin). No
  # openclaw peer link here: these live inside the gateway itself.
  bundledPlugins =
    lib.genAttrs ["codex" "discord" "google-meet" "slack" "typesafe" "whatsapp" "brave" "firecrawl" "zai"]
    (id: buildRuntimePlugin {openclawPackage = null;} runtimePluginLocks.${id});
in
  assert lib.assertMsg (gateway.version == release.current)
  "openclaw-nix: upstream's gateway is ${gateway.version}, release.nix is ${release.current}";
  assert lib.assertMsg (gateway.passthru.pinnedRev == source.rev)
  "openclaw-nix: upstream's gateway is from ${gateway.passthru.pinnedRev}, releases.nix pins ${source.rev}";
    gateway.overrideAttrs (old: {
      installPhase = ''
        ${old.installPhase}
        root="$out/lib/openclaw"
        ${lib.concatStrings (lib.mapAttrsToList (id: plugin: ''
            if [ -e "$root/dist/extensions/${id}" ]; then
              echo "gateway-upstream: the npm package bundles ${id} now; drop it from the list" >&2
              exit 1
            fi
            cp -a ${plugin} "$root/dist/extensions/${id}"
            chmod -R u+w "$root/dist/extensions/${id}"
            ${upstreamPackages.nodejs_24}/bin/node ${./bundle-plugin.mjs} "$root" ${id}
          '')
          bundledPlugins)}
        # upstream's manifest-only index: next to the npm package's own
        # pnpm-workspace.yaml and src/, it makes OpenClaw take this tree for a source
        # checkout (bundled-dir.ts isSourceCheckoutRoot). Nothing here reads it.
        rm -rf "$root/extensions"
        # Its dist-runtime link to dist goes too: OpenClaw prefers that path when it
        # exists, and its channel loader refuses a path with a link in it, so Slack,
        # WhatsApp and Discord did not load (checks.bundled-channels).
        [ -L "$root/dist-runtime" ]
        rm "$root/dist-runtime"
      '';
      passthru =
        (old.passthru or {})
        // {
          node = upstreamPackages.nodejs_24;
          upstreamVersion = release.current;
          upstreamTag = "v${release.current}";
          upstreamRev = gateway.passthru.pinnedRev;
          releaseChannel = "stable";
          localRevision = "npm";
          inherit upstreamSource;
          upstreamBundledRuntimePlugins = ["acpx"] ++ lib.attrNames bundledPlugins;
          sourcePatches = [];
          sessionIconPicker = false;
          npmPackage = true;
        };
    })
