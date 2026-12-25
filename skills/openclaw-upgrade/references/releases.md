# Releases in openclaw-nix

## The release pull request

The `release-watch` workflow checks hourly (at :17; GitHub often starts scheduled runs
late). When OpenClaw publishes a stable release newer than `release.nix`'s `current`,
compared by version rather than GitHub's "latest" flag (`scripts/newest-stable.jq`:
backports such as 2026.9.33 never count, correction releases such as 2026.7.1-2 do), it
runs:

- `scripts/new-release.py <v>`: tag to the commit it peels to, which must equal the
  release notes' "release SHA"; the source hash; the pnpm bootstrap version; the pnpm
  dependency hash (from `.#gateway.pnpmDeps`); the `releases.nix` entry and
  `release.nix`. Its session icon picker check (`--icon-picker-only`, its own step in
  the workflow) dry-runs the picker patch on the release source with the build's
  `patch -F0` and sets `sessionIconPicker = false;` in the entry when it no longer
  applies (below).
- `scripts/pin-upstream-gateway.py <v>` pins the newest commit on openclaw/nix-openclaw
  main packaging this version and source revision, including subsequent fixes. A
  source mismatch fails. Exit 3 leaves the release on our shared compile. The watcher
  retries on the open bot branch and dispatches CI if the pin changes. It refreshes
  an existing pin only after `build` fails on the branch head.
- `scripts/generate-plugin-locks.sh <v>`: every runtime plugin OpenClaw's catalogs list,
  locked at the same release, into `pins/runtime-plugin-locks` (`report.json` says which
  were skipped and why). Evaluation fails while the set is for another release.
- `scripts/pin-runtime-plugins.py <v>`: the few plugins outside the catalogs
  (`pins/runtime-plugins.json`), at the same release. Exit 2 means a plugin's
  dependencies changed: check its lock shape (`overlay.nix`, `manualLocks`).

It pushes `release-<v>`, opens a pull request and dispatches CI on it. An npm pin
error warns and leaves the compile selected until the hourly retry. When another
step fails, it pushes what the steps before it pinned, opens a draft pull request titled
"pinning failed at <step>" and fails the run (2026.10.5's pnpm step failed on a source
patch and left nothing to see for 15 hours). Finish the pin on that branch, then mark it
ready.

The session icon picker patch is the one patch that never blocks a release. When it no
longer applies, or it applies but CI's gateway build fails in a step it changes (the
Control UI build or its tests; CI then commits the switch to the branch itself), the
pull request is titled "(stock session icon picker)", labelled `stock-icon-picker` and
stays ready: that release builds and ships with OpenClaw's own picker, without the
patch and its UI tests. An open issue with the same label holds the re-port's
checklist; a later release that falls back too comments on it. Report such a pull
request as "ships with the stock session icon picker". Saved icons still show on the
stock UI (library icons are SVG data URLs, emoji are text; both pass the gateway's
validation unchanged), so it is no reason to hold the release. CI falls back only on
release-watch's own branch and dispatched runs: on a branch someone has committed to,
add `sessionIconPicker = false;` to the release's entry by hand (it changes no pnpm
hash); CI's eval job then labels the pull request and comments on the issue.

A correction release (`v2026.7.1-2`) keeps its base version in `package.json`, and
OpenClaw publishes its plugins at that version: the lock generator takes the plugin
version from the release's `package.json`, the overlay's `packageVersion` is that
version, and `checkSingleRelease` accepts it for runtime plugins only. To do it by hand,
run the same scripts in a clone (the lock generation takes hours on a slow link;
the `plugin-locks` workflow runs it on a branch instead).

Opening the pull request needs "Allow GitHub Actions to create and approve pull requests"
(Settings, Actions, General: the organization first, then the repository). Without it the
workflow fails after pushing the branch, and the CI dispatch after that never runs; open
the pull request by hand and CI starts on it (2026.10.3); the next run opens a draft
pull request for a pushed branch that has none. While a release pull request
stays open, each run rebases its branch onto a moved `main` and reruns CI, as long as
the branch holds only the watcher's own commits; anything else it leaves for a person.

`main` takes a pull request once `eval`, `build` and `nixos-module` pass on a branch up
to date with it. The code-owner ruleset is disabled until there is a second
maintainer, so arm auto-merge with a rebase and the pull request lands when CI is
green. GitHub refuses to arm one that is already mergeable; merge that one directly.

A release pull request whose only commit is the watcher's stays `BLOCKED` with auto-merge
armed and every dispatched check green (2026.10.7). Its `pull_request` CI run waits for
approval (`action_required`), and the checks of the dispatched run never attach to the
pull request, so the required checks look missing. The ruleset also asks a person to
approve changes nobody is attributed for. Approve the run
(`gh api -X POST repos/<owner>/<repo>/actions/runs/<id>/approve`), which reruns CI on the
`pull_request` event (about 30 minutes), and approve the pull request after reviewing it.
Earlier releases hid both because a person had pushed a commit to the branch.

Merging tags `<release>-r1` (the `tag-release` workflow). A later openclaw-nix fix on the same release is tagged
`-r2` and up by dispatching that workflow. Hosts that pin tags move to the new tag
instead of running `nix flake update`.

Release-specific values are data, not gates: the `releases.nix` entry
(`pnpmBootstrapVersion`, `tsdownHeapMb`, `buildTimestamp`) and the plugin locks.

## CI and the cache

- `eval` evaluates every package and check with `nix eval` of their `drvPath`s. Not
  `nix flake check --no-build`: it evaluates read-only, so a source copy the CLI tool
  bundle needs is never added to a fresh store and evaluation fails.
- `build` tests the pinned npm gateway, its hotfixes, CLI, desktop and runtime
  plugins when available. The optional `compiled` job then tests the source build
  and handles the stock picker fallback. A failed backup gets the
  `compiled-backup-broken` label. Without a pin, `build` does the source build itself.
  CI pushes each Node and base gateway and the compile's pnpm dependencies to Cachix
  during review when the cache token is available.
- Compare the host's uncustomized `pkgs.openclawNix.compiledGateway.drvPath` with the
  locked input's `.#gateway-npm` when `passthru.npmPackage` is true. Skip
  `scripts/fetch-or-compile.sh` then. Otherwise compare with `.#gateway`. With
  `upstreamGateway` and no pin the host takes the same cached compile as
  `sharedBuild`. Use `--fetch` for that fallback. Leave this flake's nixpkgs unfollowed.
  After removing a `follows`, run `nix flake update openclaw-nix`: a plain relock
  resolved a fresh nixpkgs instead of this flake's locked one. The pnpm dependency set is
  a fixed-output path, so every consumer reuses it, even one compiling its own gateway.
- Merge the release pull request any way (merge, squash or rebase): the gateway's store
  path follows the source content, not the commit, so the build CI pushed stays valid
  (2026.10.3: a rebase merge kept the path).
- The cached compile is a large download (2026.10.3: 880 MB compressed, 2.9 GB unpacked).
  On a slow link with the pnpm set already local (the release kept its hash), compiling
  is faster: about 5 minutes on 8 cores, and the same store path.
  `scripts/fetch-or-compile.sh` makes that choice before the consumer's closure: it
  compiles with substitution off only when nothing but the source and the compile is
  missing, and fetches otherwise.
- `checkSingleRelease` matches OpenClaw's own package names, including layered ones
  (`openclaw-gateway-custom-fenced-<release>`), and fails a closure carrying any other
  release.

## Patch layer

Both gateways pin the same source revision. Only the compile gets source changes
such as the session icon picker. Both take the hotfix and customize layers. The
npm gateway's sealed remote-worker bundle keeps upstream's skill hardlink refusal
and automatic plugin installs. Check the hotfix receipts' `archivedFiles`.

- **Build repairs** (`packages/gateway`): Nix-layout fixes in the source build, such as
  the host-only pnpm fetch, per-plugin dependency trees, the `openclaw` self-reference,
  CJS entries as regular files, managed Codex app-server links, procps and the esbuild
  shutdown fix, plugin assets copied before the runtime overlay is staged, and bundled
  Control UI builds materialized in `dist-runtime`.
- **Hotfixes** (`packages/hotfix/patch-*.mjs`, most with a `test-*.mjs` run in the
  build): edits to the built, minified `dist/` for upstream bugs not yet fixed. `dist/`
  file names are content-hashed (`targets-D2B3dd7O.mjs`), so each release moves the code
  they target. Each patch checks the exact text it replaces, found exactly once, in the
  chunk it expects; worker copies are found by content, and sandboxed checks take
  minified helper names from the call shape. From 2026.11.5 the bundler mangles local
  names too (tsdown `keepNames`, `toplevel: false`), so an anchor on a local variable
  holds for one build only: match the code's shape with any identifier, or carry a
  release-gated set of the minified names, and still require each exactly once. Gates
  read "from release X on" (`atLeast`), so a new release needs no version edit and
  inherits every patch.
- **Own source patches** (`ownSourcePatches` in `packages/gateway`, such as the session
  icon picker): applied to the source at `--fuzz=0` before the compile, so a release that
  rewrites their context fails release-watch's build. Re-port the patch at
  `patches/<name>` and keep the previous one as `patches/<previous release>/<name>`,
  chosen with `lib.versionOlder upstreamVersion "<new release>"`; the same file name
  keeps the older release's store path. 2026.10.5 rewrote the session menu's icon tests:
  the patch was regenerated with `git diff` in a scratch repository of the release
  source, and the build's UI tests ran the patched tests. Since 2026.10.10 the picker
  patch's only upstream edit is a three-line hook in `session-icon-picker-solid.tsx`, and
  a release it does not apply to, or whose Control UI build or tests it fails, builds
  with the stock picker (`sessionIconPicker = false;`, above). Its re-port ships as a fix
  release: port the hook (or update `ownUiTestExclusions`), delete the line
  (`new-release.py <v> --icon-picker-only` reports "applies again" while it is still
  set), bump `localRevision`, close the issue, and dispatch `tag-release` for `-r<N>`. The
  pnpm dependency set is the same with and without the patch, so the re-port keeps the
  release's `pnpmDepsHash`.
- **The consumer's customize layer** (`packages/custom`): `replaceBundledChannels` requires
  and filters each channel's metadata on both trees. Only the npm gateway tolerates
  a missing plugin directory and logs it.
  `extraCommands` carry their own anchor checks (for example a plugin SDK export patch).

Per release, read the changelog against each patch, each host plugin and anything on the
host that speaks the gateway protocol (a route allowlist, for example). When a patch
fails, decide from the changelog and the new code whether upstream fixed the bug (drop
the patch, its test and its gate) or moved it (re-port the anchors).

Auditing a point release: GitHub's compare view stops at 300 files, so diff the sources:
`diff -rq <old>/src <new>/src`, each from `nix eval --raw .#gateway.passthru.upstreamSource`
at the old and new openclaw-nix commit, then grep each patch's anchor symbol in the
changed files.

When the hotfix layer fails in CI, the base package is already in the cache: CI pushes the
source build and its pnpm dependency set right after building them, before the hotfix
step (since 2026.10.8). A host fetches it in about two minutes
(`nix-store -r <.#gateway outPath>` with the cache as a substituter) instead of compiling
it, which peaks around 15 GB. Write patches to find their targets by content, not by
hashed chunk name: glob the candidate pattern (`compact-*.mjs`, `worker/worker-chunk-*.mjs`)
and require each anchor's exact count across the matches (2026.10.8 renamed every chunk
the per-agent compaction patch named; its anchors themselves were unchanged).

For npm, replay with `scripts/scratch-patch-chain.sh .#gateway-npm-hotfixed`.
`scripts/scratch-patch-chain.sh`
evaluates the layer's own `installPhase` and runs it on a scratch copy of that base
(about a minute), reporting every failing patch at once where each Nix rebuild stops at
the first. Start each retry from a fresh copy: a patch that fails part-way leaves its
edit behind, and the next run fails with "already patched" or a phantom "anchor changed".
A re-ported patch must still apply to every release the table accepts: run the chain on
the previous release's base too (2026.10.5's four re-ports were checked on 2026.10.4).
Before any build exists, the published npm package predicts the hotfix breaks: its
`dist/` comes from the same bundler. Check the tarball against the release notes'
`integrity`, unpack it as `<work>/lib/openclaw`, and run each `node` line of the layer's
`installPhase` (`nix eval --raw .#gateway-hotfixed.installPhase`, with the version
argument raised to the new release) on a fresh copy. Calibrate on the previous release's
npm package, where every patch is known to apply: patches that need `dist/worker`,
`dist/extensions/codex/.setup` or installed dependencies, and most tests, fail on both from
the package layout alone, so only a failure the previous release does not show counts.
2026.10.6 took a minute this way and named its one re-port (the stop budget) about two
hours before the source build could.

Afterwards, `scripts/check-plugin-sdk-imports.py <patched package>` checks every host
plugin's `openclaw/plugin-sdk/*` imports against the candidate's built exports; a missing
one would only show at gateway start.

## Release notes

- 2026.10.1, the first stable of the October line (3,055 commits), needed four patches,
  an SDK bridge and one plugin re-ported (25 minutes):
  - The plugin SDK dropped eight subpaths the changelog still called "removal-pending"
    (`infra-runtime`, `config-runtime`, `channel-lifecycle`, `channel-message`,
    `channel-reply-pipeline`, `command-auth`, `discord`, `telegram-account`). Code using
    the trusted diagnostic listener moved to `diagnostic-runtime`.
  - The cloud-worker bundle was split: `dist/worker/worker.mjs` is a stub, the code is
    in `worker/sqlite-store.worker.mjs` (50 MB) and about 5,000 `worker-chunk-*.mjs`,
    some with minified imported helpers.
  - `package-update-activation-recovery.mjs` no longer carries second copies of the
    skill delivery and node enrollment code, and the node bootstrap packer moved into
    `dist/gateway/worker-environments/node-bootstrap-artifact.worker.js`.
  - patch-media-owner had been a no-op since 9.9 and was dropped.
- 2026.10.2 (85 PRs) dropped nothing: none of the six dist patches' source files
  changed, and all six applied unchanged.
- 2026.10.2, later the same day: bundled native Control UI (workboard, slack, discord)
  had never loaded ("Control UI assets could not be loaded" in `plugins.controlUi.list`).
  The build copied plugin assets after the `dist-runtime` overlay was staged, the
  overlay stages links (the asset reader skips links), and the reader rejects hard
  links, which Nix store optimisation creates for every identical file. Fixed by two
  build repairs and the seventh hotfix, `patch-control-ui-store-hardlinks.mjs`.
- 2026.11.5 (2026-11-17) re-ported eleven hotfixes and dropped three, and changed more
  around the build than any release since 2026.10.1:
  - The dist bundle mangles local names (above), so nearly every anchor on a local
    variable failed. Most re-ports match shapes; the plugin runtime owner and skill-tree
    patches carry release-gated minified names.
  - Shutdown has no stop drain: a stop aborts active work. The stop-budget hotfix now
    clamps only the hard exit, in `runAcceptedRequest`'s `armForceExitTimer`
    ([restart hazards](lessons.md#restart-hazards)).
  - Heartbeats are retired. `agents.*.heartbeat` and channel `heartbeatVisibility` fail
    the strict schema and `config validate`, and the heartbeat runner and
    `heartbeat_respond` are gone. Doctor (`retireHeartbeatWithDoctor`, reached only from
    `doctor --fix`) converts each heartbeat cron row in place into an ordinary agentTurn
    automation (same id, name `heartbeat-<agent>`, schedule and anchor;
    `skipIfScratchEmpty`, no declarationKey), maps the heartbeat config into the job, and
    imports workspace `HEARTBEAT.md` files into scratch. It reads the old render, so the
    host removes the keys in the same activation that moves the release. Dropped with
    it: `heartbeatRespondRun`; also dropped, fixed upstream: the Claude loopback
    deferral (upstream defers by default) and Claude CLI transcripts under
    `CLAUDE_CONFIG_DIR`. Qualification needs workspace copies and a cron census
    ([qualifying on copies](lessons.md#qualifying-on-copies)).
  - The worker bundle embeds `@openclaw/fs-safe`'s macOS natives, and tsdown's
    `openclaw:worker-deploy` plugin downloaded each tarball from npm, which the sandbox
    cannot reach. They are pinned per release (`releases.nix` `workerNativeAssets`,
    written by `new-release.py` from the lock) and seeded from fixed-output fetches.
  - `generate-config-options` uses nixpkgs' pnpm: nix-openclaw's pnpm 12.6.0 could not
    parse 2026.11.5's lobster patch.
  - Board widgets registered as their own content kind (`registerBoardWidgetContentKind`)
    are gone: doctor turns a pinned one into an inert "Retired widget" preview, and a
    plugin calling the API without a feature check fails registration.
