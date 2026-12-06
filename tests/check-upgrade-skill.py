"""Check an assembled openclaw-upgrade skill: frontmatter, script syntax, links, anchors
and pinned or forbidden rules.

    check-upgrade-skill.py <skill dir>
"""
import ast
import pathlib
import re
import subprocess
import sys

root = pathlib.Path(sys.argv[1])
problems = []

front = (root / "SKILL.md").read_text(encoding="utf8").split("---")[1]
if not re.search(r"^name: openclaw-upgrade$", front, re.M):
    problems.append("SKILL.md: frontmatter name is not openclaw-upgrade")
if not re.search(r"^description: .+", front, re.M):
    problems.append("SKILL.md: no description")
if not (root / "references/host.md").is_file():
    problems.append("references/host.md is missing")

for script in sorted((root / "scripts").iterdir()):
    if script.suffix == ".py":
        try:
            ast.parse(script.read_text(encoding="utf8"))
        except SyntaxError as error:
            problems.append(f"{script.name}: {error}")
    elif script.suffix in (".sh", ".env"):
        result = subprocess.run(["bash", "-n", str(script)], capture_output=True, text=True)
        if result.returncode:
            problems.append(f"{script.name}: {result.stderr.strip()}")


def slug(heading):
    text = re.sub(r"[^\w\s-]", "", heading.strip().lower())
    return re.sub(r"\s+", "-", text)


def anchors(path):
    return {slug(m.group(1)) for m in re.finditer(r"^#+\s+(.+)$", path.read_text(encoding="utf8"), re.M)}


for doc in sorted(root.rglob("*.md")):
    for target in re.findall(r"\]\(([^)\s]+)\)", doc.read_text(encoding="utf8")):
        if re.match(r"[a-z]+:", target):
            continue
        file, _, anchor = target.partition("#")
        path = (doc.parent / file).resolve() if file else doc
        if not path.exists():
            problems.append(f"{doc.relative_to(root)}: broken link {target}")
        elif anchor and path.suffix == ".md" and anchor not in anchors(path):
            problems.append(f"{doc.relative_to(root)}: no heading for {target}")

# Rules a review corrected, so a rewrite cannot drop them silently. Text is compared
# with whitespace collapsed, so rewrapping a paragraph does not trip a check.
pinned = [
    ("references/lessons.md", r"`enabled` is the gateway-wide `cron\.enabled`",
     "the cron-started check must be scoped to gateways with cron enabled"),
    ("references/lessons.md", r"`nextRunAtMs` and `state\.admissionDeferred\.retryAtMs`",
     "an overdue job must be judged against the scheduler's due time"),
    ("references/lessons.md", r"every `cron\.list` projection \(and `cron\.get`\) strips `state\.queuedAtMs`",
     "a check must not rely on queuedAtMs, which cron.list never returns"),
    ("references/lessons.md", r"A run since the start is not proof\. A manual run",
     "a run since the start must not count as proof: a manual run fakes it"),
    ("references/lessons.md",
     r"Neither `cron\.list` nor `cron\.runs` records whether a run was scheduled or manual",
     "the lesson must say no read tells a manual run from a scheduled one"),
    ("references/lessons.md",
     r"only when the log cannot confirm `cron: started` and it is past that due time by a margin",
     "an overdue job must fail a gateway only without log proof and past a margin"),
    ("references/lessons.md",
     r"when the log cannot confirm the start, an enabled time-scheduled job overdue past the"
     r" margin, whatever runs it shows since the start",
     "the host check must fail an overdue time-scheduled job whatever runs it shows"),
    ("SKILL.md", r"on each gateway with cron enabled, that its \[cron scheduler started\]",
     "step 10's cron check must be scoped to gateways with cron enabled"),
    ("SKILL.md", r"runs since the start do not show it",
     "step 10 must not let a run since the start stand for a started scheduler"),
    ("references/host-profile.md",
     r"cron-started check\]\([^)]*\) with its grace window and overdue margin for gateways"
     r" with cron enabled, taking proof from the log only",
     "the host profile's cron check must be scoped to cron enabled, name its margin and"
     " take proof from the log only"),
]
# Rules a review found wrong, so a rewrite cannot bring them back.
forbidden = [
    ("references/lessons.md", r"count a job with `queuedAtMs`",
     "cron.list strips queuedAtMs, so a check cannot count a queued job by it"),
    ("references/lessons.md", r"since the start proves the scheduler",
     "a manual run sets lastRunAtMs with no timer armed, so a run since the start proves nothing"),
    ("references/lessons.md", r"no run since the start\)",
     "a run since the start must not excuse an overdue job"),
]
for rules, wanted in ((pinned, True), (forbidden, False)):
    for file, pattern, rule in rules:
        text = re.sub(r"\s+", " ", (root / file).read_text(encoding="utf8"))
        if bool(re.search(pattern, text)) != wanted:
            problems.append(f"{file}: {rule}")

for problem in problems:
    print(problem)
print(f"openclaw-upgrade skill: {len(problems)} problems")
sys.exit(1 if problems else 0)
