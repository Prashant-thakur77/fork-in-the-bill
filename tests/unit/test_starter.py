"""The experimentation starter (selfhost/starter): registration, decision rule, webhooks,
provisioning against a fake Admin API, the app's tallies and the simulated traffic."""

from __future__ import annotations

import hashlib
import json
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from starter import provision, registration, results, traffic, webhooks
from starter.app import Tallies

ROOT = Path(__file__).resolve().parents[2]
STARTER = ROOT / "selfhost" / "starter"
EX03 = ROOT / "examples" / "03-full-experiment-selfhosted" / "output" / "flagsmith-results.json"


# ---------------------------------------------------------------------------------- registration


def test_shipped_registration_parses_and_hashes_its_bytes() -> None:
    raw = (STARTER / "registration.md").read_bytes()
    reg = registration.parse(raw)
    assert reg.sha256 == hashlib.sha256(raw).hexdigest()
    assert reg.rule == registration.DecisionRule("signup", "free_trial", 4000, 0.95)
    assert "Simulated traffic" in reg.hypothesis
    field = reg.hypothesis_field()
    assert field.startswith(reg.hypothesis)
    assert registration.recorded_hash(field) == reg.sha256


def test_registration_matches_template_and_traffic() -> None:
    reg = registration.load(STARTER / "registration.md")
    tpl = provision.load_template(STARTER / "experiment.json")
    assert reg.rule.variant in {v["key"] for v in tpl["flag"]["variants"]}
    assert reg.rule.primary_metric in {m["name"] for m in tpl["metrics"]}
    assert set(traffic.SIGNUP_RATE) == {"control", reg.rule.variant}


def test_one_changed_byte_changes_the_hash() -> None:
    raw = (STARTER / "registration.md").read_bytes()
    assert registration.parse(raw + b" ").sha256 != registration.parse(raw).sha256


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("no markers", "hypothesis"),
        ("<!-- hypothesis:start -->h<!-- hypothesis:end -->", "decision"),
        ("<!-- hypothesis:start -->h<!-- hypothesis:end --><!-- decision:start -->[1]<!-- decision:end -->", "object"),
        (
            "<!-- hypothesis:start -->h<!-- hypothesis:end -->"
            '<!-- decision:start -->{"variant": "x"}<!-- decision:end -->',
            "missing",
        ),
        (
            "<!-- hypothesis:start -->h<!-- hypothesis:end --><!-- decision:start -->"
            '{"primary_metric": "m", "variant": "v", "planned_exposures": 10, '
            '"roll_out_if_chance_to_win_at_least": 1.2}'
            "<!-- decision:end -->",
            "in [0.5, 1)",
        ),
    ],
)
def test_bad_registrations_are_refused(text: str, message: str) -> None:
    with pytest.raises(registration.RegistrationError, match=re.escape(message)):
        registration.parse(text.encode())


def test_recorded_hash_absent() -> None:
    assert registration.recorded_hash(None) is None
    assert registration.recorded_hash("just a hypothesis") is None


# ---------------------------------------------------------------------------------- results


RULE = registration.DecisionRule("signup", "free_trial", 100, 0.95)
NAMES = {1: "signup", 2: "seconds_on_page"}


def payload(ctw: float | None, n: tuple[int, int] = (50, 50), as_of: str = "2026-11-28T20:00:00Z") -> dict[str, Any]:
    inference = None if ctw is None else {"lift": 0.3, "ci_low": 0.1, "ci_high": 0.5, "chance_to_win": ctw}
    return {
        "results": {
            "as_of": as_of,
            "refresh_requested_at": as_of,
            "payload": {
                "metrics": [
                    {
                        "metric_id": 1,
                        "variants": {
                            "control": {"n": n[0], "sum": 5.0, "sum_squares": 5.0},
                            "free_trial": {"n": n[1], "sum": 8.0, "sum_squares": 8.0},
                        },
                        "inference": {"free_trial": inference},
                    }
                ],
                "srm_p_value": 0.8,
            },
            "is_final": False,
        }
    }


def test_parse_results_reads_a_real_flagsmith_payload() -> None:
    raw = json.loads(EX03.read_text())
    parsed = results.parse_results(raw, {1: "task_cost", 2: "task_solved"})
    assert parsed is not None
    solved = parsed.metric("task_solved")
    assert solved is not None
    assert solved.arms["control"].n == 114
    assert solved.arms["control"].mean == pytest.approx(40 / 114)
    inf = solved.inference["lanes_v1"]
    assert inf is not None and inf.chance_to_win == pytest.approx(0.9974, abs=1e-4)
    assert parsed.exposures() == {"control": 114, "lanes_v1": 86}
    assert parsed.metric("nope") is None


def test_no_results_until_flagsmith_has_computed_them() -> None:
    assert results.parse_results(None, NAMES) is None
    assert results.parse_results({"results": None}, NAMES) is None
    assert results.parse_results({"results": {"as_of": None}}, NAMES) is None


def test_decide_collects_before_the_planned_sample() -> None:
    d = results.decide(RULE, None, 40)
    assert d.state == "collecting"
    assert "40 of 100" in d.headline
    # Early Flagsmith results do not decide anything, however good they look.
    d = results.decide(RULE, results.parse_results(payload(0.999, (20, 20)), NAMES), 40)
    assert d.state == "collecting"


def test_decide_waits_for_results_computed_after_the_sample() -> None:
    done = datetime(2026, 11, 28, 20, 5, tzinfo=UTC)
    early = results.parse_results(payload(0.99, (45, 45)), NAMES)
    assert results.decide(RULE, early, 100, sample_done_at=done).state == "waiting"
    assert results.decide(RULE, None, 100, sample_done_at=done).state == "waiting"
    later = results.parse_results(payload(0.99, (49, 49), as_of="2026-11-28T20:06:00Z"), NAMES)
    assert results.decide(RULE, later, 100, sample_done_at=done).state == "roll_out"


@pytest.mark.parametrize(
    ("ctw", "state"),
    [(0.95, "roll_out"), (0.9999, "roll_out"), (0.9499, "keep_control"), (0.2, "keep_control"), (None, "waiting")],
)
def test_decide_applies_the_threshold(ctw: float | None, state: str) -> None:
    parsed = results.parse_results(payload(ctw), NAMES)
    assert results.decide(RULE, parsed, 100).state == state


def test_decide_reports_an_ended_experiment() -> None:
    assert results.decide(RULE, None, 0, experiment_status="completed").state == "ended"
    d = results.decide(RULE, None, 0, experiment_status="completed", rolled_out="free_trial")
    assert d.headline == "Ended: free_trial rolled out"


def test_summary_rows_cover_every_arm() -> None:
    rows = results.summary_rows(results.parse_results(payload(0.97), NAMES), ["control", "free_trial", "other"])
    assert rows[0]["metric"] == "signup"
    assert rows[0]["arms"]["control"]["mean"] == pytest.approx(0.1)
    assert rows[0]["arms"]["other"] is None
    assert rows[0]["inference"]["free_trial"]["chance_to_win"] == 0.97
    assert results.summary_rows(None, ["control"]) == []


def test_parse_time() -> None:
    assert results.parse_time("2026-11-28T20:00:00.5Z") == datetime(2026, 11, 28, 20, 0, 0, 500000, tzinfo=UTC)
    assert results.parse_time("2026-11-28T20:00:00") == datetime(2026, 11, 28, 20, tzinfo=UTC)
    assert results.parse_time("not a time") is None
    assert results.parse_time(None) is None


# ---------------------------------------------------------------------------------- webhooks


HOOK = {
    "event_type": "FLAG_UPDATED",
    "data": {
        "changed_by": "admin@example.com",
        "timestamp": "2026-11-28T20:10:00Z",
        "new_state": {
            "feature": {"id": 3, "name": "show_banner"},
            "enabled": True,
            "feature_state_value": None,
            "feature_segment": None,
            "identity": None,
            "multivariate_feature_state_values": [],
        },
        "previous_state": {
            "feature": {"id": 3, "name": "show_banner"},
            "enabled": False,
            "feature_state_value": None,
            "feature_segment": None,
            "identity": None,
        },
    },
}


def test_webhook_signature_matches_the_sdk_helper() -> None:
    from flagsmith.webhooks import generate_signature

    body = json.dumps(HOOK).encode()
    assert webhooks.signature(body, "s3cret") == generate_signature(body, "s3cret")
    assert webhooks.verify(body, generate_signature(body, "s3cret"), "s3cret")
    assert not webhooks.verify(body, generate_signature(body, "other"), "s3cret")
    assert not webhooks.verify(body + b" ", generate_signature(body, "s3cret"), "s3cret")
    assert not webhooks.verify(body, None, "s3cret")
    assert not webhooks.verify(body, generate_signature(body, ""), "")


def test_webhook_record_leaves_out_who_changed_it() -> None:
    rec = webhooks.parse(HOOK)
    assert rec["feature"] == "show_banner"
    assert rec["scope"] == "environment"
    assert rec["before"]["enabled"] is False and rec["after"]["enabled"] is True
    assert "admin@example.com" not in json.dumps(rec)


def test_webhook_scopes_and_weights() -> None:
    seg = json.loads(json.dumps(HOOK))
    seg["data"]["new_state"]["feature_segment"] = {"segment": 4}
    seg["data"]["new_state"]["multivariate_feature_state_values"] = [
        {"multivariate_feature_option": {"id": 2}, "percentage_allocation": 50}
    ]
    rec = webhooks.parse(seg)
    assert rec["scope"] == "segment"
    assert rec["after"]["weights"] == [{"option": 2, "pct": 50}]
    seg["data"]["new_state"]["identity"] = 9
    assert webhooks.parse(seg)["scope"] == "identity"


@pytest.mark.parametrize("bad", [[], {"data": {}}, {"event_type": "X"}, {"event_type": "X", "data": {}}])
def test_webhook_unknown_shapes_are_refused(bad: object) -> None:
    with pytest.raises(ValueError):
        webhooks.parse(bad)


# ---------------------------------------------------------------------------------- provisioning


class FakeAdmin:
    """Just enough of the Admin API for provision.py, in memory."""

    def __init__(self) -> None:
        self.features: list[dict[str, Any]] = []
        self.variants: dict[int, list[dict[str, Any]]] = {}
        self.metrics: list[dict[str, Any]] = []
        self.experiments: list[dict[str, Any]] = []
        self.hooks: list[dict[str, Any]] = []
        self.calls: list[tuple[str, str]] = []

    def _id(self) -> int:
        return len(self.calls) + 1

    def options(self, path: str) -> Any:
        def choices(*v: str) -> dict[str, Any]:
            return {"choices": [{"value": x} for x in v]}

        if path.endswith("experiment-metrics/"):
            return {
                "actions": {
                    "POST": {
                        "aggregation": choices("occurrence", "count", "sum", "mean"),
                        "direction": choices("up", "down", "informational"),
                    }
                }
            }
        return {
            "actions": {
                "POST": {
                    "metrics": {
                        "child": {
                            "children": {
                                "expected_direction": choices("increase", "decrease", "not_increase", "not_decrease")
                            }
                        }
                    }
                }
            }
        }

    def list(self, path: str) -> list[dict[str, Any]]:
        self.calls.append(("LIST", path))
        if "/mv-options/" in path:
            return self.options_for(int(path.split("/features/")[1].split("/")[0]))
        if "/features/" in path:
            return list(self.features)
        if "experiment-metrics" in path:
            return list(self.metrics)
        if "experiments" in path:
            return list(self.experiments)
        if "webhooks" in path:
            return list(self.hooks)
        raise AssertionError(path)

    def options_for(self, fid: int) -> list[dict[str, Any]]:
        return self.variants.setdefault(fid, [])

    def post(self, path: str, body: Any = None) -> Any:
        self.calls.append(("POST", path))
        body = dict(body or {})
        if path.endswith("/start/"):
            exp = next(e for e in self.experiments if str(e["id"]) in path.split("/"))
            exp["status"] = "running"
            return exp
        row = {"id": self._id(), **body}
        if path.endswith("/mv-options/"):
            self.options_for(int(body["feature"])).append(row)
        elif path.endswith("/features/"):
            self.features.append(row)
        elif path.endswith("experiment-metrics/"):
            self.metrics.append(row)
        elif path.endswith("/experiments/"):
            row["status"] = "created"
            self.experiments.append(row)
        elif path.endswith("/webhooks/"):
            self.hooks.append(row)
        else:
            raise AssertionError(path)
        return row

    def patch(self, path: str, body: Any) -> Any:
        self.calls.append(("PATCH", path))
        hook = next(h for h in self.hooks if str(h["id"]) in path.split("/"))
        hook.update(body)
        return hook


def run_provision(admin: FakeAdmin, reg: registration.Registration | None = None) -> dict[str, Any]:
    reg = reg or registration.load(STARTER / "registration.md")
    return provision.provision(
        admin,  # type: ignore[arg-type]
        project=1,
        env="env-key",
        template=provision.load_template(STARTER / "experiment.json"),
        registration=reg,
        webhook_url="http://starter-app.internal:8080/webhooks/flagsmith",
        webhook_secret="s",
        log=lambda _msg: None,
    )


def test_provision_creates_everything_then_reuses_it() -> None:
    admin = FakeAdmin()
    first = run_provision(admin)
    assert first["experiment"]["status"] == "running"
    exp = admin.experiments[0]
    reg = registration.load(STARTER / "registration.md")
    assert registration.recorded_hash(exp["hypothesis"]) == reg.sha256
    split = exp["experiment_rollout"]["multivariate_feature_state_values"]
    assert split == [
        {"multivariate_feature_option": first["flag"]["variants"]["free_trial"], "percentage_allocation": 50}
    ]
    assert exp["experiment_rollout"]["feature_state_value"] == {"type": "string", "value": "Sign up"}
    assert [m["name"] for m in admin.metrics] == ["signup", "seconds_on_page"]
    assert [f["name"] for f in admin.features] == ["signup_button", "show_banner"]
    posts = sum(1 for c in admin.calls if c[0] == "POST")

    second = run_provision(admin)
    assert second == first
    assert sum(1 for c in admin.calls if c[0] == "POST") == posts  # nothing new created
    assert len(admin.hooks) == 1


def test_provision_refuses_a_changed_registration() -> None:
    admin = FakeAdmin()
    run_provision(admin)
    raw = (STARTER / "registration.md").read_bytes().replace(b"13%", b"14%")
    with pytest.raises(provision.ProvisionError, match="now hashes to"):
        run_provision(admin, registration.parse(raw))


def test_provision_refuses_a_flag_with_another_value() -> None:
    admin = FakeAdmin()
    admin.features.append({"id": 99, "name": "signup_button", "initial_value": "Join"})
    with pytest.raises(provision.ProvisionError, match="refusing to change it"):
        run_provision(admin)


def test_provision_refuses_literals_the_instance_does_not_offer() -> None:
    admin = FakeAdmin()
    tpl = provision.load_template(STARTER / "experiment.json")
    tpl["metrics"][0]["aggregation"] = "ratio"
    with pytest.raises(provision.ProvisionError, match="ratio"):
        provision.check_literals(admin, "env", tpl["metrics"])  # type: ignore[arg-type]


def test_template_checks(tmp_path: Path) -> None:
    tpl = json.loads((STARTER / "experiment.json").read_text())
    tpl["experiment"]["split"] = {"free_trial": 100}
    p = tmp_path / "t.json"
    p.write_text(json.dumps(tpl))
    with pytest.raises(provision.ProvisionError, match="share for control"):
        provision.load_template(p)
    tpl["experiment"]["split"] = {"nope": 50}
    p.write_text(json.dumps(tpl))
    with pytest.raises(provision.ProvisionError, match="unknown variants"):
        provision.load_template(p)


# ---------------------------------------------------------------------------------- app tallies


def test_tallies_count_visitors_once_and_mark_the_sample(tmp_path: Path) -> None:
    t = Tallies(tmp_path / "state.json", planned=3)
    t.expose("sim-00000", "control")
    t.expose("sim-00000", "control")
    t.expose("web-abc", "free_trial")
    t.signup("sim-00000")
    t.signup("sim-00000")
    t.signup("never-exposed")
    t.leave("sim-00000", 10)
    t.leave("sim-00000", 20)
    snap = t.snapshot()
    assert snap["total_exposed"] == 2 and snap["simulated"] == 1 and snap["browser"] == 1
    assert snap["arms"]["control"] == {
        "exposed": 1,
        "signups": 1,
        "seconds_sum": 15.0,
        "seconds_n": 1,
        "signup_rate": 1.0,
        "seconds_mean": 15.0,
    }
    assert snap["sample_done_at"] is None
    t.expose("sim-00001", "free_trial")
    assert t.sample_done_at is not None
    t.add_webhook({"feature": "show_banner"})
    t.save()
    again = Tallies(tmp_path / "state.json", planned=3)
    assert again.snapshot() == t.snapshot()


# ---------------------------------------------------------------------------------- traffic


def test_traffic_plan_is_seeded_by_visitor() -> None:
    assert traffic.plan("sim-00001", "control", 1) == traffic.plan("sim-00001", "control", 1)
    assert traffic.visitor_id(7) == "sim-00007"
    for arm in ("control", "free_trial"):
        _, seconds = traffic.plan("sim-00002", arm, 1)
        assert 2.0 <= seconds <= 600.0


def test_traffic_rates_are_the_registered_truth() -> None:
    n = 20000
    rates = {
        arm: sum(traffic.plan(traffic.visitor_id(i), arm, 20261129)[0] for i in range(n)) / n
        for arm in ("control", "free_trial")
    }
    assert rates["control"] == pytest.approx(0.10, abs=0.01)
    assert rates["free_trial"] == pytest.approx(0.13, abs=0.01)


def test_traffic_progress_resumes(tmp_path: Path) -> None:
    p = traffic.Progress(tmp_path / "traffic.json")
    for i in (0, 1, 3):
        p.mark(i)
    p.save()
    assert traffic.Progress(tmp_path / "traffic.json").start == 2
    p.mark(2)
    p.save()
    assert traffic.Progress(tmp_path / "traffic.json").start == 4


def test_sample_page_markup_is_what_traffic_reads() -> None:
    from starter.app import PAGE

    html = PAGE.format(
        arm="free_trial",
        exposed="true",
        banner="",
        visitor="sim-00001",
        visitor_js='"sim-00001"',
        label="Start my free trial",
        flag="signup_button",
        arm_label="free_trial",
    )
    m = traffic._VARIANT.search(html)  # pyright: ignore[reportPrivateUsage]
    assert m is not None and m.groups() == ("free_trial", "true")


def test_refresh_gap_matches_flagsmith() -> None:
    from starter import app

    assert app.REFRESH_GAP_SECONDS == 300
    assert timedelta(seconds=app.FLUSH_GRACE_SECONDS) > timedelta(seconds=2)  # the SDK flushes every 2 s


def test_serving_split_after_a_rollout() -> None:
    keys = {1: "free_trial"}
    # What Flagsmith 2.295.2 stores after `complete` with rollout_decision=variant (seen on the VM run).
    rolled = [{"id": 1, "multivariate_feature_option": 1, "percentage_allocation": 100.0}]
    assert results.serving_split(rolled, keys) == {"free_trial": 100.0}
    assert results.serving_split([{"multivariate_feature_option": 1, "percentage_allocation": 0}], keys) == {
        "control": 100.0
    }
    assert results.serving_split(None, keys) == {"control": 100.0}
    half = [{"multivariate_feature_option": {"id": 1}, "percentage_allocation": 50}]
    assert results.serving_split(half, keys) == {"control": 50.0, "free_trial": 50.0}
    assert results.serving_split([{"multivariate_feature_option": 7, "percentage_allocation": 10}], keys) == {
        "control": 90.0,
        "option 7": 10.0,
    }
