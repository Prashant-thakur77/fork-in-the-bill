"""The flagsmith-flag-hygiene skill: its classification rules (classify.jq), its SKILL.md, and the
recorded demo. The scripts' calls to Flagsmith run for real in .github/workflows/e2e-skill-hygiene.yml."""

from __future__ import annotations

import json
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
            flag("dark_mode", refs=2),
            flag("new_pricing", refs=1, weights={"new": 100}, type_="MULTIVARIATE"),
        ]
    )
    assert rows["dark_mode"] == rows["dark_mode"] | {"verdict": "keep", "reasons": ["read in 2 tracked file(s)"]}
    assert rows["new_pricing"]["verdict"] == "keep"
    assert "fully rolled out (variant new at 100%)" in rows["new_pricing"]["reasons"][1]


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
    for script in ("inventory.sh", "archive.sh", "verify.sh", "rollback.sh", "receipt.sh"):
        assert f"scripts/{script}" in text
        assert (SKILL / "scripts" / script).stat().st_mode & 0o111, f"{script} is not executable"


def test_recorded_demo_exits_as_the_gates_say() -> None:
    steps = [json.loads(x) for x in (SKILL / "demo" / "steps.jsonl").read_text().split("\n") if x.strip()]
    exits = {s["title"].split(".")[0]: s["exit"] for s in steps if s["kind"] == "transcript"}
    assert exits == {"1a": 0, "1b": 0, "2a": 1, "2b": 10, "2c": 13, "2d": 11, "2e": 0, "3": 0, "4": 0, "5": 10}
    archived = next(s for s in steps if s["title"].startswith("2e."))
    assert json.loads(archived["stdout"])["archived"] == ["checkout_v2", "legacy_export", "old_banner", "promo_2025"]
