"""Experiment readout: per-arm statistics, deltas, SRM, CUPED, traits, Flagsmith agreement.

Reads runs/<exp>/*.jsonl (converted to Parquet first), queries them with DuckDB, and writes
analysis/out/numbers.json in the shape fixed by docs/interfaces.md, then refreshes the
generated block of analysis/results.md and every number marker.

All randomness comes from `numpy.random.default_rng` seeded from `--seed`, so two runs on
the same data give identical numbers.

Conventions: costs in USD; rates, shares and probabilities as 0-1 fractions; `*_pct` in
percent; `*_pp` in percentage points; the guardrail margin m as a 0-1 solve-rate fraction.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import subprocess
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any

import duckdb
import numpy as np
import typer
from numpy.typing import NDArray
from scipy import stats

from analysis import always_valid, frontier, multiverse, pull_results
from analysis.render_docs import process as render_process
from analysis.scale import build_pricing, build_scale
from analysis.to_parquet import convert_all, read_jsonl
from harness import cost
from harness.schema import run_routing_flag
from integrity.prove import export as export_proofs
from integrity.verify_assignment import verify as verify_assignment
from integrity.verify_ledger import verify as verify_ledger
from tasks.model import TaskInstance
from tasks.sources import read_pool

SEED = 20_260_201
N_BOOT = 10_000
N_POSTERIOR = 200_000
CONTROL = "control"
SRM_ALPHA = 0.001
FLAGSMITH_BAR = 0.95
GUARDRAIL_BAR = 0.90
RIDGE_ALPHA = 1.0

FloatArray = NDArray[np.float64]


# --------------------------------------------------------------------------------------
# Loading


@dataclass
class ArmData:
    variant: str
    cost: FloatArray
    solved: FloatArray  # 0/1
    rows: list[dict[str, Any]]

    @property
    def n(self) -> int:
        return len(self.rows)


# One row per identity: its last attempt (the registered rule), or its first for the
# specification curve. An identity is excluded if listed in exclusions.jsonl or if the kept attempt
# ended in an infrastructure error.
_TASKS_SQL = """
WITH t AS (SELECT * FROM read_parquet(?)),
kept AS (
  SELECT * FROM t
  QUALIFY row_number() OVER (PARTITION BY identity ORDER BY attempt {order}, finished_at {order}) = 1
),
ex AS (SELECT DISTINCT identity FROM read_parquet(?))
SELECT kept.*, (ex.identity IS NOT NULL OR kept.outcome = 'infra_error') AS excluded
FROM kept LEFT JOIN ex ON kept.identity = ex.identity
ORDER BY kept.variant, kept.identity
"""

_ARM_SQL = """
SELECT
  variant,
  count(*) AS n_exposed,
  count(*) FILTER (WHERE excluded) AS n_excluded,
  count(*) FILTER (WHERE NOT excluded) AS n_analysed,
  avg(usd) FILTER (WHERE NOT excluded) AS cost_mean,
  median(usd) FILTER (WHERE NOT excluded) AS cost_median,
  count(*) FILTER (WHERE NOT excluded AND solved) AS solves,
  sum(usd_delegate) FILTER (WHERE NOT excluded)
    / nullif(sum(usd) FILTER (WHERE NOT excluded), 0) AS delegate_share_cost,
  sum(tokens_delegate) FILTER (WHERE NOT excluded)
    / nullif(sum(tokens_main + tokens_delegate) FILTER (WHERE NOT excluded), 0)
    AS delegate_share_tokens,
  avg(turns) FILTER (WHERE NOT excluded) AS turns_mean,
  avg(seconds) FILTER (WHERE NOT excluded) AS seconds_mean
FROM tasks GROUP BY variant ORDER BY variant
"""


class Run:
    """One experiment's Parquet tables, held in an in-memory DuckDB connection."""

    def __init__(self, parquet_dir: Path) -> None:
        self.con = duckdb.connect()
        params = [str(parquet_dir / "tasks.parquet"), str(parquet_dir / "exclusions.parquet")]
        self.con.execute("CREATE TABLE tasks AS " + _TASKS_SQL.format(order="DESC"), params)
        self.con.execute("CREATE TABLE tasks_first AS " + _TASKS_SQL.format(order="ASC"), params)
        self.exclusions = self._rows("SELECT * FROM read_parquet(?)", [str(parquet_dir / "exclusions.parquet")])

    def _rows(self, sql: str, params: list[Any] | None = None) -> list[dict[str, Any]]:
        rel = self.con.execute(sql, params or [])
        cols = [d[0] for d in rel.description or []]
        return [dict(zip(cols, r, strict=True)) for r in rel.fetchall()]

    def all_rows(self) -> list[dict[str, Any]]:
        return self._rows("SELECT * FROM tasks")

    def analysed_rows(self, attempt: str = "last") -> list[dict[str, Any]]:
        """Rows that enter the analysis, keeping each identity's last (or first) attempt."""
        table = {"last": "tasks", "first": "tasks_first"}[attempt]
        return self._rows(f"SELECT * FROM {table} WHERE NOT excluded")

    def arm_summary(self) -> dict[str, dict[str, Any]]:
        return {r["variant"]: r for r in self._rows(_ARM_SQL)}

    def arm(self, variant: str) -> ArmData:
        rows = self._rows("SELECT * FROM tasks WHERE variant = ? AND NOT excluded ORDER BY identity", [variant])
        return ArmData(
            variant=variant,
            cost=np.array([float(r["usd"]) for r in rows], dtype=np.float64),
            solved=np.array([1.0 if r["solved"] else 0.0 for r in rows], dtype=np.float64),
            rows=rows,
        )

    def unassigned_exclusions(self) -> int:
        """Excluded identities with no task record, so no known arm."""
        known = {r["identity"] for r in self._rows("SELECT identity FROM tasks")}
        return len({e["identity"] for e in self.exclusions} - known)


# --------------------------------------------------------------------------------------
# Statistics


def percentile_ci(samples: FloatArray, level: float = 0.95) -> list[float]:
    finite = samples[np.isfinite(samples)]
    if finite.size == 0:
        return [math.nan, math.nan]
    lo, hi = np.percentile(finite, [(1 - level) / 2 * 100, (1 + level) / 2 * 100])
    return [float(lo), float(hi)]


def bootstrap_indices(n: int, rng: np.random.Generator, b: int = N_BOOT) -> NDArray[np.int64]:
    return rng.integers(0, n, size=(b, n))


@dataclass
class ArmBoot:
    mean: FloatArray
    median: FloatArray
    cost_per_solve: FloatArray


def bootstrap_arm(arm: ArmData, rng: np.random.Generator, b: int = N_BOOT) -> ArmBoot:
    if arm.n == 0:
        nan = np.full(b, math.nan)
        return ArmBoot(nan, nan, nan)
    idx = bootstrap_indices(arm.n, rng, b)
    cost = arm.cost[idx]
    mean = cost.mean(axis=1)
    rate = arm.solved[idx].mean(axis=1)
    with np.errstate(divide="ignore", invalid="ignore"):
        cps = np.where(rate > 0, mean / rate, math.inf)
    return ArmBoot(mean=mean, median=np.median(cost, axis=1), cost_per_solve=cps)


def beta_posterior(solves: int, n: int) -> tuple[float, float]:
    """Beta(1,1) prior with a binomial likelihood gives Beta(1 + s, 1 + n - s)."""
    return 1.0 + solves, 1.0 + n - solves


def beta_interval(solves: int, n: int, level: float = 0.95) -> list[float]:
    a, b = beta_posterior(solves, n)
    q = np.asarray(stats.beta.ppf([(1 - level) / 2, (1 + level) / 2], a, b), dtype=np.float64)
    return [float(q[0]), float(q[1])]


def posterior_delta_draws(
    s_c: int, n_c: int, s_t: int, n_t: int, rng: np.random.Generator, draws: int = N_POSTERIOR
) -> FloatArray:
    """Draws of p_treatment - p_control from the two independent Beta posteriors."""
    a_c, b_c = beta_posterior(s_c, n_c)
    a_t, b_t = beta_posterior(s_t, n_t)
    return rng.beta(a_t, b_t, draws) - rng.beta(a_c, b_c, draws)


def srm_test(n_control: int, n_treatment: int, alpha: float = SRM_ALPHA) -> dict[str, Any]:
    total = n_control + n_treatment
    if total == 0:
        return {"chi2": None, "p": None, "flag": False, "expected_split": [0.5, 0.5]}
    res = stats.chisquare([n_control, n_treatment], [total / 2, total / 2])
    chi2, p = float(res.statistic), float(res.pvalue)
    return {"chi2": chi2, "p": p, "flag": p < alpha, "expected_split": [0.5, 0.5]}


def ratio_or_none(num: float, den: float) -> float | None:
    return num / den if den else None


# --------------------------------------------------------------------------------------
# CUPED covariate: ridge regression trained on pilot tasks only, pre-task features only


@dataclass
class RidgeModel:
    languages: list[str]
    mean: FloatArray
    scale: FloatArray
    coef: FloatArray
    intercept: float

    def predict(self, x: FloatArray) -> FloatArray:
        return ((x - self.mean) / self.scale) @ self.coef + self.intercept


def load_pool_lengths(run_dir: Path, repo_root: Path) -> dict[str, int]:
    """instance_id -> len(problem_statement), from the pool file(s) named in meta.json."""
    meta_path = run_dir / "meta.json"
    if not meta_path.exists():
        return {}
    pools = json.loads(meta_path.read_text(encoding="utf-8")).get("pool_file")
    if not pools:
        return {}
    out: dict[str, int] = {}
    for pool in [pools] if isinstance(pools, str) else pools:
        pool_path = Path(pool)
        candidates = [pool_path] if pool_path.is_absolute() else [repo_root / pool_path, run_dir / pool_path]
        for cand in candidates:
            if not cand.exists():
                continue
            if cand.name.endswith(".jsonl.gz"):
                insts = read_pool(cand)
            elif cand.suffix == ".jsonl":
                insts = [TaskInstance.model_validate(rec) for rec in read_jsonl(cand)]
            else:
                continue
            out |= {i.instance_id: len(i.problem_statement) for i in insts}
            break
    return out


def _num(v: Any) -> float:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0.0
    return f if math.isfinite(f) else 0.0


def feature_matrix(rows: list[dict[str, Any]], languages: list[str], ps_len: dict[str, int]) -> FloatArray:
    out = np.zeros((len(rows), 3 + len(languages)), dtype=np.float64)
    for i, r in enumerate(rows):
        out[i, 0] = _num(r.get("trait_gold_files"))
        out[i, 1] = _num(r.get("trait_gold_lines"))
        out[i, 2] = float(ps_len.get(r["instance_id"], _num(r.get("trait_problem_statement_len"))))
        lang = r.get("trait_language")
        if lang in languages:
            out[i, 3 + languages.index(str(lang))] = 1.0
    return out


def fit_ridge(rows: list[dict[str, Any]], ps_len: dict[str, int], alpha: float = RIDGE_ALPHA) -> RidgeModel:
    languages = sorted({str(r["trait_language"]) for r in rows if r.get("trait_language") is not None})
    x = feature_matrix(rows, languages, ps_len)
    y = np.array([float(r["usd"]) for r in rows], dtype=np.float64)
    mean = x.mean(axis=0)
    scale = x.std(axis=0)
    scale[scale == 0] = 1.0
    z = (x - mean) / scale
    coef = np.linalg.solve(z.T @ z + alpha * np.eye(z.shape[1]), z.T @ (y - y.mean()))
    return RidgeModel(languages, mean, scale, coef, float(y.mean()))


def cuped(control: ArmData, treatment: ArmData, model: RidgeModel | None, ps_len: dict[str, int]) -> dict[str, Any]:
    out: dict[str, Any] = {
        "label": "secondary",
        "covariate": "pilot_pred_cost",
        "variance_reduction_pct": None,
        "theta": None,
        "delta_cost_mean": None,
        "delta_cost_mean_ci": [None, None],
        "ci_method": "normal approximation",
    }
    if model is None or control.n < 2 or treatment.n < 2:
        out["note"] = "no pilot data or too few analysed tasks"
        return out
    xc = model.predict(feature_matrix(control.rows, model.languages, ps_len))
    xt = model.predict(feature_matrix(treatment.rows, model.languages, ps_len))
    x_all = np.concatenate([xc, xt])
    y_all = np.concatenate([control.cost, treatment.cost])
    var_x = float(np.var(x_all, ddof=1))
    if var_x == 0:
        out["note"] = "covariate has zero variance"
        return out
    theta = float(np.cov(y_all, x_all, ddof=1)[0, 1] / var_x)
    mx = float(x_all.mean())
    yc = control.cost - theta * (xc - mx)
    yt = treatment.cost - theta * (xt - mx)
    raw_var = float(np.var(control.cost, ddof=1) + np.var(treatment.cost, ddof=1))
    adj_var = float(np.var(yc, ddof=1) + np.var(yt, ddof=1))
    delta = float(yt.mean() - yc.mean())
    se = math.sqrt(float(np.var(yt, ddof=1)) / treatment.n + float(np.var(yc, ddof=1)) / control.n)
    out.update(
        variance_reduction_pct=(1 - adj_var / raw_var) * 100 if raw_var else None,
        theta=theta,
        delta_cost_mean=delta,
        delta_cost_mean_ci=[delta - 1.96 * se, delta + 1.96 * se],
    )
    return out


# --------------------------------------------------------------------------------------
# Per-trait readout


def _trait_level_stats(rows: list[dict[str, Any]]) -> dict[str, Any]:
    n = len(rows)
    solves = sum(1 for r in rows if r["solved"])
    cost = [float(r["usd"]) for r in rows]
    return {
        "n": n,
        "solves": solves,
        "solve_rate": solves / n if n else None,
        "cost_mean": float(np.mean(cost)) if n else None,
    }


def by_trait(control: ArmData, treatment: ArmData) -> tuple[dict[str, Any], dict[str, Any]]:
    rows = control.rows + treatment.rows
    gold = np.array([_num(r.get("trait_gold_lines")) for r in rows], dtype=np.float64)
    cuts = [float(c) for c in np.quantile(gold, [1 / 3, 2 / 3])] if gold.size else [0.0, 0.0]

    def difficulty(r: dict[str, Any]) -> str:
        g = _num(r.get("trait_gold_lines"))
        return "low" if g <= cuts[0] else "mid" if g <= cuts[1] else "high"

    keyers = {
        "difficulty": difficulty,
        "language": lambda r: str(r.get("trait_language") or "unknown"),
        "created_month": lambda r: str(r.get("trait_created_month") or "unknown"),
    }
    out: dict[str, Any] = {}
    for trait, keyer in keyers.items():
        levels: dict[str, Any] = {}
        names = {keyer(r) for r in rows}
        order = ["low", "mid", "high"] if trait == "difficulty" else sorted(names)
        for level in [lv for lv in order if lv in names]:
            entry: dict[str, Any] = {}
            for arm in (control, treatment):
                entry[arm.variant] = _trait_level_stats([r for r in arm.rows if keyer(r) == level])
            c, t = entry[control.variant], entry[treatment.variant]
            if c["n"] and t["n"]:
                entry["delta_solve_pp"] = (t["solve_rate"] - c["solve_rate"]) * 100
                entry["delta_cost_pct"] = (t["cost_mean"] / c["cost_mean"] - 1) * 100 if c["cost_mean"] else None
            else:
                entry["delta_solve_pp"] = None
                entry["delta_cost_pct"] = None
            levels[level] = entry
        out[trait] = levels
    return out, {"difficulty_gold_lines_cutoffs": cuts}


# --------------------------------------------------------------------------------------
# First month of the fresh tier: tasks created on or after 2026-07-01 (prereg/experiment-1.md).
FRESH_FROM_MONTH = "2026-07"


def _subset(arm: ArmData, keep: list[bool]) -> ArmData:
    rows = [r for r, k in zip(arm.rows, keep, strict=True) if k]
    mask = np.array(keep, dtype=bool)
    return ArmData(variant=arm.variant, cost=arm.cost[mask], solved=arm.solved[mask], rows=rows)


def by_tier(control: ArmData, treatment: ArmData, m: float, seed: int) -> dict[str, Any]:
    """The primary estimates again for the fresh tier alone and the pre-cutoff tier alone.

    Secondary analysis from experiment 1's amendment: reported, never part of the decision.
    """

    def is_fresh(r: dict[str, Any]) -> bool:
        return str(r.get("trait_created_month") or "") >= FRESH_FROM_MONTH

    out: dict[str, Any] = {}
    for k, (tier, want_fresh) in enumerate((("fresh", True), ("pre_cutoff", False))):
        c = _subset(control, [is_fresh(r) == want_fresh for r in control.rows])
        t = _subset(treatment, [is_fresh(r) == want_fresh for r in treatment.rows])
        entry: dict[str, Any] = {}
        for arm in (c, t):
            stats = _trait_level_stats(arm.rows)
            stats["cost_per_solve"] = ratio_or_none(stats["cost_mean"] or 0.0, stats["solve_rate"] or 0.0)
            stats["solve_rate_ci"] = beta_interval(stats["solves"], arm.n) if arm.n else None
            entry[arm.variant] = stats
        delta: dict[str, Any] = dict.fromkeys(
            (
                "cost_mean_pct",
                "cost_mean_pct_ci",
                "solve_rate_pp",
                "solve_rate_ci",
                "p_solve_drop_within_m",
                "cost_per_solve_pct",
            )
        )
        if c.n and t.n:
            sc, st = entry[c.variant], entry[t.variant]
            boot_c = bootstrap_arm(c, np.random.default_rng([seed, 10 + 3 * k]))
            boot_t = bootstrap_arm(t, np.random.default_rng([seed, 11 + 3 * k]))
            with np.errstate(divide="ignore", invalid="ignore"):
                diff_pct = (boot_t.mean - boot_c.mean) / boot_c.mean * 100
            draws = posterior_delta_draws(
                sc["solves"], c.n, st["solves"], t.n, np.random.default_rng([seed, 12 + 3 * k])
            )
            cps_c, cps_t = sc["cost_per_solve"], st["cost_per_solve"]
            delta = {
                "cost_mean_pct": (st["cost_mean"] / sc["cost_mean"] - 1) * 100 if sc["cost_mean"] else None,
                "cost_mean_pct_ci": percentile_ci(diff_pct),
                "solve_rate_pp": (st["solve_rate"] - sc["solve_rate"]) * 100,
                "solve_rate_ci": [v * 100 for v in percentile_ci(draws)],
                "p_solve_drop_within_m": float(np.mean(draws > -m)),
                "cost_per_solve_pct": (cps_t / cps_c - 1) * 100 if cps_c and cps_t else None,
            }
        entry["delta"] = delta
        out[tier] = entry
    return out


# Pre-registration and power


_M_RE = re.compile(r"(?<![A-Za-z_])m\s*(?:=|:)\s*`?([0-9]*\.?[0-9]+)\s*(pp|%)?", re.I)


def prereg_info(prereg_dir: Path, exp: str) -> dict[str, Any]:
    num = exp.removeprefix("exp")
    path = prereg_dir / f"experiment-{num}.md"
    info: dict[str, Any] = {"tag": f"prereg-{exp}", "sha256": None, "m": None, "file": str(path)}
    if path.exists():
        data = path.read_bytes()
        info["sha256"] = hashlib.sha256(data).hexdigest()
        m = _M_RE.search(data.decode("utf-8", errors="replace"))
        if m:
            value = float(m.group(1))
            info["m"] = value / 100 if m.group(2) or value >= 1 else value
    return info


# Size per arm that each registration states its power at (prereg/experiment-1-amendment-1.md,
# prereg/experiment-2.md), and the power.py output that statement was read from.
REGISTERED_POWER = {
    "exp1": (70, "power.json"),
    "exp2": (65, "power-exp2/power.json"),
    "exp3": (55, "power-exp2/power.json"),
    "exp4": (55, "power-exp2/power.json"),
    "exp5": (60, "power-exp2/power.json"),
}


def load_power(path: Path, n_per_arm: int | None = None) -> dict[str, Any]:
    """Power figures at `n_per_arm` from the grid power.py wrote; its own headline row otherwise."""
    empty = {"n_per_arm": None, "mde_solve_pp": None, "mde_cost_pct": None, "guardrail_pass_rate": None, "power": 0.8}
    if not path.exists():
        return empty
    p = json.loads(path.read_text(encoding="utf-8"))
    row = next((g for g in p.get("grid") or [] if g.get("n_per_arm") == n_per_arm), p)
    return {
        "n_per_arm": row.get("n_per_arm"),
        "mde_solve_pp": row.get("mde_solve_pp"),
        "mde_cost_pct": row.get("mde_cost_pct"),
        "guardrail_pass_rate": row.get("guardrail_pass_rate"),
        "power": p.get("power", 0.8),
    }


# --------------------------------------------------------------------------------------
# Experiment readout


def arm_block(summary: dict[str, Any] | None, arm: ArmData, boot: ArmBoot) -> dict[str, Any]:
    s = summary or {}
    n = arm.n
    solves = int(arm.solved.sum())
    rate = solves / n if n else None
    mean = float(arm.cost.mean()) if n else None

    def lane_mean(field: str) -> float | None:
        return float(np.mean([_num(r.get(field)) for r in arm.rows])) if n else None

    return {
        "n_exposed": int(s.get("n_exposed") or 0),
        "n_excluded": int(s.get("n_excluded") or 0),
        "n_analysed": n,
        "cost_mean": mean,
        "cost_mean_ci": percentile_ci(boot.mean),
        "cost_median": float(np.median(arm.cost)) if n else None,
        "cost_median_ci": percentile_ci(boot.median),
        "solve_rate": rate,
        "solve_rate_ci": beta_interval(solves, n),
        "solve_rate_posterior_mean": (1 + solves) / (2 + n),
        "solves": solves,
        "cost_per_solve": ratio_or_none(mean, rate) if mean is not None and rate else None,
        "cost_per_solve_ci": percentile_ci(boot.cost_per_solve),
        "delegate_share_cost": s.get("delegate_share_cost"),
        "delegate_share_tokens": s.get("delegate_share_tokens"),
        "delegate_cost_mean": lane_mean("usd_delegate"),
        "main_cost_mean": lane_mean("usd_main"),
        "turns_mean": s.get("turns_mean"),
        "seconds_mean": s.get("seconds_mean"),
    }


def flagsmith_block(
    flagsmith_dir: Path, exp: str, control: str, treatment: str
) -> tuple[dict[str, Any], pull_results.FlagsmithSummary | None]:
    found = pull_results.latest_results(flagsmith_dir, exp)
    if found is None:
        return (
            {
                "chance_to_beat_control_cost": None,
                "lift_cost": None,
                "ci_cost": [None, None],
                "solve_rate_status": "not pulled",
                "pulled_at": None,
                "guardrail_loss": None,
                "source_file": None,
            },
            None,
        )
    path, raw = found
    s = pull_results.extract_summary(raw, control=control, treatment=treatment)
    return (
        {
            "chance_to_beat_control_cost": s.chance_to_beat_control_cost,
            "lift_cost": s.lift_cost,
            "ci_cost": s.ci_cost or [None, None],
            "solve_rate_status": s.solve_rate_status,
            "pulled_at": pull_results.pulled_at(path),
            "guardrail_loss": s.guardrail_loss,
            "cost_mean_by_variant": s.cost_mean_by_variant,
            "solve_rate_by_variant": s.solve_rate_by_variant,
            "srm_flag": s.srm_flag,
            "source_file": f"{exp}/{path.name}",
        },
        s,
    )


def analyse_experiment(
    run: Run,
    exp: str,
    m: float,
    seed: int,
    flagsmith_dir: Path,
    prereg: dict[str, Any],
    power: dict[str, Any],
    ridge: RidgeModel | None,
    ps_len: dict[str, int],
    pilot_rows: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    summary = run.arm_summary()
    variants = sorted(summary)
    if CONTROL not in variants:
        raise ValueError(f"{exp}: no `{CONTROL}` arm in tasks (found {variants})")
    others = [v for v in variants if v != CONTROL]
    if not others:
        raise ValueError(f"{exp}: no treatment arm in tasks")
    treatment = others[0]

    control_arm, treat_arm = run.arm(CONTROL), run.arm(treatment)
    boot_c = bootstrap_arm(control_arm, np.random.default_rng([seed, 1]))
    boot_t = bootstrap_arm(treat_arm, np.random.default_rng([seed, 2]))
    arms = {
        CONTROL: arm_block(summary.get(CONTROL), control_arm, boot_c),
        treatment: arm_block(summary.get(treatment), treat_arm, boot_t),
    }
    ac, at = arms[CONTROL], arms[treatment]

    # Cost deltas from independent per-arm bootstrap distributions.
    diff = boot_t.mean - boot_c.mean
    with np.errstate(divide="ignore", invalid="ignore"):
        diff_pct = diff / boot_c.mean * 100
    d_cost = at["cost_mean"] - ac["cost_mean"] if at["cost_mean"] is not None and ac["cost_mean"] is not None else None

    # Solve-rate delta from the Beta posteriors.
    draws = posterior_delta_draws(
        ac["solves"], control_arm.n, at["solves"], treat_arm.n, np.random.default_rng([seed, 3])
    )
    p_within = float(np.mean(draws > -m))
    cps_c, cps_t = ac["cost_per_solve"], at["cost_per_solve"]

    delta = {
        "cost_mean": d_cost,
        "cost_mean_pct": d_cost / ac["cost_mean"] * 100 if d_cost is not None and ac["cost_mean"] else None,
        "cost_mean_ci": percentile_ci(diff),
        "cost_mean_pct_ci": percentile_ci(diff_pct),
        "solve_rate_pp": (at["solve_rate"] - ac["solve_rate"]) * 100
        if at["solve_rate"] is not None and ac["solve_rate"] is not None
        else None,
        "solve_rate_ci": [v * 100 for v in percentile_ci(draws)],
        "p_solve_drop_within_m": p_within,
        "p_solve_worse": float(np.mean(draws < 0)),
        "cost_per_solve_pct": (cps_t / cps_c - 1) * 100 if cps_c and cps_t else None,
        "cost_per_solve_pct_ci": percentile_ci((boot_t.cost_per_solve / boot_c.cost_per_solve - 1) * 100),
        "treatment": treatment,
    }

    fs, fs_summary = flagsmith_block(flagsmith_dir, exp, CONTROL, treatment)
    agreement: dict[str, Any] = {"cost_mean_abs_diff": {}, "solve_rate_abs_diff": {}}
    for variant, block in arms.items():
        ours = block["cost_mean"]
        theirs = fs_summary.cost_mean_by_variant.get(variant) if fs_summary else None
        agreement["cost_mean_abs_diff"][variant] = (
            abs(ours - theirs) if ours is not None and theirs is not None else None
        )
        ours_r = block["solve_rate"]
        theirs_r = fs_summary.solve_rate_by_variant.get(variant) if fs_summary else None
        agreement["solve_rate_abs_diff"][variant] = (
            abs(ours_r - theirs_r) if ours_r is not None and theirs_r is not None else None
        )

    chance = fs["chance_to_beat_control_cost"]
    rule_met = {
        "flagsmith_95": chance is not None and chance >= FLAGSMITH_BAR,
        "guardrail_90": p_within >= GUARDRAIL_BAR,
        "no_guardrail_loss": fs["guardrail_loss"] is False,
    }
    decision = {
        "ship": treatment if all(rule_met.values()) else CONTROL,
        "rule_met": rule_met,
        "bars": {"flagsmith_chance": FLAGSMITH_BAR, "guardrail_posterior": GUARDRAIL_BAR, "m": m},
    }

    traits, trait_meta = by_trait(control_arm, treat_arm)
    by_attempt = {
        a: [r for r in run.analysed_rows(a) if r["variant"] in (CONTROL, treatment)] for a in ("last", "first")
    }
    secondary = {
        "always_valid": always_valid.analyse(by_attempt["last"], pilot_rows or [], treatment),
        "multiverse": multiverse.summarise(multiverse.specifications(by_attempt, CONTROL, treatment, m, seed), m),
    }
    return {
        "prereg": {"tag": prereg["tag"], "sha256": prereg["sha256"], "m": m},
        "arms": arms,
        "delta": delta,
        "srm": srm_test(ac["n_exposed"], at["n_exposed"]),
        "flagsmith": fs,
        "agreement": agreement,
        "decision": decision,
        "power": power,
        "cuped": cuped(control_arm, treat_arm, ridge, ps_len),
        "by_trait": traits,
        "by_trait_meta": trait_meta,
        "by_tier": by_tier(control_arm, treat_arm, m, seed),
        "secondary": secondary,
        "unassigned_exclusions": run.unassigned_exclusions(),
        "seed": seed,
        "bootstrap_resamples": N_BOOT,
        "posterior_draws": N_POSTERIOR,
    }


def _concat(a: ArmData, b: ArmData) -> ArmData:
    return ArmData(
        variant=a.variant,
        cost=np.concatenate([a.cost, b.cost]),
        solved=np.concatenate([a.solved, b.solved]),
        rows=[*a.rows, *b.rows],
    )


def replication_block(
    original: Run, replica: Run, numbers: dict[str, Any], treatment: str, m: float, seed: int
) -> dict[str, Any]:
    """Experiment 3 repeats experiment 1 on unused tasks (prereg/experiment-3.md). Pooled figures are secondary."""
    e1, e3 = numbers["exp1"], numbers["exp3"]
    c = _concat(original.arm(CONTROL), replica.arm(CONTROL))
    t = _concat(original.arm(treatment), replica.arm(treatment))
    boot_c = bootstrap_arm(c, np.random.default_rng([seed, 31]))
    boot_t = bootstrap_arm(t, np.random.default_rng([seed, 32]))
    draws = posterior_delta_draws(int(c.solved.sum()), c.n, int(t.solved.sum()), t.n, np.random.default_rng([seed, 33]))

    def arm(a: ArmData) -> dict[str, Any]:
        solves = int(a.solved.sum())
        total = float(a.cost.sum())
        return {
            "n": a.n,
            "solves": solves,
            "solve_rate": solves / a.n if a.n else None,
            "cost_mean": total / a.n if a.n else None,
            "cost_per_solve": total / solves if solves else None,
        }

    pc, pt = arm(c), arm(t)
    with np.errstate(divide="ignore", invalid="ignore"):
        cps_pct = (boot_t.cost_per_solve / boot_c.cost_per_solve - 1) * 100
        mean_pct = (boot_t.mean - boot_c.mean) / boot_c.mean * 100
    side = {
        exp: {
            "ship": block["decision"]["ship"],
            "cost_per_solve_pct": block["delta"]["cost_per_solve_pct"],
            "cost_mean_pct": block["delta"]["cost_mean_pct"],
            "solve_rate_pp": block["delta"]["solve_rate_pp"],
            "p_solve_drop_within_m": block["delta"]["p_solve_drop_within_m"],
            "flagsmith_chance": block["flagsmith"]["chance_to_beat_control_cost"],
            "n": block["arms"][CONTROL]["n_analysed"] + block["arms"][treatment]["n_analysed"],
        }
        for exp, block in (("exp1", e1), ("exp3", e3))
    }
    return {
        "treatment": treatment,
        "replicated": e1["decision"]["ship"] == treatment and e3["decision"]["ship"] == treatment,
        "experiments": side,
        "pooled": {
            "arms": {CONTROL: pc, treatment: pt},
            "n": pc["n"] + pt["n"],
            "cost_mean_pct": (pt["cost_mean"] / pc["cost_mean"] - 1) * 100 if pc["cost_mean"] else None,
            "cost_mean_pct_ci": percentile_ci(mean_pct),
            "cost_per_solve_pct": (pt["cost_per_solve"] / pc["cost_per_solve"] - 1) * 100
            if pc["cost_per_solve"] and pt["cost_per_solve"]
            else None,
            "cost_per_solve_pct_ci": percentile_ci(cps_pct),
            "solve_rate_pp": (pt["solve_rate"] - pc["solve_rate"]) * 100,
            "solve_rate_ci": [v * 100 for v in percentile_ci(draws)],
            "p_solve_drop_within_m": float(np.mean(draws > -m)),
            "p_solve_worse": float(np.mean(draws < 0)),
        },
        "m": m,
        "secondary": True,
    }


OVERHEAD_RUNS = ("exp1", "rollout", "exp2", "exp3", "exp4", "exp5")
LATENCY_KEYS = ("remote_environment_flags_ms", "remote_identity_ms", "document_fetch_ms", "local_evaluation_ms")


def flagsmith_overhead(latency_dir: Path, rows: list[dict[str, Any]], runs: list[str]) -> dict[str, Any] | None:
    """What reading the flag costs a task, from the newest `latency-*.json` (analysis/flag_latency.py)
    set against the committed tasks' own duration and cost. Measured after the study; decides nothing."""
    files = sorted(latency_dir.glob("latency-*.json"))
    secs = [float(r["seconds"]) for r in rows if r.get("seconds") is not None]
    usd = [float(r["usd"]) for r in rows if r.get("usd") is not None]
    if not files or not secs:
        return None
    lat = json.loads(files[-1].read_text(encoding="utf-8"))
    calls = int(lat.get("remote_calls_per_task", 2))
    median_ms = float(np.median(secs)) * 1000
    remote_call = float(lat["remote_identity_ms"]["p50"])
    local_call = float(lat["local_evaluation_ms"]["p50"])
    return {
        "label": f"measured on {str(lat['measured_at'])[:10]} from one client; not part of any registered analysis",
        "source_file": files[-1].name,
        "measured_at": lat["measured_at"],
        "client": lat.get("client"),
        "versions": lat.get("versions"),
        **{k: lat[k] for k in LATENCY_KEYS},
        "agreement": {k: lat["agreement"][k] for k in ("checked", "matched")},
        "remote_calls_per_task": calls,
        "tasks": {
            "runs": runs,
            "n": len(secs),
            "seconds_median": median_ms / 1000,
            "seconds_mean": float(np.mean(secs)),
            "cost_mean_usd": float(np.mean(usd)) if usd else None,
        },
        "per_task": {
            "remote_ms": calls * remote_call,
            "local_ms": calls * local_call,
            "remote_share_of_median_task_pct": calls * remote_call / median_ms * 100,
            "local_share_of_median_task_pct": calls * local_call / median_ms * 100,
            "remote_call_share_of_median_task_pct": remote_call / median_ms * 100,
        },
        "model_cost_usd": 0.0,
    }


def simple_block(run: Run) -> dict[str, Any]:
    rows = [r for r in run.all_rows() if not r["excluded"]]
    n = len(rows)
    return {
        "n": n,
        "cost_mean": float(np.mean([float(r["usd"]) for r in rows])) if n else None,
        "solve_rate": sum(1 for r in rows if r["solved"]) / n if n else None,
    }


def spend(runs: Path) -> dict[str, Any]:
    """Real spend: every model call (calls.jsonl), falling back to every task attempt."""
    by_exp: dict[str, float] = {}
    for run_dir in sorted(p for p in runs.iterdir() if p.is_dir()) if runs.exists() else []:
        calls = read_jsonl(run_dir / "calls.jsonl")
        if calls:
            by_exp[run_dir.name] = float(sum(float(c["usd"]) for c in calls))
        else:
            tasks = read_jsonl(run_dir / "tasks.jsonl")
            if tasks:
                by_exp[run_dir.name] = float(sum(float(t["usd"]) for t in tasks))
    return {"total_usd": float(sum(by_exp.values())), "by_experiment": by_exp}


def assignment_check(run_dir: Path) -> dict[str, Any] | None:
    """Recompute every recorded arm offline with Flagsmith's engine from the run's first env snapshot."""
    if not (run_dir / "tasks.jsonl").exists():
        return None
    rep = verify_assignment(run_dir).to_json()
    keys = ("checked", "matched", "match_rate", "recorded_counts", "expected_counts", "flag_engine_version", "ok")
    return {k: rep[k] for k in keys} | {"mismatched": len(rep["mismatched"]), "env_sha256": rep["env_sha256"]}


PROOF_RUNS = ("exp1", "rollout", "exp2")


def proofs_block(runs: Path, out: Path) -> dict[str, Any]:
    """Write analysis/out/proofs/<run>.json for each published run and summarise them."""
    block: dict[str, Any] = {}
    for name in PROOF_RUNS:
        if (runs / name / "ledger.jsonl").exists():
            summary = export_proofs(runs / name, out / "proofs" / f"{name}.json")
            block[name] = {"file": f"proofs/{name}.json", **summary}
    return block


def projection_block(exp: dict[str, Any]) -> dict[str, Any]:
    """Dollars per 1,000 solved tasks at each arm's measured cost per solved task. Arithmetic, not a measurement."""
    arms = {a: v.get("cost_per_solve") for a, v in exp["arms"].items()}
    per = {a: 1000 * v if v is not None else None for a, v in arms.items()}
    treatment = exp["delta"]["treatment"]
    c, t = per.get(CONTROL), per.get(treatment)
    return {
        "label": "arithmetic on measured figures, not a measurement",
        "basis": "1000 x exp1 cost per solved task",
        "per_1000_solved": per | {"saved": c - t if c is not None and t is not None else None},
    }


ROUTING_FEATURES = ("agent_routing", "routing_kill")


def routing_config_digest(path: Path, routing: str = "agent_routing") -> str:
    """Hash of what decides a task's arm in one environment snapshot: the environment values and weights of
    the routing flag and its kill switch, and every segment override of them with that segment's rules.
    Other flags (for example the site's notice text) can change without changing this digest."""
    names = (routing, "routing_kill")
    doc = json.loads(path.read_text(encoding="utf-8"))
    env = [fs for fs in doc.get("feature_states", []) if fs.get("feature", {}).get("name") in names]
    segments = []
    for seg in doc.get("project", {}).get("segments", []):
        states = [fs for fs in seg.get("feature_states", []) if fs.get("feature", {}).get("name") in names]
        if states:
            segments.append({"name": seg.get("name"), "rules": seg.get("rules"), "feature_states": states})
    blob = json.dumps({"environment": env, "segments": segments}, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(blob.encode()).hexdigest()


def integrity_block(runs: Path, primary: str) -> dict[str, Any]:
    by_exp: dict[str, Any] = {}
    for run_dir in sorted(p for p in runs.iterdir() if p.is_dir()) if runs.exists() else []:
        if not (run_dir / "ledger.jsonl").exists():
            continue
        rep = verify_ledger(run_dir)
        env_dir = run_dir / "env" if (run_dir / "env").is_dir() else run_dir / "env_snapshots"
        snaps = sorted(env_dir.glob("*.json"))
        digests = {hashlib.sha256(p.read_bytes()).hexdigest() for p in snaps}
        by_exp[run_dir.name] = {
            "merkle_root": rep.merkle_root,
            "task_done_records": rep.task_done_records,
            "env_snapshots": len(snaps),
            "env_snapshot_distinct_hashes": len(digests),
            "routing_config_distinct_hashes": len({routing_config_digest(p, run_routing_flag(run_dir)) for p in snaps}),
            "ledger_ok": rep.ok,
            "ledger_errors": rep.errors[:20],
            "assignment": assignment_check(run_dir) if (run_dir / "env").is_dir() else None,
        }
    main = by_exp.get(primary) or {}
    return {
        "experiment": primary if main else None,
        "merkle_root": main.get("merkle_root"),
        "task_done_records": main.get("task_done_records", 0),
        "env_snapshots": main.get("env_snapshots", 0),
        "env_snapshot_distinct_hashes": main.get("env_snapshot_distinct_hashes", 0),
        "routing_config_distinct_hashes": main.get("routing_config_distinct_hashes", 0),
        "assignment": main.get("assignment"),
        "by_experiment": by_exp,
        # Every recorded arm of every committed run re-derived offline, summed over the runs that have snapshots.
        "assignment_total": {
            "matched": sum(v["assignment"]["matched"] for v in by_exp.values() if v.get("assignment")),
            "checked": sum(v["assignment"]["checked"] for v in by_exp.values() if v.get("assignment")),
            "runs": sum(1 for v in by_exp.values() if v.get("assignment")),
        },
    }


def source_commit(root: Path) -> str:
    try:
        out = subprocess.run(["git", "rev-parse", "HEAD"], cwd=root, capture_output=True, text=True, check=False)
    except OSError:
        return "unknown"
    return out.stdout.strip() if out.returncode == 0 and out.stdout.strip() else "unknown"


def clean(obj: Any) -> Any:
    """JSON-safe copy: NaN and infinities become null, numpy scalars become Python numbers."""
    if isinstance(obj, dict):
        return {str(k): clean(v) for k, v in obj.items()}
    if isinstance(obj, list | tuple):
        return [clean(v) for v in obj]
    if isinstance(obj, np.generic):
        obj = obj.item()
    if isinstance(obj, float) and not math.isfinite(obj):
        return None
    return obj


def skill_tokens(path: Path) -> dict[str, Any] | None:
    """Token counts recorded by the Track 04 skill's demo run (tiktoken cl100k_base)."""
    if not path.exists():
        return None
    t = json.loads(path.read_text(encoding="utf-8"))
    tok = "cl100k_base"
    whole = t["skill"]["with_skill_md"][tok]
    naive = t["naive"]["total"][tok]
    return {
        "tokenizer": tok,
        "whole_job": whole,
        "steps": t["skill"]["steps"][tok],
        "skill_md": t["fixed"]["SKILL.md (whole file, on use)"][tok],
        "naive_whole_job": naive,
        "saving_pct": (whole / naive - 1) * 100,
        "source": "skills/flagsmith-preregistered-rollout/demo/tokens.json",
    }


def skill_agent_run(folder: Path) -> dict[str, Any] | None:
    """A real agent session running the Track 04 skill's whole job (D34): the API's own token counts.

    `folder` holds `usage.json` of the recorded run; `failed-*/usage.json` are earlier attempts, which
    are counted in `runs` and `usd_all_runs` and never hidden.
    """
    usage = folder / "usage.json"
    if not usage.exists():
        return None
    u = json.loads(usage.read_text(encoding="utf-8"))
    tot = u["totals"]
    failed = [json.loads(f.read_text(encoding="utf-8")) for f in sorted(folder.glob("failed-*/usage.json"))]
    gates = Counter(g["kind"] for g in u.get("gates", []))
    steps = u.get("steps", {})
    calls = u.get("calls", [])
    last = calls[-1] if calls else {}
    # The whole job as the model held it at the end: the last call's prompt (system, tools, every message).
    final_context = sum(
        int(last.get(k, 0))
        for k in ("input_tokens", "cache_write_5m_tokens", "cache_write_1h_tokens", "cache_read_tokens")
    )
    # Arithmetic, not a measurement: the same tokens priced as if no prompt caching had been used.
    rates = cost.rates_for(u["model"], 0, cost.load_pricing())
    usd_if_uncached = (tot["prompt_tokens"] * rates.input + tot["output_tokens"] * rates.output) / 1_000_000
    return {
        "model": u["model"],
        "completed": bool(u["completed"]),
        "outcome": u["outcome"],
        "steps_done": sum(1 for v in steps.values() if v),
        "steps_total": len(steps),
        "turns": u["turns"],
        "commands": u["commands"],
        "commands_failed": u.get("commands_failed", 0),
        "commands_refused_by_harness": u.get("commands_refused_by_harness", 0),
        "plan_approvals": gates.get("plan_approval", 0),
        "operator_messages": u.get("operator_messages", 0),
        "input_tokens": tot["input_tokens"],
        "cache_write_tokens": tot["cache_write_5m_tokens"] + tot["cache_write_1h_tokens"],
        "cache_read_tokens": tot["cache_read_tokens"],
        "output_tokens": tot["output_tokens"],
        "prompt_tokens": tot["prompt_tokens"],
        "all_tokens": tot["all_tokens"],
        "uncached_tokens": tot["input_tokens"] + tot["output_tokens"],
        "final_context_tokens": final_context,
        "usd": tot["usd"],
        "usd_if_uncached": usd_if_uncached,
        "runs": 1 + len(failed),
        "usd_all_runs": tot["usd"] + sum(f["totals"]["usd"] for f in failed),
        "source": "skills/flagsmith-preregistered-rollout/agent-run/usage.json",
    }


def build_numbers(
    runs: Path,
    out: Path,
    m: float | None,
    seed: int = SEED,
    flagsmith_dir: Path = Path("analysis/flagsmith"),
    prereg_dir: Path = Path("prereg"),
    root: Path = Path("."),
    pilot_exp: str = "pilot",
) -> dict[str, Any]:
    convert_all(runs, out)
    parquet = out / "parquet"
    available = {p.name for p in parquet.iterdir() if (p / "tasks.parquet").exists()} if parquet.exists() else set()

    # power.py writes next to the committed numbers; read from there when --out points elsewhere
    power_dir = out if (out / REGISTERED_POWER["exp1"][1]).exists() else root / "analysis" / "out"
    power = load_power(power_dir / REGISTERED_POWER["exp1"][1], REGISTERED_POWER["exp1"][0])
    numbers: dict[str, Any] = {
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "source_commit": source_commit(root),
        "spend": spend(runs),
    }

    ridge: RidgeModel | None = None
    ps_len: dict[str, int] = {}
    for name in sorted(available):
        ps_len.update(load_pool_lengths(runs / name, root))
    # The pilot ran as one run per forced arm (pilot-control, pilot-lanes_v1); pool them for the covariate.
    pilot_dirs = [n for n in sorted(available) if n == pilot_exp or n.startswith(f"{pilot_exp}-")]
    pilot_rows = [r for n in pilot_dirs for r in Run(parquet / n).analysed_rows()]
    if len(pilot_rows) >= 3:
        ridge = fit_ridge(pilot_rows, ps_len)
    if pilot_exp in available:
        pb = simple_block(Run(parquet / pilot_exp))
        exp1_m = m if m is not None else prereg_info(prereg_dir, "exp1")["m"]
        numbers["pilot"] = {**pb, "m": exp1_m, "n_per_arm": power["n_per_arm"]}

    for exp in ("exp1", "exp2", "exp3", "exp4", "exp5"):
        if exp not in available:
            continue
        prereg = prereg_info(prereg_dir, exp)
        m_exp = m if m is not None else prereg["m"]
        if m_exp is None:
            raise typer.BadParameter(f"no --m given and no `m = <value>` found in {prereg['file']}")
        if not 0 < m_exp < 1:
            raise typer.BadParameter(f"m must be a solve-rate fraction in (0, 1), got {m_exp}")
        n_reg, power_file = REGISTERED_POWER[exp]
        numbers[exp] = analyse_experiment(
            Run(parquet / exp),
            exp,
            m_exp,
            seed,
            flagsmith_dir,
            prereg,
            load_power(power_dir / power_file, n_reg),
            ridge,
            ps_len,
            pilot_rows,
        )

    if "rollout" in available:
        numbers["rollout"] = simple_block(Run(parquet / "rollout"))

    # Measured after the study (DECISIONS.md, D33): what reading the flag costs a task.
    overhead_runs = [n for n in OVERHEAD_RUNS if n in available]
    overhead = flagsmith_overhead(
        flagsmith_dir, [r for n in overhead_runs for r in Run(parquet / n).analysed_rows()], overhead_runs
    )
    if overhead:
        numbers["flagsmith_overhead"] = overhead

    # Registered in prereg/experiment-3.md: experiment 3 repeats experiment 1; pooled figures are secondary.
    if "exp1" in numbers and "exp3" in numbers:
        treatment = numbers["exp1"]["delta"]["treatment"]
        if numbers["exp3"]["delta"]["treatment"] == treatment:
            numbers["replication"] = replication_block(
                Run(parquet / "exp1"), Run(parquet / "exp3"), numbers, treatment, numbers["exp3"]["prereg"]["m"], seed
            )

    # Secondary, added after exp1 ended (DECISIONS.md, D29): every arm on one cost-accuracy plane.
    numbers["frontier"] = frontier.build(
        {n: Run(parquet / n).analysed_rows() for n in sorted(available) if frontier.batch_of(n)}, seed
    )
    if "exp1" in numbers:
        numbers["projection"] = projection_block(numbers["exp1"])
        exp1_run = Run(parquet / "exp1")
        models = {r["variant"]: r.get("delegate_model") for r in exp1_run.analysed_rows() if r.get("delegate_model")}
        pricing = build_pricing(root, models.get(CONTROL), models.get(numbers["exp1"]["delta"]["treatment"]))
        if pricing:
            numbers["pricing"] = pricing

    primary = "exp1" if "exp1" in available else (sorted(available)[0] if available else "exp1")
    numbers["integrity"] = integrity_block(runs, primary)
    skill = skill_tokens(root / "skills" / "flagsmith-preregistered-rollout" / "demo" / "tokens.json")
    if skill:
        numbers["skill"] = skill
    agent_run = skill_agent_run(root / "skills" / "flagsmith-preregistered-rollout" / "agent-run")
    if agent_run:
        numbers["skill_agent_run"] = agent_run
    numbers["integrity"]["proofs"] = proofs_block(runs, out)
    numbers["scale"] = build_scale(runs, root, primary)
    return clean(numbers)


app = typer.Typer(add_completion=False)


@app.command()
def main(
    runs: Annotated[Path, typer.Option(help="runs directory")] = Path("runs"),
    out: Annotated[Path, typer.Option(help="output directory")] = Path("analysis/out"),
    m: Annotated[
        float | None, typer.Option(help="guardrail margin as a solve-rate fraction; default from prereg")
    ] = None,
    seed: Annotated[int, typer.Option()] = SEED,
    flagsmith_dir: Annotated[Path, typer.Option()] = Path("analysis/flagsmith"),
    prereg_dir: Annotated[Path, typer.Option()] = Path("prereg"),
    root: Annotated[Path, typer.Option(help="repository root for docs")] = Path("."),
    docs: Annotated[bool, typer.Option(help="refresh results.md and number markers")] = True,
) -> None:
    numbers = build_numbers(runs, out, m, seed, flagsmith_dir, prereg_dir, root)
    out.mkdir(parents=True, exist_ok=True)
    dest = out / "numbers.json"
    dest.write_text(json.dumps(numbers, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    typer.echo(f"wrote {dest}")
    if docs:
        for res in render_process(root, numbers, write=True, regenerate=True):
            if res.skipped:
                typer.echo(f"skip {res.path} (not found)")
            else:
                typer.echo(f"{'wrote' if res.changed else 'ok   '} {res.path} ({res.markers} markers)")
                for p in res.problems:
                    if p.kind != "stale":
                        typer.echo(f"  {p}", err=True)


if __name__ == "__main__":
    app()
