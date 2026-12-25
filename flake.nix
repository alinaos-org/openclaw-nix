{
  description = "Current OpenClaw releases on Nix: npm and source gateways with a single-release package set";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    # Our nix-openclaw (alinaos-org's, started from upstream's and diverging as
    # we need): the gateway's source recipe (nix/gateway-recipe), the CLI tool
    # bundle, the runtime-plugin builder and the Home Manager module, which types
    # each instance's config with this release's options (openclawConfigOptionsFile,
    # pins/openclaw-config-options.nix). Its own OpenClaw pin is replaced by ours.
    nix-openclaw = {
      url = "github:alinaos-org/nix-openclaw/openclaw-nix";
      inputs.nixpkgs.follows = "nixpkgs";
      inputs.nix-openclaw-tools.follows = "nix-openclaw-tools";
    };
    # The CLI tools and the bundled plugins' flakes (alinaos-org's, updated from
    # each tool's own releases). nix-openclaw follows this input, so this lock
    # picks the tools version; release-watch moves it with every release.
    nix-openclaw-tools.url = "github:alinaos-org/nix-openclaw-tools";
    # Secrets for the starter template (templates/workstation, `init`): a laptop's
    # flake follows this input, and checks.starter decrypts with it.
    sops-nix = {
      url = "github:Mic92/sops-nix";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs = {
    self,
    nixpkgs,
    nix-openclaw,
    nix-openclaw-tools,
    sops-nix,
  }: let
    lib = nixpkgs.lib;
    systems = ["x86_64-linux"];
    forAllSystems = lib.genAttrs systems;

    # The package set overlay, parameterised for consumers that customise the
    # gateway or trim the CLI bundle: (mkOverlay { sharedBuild = true; customize = ...; }).
    # mkPackageSetOverlay leaves out nix-openclaw's overlay, for consumers
    # that already apply it.
    mkPackageSetOverlay = args: import ./overlay.nix {inherit nix-openclaw self;} args;
    mkOverlay = args:
      lib.composeManyExtensions [
        nix-openclaw.overlays.default
        (mkPackageSetOverlay args)
      ];

    # The openclaw-upgrade skill (skills/openclaw-upgrade) with a host profile's files
    # added: references/host.md, scripts/host.env and host-only scripts. A profile
    # may add files, never replace the skill's own.
    mkUpgradeSkill = {
      pkgs,
      hostProfile ? null,
    }:
      pkgs.runCommand "openclaw-upgrade-skill" {} (''
          cp -r ${./skills/openclaw-upgrade} "$out"
          chmod -R u+w "$out"
        ''
        + lib.optionalString (hostProfile != null) ''
          while IFS= read -r -d "" f; do
            if [ -e "$out/$f" ]; then
              echo "openclaw-upgrade: the host profile may add files, not replace $f" >&2
              exit 1
            fi
            install -D -m "$(stat -c %a "${hostProfile}/$f")" "${hostProfile}/$f" "$out/$f"
          done < <(cd ${hostProfile} && find . -type f -printf '%P\0')
          test -f "$out/references/host.md" || {
            echo "openclaw-upgrade: the host profile has no references/host.md" >&2
            exit 1
          }
        '');

    # Nix config plus a Control UI that can save (packages/config-overlay):
    # cli, prepareConfig, sync, defaultPolicy.
    mkConfigOverlay = pkgs: pkgs.callPackage ./packages/config-overlay {};

    hasNpm = (import ./releases.nix).${self.lib.release.current} ? upstreamGateway;
    pkgsFor = system: upstreamGateway:
      import nixpkgs {
        inherit system;
        overlays = [(mkOverlay {inherit upstreamGateway;})];
      };
    gatewayPackages = pkgs: {
      gateway = pkgs.openclaw-gateway;
      gateway-hotfixed = pkgs.openclawNix.hotfix pkgs.openclaw-gateway;
      openclaw = pkgs.openclaw;
      desktop = pkgs.openclaw-desktop;
      # Every runtime plugin at the release (CI builds them all).
      runtime-plugins = pkgs.linkFarm "openclaw-runtime-plugins" (map (name: {
          inherit name;
          path = pkgs.openclawRuntimePlugins.${name};
        })
        pkgs.openclawNix.runtimePluginIds);
    };

    # nix-openclaw's own checks (its lib.mkChecks) on this release: its Home
    # Manager module typed with our options and evaluated over our package set,
    # its lock checker on our runtime-plugin locks, and its script tests. None
    # builds OpenClaw; the module checks are evaluation-time assertions.
    nixOpenclawChecks = pkgs: let
      release = import ./release.nix;
      source = (import ./releases.nix).${release.current};
      evidenceZip = ./pins + "/dependency-evidence/openclaw-${release.current}-dependency-evidence.zip";
    in
      lib.mapAttrs' (name: lib.nameValuePair "nix-openclaw-${name}") (nix-openclaw.lib.mkChecks {
        inherit pkgs;
        openclawConfigOptionsFile = self.lib.configOptionsFile;
        runtimePluginLockDir = ./pins/runtime-plugin-locks;
        allowedEvidenceOverrideHashes = lib.optional (builtins.pathExists evidenceZip) (builtins.convertHash {
          hash = builtins.hashFile "sha256" evidenceZip;
          hashAlgo = "sha256";
          toHashFormat = "sri";
        });
        # The source the locks were generated from (scripts/generate-plugin-locks.sh).
        openclawSourceInfo = {
          releaseTag = "v${release.current}";
          releaseVersion = release.current;
          # The release's package.json version, which a correction release keeps at
          # its base: the generator recorded it in the lock report.
          inherit (lib.importJSON ./pins/runtime-plugin-locks/report.json) runtimePluginVersion;
          inherit (source) rev;
          hash = source.sourceHash;
        };
        # The plugins from the lock set that alinaos's nova loads (prod and
        # merlin, 2026-10-22; its own buzz, fusion and in-house plugins are not
        # from the lock set): a release that stops supporting one fails here,
        # not on the host.
        requiredRuntimePluginIds = ["acpx" "brave" "codex" "firecrawl" "kimi" "moonshot" "qwen" "tavily" "voyage" "zai"];
      });

    # Only checks that exercise the selected gateway run on both package sets.
    mkChecks = checksFor:
      forAllSystems (system: let
        npm = checksFor system true;
        both = ["single-release" "hotfix-register" "state-fence" "customize" "copy-layers" "bundled-channels" "skills-watch-eacces" "nixos-module" "workstation"];
      in
        checksFor system false
        // nixOpenclawChecks (pkgsFor system false)
        // lib.optionalAttrs hasNpm (lib.mapAttrs' (name: lib.nameValuePair "${name}-npm") (lib.getAttrs both npm)));
  in {
    lib = {
      inherit mkOverlay mkPackageSetOverlay mkUpgradeSkill mkConfigOverlay;
      release = import ./release.nix;
      # The workstation module with its options at another path, for a host
      # that keeps its own namespace.
      # The typed OpenClaw config options for the current release
      # (scripts/generate-config-options.sh); nix-openclaw's Home Manager module
      # takes it as `_module.args.openclawConfigOptionsFile`.
      configOptionsFile = ./pins/openclaw-config-options.nix;
      # The environment variables an OpenClaw config reads, sorted
      # (modules/workstation/env-references.nix); each workstation instance's
      # requiredEnvironment starts from it.
      envReferencesOf = import ./modules/workstation/env-references.nix lib;
      mkWorkstationModule = {
        optionPath ? ["services" "openclaw" "workstation"],
      }:
        import ./modules/workstation/module.nix {inherit self nix-openclaw optionPath;};
    };

    overlays.default = mkOverlay {};

    # nix-openclaw's Home Manager module (programs.openclaw) with this release's
    # typed config options (lib.configOptionsFile); on its own it has none and
    # stops evaluation. Apply overlays.default to the module's pkgs too, so the
    # gateway, CLI and runtime plugins are this release's.
    homeManagerModules.openclaw = {
      imports = [nix-openclaw.homeManagerModules.openclaw];
      _module.args.openclawConfigOptionsFile = self.lib.configOptionsFile;
    };
    # programs.openclaw.instances.<name>.configOverlay, for the module above.
    homeManagerModules.configOverlay = import ./modules/home-manager/config-overlay.nix {inherit self;};
    # Gateways as system services with their own users, state and hardening, for
    # servers (modules/nixos/openclaw.nix).
    nixosModules.openclaw = import ./modules/nixos/openclaw.nix {inherit self;};
    nixosModules.default = self.nixosModules.openclaw;
    # Gateways as systemd user units of one desktop user, over nix-openclaw's
    # Home Manager module, for workstations (modules/workstation/module.nix).
    nixosModules.workstation = self.lib.mkWorkstationModule {};

    # One person's NixOS laptop with an OpenClaw gateway as their user unit. Fill it
    # in with `nix run github:alinaos-org/openclaw-nix#init -- <dir>`, which also
    # creates the encrypted secrets (README, "A teammate's laptop").
    templates.workstation = {
      path = ./templates/workstation;
      description = "One person's NixOS laptop with an OpenClaw gateway (fill it in with the init app)";
    };
    templates.default = self.templates.workstation;

    apps = forAllSystems (system: {
      init = {
        type = "app";
        program = lib.getExe self.packages.${system}.init;
      };
    });

    packages = forAllSystems (system: let
      pkgs = pkgsFor system false;
      npm = gatewayPackages (pkgsFor system true);
    in
      gatewayPackages pkgs
      // {
        default = pkgs.openclaw-gateway;
        upgrade-skill = mkUpgradeSkill {inherit pkgs;};
        # A laptop flake from the starter template (packages/init).
        init = pkgs.callPackage ./packages/init {template = ./templates/workstation;};
        # Deprecated: the session menu's Custom icons library (native Control UI plugin),
        # now part of the built-in picker (README, "Session icons").
        session-icons = pkgs.openclawRuntimePlugins.session-icons;
      }
      // lib.optionalAttrs hasNpm {
        # Build the base here, with this flake's locks, even for a host that
        # uses another nixpkgs. The npm overlay selects it for the other layers.
        gateway-npm = pkgs.callPackage ./packages/gateway-upstream {};
        gateway-npm-hotfixed = npm.gateway-hotfixed;
        openclaw-npm = npm.openclaw;
        runtime-plugins-npm = npm.runtime-plugins;
      });

    checks = mkChecks (system: upstreamGateway: let
      pkgs = pkgsFor system upstreamGateway;
      p = self.packages.${system} // gatewayPackages pkgs // {inherit (pkgs.openclawRuntimePlugins) session-icons;};
    in rec {
      # Include the desktop built against this gateway's CLI. Using the default
      # desktop here would also pull a source build into the npm job.
      single-release = pkgs.openclawNix.checkSingleRelease {
        roots = [p.gateway-hotfixed p.openclaw p.desktop p.runtime-plugins];
      };
      # packages/hotfix/register.nix covers every patch and test file, each entry has a
      # test (or the reason there is none), an upstream status and a removal
      # condition, default.nix applies and runs them, and the package advertises
      # exactly the registered markers. An entry with no patch is a check on the
      # final tree: it needs a test, which grafted trees rerun (passthru.hotfixTests),
      # and has no marker. Evaluation fails otherwise.
      hotfix-register = let
        inherit (pkgs) lib;
        register = import ./packages/hotfix/register.nix;
        files = builtins.attrNames (builtins.readDir ./packages/hotfix);
        sorted = lib.sort lib.lessThan;
        named = prefix: sorted (lib.filter (f: lib.hasPrefix prefix f && lib.hasSuffix ".mjs" f) files);
        base = path: baseNameOf (toString path);
        entries = lib.attrValues register;
        patches = lib.filter (e: e.patch != null) entries;
        rerun = map base (lib.attrValues p.gateway-hotfixed.passthru.hotfixTests);
        applied = builtins.readFile ./packages/hotfix/default.nix;
        has = e: field: (e.${field} or null) != null && e.${field} != "";
        problems =
          lib.optional (named "patch-" != sorted (map (e: base e.patch) patches))
          "patch files and register entries differ"
          ++ lib.optional (named "test-" != sorted (map (e: base e.test) (lib.filter (e: e.test != null) entries)))
          "test files and registered tests differ"
          ++ lib.concatLists (lib.mapAttrsToList (name: e:
              lib.optional (e.test == null && !(has e "untested")) "${name}: no test and no reason"
              ++ lib.optional (!(has e "fixes")) "${name}: no description"
              ++ lib.optional (!(has e "removeWhen")) "${name}: no removal condition"
              ++ lib.optional (e.upstream == null && !(has e "upstreamStatus")) "${name}: no upstream status"
              ++ lib.optional (e.patch != null && !(lib.hasInfix "./${base e.patch}" applied)) "${name}: default.nix does not apply it"
              ++ lib.optional (e.patch == null && e.test == null) "${name}: neither a patch nor a test"
              ++ lib.optional (e.patch == null && e.test != null && !(lib.elem (base e.test) rerun)) "${name}: a check without a patch is not rerun on grafted trees (passthru.hotfixTests)"
              ++ lib.optional (e.patch == null && e.marker != null) "${name}: a check without a patch has no marker"
              ++ lib.optional (e.test != null && !(lib.hasInfix "./${base e.test}" applied)) "${name}: default.nix does not run its test")
            register)
          ++ lib.optional (sorted (lib.attrValues p.gateway-hotfixed.passthru.hotfixes) != sorted (map (e: e.marker) patches))
          "the package's passthru.hotfixes and the register's markers differ";
      in
        if problems == []
        then pkgs.runCommand "hotfix-register" {} "touch $out"
        else throw "hotfix register: ${lib.concatStringsSep "; " problems}";
      # The fence refuses implicit and protected state, and runs the gateway
      # for its own host and state directory.
      state-fence = let
        fenced = pkgs.openclawNix.stateFence {
          gateway = p.gateway;
          hostname = "fence-test-host";
          stateDir = "/srv/openclaw-prod";
        };
      in
        pkgs.runCommand "openclaw-state-fence-test" {} ''
          rc=0; ${fenced}/bin/openclaw --version 2>err || rc=$?
          test "$rc" -eq 78 && grep -q 'must both be explicit' err
          rc=0; OPENCLAW_STATE_DIR=/srv/openclaw-prod OPENCLAW_CONFIG_PATH=/srv/openclaw-prod/openclaw.json \
            ${fenced}/bin/openclaw --version 2>err || rc=$?
          test "$rc" -eq 78 && grep -q 'protected production paths' err
          OPENCLAW_STATE_DIR=$TMPDIR/state OPENCLAW_CONFIG_PATH=$TMPDIR/state/openclaw.json HOME=$TMPDIR \
            ${fenced}/bin/openclaw --version | grep -F '${pkgs.openclawNix.packageVersion}'
          touch $out
        '';
      # The customize layer over the current release: a bundled channel that an
      # external plugin replaces (npm may omit the "buzz" channel) and a
      # consumer command.
      customize = pkgs.openclawNix.customize {
        gateway = p.gateway;
        replaceBundledChannels = ["buzz"];
        extraCommands = ''
          test -x "$node" && test -f "$root/dist/index.js"
          test -f "$root/.replace-bundled-channels.json"
          touch "$root/.customize-check"
        '';
      };
      # A layer over a finished tree fails its build if the result still leads
      # to a tree it came from (packages/copy-layer.nix). Evaluation fails if a
      # layer, stacked as a host stacks them, stops naming those trees: the
      # build check would then pass vacuously.
      copy-layers = let
        customized = customize;
        hotfixedCustom = pkgs.openclawNix.hotfix customized;
        fenced = gateway:
          pkgs.openclawNix.stateFence {
            inherit gateway;
            stateDir = "/srv/openclaw-prod";
          };
        problems = lib.concatLists (lib.mapAttrsToList (name: {
          layer,
          earlier,
        }:
          lib.optional (lib.sort lib.lessThan layer.disallowedRequisites != lib.sort lib.lessThan (map toString earlier))
          "${name} does not refuse ${toString (map (t: t.name) earlier)}") {
          customize = {
            layer = customized;
            earlier = [p.gateway];
          };
          hotfix = {
            layer = p.gateway-hotfixed;
            earlier = [p.gateway];
          };
          hotfix-over-customize = {
            layer = hotfixedCustom;
            earlier = [customized p.gateway];
          };
          fence-over-hotfix-over-customize = {
            layer = fenced hotfixedCustom;
            earlier = [customized p.gateway];
          };
          fence-over-source-build = {
            layer = fenced p.gateway;
            earlier = [];
          };
        });
      in
        if problems == []
        then pkgs.runCommand "openclaw-copy-layers" {} "touch $out"
        else throw "copy layers: ${lib.concatStringsSep "; " problems}";
      # The skill assembled with a fixture host profile: frontmatter, script syntax,
      # every relative link and anchor in its documents, and rules a review pinned.
      upgrade-skill = let
        skill = mkUpgradeSkill {
          inherit pkgs;
          hostProfile = ./tests/upgrade-skill-host;
        };
      in
        pkgs.runCommand "openclaw-upgrade-skill-check" {nativeBuildInputs = [pkgs.python3];} ''
          python3 ${./tests/check-upgrade-skill.py} ${skill}
          touch $out
        '';
      # The chat channels load from the bundled tree (tests/bundled-channels.sh).
      bundled-channels = pkgs.runCommand "openclaw-bundled-channels" {} ''
        bash ${./tests/bundled-channels.sh} ${p.gateway-hotfixed}
        touch $out
      '';
      # An unreadable directory appearing in a watched skills root (a NixOS
      # activation re-copying a skill catalog) must not stop the gateway; it stopped
      # all four nova gateways on 2026.11.6 (tests/skills-watch/eacces.mjs).
      skills-watch-eacces = pkgs.runCommand "openclaw-skills-watch-eacces" {} ''
        ${p.gateway-hotfixed.passthru.node}/bin/node ${./tests/skills-watch/eacces.mjs} ${p.gateway-hotfixed}/lib/openclaw
        touch $out
      '';
      # The overlay engine's own tests.
      config-overlay = (mkConfigOverlay pkgs).test;
      # prepareConfig end to end against a scratch state, with a stub openclaw.
      config-overlay-prepare = let
        o = mkConfigOverlay pkgs;
        stub = pkgs.writeShellScriptBin "openclaw" ''
          case "$1" in
            --version) echo "OpenClaw 2026.10.2 (stub)" ;;
            config) ${pkgs.jq}/bin/jq -e '.agents.defaults.thinkingDefault != "bogus"' "$OPENCLAW_CONFIG_PATH" >/dev/null ;;
            doctor) exit 0 ;;
            *) exit 2 ;;
          esac
        '';
        # The sandbox build directory: the state paths are baked in at evaluation.
        state = "/build/config-overlay-test/state";
        prepare = o.prepareConfig {
          name = "test";
          stateDir = state;
          runtimeConfig = "${state}/openclaw-runtime.json";
          package = stub;
          overlayPolicy = o.defaultPolicy;
          migrateOnUpgrade = true;
        };
        # A Nix-only instance that copies its runtime plugins out of the store.
        materializeState = "/build/config-overlay-test/materialize";
        prepareMaterialized = o.prepareConfig {
          name = "test-materialize";
          stateDir = materializeState;
          runtimeConfig = "${materializeState}/openclaw-runtime.json";
          package = stub;
          materializePluginsRoot = "${materializeState}/runtime-plugins";
        };
      in
        pkgs.runCommand "openclaw-config-overlay-prepare-test" {nativeBuildInputs = [pkgs.jq pkgs.findutils];} ''
          if [ "$NIX_BUILD_TOP" != /build ]; then
            echo "skipped: the build directory is $NIX_BUILD_TOP, not /build"
          else
            prepare=${prepare}/bin/openclaw-test-prepare-config state=${state} bash ${./tests/config-overlay/prepare.sh}
            prepare=${prepareMaterialized}/bin/openclaw-test-materialize-prepare-config state=${materializeState} \
              bash ${./tests/config-overlay/materialize.sh}
          fi
          touch $out
        '';
      config-overlay-fold = pkgs.runCommand "openclaw-config-overlay-fold-test" {nativeBuildInputs = [pkgs.jq pkgs.python3];} ''
        fold=${(mkConfigOverlay pkgs).fold} bash ${./tests/config-overlay/fold.sh}
        touch $out
      '';
      # The custom icon library plugin: its own tests run in its build.
      session-icons = p.session-icons;
      # The NixOS module in a VM: a gateway as its own system user, state and logs in
      # their directories, the credential kept out of the unit and the config, the
      # hardened unit's exposure, and a Control UI change that survives a restart.
      nixos-module = pkgs.testers.runNixOSTest {
        name = "openclaw-nixos-module${lib.optionalString upstreamGateway "-npm"}";
        nodes.machine = {pkgs, ...}: {
          imports = [self.nixosModules.openclaw];
          virtualisation.memorySize = 4096;
          virtualisation.cores = 2;
          environment.systemPackages = [pkgs.curl pkgs.jq];
          # The rollback drill's "new release": the same gateway reporting another
          # version, so its first start migrates and snapshots the state.
          specialisation.upgraded.configuration = {config, ...}: {
            services.openclaw.instances.test.package = pkgs.writeShellScriptBin "openclaw" ''
              if [ "''${1:-}" = --version ]; then echo "OpenClaw 2099.1.1 (rollback drill)"; exit 0; fi
              exec ${config.services.openclaw.package}/bin/openclaw "$@"
            '';
          };
          # An OpenAI-compatible model that always answers STUB-OK and logs each request.
          systemd.services.stub-provider = {
            wantedBy = ["multi-user.target"];
            before = ["openclaw-test.service"];
            serviceConfig = {
              ExecStart = "${pkgs.python3}/bin/python3 -I ${./tests/nixos-module/stub-provider.py} /var/lib/stub-provider/requests.jsonl";
              StateDirectory = "stub-provider";
              DynamicUser = true;
            };
          };
          services.openclaw.package = p.gateway-hotfixed;
          services.openclaw.instances.test = {
            port = 18789;
            configOverlay.enable = true;
            sessionIcons = {
              enable = true;
              package = p.session-icons;
            };
            # A store file in the test only; a real host points at a root-only secret.
            credentials = {
              OPENCLAW_GATEWAY_TOKEN = "${pkgs.writeText "gateway-token" "vm-test-token"}";
              STUB_API_KEY = "${pkgs.writeText "stub-api-key" "vm-stub-key"}";
            };
            settings = {
              gateway = {
                mode = "local";
                port = 18789;
                bind = "loopback";
                auth = {
                  mode = "token";
                  token = "$OPENCLAW_GATEWAY_TOKEN";
                };
              };
              models = {
                mode = "merge";
                providers.stub = {
                  baseUrl = "http://127.0.0.1:9999/v1";
                  api = "openai-completions";
                  apiKey = {
                    source = "env";
                    provider = "default";
                    id = "STUB_API_KEY";
                  };
                  models = [
                    {
                      id = "stub-model";
                      name = "Stub";
                      input = ["text"];
                      contextWindow = 32768;
                      maxTokens = 1024;
                      reasoning = false;
                    }
                  ];
                };
              };
              agents.defaults = {
                workspace = "/var/lib/openclaw/test/workspace";
                thinkingDefault = "low";
                model.primary = "stub/stub-model";
              };
            };
          };
        };
        testScript = {nodes, ...}: ''
          import json

          state = "/var/lib/openclaw/test"
          gw = "${nodes.machine.services.openclaw.instances.test.package}/bin/openclaw"

          def openclaw(args):
              # The instance's own user, state and config, as an operator would run it.
              return machine.succeed(
                  f"runuser -u openclaw-test -- env HOME={state} OPENCLAW_STATE_DIR={state} "
                  f"OPENCLAW_CONFIG_PATH={state}/openclaw-runtime.json OPENCLAW_NIX_MODE=1 "
                  f"OPENCLAW_GATEWAY_TOKEN=vm-test-token {gw} {args}"
              )

          machine.wait_for_unit("openclaw-test.service")
          machine.wait_until_succeeds("curl -sf http://127.0.0.1:18789/readyz", timeout=600)

          with subtest("own user, state and file logs"):
              pid = machine.succeed("systemctl show -p MainPID --value openclaw-test").strip()
              machine.succeed(f"test \"$(ps -o user:32= -p {pid})\" = openclaw-test")
              machine.succeed(f"test \"$(stat -c %U:%a {state})\" = openclaw-test:700")
              machine.wait_until_succeeds("ls /var/log/openclaw/test/openclaw-*.log", timeout=120)

          with subtest("the credentials stay out of the unit and the configs"):
              for secret in ["vm-test-token", "vm-stub-key"]:
                  machine.fail(f"grep -q {secret} /etc/systemd/system/openclaw-test.service")
                  machine.fail(f"grep -q {secret} {state}/openclaw.json {state}/openclaw-runtime.json")

          with subtest("hardened"):
              line = machine.succeed("systemd-analyze security openclaw-test.service | tail -1")
              exposure = float(line.split(":")[1].split()[0])
              print(f"exposure {exposure}")
              assert exposure <= 3.0, line

          with subtest("an agent turn reaches the model provider with the instance's credential"):
              # The prompt never names the stub's answer, so only the provider can supply it.
              reply = openclaw("agent --agent main --session-key agent:main:vm-test -m 'Say hello.' --json")
              print(reply)

              def visible(node):
                  if isinstance(node, dict):
                      if "finalAssistantVisibleText" in node:
                          yield node["finalAssistantVisibleText"]
                      for value in node.values():
                          yield from visible(value)
                  elif isinstance(node, list):
                      for value in node:
                          yield from visible(value)

              assert "STUB-OK" in list(visible(json.loads(reply))), reply
              requests = [json.loads(line) for line in machine.succeed("cat /var/lib/stub-provider/requests.jsonl").splitlines()]
              turns = [r for r in requests if r["path"].endswith("/chat/completions")]
              assert turns, requests
              assert all(r["model"] == "stub-model" and r["authorization"] == "Bearer vm-stub-key" for r in turns), turns

          with subtest("the custom icon library is a native Control UI plugin the gateway serves"):
              listed = openclaw("gateway call plugins.controlUi.list --json --timeout 30000 --params '{}'")
              print(listed)
              assert "session-icons" in listed, listed
              assert json.loads(listed)["diagnostics"] == [], listed
              # Loaded from the state directory: the gateway refuses hardlinked store files.
              machine.succeed(
                  f"jq -e --arg r {state}/runtime-plugins/ "
                  f"'.plugins.load.paths | length == 1 and (.[0] | startswith($r))' {state}/openclaw-runtime.json"
              )

          with subtest("an allowed Control UI change survives a restart"):
              machine.succeed("systemctl stop openclaw-test")
              machine.succeed(
                  f"runuser -u openclaw-test -- sh -c "
                  f"'jq \".agents.defaults.thinkingDefault = \\\"high\\\"\" {state}/openclaw-runtime.json > {state}/edit.json "
                  f"&& mv {state}/edit.json {state}/openclaw-runtime.json'"
              )
              machine.succeed("systemctl start openclaw-test")
              machine.wait_until_succeeds("curl -sf http://127.0.0.1:18789/readyz", timeout=600)
              machine.succeed(f"jq -e '.agents.defaults.thinkingDefault == \"high\"' {state}/openclaw-runtime.json")
              machine.succeed(f"jq -e '.entries | length == 1' {state}/config-overlay.json")

          with subtest("rollback: the previous package gets the pre-upgrade state back"):
              base = "${nodes.machine.system.build.toplevel}"
              ready = "curl -sf http://127.0.0.1:18789/readyz"

              def sessions():
                  return openclaw("gateway call sessions.list --json --timeout 30000 --params '{}'")

              def snapshot_count():
                  return int(machine.succeed(f"ls -d {state}/backups/pre-migrate-* | wc -l"))

              base_version = machine.succeed(f"{gw} --version | head -1").strip()
              openclaw("agent --agent main --session-key agent:main:before-upgrade -m 'Say hello.' --json")

              # Upgrade: the new package's first start snapshots the state, then migrates it.
              before = snapshot_count()
              machine.succeed(f"{base}/specialisation/upgraded/bin/switch-to-configuration test")
              machine.wait_until_succeeds(ready, timeout=600)
              assert snapshot_count() == before + 1
              listing = machine.succeed("openclaw-test-restore list")
              print(listing)
              assert f"{base_version} -> OpenClaw 2099.1.1 (rollback drill)" in listing.splitlines()[0], listing
              openclaw("agent --agent main --session-key agent:main:after-upgrade -m 'Say hello.' --json")
              assert "agent:main:after-upgrade" in sessions()

              # Roll back: stop the gateway, restore with the previous generation's command
              # (the newer one's refuses: its package is not the snapshot's), then switch
              # to that generation, which starts the gateway on the restored state.
              machine.succeed("systemctl stop openclaw-test")
              machine.fail("openclaw-test-restore restore latest")
              machine.succeed(f"{base}/sw/bin/openclaw-test-restore restore latest")
              machine.fail("systemctl is-active openclaw-test")
              machine.succeed(f"{base}/bin/switch-to-configuration test")
              machine.succeed("systemctl start openclaw-test")
              machine.wait_until_succeeds(ready, timeout=600)

              # The listener binds before the restored agent database finishes its
              # background inspection (2026.10.5 on), and main's sessions list once
              # it is admitted.
              for _ in range(60):
                  listed = sessions()
                  if "agent:main:before-upgrade" in listed:
                      break
                  machine.sleep(2)
              assert "agent:main:before-upgrade" in listed, listed
              assert "agent:main:after-upgrade" not in listed, listed
              assert machine.succeed(f"cat {state}/.migrated-for-version").strip() == base_version
              # Restored state is marked for this package: the start did not migrate again.
              assert snapshot_count() == before + 1
              # No worker the gateway starts trips the syscall filter.
              # grep reads all of the journal: with -q a match would end it early,
              # journalctl's SIGPIPE would fail the pipeline, and fail() would pass.
              machine.fail("journalctl -b --no-pager | grep 'exited with signal SIGSYS' > /dev/null")
              machine.succeed(f"ls {state}/backups/restore-*/replaced/agents")
        '';
      };
      # The workstation module in a VM: one gateway as a user unit of a desktop
      # user, started at boot through linger, with its secrets from the shared env
      # file, the Custom icons library copied into its state, and one agent turn against a
      # stub model provider; its workspace files, their heartbeat checklist (on a
      # converted 2026.11.5 heartbeat job, against a declared ticking set), and
      # the nightly fold of a Control UI edit into a git commit.
      workstation = pkgs.testers.runNixOSTest {
        name = "openclaw-workstation${lib.optionalString upstreamGateway "-npm"}";
        # The module adds its package-set overlays, as on a real host.
        node.pkgsReadOnly = false;
        nodes.machine = {
          lib,
          pkgs,
          ...
        }: {
          imports = [
            nix-openclaw.inputs.home-manager.nixosModules.home-manager
            self.nixosModules.workstation
          ];
          virtualisation.memorySize = 4096;
          virtualisation.cores = 2;
          environment.systemPackages = [pkgs.curl pkgs.git pkgs.jq];
          users.users.alice.isNormalUser = true;
          home-manager.users.alice.home.stateVersion = "25.11";
          # A test file; a real host points at a secret only the user can read.
          environment.etc."openclaw-test.env" = {
            text = ''
              OPENCLAW_GATEWAY_TOKEN=ws-test-token
              STUB_API_KEY=ws-stub-key
            '';
            user = "alice";
            mode = "0400";
          };
          systemd.services.stub-provider = {
            wantedBy = ["multi-user.target"];
            serviceConfig = {
              ExecStart = "${pkgs.python3}/bin/python3 -I ${./tests/nixos-module/stub-provider.py} /var/lib/stub-provider/requests.jsonl";
              StateDirectory = "stub-provider";
              DynamicUser = true;
            };
          };
          services.openclaw.workstation = {
            packageSet = {inherit upstreamGateway;};
            # npm already bundles Brave without a peer. The override must replace it.
            bundledRuntimePlugins = ["brave"];
            bundledRuntimePluginPackages.brave = pkgs.openclawRuntimePlugins.brave;
            user = "alice";
            sharedEnvironmentFile = "/etc/openclaw-test.env";
            interactiveInstance = "main";
            instances.main = {
              # A file in the repository, as uiSync folds into it.
              configFile = ./tests/workstation/main.json;
              gatewayPort = 18789;
              runtimePlugins = ["session-icons"];
              materializeRuntimePlugins = true;
              # Labs > Custom plugin UI, which the Custom icons library needs; nix-openclaw's
              # typed options reject this key, so it rides the runtime filter.
              runtimeConfigJqFilter = ''.gateway.controlUi.experimental = {"customPlugins": true}'';
              uiOverlay.enable = true;
            };
            agentFiles = {
              enable = true;
              workspaces.main = {
                workspace = "/home/alice/.openclaw-main/workspace";
                files = lib.genAttrs ["AGENTS.md" "SOUL.md" "USER.md" "IDENTITY.md" "HEARTBEAT.md"] (
                  name: ./tests/workstation + "/workspace-${name}"
                );
              };
            };
            heartbeatChecklists = {
              enable = true;
              # Nix declares no proactive check ticking on main, so the seeded one
              # below is reported.
              ticking.main = [];
            };
            uiSync = {
              enable = true;
              repo = "/home/alice/config";
              sourceFile = name: "tests/workstation/${name}.json";
            };
          };
        };
        testScript = {nodes, ...}: ''
          import json

          state = "/home/alice/.openclaw-main"
          as_alice = "runuser -u alice -- env HOME=/home/alice XDG_RUNTIME_DIR=/run/user/$(id -u alice) "
          workspace = f"{state}/workspace"

          def openclaw(args):
              # The interactive instance's CLI, as the desktop user runs it.
              return machine.succeed(
                  "runuser -u alice -- env HOME=/home/alice "
                  f"OPENCLAW_STATE_DIR={state} OPENCLAW_CONFIG_PATH={state}/openclaw-runtime.json "
                  f"OPENCLAW_GATEWAY_TOKEN=ws-test-token /etc/profiles/per-user/alice/bin/openclaw {args}"
              )

          machine.wait_for_unit("multi-user.target")
          machine.wait_for_unit("openclaw-gateway-main.service", "alice")
          machine.wait_until_succeeds("curl -sf http://127.0.0.1:18789/readyz", timeout=600)

          with subtest("the Brave override uses the running gateway as its peer"):
              root = "${nodes.machine.services.openclaw.workstation.runtimeGatewayPackages.main}/lib/openclaw"
              for tree in ${
            if upstreamGateway
            then ''["dist"]''
            else ''["dist", "dist-runtime"]''
          }:
                  machine.succeed(f"test {root}/{tree}/extensions/brave/node_modules/openclaw -ef {root}")

          with subtest("a user unit of alice, started at boot through linger"):
              machine.succeed("test -e /var/lib/systemd/linger/alice")
              pid = machine.succeed(
                  "runuser -u alice -- env XDG_RUNTIME_DIR=/run/user/$(id -u alice) "
                  "systemctl --user show -p MainPID --value openclaw-gateway-main.service"
              ).strip()
              machine.succeed(f"test \"$(ps -o user:32= -p {pid})\" = alice")
              machine.succeed(f"test \"$(stat -c %U {state})\" = alice")

          with subtest("the shared env file's secrets stay out of the configs"):
              for secret in ["ws-test-token", "ws-stub-key"]:
                  machine.fail(f"grep -q {secret} {state}/openclaw.json {state}/openclaw-runtime.json")

          with subtest("the Custom icons library loads from the state directory"):
              listed = openclaw("gateway call plugins.controlUi.list --json --timeout 30000 --params '{}'")
              print(listed)
              assert "session-icons" in listed, listed
              assert json.loads(listed)["diagnostics"] == [], listed
              machine.succeed(
                  f"jq -e --arg r {state}/runtime-plugins/ "
                  f"'[.plugins.load.paths[] | select(startswith($r))] | length >= 1' {state}/openclaw-runtime.json"
              )

          with subtest("an agent turn reaches the model provider with the shared env file's key"):
              reply = openclaw("agent --agent main --session-key agent:main:ws-test -m 'Say hello.' --json")
              print(reply)
              assert "STUB-OK" in reply, reply
              requests = [json.loads(line) for line in machine.succeed("cat /var/lib/stub-provider/requests.jsonl").splitlines()]
              turns = [r for r in requests if r["path"].endswith("/chat/completions")]
              assert turns and all(r["authorization"] == "Bearer ws-stub-key" for r in turns), requests

          with subtest("the operator commands: overlay and restore"):
              machine.succeed("test -x /etc/profiles/per-user/alice/bin/openclaw-overlay-main")
              restore = as_alice + "/etc/profiles/per-user/alice/bin/openclaw-main-restore"
              # A fresh state has never migrated: nothing to list, and no error.
              print(machine.succeed(f"{restore} list"))
              # Never against a running gateway.
              status, output = machine.execute(f"{restore} restore latest 2>&1")
              print(output)
              assert status != 0 and "is running" in output, output

          with subtest("agentFiles: the workspace files, single-link copies the user owns"):
              for name in ["AGENTS.md", "SOUL.md", "USER.md", "IDENTITY.md", "HEARTBEAT.md"]:
                  machine.succeed(f"grep -qx 'ws-test {name}' {workspace}/{name}")
                  machine.succeed(f"test \"$(stat -c '%U %h' {workspace}/{name})\" = 'alice 1'")
              print(machine.succeed("openclaw-agent-files-audit"))
              # A retired name: the audit fails until activation moves it aside.
              machine.succeed(f"runuser -u alice -- sh -c 'echo notes > {workspace}/TOOLS.md'")
              machine.fail("openclaw-agent-files-audit")
              machine.succeed("/run/current-system/activate")
              machine.succeed(f"test ! -e {workspace}/TOOLS.md")
              machine.succeed("grep -qx notes /home/alice/.local/share/openclaw/retired-agent-files/*/workspace/TOOLS.md")
              print(machine.succeed("openclaw-agent-files-audit"))

          with subtest("heartbeatChecklists: synced after the gateway start, and no drift"):
              unit = "openclaw-main-heartbeat-checklists.service"
              machine.wait_until_succeeds(
                  as_alice + f"systemctl --user show -p SubState --value {unit} | grep -qx -e exited -e failed", timeout=420
              )
              print(machine.succeed(f"journalctl --no-pager _SYSTEMD_USER_UNIT={unit}"))
              result = machine.succeed(as_alice + f"systemctl --user show -p Result --value {unit}").strip()
              assert result == "success", result
              tool = "${nodes.machine.services.openclaw.workstation.heartbeatChecklists.tool}/bin/openclaw-heartbeat-checklists"
              # The interactive instance's token comes from the shared env file.
              check = as_alice + f"env -u OPENCLAW_GATEWAY_TOKEN {tool} check main"
              drift = machine.succeed(check)
              assert drift.strip() == "", drift

          with subtest("heartbeatChecklists: a heartbeat as 2026.11.5's doctor converts it"):
              # Fresh state has no heartbeat job (2026.11.5 never creates one), so seed
              # the converted shape: an ordinary agentTurn job named heartbeat-<agent>,
              # with skipIfScratchEmpty and no declarationKey.
              job = json.loads(openclaw(
                  "gateway call cron.add --json --timeout 30000 --params '"
                  + json.dumps({
                      "name": "heartbeat-main",
                      "agentId": "main",
                      "schedule": {"kind": "every", "everyMs": 1800000},
                      "sessionTarget": "session:agent:main:main",
                      "wakeMode": "now",
                      "payload": {"kind": "agentTurn", "message": "x", "skipIfScratchEmpty": True},
                  })
                  + "'"
              ))
              print(job)
              assert job.get("declarationKey") is None and job["payload"]["kind"] == "agentTurn", job

              def sync_once():
                  machine.succeed(as_alice + f"systemctl --user restart {unit}")
                  machine.wait_until_succeeds(
                      as_alice + f"systemctl --user show -p SubState --value {unit} | grep -qx -e exited -e failed", timeout=420
                  )
                  result = machine.succeed(as_alice + f"systemctl --user show -p Result --value {unit}").strip()
                  assert result == "success", result
                  return machine.succeed(f"journalctl --no-pager _SYSTEMD_USER_UNIT={unit}")

              # The first sync writes the Nix checklist into the new job's scratch,
              # the next finds it matching.
              log = sync_once()
              print(log)
              assert "main/main: wrote its Nix checklist" in log, log
              log = sync_once()
              assert "main/main: matches its Nix checklist" in log, log
              scratch = json.loads(openclaw(
                  "gateway call cron.scratch.get --json --timeout 30000 --params '"
                  + json.dumps({"id": job["id"]}) + "'"
              ))
              assert scratch["scratch"]["content"].strip().endswith("ws-test HEARTBEAT.md"), scratch

              # No drift, but it ticks while ticking.main declares none: reported.
              findings = machine.succeed(check).strip()
              assert findings == "main: main's proactive check ticks every 30m but Nix declares it off", findings
              assert "main: main's proactive check ticks every 30m but Nix declares it off" in log, log

              # Switched off, it matches the declaration again: nothing to report.
              openclaw(
                  "gateway call cron.update --json --timeout 30000 --params '"
                  + json.dumps({"id": job["id"], "patch": {"enabled": False}}) + "'"
              )
              drift = machine.succeed(check)
              assert drift.strip() == "", drift

          with subtest("uiSync: a Control UI edit becomes a commit on main-ui-sync"):
              repo = "/home/alice/config"
              machine.succeed(
                  "runuser -u alice -- sh -c '"
                  "git config --global user.name Alice && git config --global user.email alice@example.test && "
                  f"mkdir -p {repo}/tests/workstation && cp ${./tests/workstation/main.json} {repo}/tests/workstation/main.json && "
                  f"chmod u+w {repo}/tests/workstation/main.json && "
                  f"git -C {repo} init -q -b main && git -C {repo} add -A && git -C {repo} commit -q -m init'"
              )
              def git(args):
                  return machine.succeed(as_alice + f"git -C {repo} {args}").strip()

              main = git("rev-parse main")
              sync = as_alice + "systemctl --user start openclaw-main-ui-sync.service"
              machine.succeed(sync)
              # Nothing to fold: no branch yet, or one equal to main.
              status, branch = machine.execute(as_alice + f"git -C {repo} rev-parse -q --verify main-ui-sync")
              assert status != 0 or branch.strip() == main, branch
              # What the Control UI does when it saves a setting its policy allows:
              # a hot-applied edit to the runtime file.
              machine.succeed(
                  f"runuser -u alice -- sh -c 'jq \".agents.defaults.thinkingDefault = \\\"high\\\"\" {state}/openclaw-runtime.json > {state}/edit.json "
                  f"&& mv {state}/edit.json {state}/openclaw-runtime.json'"
              )
              machine.succeed(sync)
              print(machine.succeed("journalctl --no-pager _SYSTEMD_USER_UNIT=openclaw-main-ui-sync.service"))
              print(git("log --format=%s%n%b -1 main-ui-sync"))
              folded = json.loads(git("show main-ui-sync:tests/workstation/main.json"))
              assert folded["agents"]["defaults"]["thinkingDefault"] == "high", folded
              assert git("rev-parse main-ui-sync~1") == main
        '';
      };
      # The Home Manager module over nix-openclaw's: a writable instance gets the
      # prepare step, the runtime config and Nix mode off (after nix-openclaw's
      # own environment), its operator command, and the nightly sync timer.
      # The per-agent skills merge on the current schema's roster
      # (agents.entries), through nix-openclaw's typed config: baseline minus the
      # instance's denied skills, plus each listed agent's extras.
      workstation-skills = let
        agents =
          (lib.nixosSystem {
            inherit system;
            modules = [
              nix-openclaw.inputs.home-manager.nixosModules.home-manager
              self.nixosModules.workstation
              {
                boot.isContainer = true;
                system.stateVersion = "25.11";
                users.users.alice.isNormalUser = true;
                home-manager.users.alice.home.stateVersion = "25.11";
                services.openclaw.workstation = {
                  user = "alice";
                  skills = {
                    baseline = ["shared" "hidden"];
                    agents.coder = ["code" "shared"];
                  };
                  instances.main = {
                    configFile = builtins.toFile "main.json" (builtins.toJSON {
                      agents.entries = {
                        main.name = "MAIN";
                        coder.name = "CODER";
                      };
                    });
                    gatewayPort = 18789;
                    deniedSkills = ["hidden"];
                  };
                };
              }
            ];
          })
          .config
          .home-manager
          .users
          .alice
          .programs
          .openclaw
          .instances
          .main
          .config
          .agents;
      in
        assert agents.defaults.skills == ["shared"];
        assert agents.entries.coder.skills == ["shared" "code"];
        # Typed options default to null; only the merge sets skills.
        assert (agents.entries.main.skills or null) == null;
        assert agents.entries.coder.name == "CODER";
          pkgs.runCommand "openclaw-workstation-skills-test" {} "touch $out";
      config-overlay-home-manager = let
        stub = pkgs.writeShellScriptBin "openclaw" "exit 0";
        home = nix-openclaw.inputs.home-manager.lib.homeManagerConfiguration {
          inherit pkgs;
          modules = [
            self.homeManagerModules.openclaw
            self.homeManagerModules.configOverlay
            {
              home = {
                username = "alice";
                homeDirectory = "/home/alice";
                stateVersion = "25.05";
              };
              programs.openclaw = {
                enable = true;
                installApp = false;
                instances.demo = {
                  config.gateway.mode = "local";
                  configOverlay = {
                    enable = true;
                    package = stub;
                    sync = {
                      enable = true;
                      repo = "/home/alice/config";
                      worktree = "/home/alice/config-demo-ui-sync";
                      sourceFile = "openclaw/demo.json";
                    };
                  };
                };
              };
            }
          ];
        };
        cfg = home.config;
        service = cfg.systemd.user.services."openclaw-gateway-demo".Service;
        # nix-openclaw writes each entry JSON-quoted ("\"NAME=value\""), ours plain;
        # systemd reads both the same.
        env = map (e: lib.removeSuffix "\"" (lib.removePrefix "\"" e)) service.Environment;
        prepare = lib.head (lib.toList service.ExecStartPre);
        sync = lib.head (lib.toList cfg.systemd.user.services."openclaw-demo-ui-sync".Service.ExecStart);
      in
        assert lib.hasSuffix "/bin/openclaw-demo-prepare-config" prepare;
        assert lib.elem "OPENCLAW_CONFIG_PATH=/home/alice/.openclaw-demo/openclaw.json" env;
        assert lib.elem "OPENCLAW_CONFIG_PATH=/home/alice/.openclaw-demo/openclaw-runtime.json" env;
        # systemd keeps the last assignment: the writable config and Nix mode off.
        assert lib.last (lib.filter (lib.hasPrefix "OPENCLAW_CONFIG_PATH=") env) == "OPENCLAW_CONFIG_PATH=/home/alice/.openclaw-demo/openclaw-runtime.json";
        assert lib.last (lib.filter (lib.hasPrefix "OPENCLAW_NIX_MODE=") env) == "OPENCLAW_NIX_MODE=0";
        assert cfg.systemd.user.timers ? "openclaw-demo-ui-sync";
        assert lib.any (p: lib.hasSuffix "openclaw-overlay-demo" (p.name or "")) cfg.home.packages;
          pkgs.runCommand "openclaw-config-overlay-home-manager-test" {} ''
            test -x ${prepare}
            test -x ${sync}
            touch $out
          '';
      # The generated typed options are left as generated (scripts/generate-config-options.sh).
      # lib.envReferencesOf on every reference shape OpenClaw resolves, and the ones
      # it does not (tests/workstation/env-references.json).
      env-references = let
        found = self.lib.envReferencesOf (lib.importJSON ./tests/workstation/env-references.json);
        expected = ["DOUBLE_UNDERSCORE" "EMBEDDED" "LEGACY_MARKER" "NESTED" "SECRET_REF" "SHORTHAND" "SUBSTITUTED"];
      in
        assert lib.assertMsg (found == expected) "envReferencesOf found ${builtins.toJSON found}";
          pkgs.runCommand "openclaw-env-references" {} "touch $out";

      # A team template's .openclaw-nix-init.json: init writes its secretsFile, asks
      # for its prompts (values from OPENCLAW_NIX_INIT_<KEY> without a terminal), hashes
      # a yescrypt one, and leaves the manifest out of the flake.
      init-manifest = pkgs.runCommand "openclaw-init-manifest" {nativeBuildInputs = [pkgs.age pkgs.sops pkgs.jq];} ''
        export HOME=$TMPDIR
        cp -r ${./templates/workstation} template && chmod -R u+w template
        cat > template/.openclaw-nix-init.json <<'JSON'
        {"secretsFile": "secrets/personal.yaml",
         "prompt": [{"key": "password_hash", "kind": "yescrypt", "label": "Login password"},
                    {"key": "team_relay_token", "kind": "secret"},
                    {"key": "session_secret", "kind": "generated"},
                    {"key": "left_empty", "kind": "secret"}]}
        JSON
        age-keygen -o key.txt 2> /dev/null
        OPENCLAW_NIX_INIT_PASSWORD_HASH=hunter2 OPENCLAW_NIX_INIT_TEAM_RELAY_TOKEN=relay-test-token \
          ${p.init}/bin/openclaw-nix-init laptop --template "$PWD/template" --non-interactive \
          --user alice --full-name 'Alice Example' --hostname laptop --time-zone UTC \
          --provider anthropic --auth subscription --state-version 25.11 --openclaw-nix-ref test \
          --hardware-config ${pkgs.writeText "hardware-configuration.nix" "{}"} \
          --host-age-recipient "$(age-keygen -y key.txt)" --age-key-file key.txt --no-git < /dev/null | tee init.log
        test ! -e laptop/.openclaw-nix-init.json
        test ! -e laptop/secrets/openclaw.yaml
        grep -q 'still to fill with `sops secrets/personal.yaml`: left_empty' init.log
        SOPS_AGE_KEY_FILE=key.txt sops -d --output-type json laptop/secrets/personal.yaml > plain.json
        jq -e 'keys == ["left_empty", "openclaw_gateway_token", "password_hash", "session_secret", "team_relay_token"]' plain.json
        jq -e '(.password_hash | startswith("$y$")) and .password_hash != "hunter2"' plain.json
        jq -e '.team_relay_token == "relay-test-token" and .left_empty == "REPLACE-ME"' plain.json
        jq -e '(.session_secret | test("^[0-9a-f]{64}$")) and (.openclaw_gateway_token | test("^[0-9a-f]{64}$"))' plain.json
        touch $out
      '';

      # A laptop from the starter template, as init generates it (tests/starter).
      starter = import ./tests/starter {
        inherit pkgs self nix-openclaw sops-nix;
        inherit (p) init;
      };

      # release-watch's choice of release (scripts/newest-stable.jq): by version,
      # with backports, correction releases, betas and drafts in the listing.
      release-selection = pkgs.runCommand "openclaw-release-selection" {nativeBuildInputs = [pkgs.jq];} ''
        select=${./scripts/newest-stable.jq} fixture=${./tests/release-selection/releases.json} \
          bash ${./tests/release-selection/test.sh}
        touch $out
      '';

      # The session icon picker's release fallback (scripts/stock-icon-picker.sh,
      # new-release.py's `sessionIconPicker = false;` line), with gh and nix
      # stand-ins and a local git origin.
      stock-icon-picker = pkgs.runCommand "openclaw-stock-icon-picker" {nativeBuildInputs = [pkgs.git pkgs.jq pkgs.python3];} ''
        export HOME=$TMPDIR
        scripts=${./scripts} bash ${./tests/stock-icon-picker}/test.sh
        touch $out
      '';

      pin-upstream-gateway = pkgs.runCommand "openclaw-pin-upstream-gateway" {nativeBuildInputs = [pkgs.python3];} ''
        python3 ${./tests/pin-upstream-gateway.py} ${./scripts}
        touch $out
      '';

      formatting = pkgs.runCommand "openclaw-nix-formatting" {nativeBuildInputs = [pkgs.alejandra];} ''
        alejandra --check --exclude ${self}/pins/openclaw-config-options.nix ${self}
        touch $out
      '';
    });

    formatter = forAllSystems (system: (pkgsFor system false).alejandra);
  };
}
