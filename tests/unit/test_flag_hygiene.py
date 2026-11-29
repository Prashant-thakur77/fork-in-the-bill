"""The flagsmith-flag-hygiene skill: its classification rules (classify.jq), its SKILL.md, and the
recorded demo. The scripts' calls to Flagsmith run for real in .github/workflows/e2e-skill-hygiene.yml."""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "flagsmith-flag-hygiene"
CLASSIFY = SKILL / "scripts" / "classify.jq"
NOW = 1_800_000_000
DAY = 86_400

pytestmark = pytest.mark.skipif(shutil.which("jq") is None, reason="jq not installed")


def classify(flags: list[dict], min_age_days: int = 14) -> dict[str, dict]:
    data = {"now": NOW, "min_age_days": min_age_days, "flags": flags}
    out = subprocess.run(
        ["jq", "-f", str(CLASSIFY)], input=json.dumps(data), capture_output=True, text=True, check=True
    ).stdout
    return {row["flag"]: row for row in json.loads(out)}


def flag(name: str, *, refs: int = 0, days: int = 60, desc: str = "", tags: list[str] | None = None,
         weights: dict[str, int] | None = None, type_: str = "STANDARD") -> dict:  # fmt: skip
    return {
        "name": name,
        "description": desc,
        "tags": tags or [],
        "type": type_,
        "created": NOW - days * DAY,
        "changed": NOW - days * DAY,
        "enabled": True,
        "value": "x",
        "weights": weights or {},
        "refs": refs,
    }


def test_unused_flag_is_archived_with_the_reason() -> None:
    row = classify([flag("old_banner")])["old_banner"]
    assert row["verdict"] == "archive"
    assert row["reasons"] == ["no tracked file mentions it", "serves single value for everyone"]
    assert row["evidence"]["refs"] == 0 and row["evidence"]["days_since_change"] == 60


def test_permanent_by_tag_or_description_is_never_archived() -> None:
    rows = classify(
        [
            flag("maintenance_mode", tags=["Permanent"]),
            flag("kill_payments", desc="Permanent kill switch"),
        ]
    )
    assert {r["verdict"] for r in rows.values()} == {"keep"}
    assert rows["kill_payments"]["reasons"] == ["marked permanent"]


def test_permanent_wins_over_every_other_rule() -> None:
    row = classify([flag("kill", desc="permanent", days=0, refs=0)])["kill"]
    assert row["verdict"] == "keep" and row["reasons"] == ["marked permanent"]


def test_recently_changed_flags_are_left_alone_until_the_threshold() -> None:
    rows = classify([flag("young", days=3), flag("old", days=30)], min_age_days=14)
    assert rows["young"]["verdict"] == "keep"
    assert rows["young"]["reasons"] == ["changed 3 day(s) ago, under 14"]
    assert rows["old"]["verdict"] == "archive"
    assert classify([flag("young", days=3)], min_age_days=0)["young"]["verdict"] == "archive"


def test_flag_in_code_is_kept_and_a_full_rollout_asks_for_the_code_change() -> None:
    rows = classify(
        [
            flag("dark_mode", refs=2) | {"overrides": 1},
            flag("new_pricing", refs=1, weights={"new": 100}, type_="MULTIVARIATE"),
        ]
    )
    assert rows["dark_mode"] == rows["dark_mode"] | {"verdict": "keep", "reasons": ["read in 2 tracked file(s)"]}
    assert rows["new_pricing"]["verdict"] == "keep"
    assert (
        rows["new_pricing"]["reasons"][1] == "fully rolled out (variant new at 100%): sites.sh lists the code to remove"
    )


def test_unused_full_rollout_is_archived_with_that_evidence() -> None:
    row = classify([flag("checkout_v2", weights={"v2": 100}, type_="MULTIVARIATE")])["checkout_v2"]
    assert row["verdict"] == "archive"
    assert row["reasons"] == ["no tracked file mentions it", "serves variant v2 at 100%"]


def test_split_multivariate_flag_has_no_rollout_evidence() -> None:
    row = classify([flag("ab", weights={"b": 50}, type_="MULTIVARIATE")])["ab"]
    assert row["verdict"] == "archive" and row["evidence"]["rolled_out"] is None


def test_archive_candidates_come_first_then_by_name() -> None:
    order = list(classify([flag("z_keep", refs=1), flag("b"), flag("a")]))
    assert order == ["a", "b", "z_keep"]


def test_skill_md_frontmatter_follows_the_spec() -> None:
    text = (SKILL / "SKILL.md").read_text(encoding="utf-8")
    front = text.split("---")[1]
    name = next(line.split(":", 1)[1].strip() for line in front.splitlines() if line.startswith("name:"))
    desc = next(line.split(":", 1)[1].strip() for line in front.splitlines() if line.startswith("description:"))
    assert name == SKILL.name
    assert 0 < len(desc) <= 1024
    for script in ("inventory.sh", "archive.sh", "sites.sh", "pr.sh", "verify.sh", "rollback.sh", "receipt.sh"):
        assert f"scripts/{script}" in text
        assert (SKILL / "scripts" / script).stat().st_mode & 0o111, f"{script} is not executable"


def test_recorded_demo_exits_as_the_gates_say() -> None:
    steps = [json.loads(x) for x in (SKILL / "demo" / "steps.jsonl").read_text().split("\n") if x.strip()]
    exits = {s["title"].split(".")[0]: s["exit"] for s in steps if s["kind"] == "transcript"}
    assert exits == {"1a": 0, "1b": 0, "2a": 1, "2b": 10, "2c": 13, "2d": 11, "2e": 0, "3a": 0, "3b": 0, "3c": 10,
                     "3d": 0, "3e": 1, "4a": 0, "4b": 10, "4c": 0, "5": 0, "6": 0, "7": 10}  # fmt: skip
    out = {s["title"].split(".")[0]: s["stdout"] for s in steps if s["kind"] == "transcript"}
    assert json.loads(out["2e"])["archived"] == ["checkout_v2", "legacy_export", "old_banner", "promo_2025"]
    assert [r["flag"] for r in json.loads(out["3a"])["remove"]] == ["new_pricing"]
    assert json.loads(out["3d"])["pr"].startswith("https://git.example/")
    last = json.loads(out["4c"])
    assert last["archived"][-1] == "new_pricing" and last["verify"]["ok"] is True


def test_an_override_means_not_fully_rolled_out() -> None:
    plain = flag("dark_mode", refs=2) | {"overrides": 1}
    split = flag("new_pricing", refs=1, weights={"new": 100}, type_="MULTIVARIATE") | {"overrides": 2}
    rows = classify([plain, split, flag("unused") | {"overrides": 1}])
    assert rows["dark_mode"]["reasons"] == ["read in 2 tracked file(s)"]
    assert rows["new_pricing"]["reasons"] == ["read in 1 tracked file(s)"]
    assert rows["unused"]["reasons"] == ["no tracked file mentions it"]
    assert rows["dark_mode"]["evidence"]["overrides"] == 1


def test_a_plain_flag_in_code_with_no_override_points_to_sites() -> None:
    row = classify([flag("dark_mode", refs=2)])["dark_mode"]
    assert row["reasons"] == [
        "read in 2 tracked file(s)",
        "fully rolled out (single value for everyone): sites.sh lists the code to remove",
    ]


# --- sites.sh, pr.sh and the archive after the merge, offline: a fake `flagsmith`, a local bare
# remote and demo/gh-stub.sh as `gh` ------------------------------------------------------------

FAKE_FS = r"""#!/usr/bin/env python3
import json, os, subprocess, sys
state_path = os.environ["FAKE_FS_STATE"]
s = json.load(open(state_path))
argv = sys.argv[1:]
jq = None
if "--jq" in argv:
    i = argv.index("--jq"); jq = argv[i + 1]; argv = argv[:i] + argv[i + 2:]
def emit(obj):
    if jq is None:
        print(json.dumps(obj)); return
    r = subprocess.run(["jq", "-r", jq], input=json.dumps(obj), capture_output=True, text=True, check=True)
    print(r.stdout, end="")
if argv[0] == "config":
    emit({"environment": {"value": "EnvKeyFake"}, "apiUrl": {"value": "http://fake"}, "project": {"value": "1"}})
elif argv[:2] == ["environment", "get"]:
    emit({"id": 1, "name": "Test", "banner_text": "", "minimum_change_request_approvals": 0})
elif argv[:2] == ["flag", "get"]:
    emit(s["flags"][argv[2]])
elif argv[:2] == ["feature", "update"]:
    rest = [x for x in s["archived"] if x != argv[2]]
    s["archived"] = rest + [argv[2]] if "--archive" in argv else rest
    json.dump(s, open(state_path, "w")); emit({})
elif argv[:2] == ["feature", "list"]:
    emit([{"name": n} for n in s["flags"] if "--include-archived" in argv or n not in s["archived"]])
else:
    sys.exit(f"fake flagsmith: unsupported {argv}")
"""

PRICING = """def table(flags):
    if flags.get_feature_value("new_pricing") == "new":
        return ["Starter 9", "Team 29"]
    return ["Basic 10"]


def heading(flags):
    return "New pricing" if flags.get_feature_value("new_pricing") == "new" else "Pricing"
"""
SERVED = """def table(flags):
    return ["Starter 9", "Team 29"]


def heading(flags):
    return "New pricing"
"""
D = "flag-hygiene/t"
needs_git = pytest.mark.skipif(shutil.which("git") is None, reason="git not installed")


class App:
    def __init__(self, tmp: Path) -> None:
        self.repo = tmp / "app"
        self.state = tmp / "fs.json"
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        (bin_dir / "flagsmith").write_text(FAKE_FS)
        shutil.copy(SKILL / "demo" / "gh-stub.sh", bin_dir / "gh")
        for exe in bin_dir.iterdir():
            exe.chmod(0o755)
        mv = {"enabled": True, "value": "old", "segment_overrides": 0, "identity_overrides": 0,
              "variants": [{"id": 1, "key": "new", "value": "new", "weight": 100}]}  # fmt: skip
        self.state.write_text(json.dumps({"flags": {"new_pricing": mv}, "archived": []}))
        remote = tmp / "remote.git"
        self.env = {
            "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
            "HOME": str(tmp),
            "FAKE_FS_STATE": str(self.state),
            "GH_STUB_DIR": str(tmp / "gh"),
            "GH_STUB_REMOTE": str(remote),
            "GIT_AUTHOR_NAME": "t",
            "GIT_AUTHOR_EMAIL": "t@example.invalid",
            "GIT_COMMITTER_NAME": "t",
            "GIT_COMMITTER_EMAIL": "t@example.invalid",
        }
        (self.repo / "src").mkdir(parents=True)
        (self.repo / "src" / "pricing.py").write_text(PRICING)
        (self.repo / "README.md").write_text("app\n")
        self.git("init", "-q", "--bare", "-b", "main", str(remote), cwd=tmp)
        self.git("init", "-q", "-b", "main")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "app")
        self.git("remote", "add", "origin", str(remote))
        self.git("push", "-q", "-u", "origin", "main")
        d = self.repo / D
        d.mkdir(parents=True)
        reasons = [
            "read in 1 tracked file(s)",
            "fully rolled out (variant new at 100%): sites.sh lists the code to remove",
        ]
        inv = [
            {
                "flag": "new_pricing",
                "verdict": "keep",
                "reasons": reasons,
                "evidence": {"refs": 1, "days_since_change": 30},
            }
        ]
        (d / "inventory.json").write_text(json.dumps(inv))
        (d / "state.json").write_text(
            json.dumps({"inventory": {"at": "2026-11-01T00:00:00Z", "repo": ".", "min_age_days": 14}})
        )

    def git(self, *args: str, cwd: Path | None = None) -> str:
        return subprocess.run(["git", *args], cwd=cwd or self.repo, env={**os.environ, **self.env},
                              capture_output=True, text=True, check=True).stdout  # fmt: skip

    def run(self, script: str, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(["/bin/sh", str(SKILL / "scripts" / script), D, *args], cwd=self.repo,
                              env={**os.environ, **self.env}, capture_output=True, text=True, timeout=60)  # fmt: skip

    def out(self, script: str, *args: str, rc: int = 0) -> dict:
        proc = self.run(script, *args)
        assert proc.returncode == rc, proc.stderr
        assert len(proc.stdout.strip().splitlines()) == 1, proc.stdout
        return json.loads(proc.stdout)

    def refused(self, script: str, *args: str) -> str:
        proc = self.run(script, *args)
        assert proc.returncode == 1 and proc.stderr.startswith("refused:"), proc.stdout + proc.stderr
        return proc.stderr


@pytest.fixture
def app(tmp_path: Path) -> App:
    return App(tmp_path)


@needs_git
def test_sites_lists_each_read_and_what_is_served(app: App) -> None:
    out = app.out("sites.sh")
    [row] = out["remove"]
    assert row["flag"] == "new_pricing"
    assert row["serves"] == {"enabled": True, "value": "new"}
    assert [s.split(":")[:2] for s in row["sites"]] == [["src/pricing.py", "2"], ["src/pricing.py", "8"]]
    assert "pr.sh" in out["do"]
    assert (app.repo / "src" / "pricing.py").read_text() == PRICING, "sites.sh must not edit code"


@needs_git
def test_sites_refuses_once_an_override_exists(app: App) -> None:
    fs = json.loads(app.state.read_text())
    fs["flags"]["new_pricing"]["segment_overrides"] = 1
    app.state.write_text(json.dumps(fs))
    assert "no longer served one way to everyone" in app.refused("sites.sh")


@needs_git
def test_pr_refuses_no_change_other_files_and_leftover_reads(app: App) -> None:
    app.out("sites.sh")
    assert "no file changed" in app.refused("pr.sh")
    pricing = app.repo / "src" / "pricing.py"
    pricing.write_text(PRICING.replace('    return "New pricing" if', '    return "x" if'))
    assert "still in code: new_pricing at src/pricing.py:2" in app.refused("pr.sh")
    pricing.write_text(SERVED)
    (app.repo / "README.md").write_text("changed\n")
    assert "files outside the code sites changed: README.md" in app.refused("pr.sh")
    (app.repo / "README.md").write_text("app\n")
    fs = json.loads(app.state.read_text())
    fs["flags"]["new_pricing"]["variants"][0]["weight"] = 50
    app.state.write_text(json.dumps(fs))
    assert "Flagsmith now serves new_pricing" in app.refused("pr.sh")


@needs_git
def test_pr_then_archive_only_after_the_merge(app: App) -> None:
    app.out("sites.sh")
    (app.repo / "src" / "pricing.py").write_text(SERVED)
    plan = app.out("pr.sh", rc=10)
    assert plan["step"] == "pr" and "production" not in plan
    assert plan["sends"][1] == 'git commit -m "Remove the new_pricing flag from code" -- src/pricing.py'
    (app.repo / "src" / "pricing.py").write_text(SERVED + "\n")
    assert app.run("pr.sh", "--approve", plan["plan_id"], "--by", "T").returncode == 11, (
        "an edit after approval changes the plan"
    )
    plan = app.out("pr.sh", rc=10)
    done = app.out("pr.sh", "--approve", plan["plan_id"], "--by", "T")
    assert done["pr"] == "https://git.example/demo/app/pull/1"
    assert app.git("branch", "--show-current").strip() == "main"
    assert app.git("diff", "--name-only", "main", "origin/remove-flags/new_pricing").split() == ["src/pricing.py"]
    body = json.loads((Path(app.env["GH_STUB_DIR"]) / "1.json").read_text())["body"]
    assert "variant new at 100%" in body and "`src/pricing.py:2`" in body and f"archive.sh {D}" in body

    assert "not merged" in app.refused("archive.sh")
    subprocess.run(["gh", "pr", "merge", "1"], env={**os.environ, **app.env}, check=True, capture_output=True)
    assert "tracked files now mention new_pricing" in app.refused("archive.sh"), "not pulled yet"
    app.git("pull", "-q")
    plan = app.out("archive.sh", rc=10)
    assert "code removed in https://git.example/demo/app/pull/1, merged" in plan["will"]
    done = app.out("archive.sh", "--approve", plan["plan_id"], "--by", "T")
    assert done["archived"] == ["new_pricing"] and done["verify"]["ok"] is True
    app.out("receipt.sh")
    receipt = (app.repo / D / "receipt.md").read_text()
    assert "Dead code removed in https://git.example/demo/app/pull/1 (merged " in receipt
