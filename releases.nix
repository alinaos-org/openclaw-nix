# Pinned OpenClaw releases. Each entry is the exact commit peeled from the
# release tag (it must equal the release notes' "release SHA"), never a branch
# or tag. scripts/new-release.py writes new entries; pnpmDepsHash is per system
# because the dependency store is fetched for the host platform only;
# desktopDebHash is the release's amd64 desktop .deb (packages/desktop).
# scripts/pin-upstream-gateway.py adds upstreamGateway when nix-openclaw
# packages this exact release commit from npm.
# `sessionIconPicker = false;` builds a release with OpenClaw's own session icon
# picker: new-release.py sets it when openclaw-nix's picker patch does not apply,
# and the re-port deletes it (README, "Session icons").
{
  "2026.12.27" = {
    rev = "b93f6a2acf78c6d9ade22814545d6303f463cdae";
    sourceHash = "sha256-rkXkX5Zs92i3NLuRJ2MuoD6b4+5YNYOp4lk+OkZU17U=";
    pnpmDepsHash.x86_64-linux = "sha256-Zav4V9tsZZH48nYZ5fVzo3GggXMT+NQGffRpKqD6FRI=";
    desktopDebHash.x86_64-linux = "sha256-7ENP7SrPVQe8LA7tHJMv/APP2uHF+qP/SPmMlZ/lb1Y=";
    buildTimestamp = "2027-01-01T09:42:51Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.29.1";
        integrity = "sha512-edPKuNmB2NUZLNrjo9gSkTaRV7YRoITuFxyBjIyNxrdFG+RIcMmYL5gbMgzxo9pm+glQqjy2adNh8UATtXdlIg==";
      };
      darwin-x64 = {
        version = "0.29.1";
        integrity = "sha512-etFIpuq+QkshgbqNxUEztyZQfH8y36BAXVuFY+eEvMerpiEguBaTGpHZudryiOIwPluQMgFYfcC2xYs44z4dIQ==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.26" = {
    rev = "2272609b4932dfc1bf4c15f21f461d0b8bd059e0";
    sourceHash = "sha256-OXsrC7WdJX4yRAD6/5SWZRhfRiFplwswSYHmmQSeNR4=";
    pnpmDepsHash.x86_64-linux = "sha256-Zav4V9tsZZH48nYZ5fVzo3GggXMT+NQGffRpKqD6FRI=";
    desktopDebHash.x86_64-linux = "sha256-06e9Cr53ChiB0VzTkaVKUIcHb0VbeORC8OS3tuLShUI=";
    buildTimestamp = "2026-12-31T21:37:59Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.29.1";
        integrity = "sha512-edPKuNmB2NUZLNrjo9gSkTaRV7YRoITuFxyBjIyNxrdFG+RIcMmYL5gbMgzxo9pm+glQqjy2adNh8UATtXdlIg==";
      };
      darwin-x64 = {
        version = "0.29.1";
        integrity = "sha512-etFIpuq+QkshgbqNxUEztyZQfH8y36BAXVuFY+eEvMerpiEguBaTGpHZudryiOIwPluQMgFYfcC2xYs44z4dIQ==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.25" = {
    rev = "9de52b02b32bec5dba7fe025f22f37df2cfce903";
    sourceHash = "sha256-UbVVZw++A9GqqINRAKo6NSw2v78rb9KB1iB9engLldg=";
    pnpmDepsHash.x86_64-linux = "sha256-OY4Sj7l3MC9nFoHPVx6fZkw2rhuwfQMpJT//UKaNpIo=";
    desktopDebHash.x86_64-linux = "sha256-KPGUTnCGju3fo3VUiwXPDGMwMrQHsnnPyetDxTtWFAk=";
    buildTimestamp = "2026-12-31T03:54:35Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.29.1";
        integrity = "sha512-edPKuNmB2NUZLNrjo9gSkTaRV7YRoITuFxyBjIyNxrdFG+RIcMmYL5gbMgzxo9pm+glQqjy2adNh8UATtXdlIg==";
      };
      darwin-x64 = {
        version = "0.29.1";
        integrity = "sha512-etFIpuq+QkshgbqNxUEztyZQfH8y36BAXVuFY+eEvMerpiEguBaTGpHZudryiOIwPluQMgFYfcC2xYs44z4dIQ==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.24" = {
    rev = "f9a7b8a84b707d0ec3de6156972f439587ad9ea0";
    sourceHash = "sha256-y+TdU2+CHGLCIh9bL8kIvVj0Sc7of3Gs4A/vprSlNuk=";
    pnpmDepsHash.x86_64-linux = "sha256-OY4Sj7l3MC9nFoHPVx6fZkw2rhuwfQMpJT//UKaNpIo=";
    desktopDebHash.x86_64-linux = "sha256-yebySqU63gJHEczcwrolFkHJovx1pk35+rlw5QL72as=";
    buildTimestamp = "2026-12-29T23:13:52Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.29.1";
        integrity = "sha512-edPKuNmB2NUZLNrjo9gSkTaRV7YRoITuFxyBjIyNxrdFG+RIcMmYL5gbMgzxo9pm+glQqjy2adNh8UATtXdlIg==";
      };
      darwin-x64 = {
        version = "0.29.1";
        integrity = "sha512-etFIpuq+QkshgbqNxUEztyZQfH8y36BAXVuFY+eEvMerpiEguBaTGpHZudryiOIwPluQMgFYfcC2xYs44z4dIQ==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.22" = {
    rev = "4c846a0888237bb5d255af8c4f21b62acf30b82e";
    sourceHash = "sha256-ylNPl9GgA/+sTfclhcrqrTKu3vlco3thap07zqgJbo4=";
    pnpmDepsHash.x86_64-linux = "sha256-SEIYGJY2DQhla2jRGdQseUryS5YN+17wCI+TPKUY1WI=";
    desktopDebHash.x86_64-linux = "sha256-HpeZ529klZfmE989+68tGVwLQAZda+ZZ76XI5oF5LdA=";
    buildTimestamp = "2026-12-27T07:17:10Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.29.1";
        integrity = "sha512-edPKuNmB2NUZLNrjo9gSkTaRV7YRoITuFxyBjIyNxrdFG+RIcMmYL5gbMgzxo9pm+glQqjy2adNh8UATtXdlIg==";
      };
      darwin-x64 = {
        version = "0.29.1";
        integrity = "sha512-etFIpuq+QkshgbqNxUEztyZQfH8y36BAXVuFY+eEvMerpiEguBaTGpHZudryiOIwPluQMgFYfcC2xYs44z4dIQ==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.21" = {
    rev = "65b513ad40242d1357f02104f3d2a30d1681f6d6";
    sourceHash = "sha256-qriYqycd4mA7a/PIWsMe/i3aUI1xsIDJCBqauuQ+8kk=";
    pnpmDepsHash.x86_64-linux = "sha256-SEIYGJY2DQhla2jRGdQseUryS5YN+17wCI+TPKUY1WI=";
    desktopDebHash.x86_64-linux = "sha256-ssCxCC2fOYmCBYuLvqB1Ay6SrJuv1P3Juk28ETGC4l4=";
    buildTimestamp = "2026-12-25T07:14:20Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.29.1";
        integrity = "sha512-edPKuNmB2NUZLNrjo9gSkTaRV7YRoITuFxyBjIyNxrdFG+RIcMmYL5gbMgzxo9pm+glQqjy2adNh8UATtXdlIg==";
      };
      darwin-x64 = {
        version = "0.29.1";
        integrity = "sha512-etFIpuq+QkshgbqNxUEztyZQfH8y36BAXVuFY+eEvMerpiEguBaTGpHZudryiOIwPluQMgFYfcC2xYs44z4dIQ==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.20" = {
    rev = "23b5b23cd946fc0ee2bdef0a5aed6b47a86b4ddd";
    sourceHash = "sha256-qg0ZG2qR34VmzB4v58ph6Yy+U6IgenVVGOPe+oADQkQ=";
    upstreamGateway = {
      rev = "f9b0cf9974a3cb6fa2c68949ba790bfd0ad3cc5c";
      narHash = "sha256-6pwuIPYEFQpO/LrfgJA3rL+S/DV+6hmEBWUkdF/fVpQ=";
    };
    pnpmDepsHash.x86_64-linux = "sha256-6z1VU28CgmRxEB2euQoq4mzWFnc/CNs8LTkgGXNg/mA=";
    desktopDebHash.x86_64-linux = "sha256-w53uSXqs9aAlg6KgdnhKtmshnBpuS2hhgT1DZyZNMuc=";
    buildTimestamp = "2026-12-24T07:57:42Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.29.1";
        integrity = "sha512-edPKuNmB2NUZLNrjo9gSkTaRV7YRoITuFxyBjIyNxrdFG+RIcMmYL5gbMgzxo9pm+glQqjy2adNh8UATtXdlIg==";
      };
      darwin-x64 = {
        version = "0.29.1";
        integrity = "sha512-etFIpuq+QkshgbqNxUEztyZQfH8y36BAXVuFY+eEvMerpiEguBaTGpHZudryiOIwPluQMgFYfcC2xYs44z4dIQ==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.18" = {
    rev = "1cb84450d50ab14ed2bc8cdb3833eebf3a4d0da9";
    sourceHash = "sha256-RNqPksTLZe+ZaGNObCt88P9kTUiAwEuwHmZX1Xc3RPE=";
    pnpmDepsHash.x86_64-linux = "sha256-JJI13IwkihOZkuRA/howO5yQLsWfqQO8aMzPyMn2pRI=";
    desktopDebHash.x86_64-linux = "sha256-p4WRXqIN/WWPsuE8GsiG2yRs7dP31lRzxrIRWePX2mc=";
    buildTimestamp = "2026-12-22T13:23:17Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.17" = {
    rev = "db01929db97d6f868691ec17d4c3dd99125ca9da";
    sourceHash = "sha256-HEMhlf81qf1kRdKLrQV4xfETHe/QYNwO+yrNv7bXzbc=";
    pnpmDepsHash.x86_64-linux = "sha256-2wpvZd5pgwFb1am9qoBpk0b7E1TBxhl+kggqxYjjxRc=";
    desktopDebHash.x86_64-linux = "sha256-Q1tCiPOG2mq9tSojxQqhrpgTnFhoPPb748xQfTC3EpE=";
    buildTimestamp = "2026-12-21T06:37:40Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.16" = {
    rev = "012a4574c4f1eb233ebdcdf75fc0b4fcd9786c76";
    sourceHash = "sha256-BKVLpEy2tgviTVhMHorTxnSZuQ/amlPH1nPGezXD5bo=";
    pnpmDepsHash.x86_64-linux = "sha256-2wpvZd5pgwFb1am9qoBpk0b7E1TBxhl+kggqxYjjxRc=";
    desktopDebHash.x86_64-linux = "sha256-If6Yjajr/VDkUUDtDnyadpk6F8ITXje80hOfGeFNBFk=";
    buildTimestamp = "2026-12-19T04:27:25Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.15" = {
    rev = "5a832c27afe8ceb5d5b6b5c215d6f2199bf7d7a8";
    sourceHash = "sha256-6W8UUiqgqHRdE8U5nP6YO6OtA41WeDqXYiTYuHSzeiQ=";
    pnpmDepsHash.x86_64-linux = "sha256-XZa2g8X9qGwGLlMNIy7sd6L81hE1zHa7UT96TH9mZqQ=";
    desktopDebHash.x86_64-linux = "sha256-b8DGI+dUaryFZCxzYOiOe9t1OaKLTXwxVJRNZDPV42M=";
    buildTimestamp = "2026-12-17T14:55:38Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.14" = {
    rev = "2b74bd89eaeb454340f892c909d8c50dba9dff15";
    sourceHash = "sha256-xNoriUeJi6dOrD2bxFX3mW5sy3s7gwK+67wdfY0kxg4=";
    pnpmDepsHash.x86_64-linux = "sha256-91NYxWE8Yuxt/Zwst2d9oLmbuIL/lVL5hzCS4Fc9gPE=";
    desktopDebHash.x86_64-linux = "sha256-jqsHXgH5IYEOWwJxzq32bT5vURXyMUc2kkWicjUL2C4=";
    buildTimestamp = "2026-12-17T02:04:53Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.12" = {
    rev = "7ee53dbe2ecd10dd503a769da5d1395b4fa25e36";
    sourceHash = "sha256-hB2Lq0fZgbONCRUcp00QIUtaWBSgQhPyN7lnkh83dIM=";
    pnpmDepsHash.x86_64-linux = "sha256-1Xuh2Eh454zegdGlHG9QftiWHxFyZ1oQlOr5CGvzEIU=";
    desktopDebHash.x86_64-linux = "sha256-N30KHEHrRKM9EX76SV9hNOndY+2jVD0OaeJrAfYjeJk=";
    buildTimestamp = "2026-12-15T05:06:32Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.3" = {
    rev = "c690870c055d6fa0c7b421b5e95ed207b2f79704";
    sourceHash = "sha256-GZpCZUMXybBLRjweceWYvdG2jVDro5BCn5s7kv0TahU=";
    pnpmDepsHash.x86_64-linux = "sha256-6Q07rH4DXplAREjhStXPOQzbgMr7p+On7IB4DdXQy4M=";
    desktopDebHash.x86_64-linux = "sha256-Y2W4TLRE0TW69y2g+ShXXgu+9BrCQ1DwbNUpOwJ6yXU=";
    buildTimestamp = "2026-12-04T12:39:26Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.2" = {
    rev = "8c9b2cb02e839b61a73c9ed0c605fb02f49f51c7";
    sourceHash = "sha256-jPMHLV3zg18bRTLDmsEAQlXyjVzZI5Re4b2lwkqxXZ8=";
    pnpmDepsHash.x86_64-linux = "sha256-6Q07rH4DXplAREjhStXPOQzbgMr7p+On7IB4DdXQy4M=";
    desktopDebHash.x86_64-linux = "sha256-Y2J//cA+0z9tGkKIuVL7Q4hx8CHzTUqfLxOwz8XMkHg=";
    buildTimestamp = "2026-12-03T10:08:19Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.12.1" = {
    rev = "6a27c358fd6ccffdaa274b0760eb99085835b588";
    sourceHash = "sha256-SUh/2yGpUefU5dLEGS22hb50BpysS4LdNtpXvvOBgBg=";
    pnpmDepsHash.x86_64-linux = "sha256-6Q07rH4DXplAREjhStXPOQzbgMr7p+On7IB4DdXQy4M=";
    buildTimestamp = "2026-12-01T21:29:20Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.28.2";
        integrity = "sha512-cixGTQu9nZkX1AdnII4MZzoywINyH7/BG9Pix0AJoE22U7lak3VVEeGKrJ7G9/8Os3SYSvtzk6eipVqNcX087Q==";
      };
      darwin-x64 = {
        version = "0.28.2";
        integrity = "sha512-+eGmrPB0xysts7HrPDi62Fu6gi69uNLNhJLYOXl/iJQxE2U9ubZWixSaY5bjlXjVSTGQii3qUU7+iDaKPIARVw==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.11.10" = {
    rev = "6ea542fd97e2876aa4c871ccc494ed5419a03c5c";
    sourceHash = "sha256-ajc5XVPuYIyPZKFDj2c3SGKNsqaD6xZgwGkRqcDzEJw=";
    pnpmDepsHash.x86_64-linux = "sha256-DUpfJ9NfOSYj0uLyXklTVW56I9RgOsQyTBRMlO2Y+hU=";
    desktopDebHash.x86_64-linux = "sha256-GNO6KEHG6CrMbM23HPIH8YZ/oMULn2SMYkThjo+db/M=";
    buildTimestamp = "2026-11-24T23:06:25Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.27.1";
        integrity = "sha512-RXheLSPD8K0IiJ4p6KW8JVlrLd148OM84Z6wDerEmiF3/RbiiBUerNJ+LIzjyxDesZoCQIr8okq6zLdjSZkvdg==";
      };
      darwin-x64 = {
        version = "0.27.1";
        integrity = "sha512-2CfUUGJc4dwaTuvo4xiKq5zbF9p6p6Cp+zS+M0hTg2E8RLPH/i2+CtF1MOeeMY6q/7FlpS4AOBcf4NNQmLCZFA==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.11.9" = {
    rev = "0032b1d7ffd0a59afdf7d2223d8df3250df9057e";
    sourceHash = "sha256-Z20TrTqNz9rDSHD0p81WwoklsDuejBYR6NgxcqVbmCc=";
    pnpmDepsHash.x86_64-linux = "sha256-2nsFU1DdDMheApKwwCdHW/xM/TW+b7WoGeqnq8zfMc8=";
    buildTimestamp = "2026-11-24T12:10:16Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.27.1";
        integrity = "sha512-RXheLSPD8K0IiJ4p6KW8JVlrLd148OM84Z6wDerEmiF3/RbiiBUerNJ+LIzjyxDesZoCQIr8okq6zLdjSZkvdg==";
      };
      darwin-x64 = {
        version = "0.27.1";
        integrity = "sha512-2CfUUGJc4dwaTuvo4xiKq5zbF9p6p6Cp+zS+M0hTg2E8RLPH/i2+CtF1MOeeMY6q/7FlpS4AOBcf4NNQmLCZFA==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.11.7" = {
    rev = "e31bbf056de321127988ec5c1a36ff1b59297de0";
    sourceHash = "sha256-mNApehyzd0o5SELkvOyFPsaPD85Bvu4JPin3mAWgvnI=";
    pnpmDepsHash.x86_64-linux = "sha256-eIOpuKvAmz94Lh5DL74EAFuom6S3x9Zu/7sIXJrkX/Y=";
    desktopDebHash.x86_64-linux = "sha256-x9QQNKDbHCCTaWzBGQ823u+NEaHoxfxwC2qvAg6X0Ig=";
    buildTimestamp = "2026-11-22T14:04:12Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.27.1";
        integrity = "sha512-RXheLSPD8K0IiJ4p6KW8JVlrLd148OM84Z6wDerEmiF3/RbiiBUerNJ+LIzjyxDesZoCQIr8okq6zLdjSZkvdg==";
      };
      darwin-x64 = {
        version = "0.27.1";
        integrity = "sha512-2CfUUGJc4dwaTuvo4xiKq5zbF9p6p6Cp+zS+M0hTg2E8RLPH/i2+CtF1MOeeMY6q/7FlpS4AOBcf4NNQmLCZFA==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.11.6" = {
    rev = "06afb10d3272cc9deaf38ca6a3b7b839d5935638";
    sourceHash = "sha256-RxT474ub1nndQleEsYR/qd8fXKw8ci7/mihBHlJrWmQ=";
    pnpmDepsHash.x86_64-linux = "sha256-PmhIjidnBMy8F/M8awB2lJ9NlViYhZkyTZILXkH9vGs=";
    desktopDebHash.x86_64-linux = "sha256-qbGgcARsDYa75bm+kRaQwZ0hWLZ3/OuzMOBkFqUSOFw=";
    buildTimestamp = "2026-11-19T08:35:07Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.26.13";
        integrity = "sha512-R3mXijsyLrFVRiLjNlpEcmN9SZWMVd7keZWtVngGp19C56lHm/ye5/UJV2rICe5xsuxXM6q0iGKXkcQdUc9uKA==";
      };
      darwin-x64 = {
        version = "0.26.13";
        integrity = "sha512-s0ZKDbVIQCjUpgwxA3RMmt7UTyGQcWmkicxC7DdOq/hqLwzCRx74nb0zDrbuBHZCW9y6lF6PeqPfppPtwXqjDg==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.11.5" = {
    rev = "e13cf15ece9bbd969b7362927c315362c90c97ff";
    sourceHash = "sha256-QM9QQndWpExuDos12tU71/LFGRNEOZM82uihPFnPlX8=";
    pnpmDepsHash.x86_64-linux = "sha256-gyRqH+IE2SrSQddiXdgpMkAHJNiGEFJOol1pK1R+Los=";
    desktopDebHash.x86_64-linux = "sha256-SJNAPx41h5M0hD6jVULl7tNYEhPG7p87XkwkbCq7Fio=";
    buildTimestamp = "2026-11-17T03:12:30Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
    # The macOS fs-safe natives the worker bundle embeds (packages/gateway/default.nix).
    workerNativeAssets = {
      darwin-arm64 = {
        version = "0.26.13";
        integrity = "sha512-R3mXijsyLrFVRiLjNlpEcmN9SZWMVd7keZWtVngGp19C56lHm/ye5/UJV2rICe5xsuxXM6q0iGKXkcQdUc9uKA==";
      };
      darwin-x64 = {
        version = "0.26.13";
        integrity = "sha512-s0ZKDbVIQCjUpgwxA3RMmt7UTyGQcWmkicxC7DdOq/hqLwzCRx74nb0zDrbuBHZCW9y6lF6PeqPfppPtwXqjDg==";
      };
    };
    # The session icon picker patch does not apply to this release: it builds
    # with OpenClaw's own picker until the patch is re-ported (README,
    # "Session icons"). The re-port deletes these lines.
    sessionIconPicker = false;
  };

  "2026.11.4" = {
    rev = "d843d6af39a42cd3c30084edbeabeece732fd93a";
    sourceHash = "sha256-R3q8kRgXm7idp0RG7lGJBSzrWyvYF+nxSBxpmGD3pg8=";
    pnpmDepsHash.x86_64-linux = "sha256-Usx8TEP8Ewkcz85jwSL1rC5vfNNWMyR5zyx5MeYftmo=";
    desktopDebHash.x86_64-linux = "sha256-/UN+E19y3HJ4WJvsX/Py+jBVt0Vq4gQszVIbZ/Ps+9E=";
    buildTimestamp = "2026-11-15T20:38:57Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.11.3" = {
    rev = "847611dcaa3bf0e2783335f961dd1fd0580e4d9f";
    sourceHash = "sha256-wBHvOpO6Si9ZkymTI5VCSJrMMnJgjpyXrMY7MATP+Js=";
    pnpmDepsHash.x86_64-linux = "sha256-iFrzZl/vcqRYAj+8isNVcoW2c84SRuE4QlAE+oHmDIc=";
    buildTimestamp = "2026-11-10T09:44:17Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.11.2" = {
    rev = "b556fdf457b026574bf0f1e7b4914b15f3f179ce";
    sourceHash = "sha256-ubwo17mNougwqxDo5vpylmhy1b+KYwUXL30wjH2Cjog=";
    pnpmDepsHash.x86_64-linux = "sha256-iFrzZl/vcqRYAj+8isNVcoW2c84SRuE4QlAE+oHmDIc=";
    desktopDebHash.x86_64-linux = "sha256-GQ2JkOeMrzbvAwiaQ0d4l/dZMvUyh8jNFKj5zdntpcs=";
    buildTimestamp = "2026-11-07T10:02:22Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.11.1" = {
    rev = "4ffdd2047d192dd65554de3c8c46c0e0197c6e2a";
    sourceHash = "sha256-/iCQNnuOBXp4/LtAlsZZJ5d4Qxwfc61LlCdUcVvuSYA=";
    pnpmDepsHash.x86_64-linux = "sha256-iFrzZl/vcqRYAj+8isNVcoW2c84SRuE4QlAE+oHmDIc=";
    desktopDebHash.x86_64-linux = "sha256-7AajW1tRTjGbPHY9HmBZg171R0Cyk7/XOxmisfwvDBY=";
    buildTimestamp = "2026-11-05T01:14:32Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.10.10" = {
    rev = "7dc3350cb9f08fcf9a0af5c4845a20d5b2f1a8be";
    sourceHash = "sha256-S4rfwLtZv9tcz0bfWKKykYRvC+DfxXQnSnP+kUy3J8k=";
    pnpmDepsHash.x86_64-linux = "sha256-iFrzZl/vcqRYAj+8isNVcoW2c84SRuE4QlAE+oHmDIc=";
    desktopDebHash.x86_64-linux = "sha256-MNazQYP2okkSN2WtHD6YFejwcS2h0k5LZXQBZq+C8BM=";
    buildTimestamp = "2026-11-02T19:28:02Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.10.9" = {
    rev = "8b18b5578f66eab1501cba4cef2310d88bfb9a41";
    sourceHash = "sha256-JmP3YwDwyLScNkeSUAJfmaWlhzj/ctsERXzBgYtqGzw=";
    pnpmDepsHash.x86_64-linux = "sha256-+Dzk7bCh6av0rX77plzSiOx1i3tk0ZhB7ckiaLFNhBQ=";
    desktopDebHash.x86_64-linux = "sha256-8qmqmEh5WXfRy0WEoXXMl+58nfeJZSQcoEYwBRBhjyQ=";
    buildTimestamp = "2026-10-29T11:01:13Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.10.8" = {
    rev = "dc2523e5a5c7a309517fd7fa834add938231d526";
    sourceHash = "sha256-YdvJPrXEumzZRI+0/9b73yBnXNP3zD4UvML9vw1ezL4=";
    pnpmDepsHash.x86_64-linux = "sha256-rCj9b7iwyr82vWuFJFs8KhEt22FlAynooMlTSYLDoyU=";
    desktopDebHash.x86_64-linux = "sha256-5pehxaswLO8EBFg0AMsfqQDgWHKBWZ8IXhE/pM6OhgE=";
    buildTimestamp = "2026-10-27T04:14:13Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.10.7" = {
    rev = "157d8c2bc3ea2fa183afdc11088e69690bf8e64e";
    sourceHash = "sha256-J/jIhSX0fRmUw0cv/2i2YXUOBw4yimIndp9LO6ueq2U=";
    pnpmDepsHash.x86_64-linux = "sha256-rCj9b7iwyr82vWuFJFs8KhEt22FlAynooMlTSYLDoyU=";
    desktopDebHash.x86_64-linux = "sha256-IqOd6hUs1l3ilb2r1Wz2Tb4tOaT0CWXu0L4+mi/TxvA=";
    buildTimestamp = "2026-10-24T02:13:54Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.10.6" = {
    rev = "fe06181dc5ecc01cf8904abbfc26925925efefbc";
    sourceHash = "sha256-bobJYn46LJzAmo9Naz6W3nla1rsVGPiptYpHxTegneg=";
    pnpmDepsHash.x86_64-linux = "sha256-X7ymog1YJp8RMU62ZvRXW9F1/ewtzP5ytzXvC84fKpQ=";
    buildTimestamp = "2026-10-22T08:45:01Z";
    pnpmBootstrapVersion = "12.15.0";
    tsdownHeapMb = "6144";
  };

  "2026.10.5" = {
    rev = "1b58cb9a1b4f4353e1add63c8506db4d890962e8";
    sourceHash = "sha256-+Bqk2u4hDiyqK1upJ96tc6Zu5dDNjIl/yhKtMB1XUZw=";
    pnpmDepsHash.x86_64-linux = "sha256-X7ymog1YJp8RMU62ZvRXW9F1/ewtzP5ytzXvC84fKpQ=";
    buildTimestamp = "2026-10-18T17:13:45Z";
    pnpmBootstrapVersion = "12.9.0";
    tsdownHeapMb = "6144";
  };

  "2026.10.4" = {
    rev = "383c124cc32ffee3f8e56f549b88da94d269a4af";
    sourceHash = "sha256-g6lSQUZsyW4yWpIn9SrH8fDvzhFXcU4W2XUxxwd6EFw=";
    pnpmDepsHash.x86_64-linux = "sha256-IN34WeTkOvWROLa73tTCzSRt1QqAsIT3FgNzSB8URBQ=";
    buildTimestamp = "2026-10-15T07:58:34Z";
    pnpmBootstrapVersion = "12.5.1";
    tsdownHeapMb = "6144";
  };

  "2026.10.3" = {
    rev = "59cb44796b0f1f0daa0e37af8b1495abb45d9bc1";
    sourceHash = "sha256-eNcTYmHZyPiVKOsqdafGBJ//XFQXfsS+2sRsIJ733/o=";
    pnpmDepsHash.x86_64-linux = "sha256-IN34WeTkOvWROLa73tTCzSRt1QqAsIT3FgNzSB8URBQ=";
    buildTimestamp = "2026-10-13T07:22:49Z";
    pnpmBootstrapVersion = "12.5.1";
    tsdownHeapMb = "6144";
  };

  "2026.10.2" = {
    rev = "b8952d477f0c932d8ddc6da5c89cab5a169b6ff1";
    sourceHash = "sha256-zJ5lnF5HmLfhIrbAYTYatwuTDpDxEP92YGK1A3Y6Ki8=";
    pnpmDepsHash.x86_64-linux = "sha256-IN34WeTkOvWROLa73tTCzSRt1QqAsIT3FgNzSB8URBQ=";
    buildTimestamp = "2026-10-11T22:23:15Z";
    pnpmBootstrapVersion = "12.5.1";
    tsdownHeapMb = "6144";
  };

  "2026.10.1" = {
    rev = "e178c39e9aae3fa440735217f9aef9574f286677";
    sourceHash = "sha256-KWbh0iUzav08tohNFh76T2vIALfd5un5w3RHDCfe8yw=";
    pnpmDepsHash.x86_64-linux = "sha256-IN34WeTkOvWROLa73tTCzSRt1QqAsIT3FgNzSB8URBQ=";
    buildTimestamp = "2026-10-10T17:45:18Z";
    pnpmBootstrapVersion = "12.5.1";
    tsdownHeapMb = "6144";
  };
}
