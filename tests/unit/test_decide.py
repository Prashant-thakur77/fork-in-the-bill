from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import pytest

from analysis.decide import DecisionError, complete_fields, run
from integrity.ledger import Ledger


def _setup(tmp_path: Path, ship: str, status: str = "running") -> tuple[Path, dict[str, Any]]:
    prereg = tmp_path / "prereg"
    prereg.mkdir()
    reg = prereg / "experiment-2.md"
    reg.write_text("registered text\n", encoding="utf-8")
    sha = hashlib.sha256(reg.read_bytes()).hexdigest()
    numbers = {
        "exp2": {
            "prereg": {"tag": "prereg-exp2", "sha256": sha, "m": 0.2},
            "decision": {"ship": ship, "rule_met": {"flagsmith_95": ship != "control"}, "bars": {}},
            "flagsmith": {"chance_to_beat_control_cost": 0.7, "source_file": "exp2/results.json"},
        }
    }
    (tmp_path / "numbers.json").write_text(json.dumps(numbers), encoding="utf-8")
    run_dir = tmp_path / "runs" / "exp2"
    run_dir.mkdir(parents=True)
    (run_dir / "meta.json").write_text(json.dumps({"flagsmith_experiment_id": "1423"}), encoding="utf-8")
    Ledger(run_dir / "ledger.jsonl")
    (tmp_path / "ids.json").write_text(
        json.dumps({"variants": {"agent_routing": {"lanes_v1": 37431, "lanes_v2": 38243}}}), encoding="utf-8"
    )
    state = {"status": status, "calls": []}
    return tmp_path, state


def _fake_api(state: dict[str, Any]):
    def api(path: str, method: str = "GET", fields: list[str] | None = None) -> Any:
        state["calls"].append((method, path, fields))
        if path.endswith("complete/"):
            state["status"] = "completed"
            return {"status": "completed"}
        decision = None
        if state["status"] == "completed":
            decision = "control"
        return {"id": 1423, "status": state["status"], "rollout_decision": decision}

    return api


def _run(root: Path, state: dict[str, Any], apply: bool) -> dict[str, Any]:
    return run(
        "exp2",
        "envkey",
        apply,
        runs=root / "runs",
        numbers_path=root / "numbers.json",
        prereg_dir=root / "prereg",
        ids_path=root / "ids.json",
        api=_fake_api(state),
    )


def test_fields_for_control_and_variant() -> None:
    assert complete_fields("control", {}) == ["-F", "rollout_decision=control"]
    assert complete_fields("lanes_v2", {"lanes_v2": 38243}) == [
        "-F",
        "rollout_decision=variant",
        "-F",
        "rollout_variant=38243",
    ]
    with pytest.raises(DecisionError):
        complete_fields("lanes_v9", {"lanes_v2": 38243})


def test_dry_run_sends_nothing(tmp_path: Path) -> None:
    root, state = _setup(tmp_path, "control")
    report = _run(root, state, apply=False)
    assert report["applied"] is False
    assert [c[0] for c in state["calls"]] == ["GET"]


def test_apply_ends_the_experiment_and_writes_the_ledger(tmp_path: Path) -> None:
    root, state = _setup(tmp_path, "control")
    report = _run(root, state, apply=True)
    assert report["applied"] is True and report["status_after"] == "completed"
    post = [c for c in state["calls"] if c[0] == "POST"]
    assert post == [
        ("POST", "api/v1/environments/envkey/experiments/1423/complete/", ["-F", "rollout_decision=control"])
    ]
    lines = [json.loads(x) for x in (root / "runs" / "exp2" / "ledger.jsonl").read_text().split("\n") if x]
    assert lines[-1]["payload"]["event"] == "decision_applied"
    assert lines[-1]["payload"]["ship"] == "control"


def test_refuses_when_not_running(tmp_path: Path) -> None:
    root, state = _setup(tmp_path, "control", status="completed")
    with pytest.raises(DecisionError):
        _run(root, state, apply=True)
    assert not [c for c in state["calls"] if c[0] == "POST"]


def test_refuses_when_registration_changed(tmp_path: Path) -> None:
    root, state = _setup(tmp_path, "control")
    (root / "prereg" / "experiment-2.md").write_text("edited after the tag\n", encoding="utf-8")
    with pytest.raises(DecisionError):
        _run(root, state, apply=True)
    assert state["calls"] == []
