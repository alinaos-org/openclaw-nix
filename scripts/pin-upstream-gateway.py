#!/usr/bin/env python3
"""Pin openclaw/nix-openclaw's newest main commit packaging this OpenClaw release.

Exit 0 when pinned, 3 while upstream has no such release, 1 on error.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

REPO = "openclaw/nix-openclaw"
SOURCE = "nix/sources/openclaw-source.nix"
PIN = re.compile(r"^    upstreamGateway = \{[^{}]*\};\n", re.M)


def field(text, key):
    values = re.findall(rf'^[ \t]*{key}\s*=\s*"([^"]+)";', text, re.M)
    if len(values) != 1:
        raise ValueError(f"expected one {key}, found {len(values)}")
    return values[0]


def newest_match(version, rev, candidates):
    """Candidates are (packaging commit, source file) pairs, newest first."""
    for commit, source in candidates:
        if field(source, "releaseVersion") != version:
            continue
        actual = field(source, "rev")
        if actual != rev:
            raise ValueError(f"{commit} packages {version} from {actual}, expected {rev}")
        return commit
    return None


def run(*args):
    return subprocess.run(args, check=True, stdout=subprocess.PIPE, text=True).stdout


def candidates(since):
    # The source commit must exist before it can be packaged. Walk main's
    # first parents from its tip, including fixes that left SOURCE alone.
    head = "main"
    while head:
        page = json.loads(run("gh", "api", f"repos/{REPO}/commits?sha={head}&since={since}&per_page=100"))
        if not page:
            return
        if head != "main" and page[0]["sha"] != head:
            raise ValueError(f"expected main history starting at {head}")
        for commit in page:
            sha = commit["sha"]
            if head != "main" and sha != head:
                continue  # A side branch of a merge.
            yield sha, run("gh", "api", "-H", "Accept: application/vnd.github.raw+json",
                           f"repos/{REPO}/contents/{SOURCE}?ref={sha}")
            head = commit["parents"][0]["sha"] if commit["parents"] else None
        if len(page) < 100:
            return


def pin(version, table):
    text = table.read_text()
    entries = re.findall(r'^  "' + re.escape(version) + r'" = \{\n.*?^  \};\n', text, re.M | re.S)
    if len(entries) != 1:
        raise ValueError(f"expected one releases.nix entry for {version}")
    entry = entries[0]
    plain, count = PIN.subn("", entry)
    if count > 1 or "upstreamGateway" in plain:
        raise ValueError(f"unexpected upstreamGateway field for {version}")
    rev = field(plain, "rev")
    if not re.fullmatch("[0-9a-f]{40}", rev):
        raise ValueError(f"invalid release revision {rev!r}")
    commit = newest_match(version, rev, candidates(field(plain, "buildTimestamp")))
    if commit is None:
        print(f"{REPO} has no gateway for {version} yet")
        return 3
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise ValueError(f"invalid packaging commit {commit!r}")
    locked = json.loads(run("nix", "flake", "metadata", "--json", f"github:{REPO}/{commit}"))["locked"]
    nar = locked["narHash"]
    if locked["rev"] != commit or not re.fullmatch(r"sha256-[A-Za-z0-9+/]{43}=", nar):
        raise ValueError(f"invalid flake metadata for {commit}")
    block = ('    upstreamGateway = {\n'
             f'      rev = "{commit}";\n'
             f'      narHash = "{nar}";\n'
             '    };\n')
    if count:
        updated = PIN.sub(block, entry)
    else:
        updated = re.sub(r'^    sourceHash = "[^"]+";\n', lambda m: m[0] + block, entry, flags=re.M)
        if updated == entry:
            raise ValueError(f"cannot insert pin after sourceHash for {version}")
    if updated != entry:
        table.write_text(text.replace(entry, updated, 1))
    print(f"OpenClaw {version}: {REPO} at {commit} ({nar})")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: pin-upstream-gateway.py <version>")
    try:
        sys.exit(pin(sys.argv[1], Path("releases.nix")))
    except (OSError, ValueError, KeyError, subprocess.CalledProcessError) as error:
        sys.exit(f"pin-upstream-gateway: {error}")
