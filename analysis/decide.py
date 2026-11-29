"""Apply the registered decision rule to Flagsmith: the rule, not a person, ends the experiment.

    uv run python -m analysis.decide --exp exp2            # show what the rule decides (no change)
    uv run python -m analysis.decide --exp exp2 --apply    # end the experiment in Flagsmith with it

The decision is the one `analysis.analyse` wrote to numbers.json from Flagsmith's own verdict and
the registered thresholds (`<exp>.decision`). Before anything is sent, this checks that the
registration file still has the hash numbers.json was computed against and that the experiment is
still running in Flagsmith. `--apply` then calls Flagsmith's End Experiment endpoint with the
rollout decision the rule chose (`control`, or `variant` plus the winning option id), reads the
experiment back, and appends a `decision_applied` record to the run's hash-chained ledger.

A Flagsmith error stops the command with Flagsmith's own message; nothing is retried or
substituted.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any

import typer

from analysis.pull_results import FlagsmithCliError, _redact, build_api_command, call_api
from harness.schema import LedgerKind
from integrity.ledger import Ledger

CONTROL = "control"


class DecisionError(RuntimeError):
    pass


def experiment_path(environment: str, experiment_id: str | int, suffix: str = "") -> str:
    return f"api/v1/environments/{environment}/experiments/{experiment_id}/{suffix}"


def complete_fields(ship: str, variant_ids: dict[str, int]) -> list[str]:
    """`flagsmith api` field flags for End Experiment with the rule's rollout decision."""
    if ship == CONTROL:
        return ["-F", "rollout_decision=control"]
    if ship not in variant_ids:
        raise DecisionError(f"the rule shipped {ship!r}, which has no option id in flagsmith/ids.json")
    return ["-F", "rollout_decision=variant", "-F", f"rollout_variant={variant_ids[ship]}"]


def load_decision(numbers: dict[str, Any], exp: str, prereg_dir: Path) -> dict[str, Any]:
    if exp not in numbers:
        raise DecisionError(f"numbers.json has no `{exp}` block; run `make analyse` first")
    block = numbers[exp]
    decision = block.get("decision") or {}
    if "ship" not in decision:
        raise DecisionError(f"numbers.json has no decision for {exp}")
    prereg = block.get("prereg") or {}
    path = prereg_dir / f"experiment-{exp.removeprefix('exp')}.md"
    actual = hashlib.sha256(path.read_bytes()).hexdigest() if path.exists() else None
    if prereg.get("sha256") != actual:
        raise DecisionError(f"{path} hashes to {actual}, but numbers.json was computed against {prereg.get('sha256')}")
    return {
        "ship": decision["ship"],
        "rule_met": decision.get("rule_met", {}),
        "bars": decision.get("bars", {}),
        "prereg_sha256": actual,
        "prereg_tag": prereg.get("tag"),
        "flagsmith_chance": (block.get("flagsmith") or {}).get("chance_to_beat_control_cost"),
        "results_file": (block.get("flagsmith") or {}).get("source_file"),
    }


def _cli_api(path: str, method: str = "GET", fields: list[str] | None = None) -> Any:
    """`call_api` with optional `-F` fields, for the End Experiment POST."""
    if not fields:
        return call_api(path, method)
    proc = subprocess.run(
        [*build_api_command(path, method), *fields],
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
        env={**os.environ, "FLAGSMITH_NO_INPUT": "1"},
    )
    if proc.returncode != 0:
        raise FlagsmithCliError(
            f"flagsmith api {method} {path} exited {proc.returncode}: {_redact(proc.stderr)[:2000]}"
        )
    out = proc.stdout.strip()
    return json.loads(out) if out else None


def run(
    exp: str,
    environment: str,
    apply: bool,
    runs: Path = Path("runs"),
    numbers_path: Path = Path("analysis/out/numbers.json"),
    prereg_dir: Path = Path("prereg"),
    ids_path: Path = Path("flagsmith/ids.json"),
    flag: str | None = None,
    api: Any = _cli_api,
) -> dict[str, Any]:
    numbers = json.loads(numbers_path.read_text(encoding="utf-8"))
    decision = load_decision(numbers, exp, prereg_dir)
    meta = json.loads((runs / exp / "meta.json").read_text(encoding="utf-8"))
    experiment_id = meta.get("flagsmith_experiment_id")
    if not experiment_id:
        raise DecisionError(f"runs/{exp}/meta.json has no flagsmith_experiment_id")
    flag = flag or meta.get("routing_flag") or "agent_routing"
    variant_ids = json.loads(ids_path.read_text(encoding="utf-8")).get("variants", {}).get(flag, {})
    fields = complete_fields(decision["ship"], variant_ids)

    before = api(experiment_path(environment, experiment_id))
    status = (before or {}).get("status")
    report: dict[str, Any] = {
        "experiment": exp,
        "flagsmith_experiment_id": int(experiment_id),
        "status_before": status,
        **decision,
        "fields": fields,
        "applied": False,
    }
    if not apply:
        return report
    if status != "running":
        raise DecisionError(f"Flagsmith experiment {experiment_id} is {status!r}, not running; nothing sent")

    api(experiment_path(environment, experiment_id, "complete/"), "POST", fields)
    after = api(experiment_path(environment, experiment_id))
    report.update(
        applied=True,
        status_after=(after or {}).get("status"),
        rollout_decision=(after or {}).get("rollout_decision"),
        rollout_variant=(after or {}).get("rollout_variant"),
        ended_at=(after or {}).get("ended_at"),
        numbers_sha256=hashlib.sha256(numbers_path.read_bytes()).hexdigest(),
        applied_at=datetime.now(UTC).isoformat(timespec="seconds"),
    )
    Ledger(runs / exp / "ledger.jsonl").append(
        LedgerKind.config, {"event": "decision_applied", **{k: v for k, v in report.items() if k != "fields"}}
    )
    return report


app = typer.Typer(add_completion=False)


@app.command()
def main(
    exp: Annotated[str, typer.Option(help="experiment run name, e.g. exp2")],
    environment: Annotated[str, typer.Option(envvar="FLAGSMITH_ENVIRONMENT_API_KEY", help="environment key")],
    apply: Annotated[bool, typer.Option("--apply", help="end the experiment in Flagsmith")] = False,
    runs: Annotated[Path, typer.Option()] = Path("runs"),
) -> None:
    try:
        report = run(exp, environment, apply, runs=runs, api=_cli_api)
    except (DecisionError, FlagsmithCliError) as exc:
        typer.echo(str(exc), err=True)
        raise typer.Exit(2) from exc
    typer.echo(json.dumps({k: v for k, v in report.items() if k != "fields"}, indent=2))
    if not apply:
        typer.echo(f"dry run: --apply would send End Experiment with {' '.join(report['fields'])}")


if __name__ == "__main__":
    app()
