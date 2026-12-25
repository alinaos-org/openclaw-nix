# openclaw-nix

Current [OpenClaw](https://github.com/openclaw/openclaw) releases on Nix, with the gateway, CLI
and runtime plugins all at the same release.

It builds on [nix-openclaw](https://github.com/openclaw/nix-openclaw)'s source recipe,
CLI tool bundle and runtime-plugin builder, and adds:

- **The current stable release** (`release.nix`, `releases.nix`), pinned to the exact
  commit the release tag peels to, plus every runtime plugin OpenClaw's catalogs list,
  locked at the same release (`pins/runtime-plugin-locks`, generated per release) and
  the few outside the catalogs (`pins/runtime-plugins.json`). Evaluation fails while the
  lock set is for another release, so no plugin falls behind the gateway.
- **One release everywhere.** The overlay's gateway, its CLI bundle and every pinned
  plugin (whose `openclaw/plugin-sdk` peer links that gateway) derive from one build;
  `checkSingleRelease` fails a closure that carries any other OpenClaw release.
- **Nix-layout repairs** in the source build (`packages/gateway`): host-only pnpm
  fetch, per-plugin dependency trees, the `openclaw` self-reference, CJS plugin
  entries, managed Codex app-server links, procps and esbuild shutdown fixes for the
  asset build. Each fails the build if a release moves the code it repairs.
- **A hotfix layer** (`packages/hotfix`) for upstream bugs not yet fixed in a release,
  each patch anchored to the exact code it replaces, tested in the build and listed in
  its [register](packages/hotfix/register.nix) (see "Hotfix layer" below).
- **A state fence** (`packages/state-fence.nix`): an entrypoint that refuses implicit
  or protected state directories, so a candidate or recovery binary run by hand
  cannot migrate production state. It wraps a finished tree, so several fenced
  gateways share one build.

## Use

```nix
{
  # A release tag (see "Versions and support"); `main` moves with every merge.
  inputs.openclaw-nix.url = "github:alinaos-org/openclaw-nix/2026.10.3-r1";

  outputs = {nixpkgs, openclaw-nix, ...}: {
    nixosConfigurations.host = nixpkgs.lib.nixosSystem {
      modules = [
        {nixpkgs.overlays = [openclaw-nix.overlays.default];}
        # pkgs.openclaw-gateway, pkgs.openclaw, pkgs.openclawRuntimePlugins.<id>,
        # pkgs.openclaw-desktop
      ];
    };
  };
}
```

`openclaw-nix.lib.mkOverlay { ... }` customises the package set;
`lib.mkPackageSetOverlay` takes the same arguments without nix-openclaw's overlay, for
consumers that already apply it.

| Argument | Effect |
|---|---|
| `upstreamGateway` | Prefer the pinned npm gateway and fall back to the shared compile. See [Choosing a gateway](#choosing-a-gateway). |
| `sharedBuild` | Use this flake's own source build, from its own locked nixpkgs: the build CI publishes to the cache. Do not make this flake's `nixpkgs` input follow yours, or the build is yours again. |
| `customize` | Changes applied to a copy of the finished tree (`packages/custom`), so the source build stays shared: `replaceBundledChannels` and `extraCommands`, below. |
| `gatewayArgs` | Changes to the source build itself (below); the build is then the consumer's own. Incompatible with `sharedBuild` or `upstreamGateway`. |
| `excludeToolNames` | Tools to drop from nix-openclaw's CLI tool bundle. |

`customize`:

| Argument | Effect |
|---|---|
| `replaceBundledChannels` | Channel ids an external plugin with the same id replaces. Both gateways require and remove the bundled metadata entries so validation, aliases and discovery defer to the external plugin's schema. Both remove the plugin trees. Only the npm gateway allows a missing plugin tree and logs it. |
| `extraCommands` | Shell run last on the copy, with `$out`, `$root` (`$out/lib/openclaw`) and `$node` set. |

`gatewayArgs`:

| Argument | Effect |
|---|---|
| `extraSourcePatches` | Source patches (paths, or `{name, patch}`) applied before pnpm, `-p1`, zero fuzz. Their digest is part of the Control UI build identity. |
| `extraTests` | Upstream vitest files run before pruning. |
| `extraInstallCommands` | Shell at the end of the install phase (`$out`, `$node`). |
| `localRevision` | Version suffix, `<release>-nix.N`. |

Control UI changes need neither: OpenClaw's native Control UI plugins (manifest
`controlUi`, enabled by `gateway.controlUi.experimental.customPlugins`) add session
actions, pages, panels and replacements without rebuilding the UI.

Builders under `pkgs.openclawNix`:

```nix
pkgs.openclawNix.customize {                          # a customize layer
  gateway = pkgs.openclawNix.compiledGateway;
  replaceBundledChannels = ["chat"];
}
pkgs.openclawNix.hotfix pkgs.openclaw-gateway        # the hotfix layer
pkgs.openclawNix.stateFence {                         # a fenced entrypoint
  gateway = pkgs.openclawNix.hotfix pkgs.openclaw-gateway;
  hostname = "myhost";
  stateDir = "/srv/openclaw";
  protectedStateDirs = ["/srv/openclaw"];
}
pkgs.openclawNix.checkSingleRelease { roots = [config.system.build.toplevel]; }
```

Each layer over a finished tree (customize, hotfix, the workstation module's plugin
graft) is a self-contained copy (`packages/copy-layer.nix`): links and text that pointed
into the tree it copied point into the copy, and its build fails if the result still
leads to an earlier tree. A fenced gateway links its own tree and no other, so its
closure holds one tree however many layers made it.

## Choosing a gateway

The default `.#gateway` builds OpenClaw from source. Set
`services.openclaw.workstation.packageSet.upstreamGateway = true;` or use
`lib.mkOverlay {upstreamGateway = true;}` to select `.#gateway-npm`. Upstream
openclaw/nix-openclaw assembles this gateway from the published npm package.
We add the missing plugins hosts need from our release locks. Both paths support
the same customize and hotfix layers. The npm build keeps the stock icon picker.
Its sealed remote-worker bundle misses two hotfixes. Remote workers still reject
hardlinked skill reads from the Nix store and can automatically install missing
plugins. The local gateway gets both fixes.

When a release has no matching upstream pin, this setting selects our shared
compile automatically. Configure the [cache](#ci-and-cache) and leave this flake's
nixpkgs unfollowed. Check `pkgs.openclaw-gateway.passthru.npmPackage` to see which
base was selected. To switch back, set `upstreamGateway = false;` and keep
`sharedBuild = true;` for the cached compile. On either path, qualify the
workstation's `runtimeGatewayPackages.<n>`, which includes the grafted plugins.

## Workstations: several gateways for one desktop user

`nixosModules.workstation` runs gateways as systemd **user** units of one desktop user,
over nix-openclaw's Home Manager module. That suits a workstation, where agents use the
user's own tools, logins and project checkouts. It is the module nova (alinaos) runs, so
another machine can reproduce that setup by declaring its instances:

```nix
{
  imports = [
    home-manager.nixosModules.home-manager
    openclaw-nix.nixosModules.workstation
  ];

  services.openclaw.workstation = {
    user = "alice";
    sharedEnvironmentFile = config.sops.secrets.openclaw_env.path; # VAR=value lines
    interactiveInstance = "main";
    instances.main = {
      configFile = ./openclaw.json; # the instance's config; agents, models, channels
      gatewayPort = 18789;
      uiOverlay.enable = true; # the Control UI may save, within its policy
    };
  };
}
```

Per instance:

- **Unit and state.** It gets `openclaw-gateway-<name>.service` and
  `~/.openclaw-<name>`. Its read-only `stateDir`, `unitName` and config paths are for
  other modules to read.
- **Packages.** It runs the release's gateway, optionally a hotfix or customized one,
  with the host's `bundledRuntimePlugins` copied into the trusted tree and the state
  fence.
- **Config.** The Nix config is rendered and, with `runtimeConfigJqFilter`, prepared at
  each start by the same prepare step as the other modules: Control UI overlay,
  migration snapshot, plugin copies.
- **Secrets.** These come from the shared env file, minus `unsetEnvironment`, or from a
  per-instance `environmentFile`. The gateway password comes from a file or is derived
  from the shared token.
- **What it needs.** `requiredEnvironment` (read-only) lists every variable the gateway
  needs from those files.
  - It covers the config's references (`lib.envReferencesOf`): `${VAR}` without a
    `:-` fallback, the whole-string `$VAR` shorthand, env SecretRefs and the legacy
    markers. It adds `extraRequiredEnvironment`, for keys OpenClaw reads implicitly,
    such as a provider's API key.
  - It leaves out what the unit sets itself (`environment`, `extraUnitEnvironment`, a
    derived or file-read password).
  - A secrets layer can render exactly these, as the starter template does with
    sops-nix. A required variable that `unsetEnvironment` or `unsetOpenAIApiKey`
    removes is an evaluation warning.
- **Unit tuning.** `memoryHigh`/`memoryMax`, `stopTimeout`,
  `inaccessiblePaths`/`readOnlyPaths`, `keepRunningOnActivation` (keep-old) and a
  strict-Nix `declarativeTwin`.
- **CLIs.** It gets `oc-<name>`, `openclaw-overlay-<name>` and
  `openclaw-<name>-mode`.
- **Rollback.** `openclaw-<name>-restore` rolls the state back, as in "Upgrade and
  rollback" below. Use `systemctl --user stop`, then the target generation's restore
  command, then switch to that generation.
- **Doctor.** `openclaw-doctor [instance...]`, run as the user, checks four things for
  every instance and prints the fix for each failure:
  - **environment:** each required variable is set, not empty and not a placeholder;
  - **gateway:** the unit is active and `/readyz` answers;
  - **secrets:** `openclaw secrets audit --check` passes;
  - **models:** each default route has a sign-in or key, from `openclaw models status`.

  It names variables, never values, and masks any piece of a secret in OpenClaw's own
  output.
- **Canary.** `canary.enable` runs a weekly agent turn through `oc-<name>` and writes
  `<stateDir>/hooks-state/canary.json` for a health check. The instance needs a
  password, because `oc-<name>` clears the shared token.

For the host, beside the instances:

- **Workspace files.** `agentFiles.workspaces.<name> = {workspace; files;}` copies each
  agent's `AGENTS.md`, `SOUL.md`, `USER.md`, `IDENTITY.md` and `HEARTBEAT.md` (and
  optionally `BOOT.md`) from the repository into its workspace at activation. They
  are single-link copies, because the gateway refuses store files. A retired
  `TOOLS.md` moves to a dated quarantine, and `openclaw-agent-files-audit` reports
  drift. Once every workspace has its full set, `skipBootstrap = true` stops the
  gateway from seeding its own.
- **Heartbeat checklists.** Since 9.x a heartbeat reads its cron job's scratch, not
  `HEARTBEAT.md`; 2026.11.5's doctor turns each heartbeat into an ordinary automation
  (`heartbeat-<agent>`, agentTurn with `skipIfScratchEmpty`) that keeps reading it.
  With `heartbeatChecklists.enable`, a user unit writes each ticking heartbeat's Nix
  `HEARTBEAT.md` into its scratch after every gateway start. A replaced scratch is
  kept under `~/.local/share/openclaw/retired-heartbeat-scratch`.
  `heartbeatChecklists.tool`'s `check <instance>` prints drift for a health report,
  and, for an instance in `heartbeatChecklists.ticking`, every check that ticks
  against that declaration or is declared and does not tick.
- **Nightly UI sync.** With `uiSync = {enable; repo; sourceFile;}`, each `uiOverlay`
  instance's Control UI edits become a commit on the branch `<name>-ui-sync` of the
  host's checkout every night. It never pushes, merges or activates. Merge the branch,
  and the overlay entries prune themselves at the next start. `schedule`, `renames`
  and `exclude` tune it.

`checks.workstation` boots a VM and checks:
- a user's gateway, running as that user's unit and started at boot;
- secrets from the shared env file, kept out of the configs;
- a native Control UI plugin (session-icons), served from state;
- an agent turn against a stub model provider;
- the restore command;
- the workspace files and the retirement of `TOOLS.md`;
- the heartbeat checklist sync, on a job of the shape 2026.11.5's doctor converts a
  heartbeat to, and the declared ticking set;
- a Control UI edit folded into a commit.

`lib.mkWorkstationModule {optionPath = [...];}` puts the options at another path, for a
host that keeps its own namespace.

A new machine starts from the starter, next section.

## A teammate's laptop

`init` turns a NixOS laptop into one person's OpenClaw workstation. Run it on that
machine, as that person:

```sh
nix run github:alinaos-org/openclaw-nix#init -- ~/laptop
```

It asks only what that person decides: their user and full name, the machine's name
and time zone, the model provider, and whether they sign in with a subscription or an
API key. Then it writes a flake from `templates/workstation`:

| File | What it holds |
| --- | --- |
| `flake.nix` | openclaw-nix pinned to its newest release tag; nixpkgs, Home Manager and sops-nix follow it |
| `host.nix` | the machine and its user |
| `openclaw.nix` | the gateway (a user unit) and its secrets, from sops-nix |
| `openclaw/main.json` | the instance config; secrets only as `${VAR}` references |
| `secrets/openclaw.yaml` | a generated gateway token and the provider key, encrypted |
| `.sops.yaml` | who can decrypt: the machine's SSH host key and the person's own age key |
| `hardware-configuration.nix` | from `/etc/nixos`, or `nixos-generate-config` |

Secrets never pass through the command line or touch the disk unencrypted. The
provider key comes from a hidden prompt, or stdin with `--provider-key-stdin`. A
missing age key is created at `~/.config/sops/age/keys.txt`, and the person backs it up.
A subscription needs no secret: after the first switch, `openclaw models auth login
--provider <provider> --device-code` signs that person in.

`--template FLAKE#NAME` generates from another flake's template, for example a team's
own, which layers shared agents, skills and policy over this module. Such a template
can carry `.openclaw-nix-init.json` at its root; init reads it and leaves it out of the
generated flake:

```json
{"secretsFile": "secrets/personal.yaml",
 "prompt": [{"key": "password_hash", "kind": "yescrypt", "label": "Your login password"}]}
```

- **`secretsFile`** is where the secrets go. The default is `secrets/openclaw.yaml`.
- **Each `prompt` entry** adds a key to that file, in one of three kinds:
  - `yescrypt` asks for a password twice and stores its hash, for
    `hashedPasswordFile`;
  - `secret` asks once and stores the value;
  - `generated` stores 32 random bytes in hex.
- **Without a terminal,** a prompted value comes from `OPENCLAW_NIX_INIT_<KEY>` in the
  environment, never from the command line.
- **An empty value** stays the placeholder `REPLACE-ME`, and init lists those keys for
  the person to fill with `sops`. Every question has
a flag, and `--non-interactive` uses the defaults, for provisioning. `init --help`
lists them all.

Each `${VAR}` in `openclaw/main.json` becomes a key of `secrets/openclaw.yaml` under its
lower-case name. The template renders the gateway's env file from the instance's
`requiredEnvironment`, so a reference without its key fails the build and names the
key. After the first switch, `openclaw-doctor` checks the rest. OpenAI's models run
through the Codex harness, so the template bundles the `codex` plugin for that provider.

`checks.init-manifest` runs init on a team-style template with all three prompt
kinds, then decrypts the result.

CI generates a laptop with `init` on every change. `tests/starter/eval-generated.sh`
evaluates its whole NixOS system, for both sign-in modes. `checks.starter` boots one in
a VM and checks four things:
- sops-nix renders the env file for that user alone;
- the secrets stay out of the configs;
- the gateway accepts the generated token and no other;
- the template's model and workspace reach the runtime config.

The same VM checks `openclaw-doctor`: it passes on a healthy laptop, and fails with the
variable's name once a key is removed. It also checks that the gateway process gets the
provider key.

## Servers: the NixOS module

`nixosModules.openclaw` runs each gateway as a system service, which is what a server
wants; `nixosModules.workstation` (above) suits a workstation where gateways belong to a
desktop user.

```nix
{
  imports = [openclaw-nix.nixosModules.openclaw];

  services.openclaw.instances.main = {
    port = 18789;
    credentials.OPENCLAW_GATEWAY_TOKEN = "/run/secrets/openclaw-gateway-token";
    settings = {
      gateway = {
        mode = "local";
        port = 18789;
        bind = "loopback";
        auth = {mode = "token"; token = "$OPENCLAW_GATEWAY_TOKEN";};
      };
      agents.defaults.workspace = "/var/lib/openclaw/main/workspace";
    };
    configOverlay.enable = true; # the Control UI may save, within its policy
  };
}
```

Each instance is `openclaw-<name>.service`:

- its own system user and group (`openclaw-<name>`), state in `/var/lib/openclaw/<name>`
  (mode 0700), and OpenClaw's file logs in `/var/log/openclaw/<name>`, removed after
  `logRetention` (30 days); console output goes to the journal;
- secrets as `credentials`: files loaded with systemd's `LoadCredential` and exported only
  inside the service's own wrappers, so they appear in neither the unit, the store nor the
  rendered config, which references them as `"$NAME"`;
- the same prepare step as the Home Manager module: validation with a fallback to the
  pure Nix render, doctor on copies after a package change, and the optional Control UI
  overlay;
- `hardening` on by default: read-only system, no home directories, private `/tmp` and
  devices, no capabilities, a system-call filter. `systemd-analyze security` rates the
  unit 1.4 (the module's VM test fails above 3.0); override single settings with
  `serviceConfig` rather than turning it off;
- the gateway's own stop semantics: it drains active work for up to about five minutes
  before it exits (`KillMode=mixed`, `TimeoutStopSec=360s`);
- `sessionIcons.enable` (deprecated, see [Session icons](#session-icons)) for the
  session-icons plugin, copied into the state directory before it loads
  (`materializePlugins`).

The port stays closed unless `openFirewall` is set: terminate TLS and authenticate users
in a reverse proxy on the same host.

### Upgrade and rollback

A new package's first start snapshots the state, then migrates it: the gateway
stops, `backups/pre-migrate-<time>/state-snapshot.tgz` takes OpenClaw's databases and
JSON files (recording the versions it came from and goes to), and the new doctor
migrates the state in place. If doctor fails, the start is refused, and the state
and its snapshot are kept. Rolling the closure back alone is therefore no downgrade:
the old package would meet migrated databases. Roll the state back with it:

1. `systemctl stop openclaw-<name>`. It drains active work first, for up to about six
   minutes.
2. Run the restore command **from the generation you are rolling back to**:

   ```sh
   gen=/nix/var/nix/profiles/system-41-link   # the generation before the upgrade
   $gen/sw/bin/openclaw-<name>-restore list
   $gen/sw/bin/openclaw-<name>-restore restore latest
   ```

   Its package must be the one the snapshot was taken from. The current
   generation's command refuses, because its package is the newer one. It moves the
   files the snapshot covers aside into `backups/restore-<time>/replaced/`, unpacks
   the snapshot, and marks the state migrated for that package, so the old version
   does not migrate it again. It deletes nothing and starts nothing.
3. Switch to that generation (`$gen/bin/switch-to-configuration switch`, or
   `nixos-rebuild switch --rollback` when it is the previous one). That starts the
   gateway on the restored state.

What a rollback costs:

- **Recovery point:** the moment the upgrade started, for the databases and JSON
  (sessions, agent state, Control UI edits). Their post-upgrade versions stay in
  `backups/restore-<time>/replaced/`. Other files are left as they are: media, a
  runtime's own home (Codex's, for example) and workspaces.
- **Recovery time:** the stop's drain, the unpack and a start. A busy personal
  gateway's state is about 3.6 GiB in 7,600 files, a 1.5 GB snapshot that unpacks in a
  minute or two.
- **Rehearsal:** `checks.nixos-module` runs these exact steps on every pull request.
  It upgrades to a package that reports a newer version, adds a session, rolls back,
  and checks that the session is gone and the pre-upgrade one is back. Rehearse on a
  staging host with production-sized state before relying on it.

Snapshots are not pruned. Each one is about the state's compressed size, so move
old ones off the host once a release has been accepted.

`checks.nixos-module` boots a VM with one instance and checks it end to end:
- its own user, state and logs;
- credentials absent from the unit and the configs;
- the hardening score;
- one agent turn against a stub OpenAI-compatible provider, whose API key arrives only
  through the instance's credential;
- a native Control UI plugin (session-icons) served from the state directory;
- a Control UI edit surviving a restart;
- the rollback above.

CI runs it on every pull request.

## Control UI over a Nix config

nix-openclaw renders an instance's config and runs the gateway in Nix mode, where every
config write throws: the Control UI cannot save models, sign-in or thinking levels.
`homeManagerModules.configOverlay` (with `homeManagerModules.openclaw`, nix-openclaw's
Home Manager module typed with this release's options) keeps Nix
authoritative and lets the Control UI save:

```nix
programs.openclaw.instances.prod.configOverlay = {
  enable = true;
  # policy = ./my-policy.json;   # allow/deny path patterns; the default is conservative
  sync = {                        # optional: a nightly review branch of the UI's changes
    enable = true;
    repo = "/home/me/config";
    worktree = "/home/me/config-prod-ui-sync";
    sourceFile = "openclaw/prod.json";
  };
};
```

The gateway runs from a writable `openclaw-runtime.json`. Before every start, the
overlay engine keeps the Control UI's changes to paths the policy allows
(`config-overlay.json`), reports the rest as drift (`config-drift.json`) and renders the
new Nix config with the overlay on top, falling back to the pure Nix render if the
result is invalid; an entry the Nix source later adopts prunes itself. On a new package
version it runs the new doctor once against disposable copies and writes its proposals
to `upgrade-config-drift.json` for the Nix source. `openclaw-overlay-<name>` lists,
drops or promotes entries (`promote` prints a merge patch for the source). The builders
(`pkgs.openclawNix.configOverlay` or `lib.mkConfigOverlay pkgs`: `cli`,
`prepareConfig`, `sync`) serve hosts that wire their own units.

## Session icons

The source build changes one Control UI surface
(`packages/gateway/patches/session-icon-picker.patch`): a session's **Icon & color**
picker offers every emoji through Emoji 16.0 (about 1,900, by category, with search and
recent choices first) and, under **Icons**, the six built-in glyphs and this repository's
library of 72 bold icons in nine groups (aerospace and simulation, AI, code, home lab,
security, business, finance, creative, life). A choice is saved as before, an emoji, a
glyph id or an SVG data URL in the session's `icon`, so every client shows it, and icons
saved by the earlier session-icons plugin still show as selected.

`scripts/generate-session-emoji.mjs` generates the emoji catalog from Unicode's
`emoji-test.txt`; run it with the gateway's Node, so it lists only emoji the gateway
accepts as an icon, then re-create the patch.

From 2026.10.10 the patch edits one upstream file, with a three-line hook: upstream's
picker (`ui/src/components/session-icon-picker-solid.tsx`) wraps its stock icon grid in
the patch's `SessionIconCatalog`, which renders instead. Everything else is new files:
the catalog (`session-icon-catalog*.ts(x)`, `session-icon-library.ts`,
`session-icon-emoji-data.ts`), its English copy (`i18n/locales/en-session-icons.ts`;
other locales fall back to it), its styles (`styles/session-icon-catalog.css`) and its
tests. The build runs those tests, upstream's picker and people-search tests, and
upstream's session menu tests unmodified except two the picker changes on purpose (their
adapted copies are in `session-icon-menu.test.ts`; `ownUiTestExclusions` in
`packages/gateway/default.nix`). When upstream moves that test file, or renames one of
the two, the build log says so (`openclaw-nix: warning:`, shown as a CI annotation);
the moved file's tests are skipped and the renamed one fails.

The picker never blocks a release, as 2026.10.5 and 2026.10.10 did. A release's
`releases.nix` entry with `sessionIconPicker = false;` builds and ships with OpenClaw's
own picker, without the patch or its tests, and two things set it on a release branch:

- `release-watch` dry-runs the patch on each new release
  (`scripts/new-release.py <v> --icon-picker-only`, the build's `patch -F0`) and sets
  the line when it no longer applies.
- When the patch applies but CI's gateway build then fails in a step it changes (the
  Control UI build, the picker's tests, or upstream's session menu tests run against
  it: a test renamed, rewritten or added), CI builds the release without the patch. If
  that passes, it commits the line to the release branch, caches the build and runs CI
  on the commit (`scripts/stock-icon-picker.sh fallback`). It does this only on
  release-watch's own runs and branches; a failure anywhere else still fails the build.

The pull request is then labelled `stock-icon-picker`, titled "(stock session icon
picker)" and stays ready, and an issue with the same label holds the re-port's
checklist (a later release that falls back too is added to it as a comment). CI's eval
job does the same for any release branch with the line, one set by hand included. Its
tag's release is titled "(stock session icon picker)". Sessions keep their saved
icons, and the stock UI still shows them: library icons are SVG data URLs and emoji are
text, which the gateway and every renderer accept without the patch. What waits for the
re-port is choosing them in the picker (Custom… still takes a pasted value). The re-port
ships as the next `-r<N>`: port the hook (or update `ownUiTestExclusions`), keep the
previous patch under `patches/<previous release>/`, delete the line, bump
`localRevision` (the release's gateway changes), and dispatch `tag-release`, whose notes
then say the picker is back. Every other patch still fails the build.

The session-icons plugin (`runtimePlugins = ["session-icons"]`, the NixOS module's
`sessionIcons.enable`) is deprecated: its Custom icons… dialog duplicates the picker. It
goes after the 2026.11 releases.

## Upgrade skill

`skills/openclaw-upgrade` is the agent procedure for upgrading a host: review and merge
the release pull request, move the host's `openclaw-nix` input, build, qualify each
gateway against copies of its state, activate, and verify. A host installs it with its
own profile (who approves, its instances, commands, canaries and history):

```nix
skill = openclaw-nix.lib.mkUpgradeSkill {
  inherit pkgs;
  hostProfile = ./openclaw-upgrade-host; # references/host.md, scripts/host.env, ...
};
```

then copies `skill` to wherever its agents load skills. See
`skills/openclaw-upgrade/references/host-profile.md` for what a profile holds.

## Releases

`scripts/new-release.py <version>` adds a release (tag, release-SHA cross-check, source,
pnpm and available desktop `.deb` hashes). `scripts/pin-upstream-gateway.py <version>`
records the newest matching packaging commit and NAR hash in `releases.nix`. Exit 3
means upstream has yet to package the release. The watcher retries on its open
branch until someone else commits to it, refreshing an existing pin only after
`build` fails on the branch head. If the pin cannot move, delete the release's
`upstreamGateway` block in `releases.nix` by hand to ship the compiled gateway.
A source revision mismatch fails the pin.
`scripts/generate-plugin-locks.sh <version>` locks every catalog
plugin at it (nix-openclaw's generator, at the pinned nix-openclaw, against the release's
source) and `scripts/pin-runtime-plugins.py <version>` re-pins the few outside the
catalogs. The `release-watch` workflow checks hourly and, when OpenClaw publishes a
newer stable release (by version: backports of older lines and correction releases such
as `2026.7.1-2` included, `scripts/newest-stable.jq`), runs these scripts and opens a pull
request; CI builds and tests it there, every plugin included (`.#runtime-plugins`). An npm
pin error warns and leaves the compile selected until the hourly retry. If another
step fails, it still pushes the branch and opens a draft pull request named after the
step, and the run fails. It needs "Allow GitHub Actions to create and approve
pull requests" enabled for the organization and the repository. The `plugin-locks`
workflow regenerates the lock set on any branch. Plugins are built by nix-openclaw's
builder (`nix/lib/openclaw-runtime-plugin.nix`), called with this flake's lock set and
with only nix-openclaw's `nix/scripts` as its scripts, so a nix-openclaw change elsewhere
never rebuilds a plugin.

The desktop app (`packages.desktop`, `pkgs.openclaw-desktop`) is the `.deb` upstream
attaches to the release, patched for NixOS, so it is always the gateway's version: a host
that bumps this flake moves both. `.override {cli = ...;}` sets the `openclaw` it runs for
local commands. `--desktop-only <version>` adds the hash to an existing entry.

When a hotfix patch fails on a new release, upstream either fixed the bug (drop the
patch and its test) or moved the code (re-port its anchors). The same goes for this
repository's own source patches (`packages/gateway/patches`), which fail `patch -F0`,
except the session icon picker's: a release it no longer applies to, or fails the
Control UI build or tests of, builds with OpenClaw's own picker until it is re-ported
([Session icons](#session-icons)).

### Hotfix layer

Patching upstream's build output is a last resort, for a bug that breaks a supported
deployment, and every patch is a security-review item. Each one:

- checks the exact code it replaces, found exactly once, so a release that moves or
  fixes that code fails the build instead of shipping a half-applied patch;
- has a test that exercises the patched code in the build;
- is listed in `packages/hotfix/register.nix`: what it fixes, the first release it is
  qualified for, its test (or why there is none), its upstream report and the
  condition for removing it;
- is reported upstream, and removed once upstream's fix ships in a pinned release.

An entry with no patch is a check on the final tree, such as the
`@modelcontextprotocol/sdk` version floor: it has a test, which a plugin graft reruns
(`passthru.hotfixTests`), and no marker.

`checks.hotfix-register` fails evaluation when a patch or test file is unregistered,
an entry lacks a test reason, an upstream status or a removal condition, or the
package's advertised markers (`passthru.hotfixes`) differ from the register. The
register is also `passthru.hotfixRegister`. As of 2026.11.5 (`hotfix.12`) there are
twelve patches and one check without a patch (the MCP SDK and client floor).
2026.10.10 carries upstream's fixes for three earlier ones (the agent-database retry,
the read-only corpus revision and the Control UI's hardlinked store manifests), and
2026.11.5 made three more obsolete (the Claude loopback tools' deferral, now upstream's
default; Claude CLI transcripts under `CLAUDE_CONFIG_DIR`; and `heartbeat_respond` on
every heartbeat run, whose runner 11.5 retired); all six were dropped. One is with
upstream (the plugin runtime owner, an open pull request), and one (the Codex
stale-registration edit inside `patch-mcp-close-rejection.mjs`) has no test. From
2026.11.5 upstream's dist mangles local names, so anchors match the code's shape or a
release-gated set of minified names.

Changes reach `main` only through pull requests whose `eval` and `build` checks pass on
a branch up to date with `main`, with a code owner's review (`.github/CODEOWNERS`).
Repository administrators may merge their own pull requests without that review, but
no one pushes to `main` directly. Release pull requests from `release-watch` always
need a code owner's approval.

## Versions and support

Pin a release tag rather than `main`. A tag is `<OpenClaw release>-r<N>`:

- `r1` is cut automatically when a release pull request moves `release.nix`'s
  `current` (the `tag-release` workflow), and later `r<N>` by hand for an openclaw-nix
  fix on the same OpenClaw release. Each GitHub release names the OpenClaw release, the
  gateway store path and what changed since the previous tag.
- The gateway package's own revision (`openclaw-gateway-<release>-nix.<N>`) changes only
  when the gateway build does, so a fix release that leaves the gateway alone keeps its
  store path and its cached build.

The compiled gateway is built and runs on nixpkgs' Node 24, raised to the Node release OpenClaw
requires while nixpkgs is behind it (`packages/nodejs.nix`: 2026.10.6 refuses to start on
Node older than 24.22.1, and 2026.12.16 recommends 24.24.0, the December 2026 security
release). Only the OpenClaw build uses it; the rest of a host keeps its
own `nodejs_24`.

What is supported:

- **The latest tag.** Fixes land on `main` and in the next tag only; there are no
  backport branches.
- **One release behind, for recovery.** `release.nix`'s `accepted` keeps the previous
  OpenClaw release buildable, so a host can keep one instance a release behind (see the
  upgrade skill's cadence).
- **Stable OpenClaw releases only.** No betas, and no release published before its tag
  peels to the release notes' release SHA.
- **Interfaces** (`lib`, `overlays`, module options, `homeManagerModules`): a breaking
  change is named in the release notes, and a renamed option keeps working, with a
  warning, for at least one OpenClaw release line (about a month).

## CI and cache

`eval` evaluates every output. When a release pins the npm gateway, `build` tests
that path and `compiled` tests the source backup. A backup failure labels the
release PR `compiled-backup-broken`. Without a pin, `build` tests the source path.
Both paths cover the gateway, hotfix layer, CLI, desktop and plugins. `eval` also
runs nix-openclaw's own checks on the release
(`checks.nix-openclaw-*`, from its `lib.mkChecks`): its Home Manager module evaluated
with `pins/openclaw-config-options.nix` over this package set, its lock checker on
`pins/runtime-plugin-locks` (compatibility ranges, report consistency, and the plugins
a host needs kept supported), and its script tests. None compiles OpenClaw.
With the repository variable `CACHIX_CACHE` and the secret `CACHIX_AUTH_TOKEN` set,
CI pushes each available gateway, its Node and the compile's pnpm dependency set
to Cachix during review.
A consumer that adds the cache as a substituter and sets `sharedBuild`
downloads the gateway instead of compiling it. The dependency set's store path depends
on its hash alone, so even a consumer with its own `gatewayArgs` fetches that from the
cache instead of the npm registry. `BUILD_RUNNER` selects a larger runner (the source
build peaks around 15 GB).

The public cache is `alinaos-openclaw-nix`:

```nix
nix.settings = {
  extra-substituters = ["https://alinaos-openclaw-nix.cachix.org"];
  extra-trusted-public-keys = ["alinaos-openclaw-nix.cachix.org-1:vLkWgaUe6XR3H+bIMF6QvMvxbrZJLFL9WyaVyrRD8Jo="];
};
```

## Supply chain

- **Workflows** pin every action by commit SHA; Dependabot proposes updates weekly.
- **Each release** carries, from `release-evidence` (`scripts/release-evidence.sh`):
  SBOMs of each available gateway's JavaScript tree and Nix runtime closure (CycloneDX
  and SPDX), grype's vulnerability matches for both with a summary
  (`vulnerabilities.md`), and `store-paths.json`, the cached store paths with their NAR
  hashes. A pinned release includes the compiled backup only when cached.
  The manifest and the SBOMs have a GitHub build-provenance attestation. The
  scan reports; it does not block a release.
- **Verify** a release before trusting the cache:

  ```sh
  gh release download 2026.10.3-r1 --repo alinaos-org/openclaw-nix -p store-paths.json
  gh attestation verify store-paths.json --repo alinaos-org/openclaw-nix
  # after substituting, each path's NAR hash must match the manifest's
  nix path-info --json --json-format 1 <path> | jq -r '.[].narHash'
  ```

- **Reproducibility:** `reproducibility` rebuilds each available gateway weekly with
  `nix build --rebuild` and fails if the output differs from the cached one, listing
  the files that differ. It always publishes the cached build's per-file hashes
  (`scripts/file-hashes.sh`), so a host that compiled its own can compare. **The
  gateway was not reproducible** through `2026.10.3-nix.1`:
  - nix-openclaw linked three undeclared dependencies (`strip-ansi`, `combined-stream`,
    `hasown`) to whichever copy `find` listed first. `strip-ansi` resolved to 7.2.0 in
    one build and 6.0.1 in another.
  - pnpm's install timestamps (`prunedAt`, `lastValidatedTimestamp`) and a leftover
    Vitest cache varied.
  - The native Control UI's chunk hashes differed between two CI builds.
  
  `nix.2` fixes the first two: it links each of those dependencies to its highest
  version, records the release's build time in pnpm's metadata, and drops the cache.
  CI then rebuilt `nix.2` bit for bit. The Control UI difference was intermittent, so
  the weekly check is what shows whether it is gone. When it fails, it keeps both
  copies of the differing files.
- **Without this cache:** every source is a fixed-output fetch, so leaving the
  substituter out builds everything locally: the pnpm dependency set from the npm
  registry, then the compile (about 5 minutes on 8 cores, peaking around 15 GB).
- **A private cache**, signed with your own key, so no host trusts
  `alinaos-openclaw-nix.cachix.org`: build (or substitute and verify) the release on a
  builder, then copy it into your cache. With an S3 bucket:

  ```sh
  nix key generate-secret --key-name cache.example.com-1 > cache.secret
  nix key convert-secret-to-public < cache.secret > cache.public
  nix build github:alinaos-org/openclaw-nix/2026.10.3-r1#gateway --option substitute false
  nix copy --to "s3://example-nix-cache?region=eu-west-1&secret-key=$PWD/cache.secret" ./result
  ```

  Hosts then list only `s3://example-nix-cache?region=eu-west-1` in `substituters` and
  the contents of `cache.public` in `trusted-public-keys`. [Attic](https://github.com/zhaofengli/attic)
  works the same way for a self-hosted cache.

## Security

Report a vulnerability privately, as [SECURITY.md](SECURITY.md) describes, not in a
public issue. It also sets out what is in scope here and what belongs to OpenClaw or
nix-openclaw.

## License

openclaw-nix's own files are MIT (`LICENSE`). OpenClaw itself is MIT. Several outputs
are built with [nix-openclaw](https://github.com/alinaos-org/nix-openclaw) (our fork of
[upstream's](https://github.com/openclaw/nix-openclaw)), which is
AGPL-3.0 with no additional permissions, so an organization with an AGPL policy should
review this before deploying. The parts that come from nix-openclaw, as of this
release:

| openclaw-nix output | nix-openclaw part | How it is used |
|---|---|---|
| `gateway` (and every layer over it) | `nix/gateway-recipe/packages/openclaw-gateway-source.nix` and the files it reads | the source recipe, called and overridden |
| `gateway` | `nix/gateway-recipe/scripts/gateway-build.sh`, `gateway-prebuild.sh` | copied into the build and edited (`packages/gateway`) |
| `runtime-plugins`, `pkgs.openclawRuntimePlugins` | `nix/lib/openclaw-runtime-plugin.nix`, `nix/scripts` | the plugin builder, called with this flake's lock set, and the lock generator |
| `overlays.default` | `overlays.default` | applied first, for the CLI tool bundle |
| `homeManagerModules.openclaw` | `homeManagerModules.openclaw` | imported, with this release's typed options as its module argument |
| `homeManagerModules.configOverlay` | `homeManagerModules.openclaw` | extends its `programs.openclaw.instances` options |
| `checks.nix-openclaw-*` | `lib.mkChecks` (`nix/checks`, `nix/scripts`) | its module, lock and script checks, called with this flake's pins |

These are build recipes and configuration modules. None of nix-openclaw's code runs
inside the gateway, and none is served over a network. `NOTICE` lists the components
and their licenses. Removing the dependency means replacing each row with an
openclaw-nix implementation written from OpenClaw's own build. That is tracked as
future work, and the server module (`nixosModules.openclaw`) already needs none of it
beyond the packages.
