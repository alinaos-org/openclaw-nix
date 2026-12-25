#!/usr/bin/env bash
# Release evidence for the gateway this checkout builds:
#
#   scripts/release-evidence.sh <out-dir> [<flake>]
#
# <flake> is the release's checkout (default: this one), so a tag cut before this
# script existed can still be described by the current one.
# - gateway-npm.{cdx,spdx}.json: SBOM of the gateway's npm dependency tree (syft over
#   the installed node_modules), where nearly all of its third-party code is;
# - gateway-nix.{cdx,spdx}.json: SBOM of its Nix runtime closure (sbomnix: Node,
#   OpenSSL, glibc, ...);
# - gateway-{npm,nix}.vulns.json: grype's matches for each SBOM, and vulnerabilities.md,
#   a summary by severity;
# - upstream-{npm,nix}.*: the same evidence for the hotfixed npm gateway when
#   pinned. Keep the published gateway-* names for the compiled tree.
# - store-paths.json: the store paths the cache serves (the source build and its pnpm
#   dependency set) with their NAR hashes, which a consumer compares with
#   `nix path-info --json` after substituting.
#
# The tools come from the release's locked nixpkgs (`--inputs-from <flake>`). The scan reports
# and never fails the release: the findings are upstream's dependencies, and a release
# that waits on them never ships its own fixes.
set -euo pipefail
out=${1:?usage: release-evidence.sh <out-dir> [<flake>]}
flake=$(cd "${2:-.}" && pwd)
mkdir -p "$out"
out=$(cd "$out" && pwd)

tool() { echo "$(nix build --no-link --print-out-paths --inputs-from "$flake" "nixpkgs#$1")/bin/$1"; }
syft=$(tool syft)
grype=$(tool grype)
sbomnix=$(tool sbomnix)

version=$(nix eval --raw -f "$flake/release.nix" current)
pinned=$(nix eval --json "$flake#packages.x86_64-linux" --apply 'p: p ? gateway-npm')
paths=()
sboms=()
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
"$grype" db update

scan() {
  local name=$1 tree=$2 sbom
  sboms+=("$name-npm" "$name-nix")
  echo "$name: $tree"
  "$syft" scan "dir:$tree" -q \
    --select-catalogers +javascript-package-cataloger \
    --source-name "openclaw-$name" --source-version "$version" \
    -o cyclonedx-json="$out/$name-npm.cdx.json" -o spdx-json="$out/$name-npm.spdx.json"

  # Metadata enrichment would evaluate all of nixpkgs.
  (cd "$scratch" && "$sbomnix" "$tree" --exclude-meta \
    --cdx "$out/$name-nix.cdx.json" --spdx "$out/$name-nix.spdx.json" --csv "$scratch/$name.csv")
  for sbom in "$name-npm" "$name-nix"; do
    "$grype" "sbom:$out/$sbom.cdx.json" -q -o json --file "$out/$sbom.vulns.json"
  done
}

# The backup job may still be running when a pinned release ships.
compiled() {
  gateway=$(nix build "$@" --no-link --print-out-paths "$flake#gateway") &&
    deps=$(nix build "$@" --no-link --print-out-paths "$flake#gateway.pnpmDeps")
}
if [ "$pinned" = false ]; then
  compiled
elif ! compiled --max-jobs 0; then
  echo "::warning::Compiled gateway or pnpm dependencies unavailable from cache. Scanning only the npm gateway."
  gateway=""
fi
if [ -n "$gateway" ]; then
  paths+=("$gateway" "$deps")
  scan gateway "$gateway"
fi
if [ "$pinned" = true ]; then
  base=$(nix build --no-link --print-out-paths "$flake#gateway-npm")
  node=$(nix build --no-link --print-out-paths "$flake#gateway-npm.passthru.node")
  npm=$(nix build --no-link --print-out-paths "$flake#gateway-npm-hotfixed")
  paths+=("$base" "$node" "$npm")
  scan upstream "$npm"
fi

# Format 1: an object keyed by store path, with SRI NAR hashes.
nix path-info --json --json-format 1 "${paths[@]}" \
  | jq --arg version "$version" '
      {openclaw: $version, paths: (to_entries | map({path: .key, narHash: .value.narHash, narSize: .value.narSize}))}' \
  > "$out/store-paths.json"

{
  echo "## Vulnerability scan (grype)"
  echo
  echo "OpenClaw $version"
  if [ -n "$gateway" ]; then
    echo "Compiled gateway \`$(basename "$gateway")\`."
  fi
  if [ "$pinned" = true ]; then
    echo "Upstream npm gateway with hotfixes \`$(basename "$npm")\`."
  fi
  echo '"Fixed in" is the first fixed version where one exists.'
  for sbom in "${sboms[@]}"; do
    echo
    echo "### ${sbom} ($(jq '.components | length' "$out/$sbom.cdx.json") components)"
    echo
    jq -r '
      [.matches[] | .vulnerability.severity] | group_by(.) | map("\(.[0]): \(length)")
      | if length == 0 then "No matches." else join(", ") end' "$out/$sbom.vulns.json"
    jq -r '
      [.matches[] | select(.vulnerability.severity == "Critical" or .vulnerability.severity == "High")
        | "| \(.vulnerability.severity) | \(.artifact.name) \(.artifact.version) | \(.vulnerability.id) | \(.vulnerability.fix.versions | join(", ")) |"]
      | unique
      | if length == 0 then empty
        else "", "| Severity | Package | Vulnerability | Fixed in |", "|---|---|---|---|", .[] end' \
      "$out/$sbom.vulns.json"
  done
} > "$out/vulnerabilities.md"
cat "$out/vulnerabilities.md"
