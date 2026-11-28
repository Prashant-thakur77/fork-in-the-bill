"""The flagsmith-preregistered-rollout skill's scripts against a fake `flagsmith` CLI on PATH.

Covers the whole job (inspect to receipt), a Flagsmith error (shown as Flagsmith said it, not
retried, environment key redacted), the approval gate (every change is a dry run until the plan id
the person saw is passed back; production also needs its name typed) and the rollback. The fake
is tests/fixtures/fake_flagsmith.py; the scripts run under /bin/sh.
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
SCRIPTS = ROOT / "skills" / "flagsmith-preregistered-rollout" / "scripts"
FAKE = ROOT / "tests" / "fixtures" / "fake_flagsmith.py"
POLICIES = ROOT / "flagsmith" / "policies"
ENV_KEY = "EnvKeyFake0123456789"
GATE = 10

pytestmark = pytest.mark.skipif(shutil.which("jq") is None, reason="the skill's scripts need jq")


class Fake:
    def __init__(self, tmp: Path) -> None:
        self.tmp = tmp
        self.repo = tmp / "repo"
        self.state_path = tmp / "fake-state.json"
        self.dir = self.repo / "experiments" / "routing"
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        exe = bin_dir / "flagsmith"
        exe.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{FAKE}" "$@"\n')
        exe.chmod(0o755)
        gh = bin_dir / "gh"
        gh.write_text(f'#!/bin/sh\nprintf "%s\\n" "$*" >>"{tmp}/gh-calls"\necho https://github.example/pr/12#c1\n')
        gh.chmod(0o755)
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
        self.repo.mkdir()
        (self.repo / "agent.py").write_text('flag = client.get_experiment_flag("agent_routing")\ntrack("task_cost")\n')
        git = {**os.environ, **self.env}
        subprocess.run(["git", "init", "-q", str(self.repo)], check=True, env=git)
        subprocess.run(["git", "-C", str(self.repo), "add", "agent.py"], check=True, env=git)
        subprocess.run(["git", "-C", str(self.repo), "commit", "-q", "-m", "app"], check=True, env=git)

    def read(self) -> dict[str, Any]:
        return json.loads(self.state_path.read_text())

    def write(self, state: dict[str, Any]) -> None:
        self.state_path.write_text(json.dumps(state))

    def update(self, **values: Any) -> None:
        self.write({**self.read(), **values})

    def run(self, script: str, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            ["/bin/sh", str(SCRIPTS / script), str(self.dir), *args],
            capture_output=True,
            text=True,
            env=self.env,
            cwd=self.repo,
            check=False,
            timeout=60,
        )

    def ok(self, script: str, *args: str) -> dict[str, Any]:
        proc = self.run(script, *args)
        assert proc.returncode == 0, proc.stderr
        lines = proc.stdout.strip().splitlines()
        assert len(lines) == 1, proc.stdout
        return json.loads(lines[0])

    def plan(self, script: str, *args: str) -> dict[str, Any]:
        proc = self.run(script, *args)
        assert proc.returncode == GATE, proc.stderr
        plan = json.loads(proc.stdout)
        assert plan["approval_needed"] is True
        return plan

    def approved(self, script: str, *args: str, extra: tuple[str, ...] = ()) -> dict[str, Any]:
        plan = self.plan(script, *args)
        return self.ok(script, *args, "--approve", plan["plan_id"], "--by", "Test Approver", *extra)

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


SETUP = (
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
PREREG = (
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


def setup_and_start(fake: Fake) -> None:
    fake.ok("inspect.sh", "agent_routing")
    plan = fake.plan("setup.sh", *SETUP)
    assert not fake.calls("feature create")  # the dry run changes nothing
    assert "create flag agent_routing" in plan["will"]
    fake.ok("setup.sh", *SETUP, "--approve", plan["plan_id"], "--by", "Test Approver")
    assert fake.ok("setup.sh", *SETUP)["flag"].startswith("reused")  # nothing to create: no gate
    fake.ok("prereg.sh", *PREREG)
    started = fake.approved("start.sh")
    assert started["status"] == "running"
    assert started["prereg_in_hypothesis"] is True


@pytest.fixture
def fake(tmp_path: Path) -> Fake:
    return Fake(tmp_path)


def test_whole_job_ships_the_winner_and_leaves_a_trail(fake: Fake) -> None:
    seen = fake.ok("inspect.sh", "agent_routing", "--events", "task_cost,task_solved")
    assert seen["files_mentioning"] == {"agent_routing": 1, "task_cost": 1, "task_solved": 0}
    assert seen["production"] is False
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
    assert decision["prereg_git"].startswith(f"tag prereg-agent_routing-{sha[:8]}")

    plan = fake.plan("end.sh")
    assert plan["sends"] == [
        f"flagsmith api <env>/experiments/{exp['id']}/complete/ -X POST -F rollout_decision=variant"
        f" -F rollout_variant={variant_id}"
    ]
    assert not fake.calls("complete/")

    ended = fake.ok("end.sh", "--approve", plan["plan_id"], "--by", "Test Approver")
    assert ended["ended"]["status"] == "completed"
    assert ended["verify"]["ok"] is True
    complete = fake.calls("complete/")
    assert len(complete) == 1
    assert complete[0][-4:] == ["-F", f"rollout_variant={variant_id}", "--jq", complete[0][-1]]
    saved = json.loads((fake.dir / "state.json").read_text())["rollback"]["before_end"]
    assert saved["weights"] == {"lanes_v1": 0}

    receipt = fake.ok("receipt.sh", "--pr", "12")
    assert receipt["pr_comment"] == "https://github.example/pr/12#c1"
    assert (fake.tmp / "gh-calls").read_text().strip() == f"pr comment 12 --body-file {fake.dir}/receipt.md"
    text = Path(receipt["receipt"]).read_text()
    assert sha in text
    assert "end: plan" in text and "by Test Approver" in text
    assert "complete/ -X POST -F rollout_decision=variant" in text
    assert '- `agent.py:1`: `flag = client.get_experiment_flag("agent_routing")`' in text
    tag = subprocess.run(["git", "-C", str(fake.dir), "tag"], capture_output=True, text=True, check=True).stdout
    assert tag.strip() == f"prereg-agent_routing-{sha[:8]}"
    for path in fake.dir.iterdir():
        assert ENV_KEY not in path.read_text(), path


def test_flagsmith_error_is_shown_as_is_and_not_retried(fake: Fake) -> None:
    fake.approved(
        "setup.sh", "agent_routing", "--control", "a", "--variant", "b=bee", "--metric", "task_cost:mean:down:x"
    )
    fake.ok("prereg.sh", "--name", "n", "--hypothesis", "h", "--ship", "b", "--primary", "task_cost:0.95")
    message = '{"experiment_rollout":["Must include all feature\'s variants."]}'
    url = f"http://fake/api/v1/environments/{ENV_KEY}/experiments/"
    fake.update(
        fail=[{"match": "experiments/ -X POST", "stderr": f"{message}\nError: POST {url} returned 400 Bad Request\n"}]
    )
    plan = fake.plan("start.sh")
    proc = fake.run("start.sh", "--approve", plan["plan_id"], "--by", "x")
    assert proc.returncode == 1
    assert "Flagsmith error (exit 1) from: flagsmith api api/v1/environments/<env>/experiments/ -X POST" in proc.stderr
    assert message in proc.stderr
    assert ENV_KEY not in proc.stderr + proc.stdout
    assert len(fake.calls("experiments/ -X POST")) == 1
    assert "id" not in json.loads((fake.dir / "state.json").read_text()).get("experiment", {})


def test_refresh_rate_limit_is_reported_not_retried(fake: Fake) -> None:
    setup_and_start(fake)
    fake.set_results(cost_ctw=0.99, solved_ctw=0.4)
    fake.update(rate_limited=True)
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
    plan = fake.plan("end.sh")
    assert plan["sends"][0].endswith("complete/ -X POST -F rollout_decision=control")
    assert fake.run("end.sh", "--approve", "0" * 12, "--by", "x").returncode == 11
    assert fake.run("end.sh", "--approve", plan["plan_id"]).returncode == 1  # --by is required

    state = fake.read()  # the flag changes after the plan was shown: the old approval no longer works
    control = state["features"]["agent_routing"]["value"]
    state["features"]["agent_routing"]["value"] = "changed"
    fake.write(state)
    assert fake.run("end.sh", "--approve", plan["plan_id"], "--by", "x").returncode == 11
    assert not fake.calls("complete/")

    state["features"]["agent_routing"]["value"] = control
    fake.write(state)
    ended = fake.ok("end.sh", "--approve", plan["plan_id"], "--by", "x")
    assert ended["ended"]["rollout_decision"] == "control"
    assert ended["verify"]["fresh_identity"]["variant"] == "control"
    assert fake.run("end.sh", "--approve", plan["plan_id"], "--by", "x").returncode == 1  # already ended
    assert len(fake.calls("complete/")) == 1


def test_production_needs_its_name_typed(fake: Fake) -> None:
    fake.update(env_name="Production")
    plan = fake.plan("setup.sh", *SETUP)
    assert plan["production"] == "its name says so"
    assert "--confirm-env" in plan["approve_with"]
    approve = ("--approve", plan["plan_id"], "--by", "x")
    assert fake.run("setup.sh", *SETUP, *approve).returncode == 13
    assert fake.run("setup.sh", *SETUP, *approve, "--confirm-env", "production").returncode == 13
    assert not fake.calls("feature create")
    fake.ok("setup.sh", *SETUP, *approve, "--confirm-env", "Production")
    assert json.loads((fake.dir / "state.json").read_text())["approvals"]["setup"]["production_confirmed"]


def test_rollback_after_rollout_restores_the_saved_weights(fake: Fake) -> None:
    setup_and_start(fake)
    fake.set_results(cost_ctw=0.99, solved_ctw=0.4)
    fake.ok("status.sh")
    fake.ok("decide.sh")
    fake.approved("end.sh")
    plan = fake.plan("rollback.sh")
    assert plan["sends"] == ["flagsmith flag update agent_routing --weight lanes_v1=0 --enable --yes"]
    back = fake.ok("rollback.sh", "--approve", plan["plan_id"], "--by", "x")
    assert back["verify"]["ok"] is True
    assert back["verify"]["fresh_identity"]["variant"] == "control"
    assert fake.run("rollback.sh").returncode == 1  # already rolled back


def test_rollback_while_running_ends_with_control(fake: Fake) -> None:
    setup_and_start(fake)
    plan = fake.plan("rollback.sh")
    assert plan["sends"][0].endswith("complete/ -X POST -F rollout_decision=control")
    back = fake.ok("rollback.sh", "--approve", plan["plan_id"], "--by", "x")
    assert back["rolled_back"]["rollout_decision"] == "control"
    assert fake.read()["experiments"][0]["status"] == "completed"


def ship_lanes_v1(fake: Fake) -> None:
    setup_and_start(fake)
    fake.set_results(cost_ctw=0.99, solved_ctw=0.4)
    fake.ok("status.sh")
    fake.ok("decide.sh")
    fake.approved("end.sh")


def test_cleanup_waits_for_the_code_then_archives(fake: Fake) -> None:
    assert fake.run("cleanup.sh").returncode == 1  # nothing ended yet
    ship_lanes_v1(fake)
    waiting = fake.run("cleanup.sh")
    assert waiting.returncode == 1
    assert json.loads(waiting.stdout)["places"] == ['agent.py:1: flag = client.get_experiment_flag("agent_routing")']
    assert not fake.calls("--archive")
    fake.ok("receipt.sh")  # records the cleanup plan

    git = {**os.environ, **fake.env}
    (fake.repo / "agent.py").write_text('policy = LANES_V1\ntrack("task_cost")\n')
    subprocess.run(["git", "-C", str(fake.repo), "commit", "-qam", "drop the flag"], check=True, env=git)
    plan = fake.plan("cleanup.sh", "--ref", "HEAD")
    assert plan["sends"] == ["flagsmith feature update agent_routing --archive"]
    done = fake.ok("cleanup.sh", "--ref", "HEAD", "--approve", plan["plan_id"], "--by", "x")
    assert done["archived"] is True
    assert done["still_served"] == {"ok": True, "serves": "lanes_v1", "reason": "SPLIT; weight=100.0"}
    assert fake.read()["features"]["agent_routing"]["archived"] is True
    final = Path(fake.ok("receipt.sh")["receipt"]).read_text()
    assert "archived at" in final
    assert "Planned in the receipt of" in final
    assert '- `agent.py:1`: `flag = client.get_experiment_flag("agent_routing")`' in final


def test_change_request_environment_is_never_changed_directly(fake: Fake) -> None:
    setup_and_start(fake)
    fake.set_results(cost_ctw=0.99, solved_ctw=0.4)
    fake.ok("status.sh")
    fake.ok("decide.sh")
    fake.update(cr=2)
    for args in ((), ("--approve", "0" * 12, "--by", "x", "--confirm-env", "Test")):
        proc = fake.run("end.sh", *args)
        assert proc.returncode == 14
        shown = json.loads(proc.stdout)
        assert shown["change_request_required"] is True
        assert shown["approvals_needed"] == 2
        assert shown["sends"][0].endswith("-F rollout_decision=variant -F rollout_variant=2")
    assert fake.run("rollback.sh").returncode == 14
    assert not fake.calls("complete/")


def test_each_metric_is_judged_on_its_own_numbers(fake: Fake) -> None:
    setup_and_start(fake)
    fake.set_results(cost_ctw=0.99, solved_ctw=0.01)  # primary passes, guardrail fails
    fake.ok("status.sh")
    decision = fake.ok("decide.sh")
    assert decision["verdict"] == "keep_control"
    assert "task_cost chance 0.99 (need >= 0.95): ok" in decision["checks"]
    assert "task_solved chance 0.01 (need >= 0.05): no" in decision["checks"]
    fake.set_results(cost_ctw=0.2, solved_ctw=0.9)  # the first final decision is not recomputed
    fake.ok("status.sh")
    assert fake.ok("decide.sh")["verdict"] == "keep_control"


def test_edited_preregistration_is_refused(fake: Fake) -> None:
    setup_and_start(fake)
    prereg = fake.dir / "prereg.md"
    prereg.write_text(prereg.read_text().replace(">= 0.95", ">= 0.5"))
    proc = fake.run("decide.sh")
    assert proc.returncode == 1
    assert "never edited" in proc.stderr
    again = fake.run("prereg.sh", "--name", "n", "--hypothesis", "h", "--ship", "lanes_v1", "--primary", "x:0.5")
    assert again.returncode == 1
