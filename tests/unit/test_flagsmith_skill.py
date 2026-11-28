"""The flagsmith-prove-it-works skill's scripts against a fake `flagsmith` CLI on PATH.

Covers the whole job (inspect to receipt), a Flagsmith error (shown as Flagsmith said it, not
retried, environment key redacted) and the approval gate (nothing is ended without the plan id the
human saw). The fake is tests/fixtures/fake_flagsmith.py; the scripts run under /bin/sh.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "skills" / "flagsmith-prove-it-works" / "scripts"
FAKE = ROOT / "tests" / "fixtures" / "fake_flagsmith.py"
POLICIES = ROOT / "flagsmith" / "policies"
ENV_KEY = "EnvKeyFake0123456789"

pytestmark = pytest.mark.skipif(shutil.which("jq") is None, reason="the skill's scripts need jq")


class Fake:
    def __init__(self, tmp: Path) -> None:
        self.tmp = tmp
        self.state_path = tmp / "fake-state.json"
        self.dir = tmp / "repo" / "experiments" / "routing"
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        exe = bin_dir / "flagsmith"
        exe.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE}" "$@"\n')
        exe.chmod(0o755)
        self.env = {
            "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
            "HOME": str(tmp),
            "FAKE_FS_STATE": str(self.state_path),
            "GIT_AUTHOR_NAME": "t",
            "GIT_AUTHOR_EMAIL": "t@example.invalid",
            "GIT_COMMITTER_NAME": "t",
            "GIT_COMMITTER_EMAIL": "t@example.invalid",
        }
        self.write(
            {
                "env_key": ENV_KEY,
                "features": {},
                "metrics": [],
                "experiments": [],
                "results": {},
                "next_id": 1,
                "calls": [],
            }
        )
        (tmp / "repo").mkdir()
        subprocess.run(["git", "init", "-q", str(tmp / "repo")], check=True, env={**os.environ, **self.env})

    def read(self) -> dict[str, Any]:
        return json.loads(self.state_path.read_text())

    def write(self, state: dict[str, Any]) -> None:
        self.state_path.write_text(json.dumps(state))

    def run(self, script: str, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["/bin/sh", str(SCRIPTS / script), str(self.dir), *args],
            capture_output=True,
            text=True,
            env=self.env,
            check=False,
            timeout=60,
        )

    def ok(self, script: str, *args: str) -> dict[str, Any]:
        proc = self.run(script, *args)
        assert proc.returncode == 0, proc.stderr
        lines = proc.stdout.strip().splitlines()
        assert len(lines) == 1, proc.stdout
        return json.loads(lines[0])

    def calls(self, needle: str) -> list[list[str]]:
        return [c for c in self.read()["calls"] if needle in " ".join(c)]

    def set_results(self, cost_ctw: float, solved_ctw: float, n: tuple[int, int] = (60, 64)) -> None:
        state = self.read()
        exp = state["experiments"][-1]
        ids = {m["name"]: m["id"] for m in state["metrics"]}

        def metric(name: str, ctw: float) -> dict[str, Any]:
            return {
                "metric_id": ids[name],
                "variants": {"control": {"n": n[0], "sum": n[0] * 0.5}, "lanes_v1": {"n": n[1], "sum": n[1] * 0.35}},
                "inference": {"lanes_v1": {"chance_to_win": ctw, "lift": -0.3, "ci_low": -0.4, "ci_high": -0.2}},
            }

        state["results"][str(exp["id"])] = {
            "as_of": "2026-11-29T00:30:00Z",
            "is_final": False,
            "payload": {
                "metrics": [metric("task_cost", cost_ctw), metric("task_solved", solved_ctw)],
                "srm_p_value": None,
            },
        }
        self.write(state)


def setup_and_start(fake: Fake) -> None:
    fake.ok("inspect.sh", "agent_routing")
    fake.ok(
        "setup.sh",
        "agent_routing",
        "--control",
        f"@{POLICIES / 'control.json'}",
        "--variant",
        f"lanes_v1=@{POLICIES / 'lanes_v1.json'}",
        "--metric",
        "task_cost:mean:down:decrease",
        "--metric",
        "task_solved:occurrence:up:not_decrease",
    )
    fake.ok(
        "prereg.sh",
        "--name",
        "lanes_v1 vs control",
        "--hypothesis",
        "The cheaper delegate model lowers cost per task without lowering the solve rate.",
        "--ship",
        "lanes_v1",
        "--primary",
        "task_cost:0.95",
        "--guardrail",
        "task_solved:0.05",
        "--min-n",
        "50",
        "--git",
    )
    started = fake.ok("start.sh")
    assert started["status"] == "running"
    assert started["prereg_in_hypothesis"] is True


@pytest.fixture
def fake(tmp_path: Path) -> Fake:
    return Fake(tmp_path)


def test_whole_job_ships_the_winner_and_leaves_a_trail(fake: Fake) -> None:
    setup_and_start(fake)
    state = fake.read()
    exp = state["experiments"][0]
    variant_id = state["features"]["agent_routing"]["variants"][0]["id"]
    allocations = exp["body"]["experiment_rollout"]["multivariate_feature_state_values"]
    assert allocations == [{"multivariate_feature_option": variant_id, "percentage_allocation": 50}]
    sha = json.loads((fake.dir / "state.json").read_text())["prereg"]["sha256"]
    assert sha in exp["hypothesis"]

    assert fake.ok("status.sh")["metrics"] == {}
    assert fake.ok("decide.sh")["verdict"] == "wait"

    fake.set_results(cost_ctw=0.99, solved_ctw=0.4)
    status = fake.ok("status.sh", "--refresh")
    assert status["refresh"] == {"exposures": "accepted", "results": "accepted"}
    assert status["metrics"]["task_cost"]["lanes_v1"]["ctw"] == 0.99
    decision = fake.ok("decide.sh")
    assert decision["verdict"] == "ship"
    assert decision["ship"] == "lanes_v1"

    gate = fake.run("end.sh")
    assert gate.returncode == 10, gate.stderr
    plan = json.loads(gate.stdout)
    assert f"rollout_variant={variant_id}" in plan["will"]
    assert not fake.calls("complete/")

    ended = fake.ok("end.sh", "--approve", plan["plan_id"], "--by", "Test Approver")
    assert ended["ended"]["status"] == "completed"
    assert ended["verify"]["serves_winner"] is True
    complete = fake.calls("complete/")
    assert len(complete) == 1
    assert complete[0][complete[0].index("-F") : complete[0].index("-F") + 2] == ["-F", "rollout_decision=variant"]
    assert f"rollout_variant={variant_id}" in complete[0]

    receipt = fake.ok("receipt.sh")
    text = Path(receipt["receipt"]).read_text()
    assert sha in text
    assert "approved by Test Approver" in text
    assert "complete/ -X POST -F rollout_decision=variant" in text
    tag = subprocess.run(["git", "-C", str(fake.dir), "tag"], capture_output=True, text=True, check=True).stdout
    assert tag.strip() == f"prereg-agent_routing-{sha[:8]}"
    for path in fake.dir.iterdir():
        assert ENV_KEY not in path.read_text(), path


def test_flagsmith_error_is_shown_as_is_and_not_retried(fake: Fake) -> None:
    fake.ok("inspect.sh", "agent_routing")
    fake.ok(
        "setup.sh", "agent_routing", "--control", "a", "--variant", "b=bee", "--metric", "task_cost:mean:down:decrease"
    )
    fake.ok("prereg.sh", "--name", "n", "--hypothesis", "h", "--ship", "b", "--primary", "task_cost:0.95")
    state = fake.read()
    message = '{"experiment_rollout":["Must include all feature\'s variants."]}'
    state["fail"] = [
        {
            "match": "experiments/ -X POST",
            "stderr": f"{message}\nError: POST http://fake/api/v1/environments/{ENV_KEY}/experiments/"
            " returned 400 Bad Request\n",
        }
    ]
    fake.write(state)
    proc = fake.run("start.sh")
    assert proc.returncode == 1
    assert "Flagsmith error (exit 1) from: flagsmith api api/v1/environments/<env>/experiments/ -X POST" in proc.stderr
    assert message in proc.stderr
    assert ENV_KEY not in proc.stderr + proc.stdout
    assert len(fake.calls("experiments/ -X POST")) == 1
    assert "id" not in json.loads((fake.dir / "state.json").read_text()).get("experiment", {})


def test_refresh_rate_limit_is_reported_not_retried(fake: Fake) -> None:
    setup_and_start(fake)
    fake.set_results(cost_ctw=0.99, solved_ctw=0.4)
    state = fake.read()
    state["rate_limited"] = True
    fake.write(state)
    status = fake.ok("status.sh", "--refresh")
    assert status["refresh"]["results"].startswith("refused (429): A refresh was requested recently")
    assert len(fake.calls("results/refresh/")) == 1


def test_approval_gate(fake: Fake) -> None:
    setup_and_start(fake)
    assert fake.run("end.sh").returncode == 1  # no decision yet
    fake.set_results(cost_ctw=0.2, solved_ctw=0.4, n=(10, 12))
    fake.ok("status.sh")
    assert fake.ok("decide.sh")["verdict"] == "wait"
    wait = fake.run("end.sh")
    assert wait.returncode == 1 and '"wait"' in wait.stderr

    fake.set_results(cost_ctw=0.2, solved_ctw=0.4)
    fake.ok("status.sh")
    assert fake.ok("decide.sh")["ship"] == "control"
    plan = json.loads(fake.run("end.sh").stdout)
    assert "rollout_decision=control" in plan["will"]
    assert fake.run("end.sh", "--approve", "0" * 12, "--by", "x").returncode == 11
    assert fake.run("end.sh", "--approve", plan["plan_id"]).returncode == 1  # --by is required

    state = fake.read()  # the flag changes after the plan was shown: the old approval no longer works
    state["features"]["agent_routing"]["value"] = "changed"
    fake.write(state)
    assert fake.run("end.sh", "--approve", plan["plan_id"], "--by", "x").returncode == 11
    assert not fake.calls("complete/")

    state["features"]["agent_routing"]["value"] = json.loads((fake.dir / "state.json").read_text())["control"]
    fake.write(state)
    ended = fake.ok("end.sh", "--approve", plan["plan_id"], "--by", "x")
    assert ended["ended"]["rollout_decision"] == "control"
    assert ended["verify"]["fresh_identity"]["variant"] == "control"
    assert fake.run("end.sh", "--approve", plan["plan_id"], "--by", "x").returncode == 1  # already ended
    assert len(fake.calls("complete/")) == 1


def test_edited_preregistration_is_refused(fake: Fake) -> None:
    setup_and_start(fake)
    prereg = fake.dir / "prereg.md"
    prereg.write_text(prereg.read_text().replace(">= 0.95", ">= 0.5"))
    proc = fake.run("decide.sh")
    assert proc.returncode == 1
    assert "never edited" in proc.stderr
    again = fake.run(
        "prereg.sh", "--name", "n", "--hypothesis", "h", "--ship", "lanes_v1", "--primary", "task_cost:0.5"
    )
    assert again.returncode == 1
