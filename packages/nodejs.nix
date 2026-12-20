# The Node the gateway is built, tested and run on: nixpkgs' Node 24, raised to
# the release OpenClaw requires or recommends while nixpkgs is behind it.
#
# 24.24.0 (2026-12-20): the December 9, 2026 Node security release (17 CVEs, four
# high, among them an HTTP/2 use-after-free). OpenClaw 2026.12.16 flags any 24.x
# below it (runtime.node_security_patch; not an admission floor). nixpkgs has
# 24.24.0 on staging only (NixOS/nixpkgs#599748, version and hash only; its two
# 24.23.0 patches adapt Node to staging's newer shared libuv and hdrhistogram).
#
# 24.22.1 (2026-10-22): 2026.10.6 refuses to start on Node older than 24.22.1
# (src/infra/runtime-guard.ts): the October 2026 security release, which rejects TLS
# chains containing blocked public keys. That release also exposes a brotli constant
# from brotli 1.2.1's fix for the same CVE (CVE-2026-111497), so this Node links
# brotli 1.2.1 when nixpkgs' brotli is older (NixOS/nixpkgs#577208, version and hash
# only); nixpkgs' Node links the system brotli.
#
# This is nixpkgs' own Node 24 build of the newer source. Once this flake's nixpkgs
# has a Node 24 at the floor, this is nixpkgs' nodejs_24, unchanged.
#
# Only the OpenClaw build uses it (overlay.nix passes it to packages/gateway, whose
# hotfix and copy layers run their tests on it too): the rest of a consumer's system
# keeps its nodejs_24 and brotli.
{
  lib,
  path,
  callPackage,
  fetchurl,
  fetchpatch2,
  fetchFromGitHub,
  brotli,
  nodejs_24,
  nodejs-slim_24,
}: let
  floor = {
    version = "24.24.0";
    # https://nodejs.org/dist/v24.24.0/SHASUMS256.txt, node-v24.24.0.tar.xz
    sha256 = "8ee4652b61182ed3770d20d2d2e3ac9cdab571328ebd3f0289359ae2392fbbdd";
  };
  floorBrotli =
    if lib.versionAtLeast brotli.version "1.2.1"
    then brotli
    else
      brotli.overrideAttrs (_: {
        version = "1.2.1";
        src = fetchFromGitHub {
          owner = "google";
          repo = "brotli";
          tag = "v1.2.1";
          hash = "sha256-llY72cYffDv0ugsH0p89xIPEbElV4L8u7U/Fe8hT3gI=";
        };
      });
in
  if lib.versionAtLeast nodejs-slim_24.version floor.version
  then nodejs_24
  else
    callPackage "${path}/pkgs/development/web/nodejs/symlink.nix" {
      # nixpkgs' v24.nix builds with `callPackage ./nodejs.nix`: hand that call the
      # newer brotli.
      nodejs-slim =
        (nodejs-slim_24.override {
          callPackage = fn: args: callPackage fn (args // {brotli = floorBrotli;});
        }).overrideAttrs (old: {
          inherit (floor) version;
          src = fetchurl {
            url = "https://nodejs.org/dist/v${floor.version}/node-v${floor.version}.tar.xz";
            inherit (floor) sha256;
          };
          patches =
            old.patches
            ++ [
              # test-blocklist expects libuv < 1.53's zone truncation; nixpkgs links
              # libuv 1.53.0 (nodejs/node#67002, also on nixpkgs staging's 24.24.0).
              # Test only. Drop with the floor.
              (fetchpatch2 {
                url = "https://github.com/nodejs/node/commit/62b471723d60845d6f094a41348d59d59faf4246.patch?full_index=1";
                hash = "sha256-SotZ/fjslQLIqJ5z5bUFCZ2t+tD3tuGLLK/rN29auYo=";
              })
            ];
        });
    }
