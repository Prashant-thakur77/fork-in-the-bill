"""Read Flagsmith's experiment results and apply the registered decision rule.

The results endpoint (`GET .../experiments/<id>/results/`) answers, once a refresh has run:

    {"results": {"as_of": ..., "payload": {"metrics": [
        {"metric_id": 1,
         "variants": {"control": {"n", "sum", "sum_squares"}, "<variant>": {...}},
         "inference": {"<variant>": {"lift", "ci_low", "ci_high", "chance_to_win"} | null}}],
      "srm_p_value": ...}, "is_final": false}}

`n` is exposed identities per arm and `sum` the metric's total, so `sum / n` is the mean (for an
occurrence metric, the share of visitors with at least one event).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from typing import Any, Literal

from starter.registration import DecisionRule

DecisionState = Literal["collecting", "waiting", "roll_out", "keep_control", "ended"]


@dataclass(frozen=True)
class Arm:
    n: int
    total: float
    mean: float | None


@dataclass(frozen=True)
class Inference:
    lift: float | None
    ci_low: float | None
    ci_high: float | None
    chance_to_win: float | None


@dataclass(frozen=True)
class MetricResult:
    metric_id: int
    name: str
    arms: dict[str, Arm]
    inference: dict[str, Inference | None] = field(default_factory=dict[str, "Inference | None"])


@dataclass(frozen=True)
class Results:
    as_of: str | None
    metrics: list[MetricResult]
    srm_p_value: float | None

    def metric(self, name: str) -> MetricResult | None:
        return next((m for m in self.metrics if m.name == name), None)

    def exposures(self) -> dict[str, int]:
        """Exposed identities per arm (the largest n seen per arm across metrics)."""
        out: dict[str, int] = {}
        for m in self.metrics:
            for arm, a in m.arms.items():
                out[arm] = max(out.get(arm, 0), a.n)
        return out


@dataclass(frozen=True)
class Decision:
    state: DecisionState
    headline: str
    detail: str

    def as_dict(self) -> dict[str, str]:
        return asdict(self)


def _num(v: Any) -> float | None:
    return float(v) if isinstance(v, int | float) and not isinstance(v, bool) else None


def parse_results(raw: Mapping[str, Any] | None, metric_names: Mapping[int, str]) -> Results | None:
    """None until Flagsmith has computed results at least once."""
    block = (raw or {}).get("results")
    if not isinstance(block, Mapping) or not block.get("as_of"):
        return None
    payload = block.get("payload") or {}
    metrics: list[MetricResult] = []
    for m in payload.get("metrics") or []:
        mid = int(m.get("metric_id", -1))
        arms: dict[str, Arm] = {}
        for arm, stats in (m.get("variants") or {}).items():
            n = int(stats.get("n") or 0)
            total = _num(stats.get("sum")) or 0.0
            arms[str(arm)] = Arm(n=n, total=total, mean=(total / n) if n else None)
        inference: dict[str, Inference | None] = {}
        for arm, inf in (m.get("inference") or {}).items():
            inference[str(arm)] = (
                Inference(
                    lift=_num(inf.get("lift")),
                    ci_low=_num(inf.get("ci_low")),
                    ci_high=_num(inf.get("ci_high")),
                    chance_to_win=_num(inf.get("chance_to_win")),
                )
                if isinstance(inf, Mapping)
                else None
            )
        metrics.append(MetricResult(mid, metric_names.get(mid, f"metric {mid}"), arms, inference))
    return Results(as_of=str(block["as_of"]), metrics=metrics, srm_p_value=_num(payload.get("srm_p_value")))


def parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        t = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=UTC)


def decide(
    rule: DecisionRule,
    results: Results | None,
    live_exposures: int,
    *,
    sample_done_at: datetime | None = None,
    experiment_status: str | None = None,
    rolled_out: str | None = None,
) -> Decision:
    """Apply the registered rule.

    The rule is applied to the first Flagsmith results computed after the planned sample is in:
    either Flagsmith itself counts the planned number of exposed visitors, or its results are
    newer than the moment the sample app exposed its last planned visitor (`sample_done_at`).
    `live_exposures` is the sample app's own count, shown while collection runs."""
    planned = rule.planned_exposures
    if experiment_status == "completed":
        if rolled_out:
            return Decision(
                "ended",
                f"Ended: {rolled_out} rolled out",
                f"The experiment is completed and the flag serves {rolled_out} to everyone.",
            )
        return Decision("ended", "Experiment ended", "The experiment is completed.")
    exposed = sum(results.exposures().values()) if results else 0
    as_of = parse_time(results.as_of) if results else None
    ready = results is not None and (
        exposed >= planned or (sample_done_at is not None and as_of is not None and as_of > sample_done_at)
    )
    if not ready:
        seen = max(exposed, live_exposures)
        if seen < planned:
            return Decision(
                "collecting",
                f"Collecting: {seen:,} of {planned:,} planned visitors",
                "No decision before the planned sample is in.",
            )
        return Decision(
            "waiting",
            "Planned sample reached; waiting for Flagsmith's results",
            f"The sample app has exposed {seen:,} visitors. The rule is applied to the first results "
            "Flagsmith computes after that.",
        )
    assert results is not None
    metric = results.metric(rule.primary_metric)
    inf = metric.inference.get(rule.variant) if metric else None
    ctw = inf.chance_to_win if inf else None
    if ctw is None:
        return Decision(
            "waiting",
            "Planned sample reached; no chance_to_win yet",
            f"Flagsmith has no inference for {rule.variant} on {rule.primary_metric} yet.",
        )
    if ctw >= rule.threshold:
        return Decision(
            "roll_out",
            f"Roll out {rule.variant}",
            f"chance_to_win for {rule.primary_metric} is {ctw:.3f}, at least {rule.threshold:g}.",
        )
    return Decision(
        "keep_control",
        "Keep control",
        f"chance_to_win for {rule.primary_metric} is {ctw:.3f}, below {rule.threshold:g}.",
    )


def summary_rows(results: Results | None, arms: list[str]) -> list[dict[str, Any]]:
    """One row per metric with every arm's n, total and mean, and each variant's inference."""
    if results is None:
        return []
    rows: list[dict[str, Any]] = []
    for m in results.metrics:
        rows.append(
            {
                "metric": m.name,
                "arms": {a: asdict(m.arms[a]) if a in m.arms else None for a in arms},
                "inference": {a: asdict(i) if i else None for a, i in m.inference.items()},
            }
        )
    return rows


def serving_split(weights: Sequence[Mapping[str, Any]] | None, option_keys: Mapping[int, str]) -> dict[str, float]:
    """Share of identities each arm gets from a feature state's multivariate weights.

    `weights` are `multivariate_feature_state_values` rows (option id and percentage); control
    gets what the variants leave. After an experiment ends with a variant rolled out, Flagsmith
    keeps the control value on the feature state and gives that variant 100%."""
    split: dict[str, float] = {}
    for row in weights or []:
        opt = row.get("multivariate_feature_option")
        oid = opt.get("id") if isinstance(opt, Mapping) else opt
        pct = _num(row.get("percentage_allocation")) or 0.0
        if isinstance(oid, int) and pct > 0:
            key = option_keys.get(oid, f"option {oid}")
            split[key] = split.get(key, 0.0) + pct
    rest = round(100.0 - sum(split.values()), 6)
    return ({"control": rest} if rest > 0 else {}) | split
