# The OpenClaw release this package set builds. Every package the overlay
# exports (gateway, CLI, runtime plugins) derives from `current`, and
# `checkSingleRelease` fails a closure that carries any other OpenClaw version.
#
# scripts/new-release.py <version> adds the release to releases.nix and moves
# `current`; the previous release stays in `accepted` so a consumer can keep a
# recovery instance one release behind.
{
  current = "2026.12.27";
  accepted = ["2026.10.1" "2026.10.2" "2026.10.3" "2026.10.4" "2026.10.5" "2026.10.6" "2026.10.7" "2026.10.8" "2026.10.9" "2026.10.10" "2026.11.1" "2026.11.2" "2026.11.3" "2026.11.4" "2026.11.5" "2026.11.6" "2026.11.7" "2026.11.9" "2026.11.10" "2026.12.1" "2026.12.2" "2026.12.3" "2026.12.12" "2026.12.14" "2026.12.15" "2026.12.16" "2026.12.17" "2026.12.18" "2026.12.20" "2026.12.21" "2026.12.22" "2026.12.24" "2026.12.25" "2026.12.26" "2026.12.27"];
}
