"""End-to-end readout on the synthetic fixtures: numbers.json shape, determinism, SRM, docs."""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import pytest

from analysis.analyse import build_numbers
from analysis.check_consistency import check
from analysis.pull_results import extract_summary
from analysis.render_docs import bare_numbers, fmt_value, process, render_markdown

FIXTURES = Path(__file__).resolve().parents[1] / "fixtures" / "analysis"

ARM_KEYS = {
    "n_exposed",
    "n_excluded",
    "n_analysed",
    "cost_mean",
    "cost_mean_ci",
    "cost_median",
    "solve_rate",
    "solve_rate_ci",
    "solves",
    "cost_per_solve",
    "cost_per_solve_ci",
    "delegate_share_cost",
    "delegate_share_tokens",
    "turns_mean",
    "seconds_mean",
}
DELTA_KEYS = {
    "cost_mean",
    "cost_mean_pct",
    "cost_mean_ci",
    "solve_rate_pp",
    "solve_rate_ci",
    "p_solve_drop_within_m",
    "cost_per_solve_pct",
}


def _run(name: str, tmp: Path) -> tuple[Path, dict[str, Any]]:
    root = tmp / name
    shutil.copytree(FIXTURES / name, root)
    numbers = build_numbers(
        runs=root / "runs",
        out=root / "analysis" / "out",
        m=None,
        flagsmith_dir=root / "analysis" / "flagsmith",
        prereg_dir=root / "prereg",
        root=root,
    )
    (root / "analysis" / "out" / "numbers.json").write_text(json.dumps(numbers, indent=2))
    return root, numbers


@pytest.fixture(scope="module")
def balanced(tmp_path_factory: pytest.TempPathFactory) -> tuple[Path, dict[str, Any]]:
    return _run("balanced", tmp_path_factory.mktemp("bal"))


def test_numbers_shape(balanced: tuple[Path, dict[str, Any]]) -> None:
    _, n = balanced
    for key in ("generated_at", "source_commit", "spend", "pilot", "exp1", "integrity"):
        assert key in n
    exp = n["exp1"]
    for key in ("prereg", "arms", "delta", "srm", "flagsmith", "agreement", "decision", "power", "cuped", "by_trait"):
        assert key in exp
    assert set(exp["arms"]) == {"control", "lanes_v1"}
    for arm in exp["arms"].values():
        assert set(arm) >= ARM_KEYS
        assert arm["n_exposed"] == arm["n_excluded"] + arm["n_analysed"]
    assert set(exp["delta"]) >= DELTA_KEYS
    assert set(exp["by_trait"]) == {"difficulty", "language", "created_month"}
    assert set(exp["decision"]["rule_met"]) == {"flagsmith_95", "guardrail_90", "no_guardrail_loss"}
    assert exp["prereg"]["m"] == 0.05
    assert set(n["integrity"]) >= {"merkle_root", "task_done_records", "env_snapshots", "env_snapshot_distinct_hashes"}
    for arm in exp["arms"].values():
        assert arm["delegate_cost_mean"] + arm["main_cost_mean"] == pytest.approx(arm["cost_mean"])


def test_secondary_blocks(balanced: tuple[Path, dict[str, Any]]) -> None:
    root, n = balanced
    sec = n["exp1"]["secondary"]
    av = sec["always_valid"]
    assert (
        av["label"] == "secondary"
        and av["n_tasks"] == n["exp1"]["arms"]["control"]["n_analysed"] + n["exp1"]["arms"]["lanes_v1"]["n_analysed"]
    )
    assert 0 < av["cost"]["p_final"] <= 1 and 0 < av["solve"]["p_final"] <= 1
    mv = sec["multiverse"]
    assert mv["n_specs"] == len(mv["specs"]) > 0
    reg = mv["registered"]
    assert reg["cps_change_pct"] == pytest.approx(n["exp1"]["delta"]["cost_per_solve_pct"])
    assert reg["guardrail_posterior"] == pytest.approx(n["exp1"]["delta"]["p_solve_drop_within_m"], abs=0.005)
    fr = n["frontier"]
    assert fr["batches"] == ["pilot", "exp1"] and fr["n_arms"] == 4
    assert any(a["on_frontier"] for a in fr["arms"].values())
    proofs = n["integrity"]["proofs"]
    assert set(proofs) == {"exp1"}
    assert proofs["exp1"]["verified"] == proofs["exp1"]["leaves"] == n["integrity"]["task_done_records"]
    assert (root / "analysis" / "out" / proofs["exp1"]["file"]).exists()
    assert n["scale"]["tasks_run"] >= n["integrity"]["task_done_records"]
    per = n["projection"]["per_1000_solved"]
    assert per["saved"] == pytest.approx(per["control"] - per["lanes_v1"])


def test_fixture_effects_recovered(balanced: tuple[Path, dict[str, Any]]) -> None:
    exp = balanced[1]["exp1"]
    assert exp["delta"]["cost_mean"] < 0
    assert exp["delta"]["cost_mean_ci"][1] < 0
    assert exp["arms"]["control"]["n_excluded"] >= 1
    assert exp["srm"]["flag"] is False
    assert exp["flagsmith"]["chance_to_beat_control_cost"] == pytest.approx(0.991)
    assert exp["cuped"]["variance_reduction_pct"] > 0
    ship = exp["decision"]["ship"]
    assert (ship == "lanes_v1") == all(exp["decision"]["rule_met"].values())


def test_readout_is_deterministic(tmp_path: Path, balanced: tuple[Path, dict[str, Any]]) -> None:
    _, again = _run("balanced", tmp_path)
    first = dict(balanced[1])
    for d in (first, again):
        d.pop("generated_at")
    assert json.dumps(first, sort_keys=True) == json.dumps(again, sort_keys=True)


def test_srm_fixture_flagged(tmp_path: Path) -> None:
    _, n = _run("srm", tmp_path)
    assert n["exp1"]["srm"]["flag"] is True
    assert n["exp1"]["srm"]["p"] < 0.001
    assert n["exp1"]["cuped"]["variance_reduction_pct"] is None  # no pilot in this fixture


def test_formats_match_shared_fixture() -> None:
    """The board's formatter reads the same fixture (board/web/test/format.test.ts)."""
    cases = json.loads((Path(__file__).parents[1] / "fixtures" / "formats.json").read_text())
    for value, fmt, expected in cases:
        assert fmt_value(value, fmt) == expected, (value, fmt)
    assert fmt_value(None, "usd2") == "n/a"


def test_marker_rendering() -> None:
    nums = {"exp1": {"arms": {"control": {"cost_mean": 1.234}}, "delta": {"ci": [-1.0, 2.0]}}}
    text = "a <!--n:exp1.arms.control.cost_mean:usd2-->$0.00<!--/n--> <!--n:exp1.delta.ci.1:f3-->x<!--/n-->"
    new, count, problems = render_markdown(text, nums, "t.md")
    assert count == 2
    assert "<!--n:exp1.arms.control.cost_mean:usd2-->$1.23<!--/n-->" in new
    assert "<!--n:exp1.delta.ci.1:f3-->2.000<!--/n-->" in new
    assert {p.kind for p in problems} == {"stale"}
    _, _, problems = render_markdown(new, nums, "t.md")
    assert problems == []
    _, _, problems = render_markdown("<!--n:exp1.nope:usd2-->$1<!--/n-->", nums, "t.md")
    assert [p.kind for p in problems] == ["missing_key"]


def test_bare_numbers_detection() -> None:
    text = (
        "Intro 42 is outside.\n<!--results:start-->\n"
        "Cost <!--n:a:usd2-->$1.00<!--/n--> for `exp1` and lanes_v1 at <!--lit-->95%<!--/lit-->.\n"
        "1. listed\nBut 3.5% slipped in and $2 too.\n<!--results:end-->\n"
    )
    assert bare_numbers(text) == ["3.5%", "$2"]


def _docs_root(balanced: tuple[Path, dict[str, Any]], tmp_path: Path) -> tuple[Path, dict[str, Any]]:
    src, numbers = balanced
    root = tmp_path / "docs"
    (root / "analysis" / "out").mkdir(parents=True)
    shutil.copy(src / "analysis" / "out" / "numbers.json", root / "analysis" / "out" / "numbers.json")
    (root / "README.md").write_text(
        "# Fixture README\n\n<!--results:start-->\n"
        "Mean cost per task fell by <!--n:exp1.delta.cost_mean_pct:pct1-->?<!--/n--> "
        "(control <!--n:exp1.arms.control.cost_mean:usd2-->?<!--/n-->).\n"
        "Merkle root <!--n:integrity.merkle_root:hash12-->?<!--/n-->.\n"
        "<!--results:end-->\n"
    )
    seed = root / "board" / "web" / "src"
    seed.mkdir(parents=True)
    (seed / "seed.json").write_text(
        json.dumps(
            {
                "headline": [
                    {"key": "exp1.delta.cost_mean_pct", "fmt": "pct1", "text": ""},
                    {
                        "key": "exp1.arms.lanes_v1.solve_rate",  # gitleaks:allow
                        "fmt": "prob1",
                        "text": "",
                        "template": "solve rate {value}",
                    },
                ]
            }
        )
    )
    process(root, numbers, write=True, regenerate=True)
    return root, numbers


def test_render_then_check_passes(balanced: tuple[Path, dict[str, Any]], tmp_path: Path) -> None:
    root, numbers = _docs_root(balanced, tmp_path)
    readme = (root / "README.md").read_text()
    assert fmt_value(numbers["exp1"]["delta"]["cost_mean_pct"], "pct1") in readme
    seed = json.loads((root / "board" / "web" / "src" / "seed.json").read_text())
    assert seed["headline"][1]["text"].startswith("solve rate ")
    assert (root / "analysis" / "results.md").exists()
    problems, skipped = check(root, root / "analysis" / "out" / "numbers.json")
    assert problems == [], [str(p) for p in problems]
    assert skipped == [
        "docs/paper.md",
        "docs/build/deck.html",
        "SUBMISSION.md",
        "docs/flagsmith-in-depth.md",
        "docs/research-to-code.md",
        "docs/method-details.md",
        "video/captions.json",
    ]


def test_check_fails_on_tampered_readme(balanced: tuple[Path, dict[str, Any]], tmp_path: Path) -> None:
    root, numbers = _docs_root(balanced, tmp_path)
    readme = root / "README.md"
    good = fmt_value(numbers["exp1"]["arms"]["control"]["cost_mean"], "usd2")
    readme.write_text(readme.read_text().replace(f"-->{good}<!--", "-->$9.99<!--"))
    problems, _ = check(root, root / "analysis" / "out" / "numbers.json")
    assert [p.kind for p in problems] == ["stale"]
    assert problems[0].file == "README.md"


def test_check_fails_on_bare_number_and_tampered_seed(balanced: tuple[Path, dict[str, Any]], tmp_path: Path) -> None:
    root, _ = _docs_root(balanced, tmp_path)
    readme = root / "README.md"
    readme.write_text(readme.read_text().replace("Merkle root", "Saved 31.5% overall. Merkle root"))
    seed_path = root / "board" / "web" / "src" / "seed.json"
    seed = json.loads(seed_path.read_text())
    seed["headline"][0]["text"] = "-99.0%"
    seed_path.write_text(json.dumps(seed))
    problems, _ = check(root, root / "analysis" / "out" / "numbers.json")
    kinds = sorted((p.file, p.kind) for p in problems)
    assert kinds == [("README.md", "bare_number"), ("board/web/src/seed.json", "stale")]


def test_extract_summary_handles_unknown_shapes() -> None:
    s = extract_summary({"unexpected": [1, 2, {"nothing": "here"}]})
    assert s.chance_to_beat_control_cost is None
    assert s.solve_rate_status == "unknown"
    s = extract_summary({"results": {"task_cost": {}}, "metric_name": "x"})
    assert s.cost_mean_by_variant == {}


def test_by_tier_splits_on_created_month_and_keeps_counts() -> None:
    import numpy as np

    from analysis.analyse import ArmData, by_tier

    def arm(variant: str, months: list[str], solved: list[int]) -> ArmData:
        rows = [
            {"trait_created_month": mo, "solved": bool(s), "usd": 0.1 if variant == "control" else 0.05}
            for mo, s in zip(months, solved, strict=True)
        ]
        return ArmData(
            variant=variant,
            cost=np.array([r["usd"] for r in rows], dtype=np.float64),
            solved=np.array(solved, dtype=np.float64),
            rows=rows,
        )

    months = ["2026-07", "2026-08", "2026-04", "2026-06"]
    out = by_tier(arm("control", months, [1, 0, 1, 1]), arm("lanes_v1", months, [1, 1, 0, 0]), m=0.2, seed=1)
    assert out["fresh"]["control"]["n"] == 2 and out["pre_cutoff"]["lanes_v1"]["n"] == 2
    assert out["fresh"]["delta"]["solve_rate_pp"] == 50.0
    assert out["pre_cutoff"]["delta"]["solve_rate_pp"] == -100.0
    assert round(out["fresh"]["delta"]["cost_mean_pct"], 6) == -50.0
    assert 0.0 <= out["fresh"]["delta"]["p_solve_drop_within_m"] <= 1.0


def test_load_power_reads_the_registered_row(tmp_path: Path) -> None:
    from analysis.analyse import load_power

    f = tmp_path / "power.json"
    f.write_text(
        json.dumps(
            {
                "n_per_arm": 55,
                "mde_solve_pp": 23.0,
                "mde_cost_pct": 27.0,
                "grid": [{"n_per_arm": 70, "mde_solve_pp": 20.0, "mde_cost_pct": 25.0, "guardrail_pass_rate": 0.865}],
            }
        )
    )
    assert load_power(f, 70)["mde_solve_pp"] == 20.0
    assert load_power(f)["n_per_arm"] == 55
    assert load_power(tmp_path / "missing.json")["n_per_arm"] is None


def test_replication_pools_both_experiments_and_reports_each() -> None:
    import numpy as np

    from analysis.analyse import ArmData, replication_block

    class FakeRun:
        def __init__(self, arms: dict[str, tuple[list[float], list[int]]]) -> None:
            self.arms = arms

        def arm(self, variant: str) -> ArmData:
            cost, solved = self.arms[variant]
            return ArmData(
                variant=variant,
                cost=np.array(cost, dtype=np.float64),
                solved=np.array(solved, dtype=np.float64),
                rows=[{} for _ in cost],
            )

    def block(ship: str) -> dict[str, Any]:
        return {
            "decision": {"ship": ship},
            "delta": {
                "cost_per_solve_pct": -50.0,
                "cost_mean_pct": -50.0,
                "solve_rate_pp": 0.0,
                "p_solve_drop_within_m": 0.9,
            },
            "flagsmith": {"chance_to_beat_control_cost": 1.0},
            "arms": {"control": {"n_analysed": 2}, "lanes_v1": {"n_analysed": 2}},
        }

    one = FakeRun({"control": ([0.2, 0.2], [1, 0]), "lanes_v1": ([0.1, 0.1], [1, 0])})
    three = FakeRun({"control": ([0.4, 0.4], [1, 1]), "lanes_v1": ([0.2, 0.2], [1, 1])})
    numbers = {"exp1": block("lanes_v1"), "exp3": block("lanes_v1")}
    out = replication_block(one, three, numbers, "lanes_v1", m=0.2, seed=1)  # type: ignore[arg-type]
    pooled = out["pooled"]
    assert out["replicated"] is True and out["secondary"] is True
    assert pooled["arms"]["control"]["n"] == 4 and pooled["arms"]["control"]["solves"] == 3
    assert round(pooled["arms"]["control"]["cost_per_solve"], 6) == round(1.2 / 3, 6)
    assert round(pooled["cost_per_solve_pct"], 6) == -50.0
    assert pooled["solve_rate_pp"] == 0.0
    assert set(out["experiments"]) == {"exp1", "exp3"}
    numbers["exp3"] = block("control")
    assert replication_block(one, three, numbers, "lanes_v1", m=0.2, seed=1)["replicated"] is False  # type: ignore[arg-type]


def test_routing_digest_ignores_other_flags_and_sees_weights(tmp_path: Path) -> None:
    from analysis.analyse import routing_config_digest

    def doc(notice: str, weight: int) -> dict[str, Any]:
        routing = {
            "feature": {"name": "agent_routing"},
            "feature_state_value": "{}",
            "multivariate_feature_state_values": [{"percentage_allocation": weight}],
        }
        return {
            "feature_states": [routing, {"feature": {"name": "site_notice"}, "feature_state_value": notice}],
            "project": {"segments": [{"name": "experiment-1-rollout", "rules": [], "feature_states": [routing]}]},
        }

    paths = []
    for i, (notice, weight) in enumerate([("a", 50), ("b", 50), ("a", 100)]):
        p = tmp_path / f"{i}.json"
        p.write_text(json.dumps(doc(notice, weight)))
        paths.append(p)
    a, b, c = (routing_config_digest(p) for p in paths)
    assert a == b
    assert a != c


def test_flagsmith_overhead_sets_latency_against_task_time(tmp_path: Path) -> None:
    from analysis.analyse import flagsmith_overhead

    assert flagsmith_overhead(tmp_path, [{"seconds": 10, "usd": 0.1}], ["exp1"]) is None
    lat = {
        "measured_at": "2026-11-29T06:13:31+00:00",
        "client": "test",
        "versions": {},
        "remote_environment_flags_ms": {"p50": 50.0},
        "remote_identity_ms": {"p50": 80.0},
        "document_fetch_ms": {"p50": 60.0},
        "local_evaluation_ms": {"p50": 0.04},
        "agreement": {"checked": 3, "matched": 3, "note": "x"},
        "remote_calls_per_task": 2,
    }
    (tmp_path / "latency-20261129T000000Z.json").write_text(json.dumps({**lat, "remote_identity_ms": {"p50": 1.0}}))
    (tmp_path / "latency-20261129T061331Z.json").write_text(json.dumps(lat))
    rows = [{"seconds": s, "usd": u} for s, u in ((100, 0.1), (200, 0.2), (400, 0.3))]
    out = flagsmith_overhead(tmp_path, rows, ["exp1"])
    assert out is not None
    assert out["source_file"] == "latency-20261129T061331Z.json"  # the newest measurement
    assert out["label"].startswith("measured on 2026-11-29 from one client")
    assert out["tasks"]["seconds_median"] == 200.0 and out["tasks"]["n"] == 3
    assert round(out["tasks"]["cost_mean_usd"], 6) == 0.2
    assert out["per_task"]["remote_ms"] == 160.0
    assert round(out["per_task"]["remote_share_of_median_task_pct"], 6) == 0.08  # 160 ms of 200 s
    assert round(out["per_task"]["remote_call_share_of_median_task_pct"], 6) == 0.04
    assert round(out["per_task"]["local_ms"], 6) == 0.08
    assert out["model_cost_usd"] == 0.0
    assert out["agreement"] == {"checked": 3, "matched": 3}


def test_skill_agent_run_reads_the_recorded_usage_and_counts_failed_runs(tmp_path: Path) -> None:
    from analysis.analyse import skill_agent_run

    assert skill_agent_run(tmp_path) is None

    def usage(usd: float, completed: bool) -> dict[str, Any]:
        return {
            "model": "claude-sonnet-5-5",
            "outcome": "completed" if completed else "turn_cap",
            "completed": completed,
            "steps": {"inspect": True, "setup": True, "cleanup": completed},
            "turns": 12,
            "commands": 15,
            "commands_failed": 1,
            "commands_refused_by_harness": 0,
            "operator_messages": 4,
            "gates": [{"kind": "plan_approval"}, {"kind": "plan_approval"}, {"kind": "traffic"}],
            "totals": {
                "input_tokens": 100,
                "cache_write_5m_tokens": 50,
                "cache_write_1h_tokens": 0,
                "cache_read_tokens": 1000,
                "output_tokens": 200,
                "prompt_tokens": 1150,
                "all_tokens": 1350,
                "usd": usd,
            },
        }

    (tmp_path / "usage.json").write_text(json.dumps(usage(0.5, True)))
    (tmp_path / "failed-1").mkdir()
    (tmp_path / "failed-1" / "usage.json").write_text(json.dumps(usage(0.2, False)))
    out = skill_agent_run(tmp_path)
    assert out is not None
    assert out["completed"] is True and out["steps_done"] == 3 and out["steps_total"] == 3
    assert out["plan_approvals"] == 2 and out["cache_write_tokens"] == 50 and out["uncached_tokens"] == 300
    assert out["runs"] == 2 and abs(out["usd_all_runs"] - 0.7) < 1e-12
