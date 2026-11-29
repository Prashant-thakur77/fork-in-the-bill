"""Measure how long Flagsmith takes to give a task its arm, from one client.

Three ways of reading `agent_routing` from the study's Flagsmith environment, timed one call at a
time with a wall clock:

* remote environment flags: `GET /api/v1/flags/` with the client-side key, as a browser would;
* remote identity evaluation: the runner's own call, the Python SDK's `get_identity_flags` with
  the server-side key and a task's traits (one HTTP request per call; the runner makes two per
  task, one for the kill switch and one inside `get_experiment_flag`);
* local evaluation: the environment document fetched once, then Flagsmith's flag-engine run in
  this process for each identity, as the SDK's local-evaluation mode does.

For the identities read remotely, the local engine's answer is compared with Flagsmith's. The
identities are named `latency-bench:<n>` and exist only for this measurement; they are not study
data and send no events. No key is printed or written.

Usage: uv run python -m analysis.flag_latency --n-remote 200 --n-identities 60 --n-local 20000 \\
           --out analysis/flagsmith/latency-<UTC stamp>.json
"""

from __future__ import annotations

import json
import math
import os
import statistics
import time
from collections.abc import Callable
from datetime import UTC, datetime
from importlib.metadata import version
from pathlib import Path
from typing import Annotated, Any, cast

import requests
import typer
from flag_engine import engine
from flagsmith.api.types import EnvironmentModel
from flagsmith.local_evaluation import LocalEvaluation

from harness.schema import FLAG_ROUTING

EDGE = "https://edge.api.flagsmith.com/api/v1/"
CLIENT_LABEL = "one laptop on a mobile network"
WARMUP = 5
# Shaped like the traits the runner sends for a task (harness/policy.py); the values are made up.
BENCH_TRAITS: dict[str, Any] = {
    "repo": "latency-bench/example",
    "language": "go",
    "created_month": "2026-11",
    "gold_files": 1,
    "gold_lines": 12,
}


def summarise(ms: list[float]) -> dict[str, Any]:
    """p50, p90, p99, mean and max of a list of durations in milliseconds."""
    if not ms:
        return {"n": 0, "p50": None, "p90": None, "p99": None, "mean": None, "max": None}
    s = sorted(ms)

    def pct(q: float) -> float:
        # nearest-rank percentile
        k = max(0, min(len(s) - 1, math.ceil(q / 100 * len(s)) - 1))
        return s[k]

    return {
        "n": len(s),
        "p50": pct(50),
        "p90": pct(90),
        "p99": pct(99),
        "mean": statistics.fmean(s),
        "max": s[-1],
    }


def timed(fn: Callable[[], Any]) -> tuple[float, Any]:
    t0 = time.perf_counter()
    out = fn()
    return (time.perf_counter() - t0) * 1000, out


def policy_of(value: Any) -> str | None:
    try:
        data = json.loads(value) if isinstance(value, str) else value
        return data.get("policy") if isinstance(data, dict) else None
    except (TypeError, ValueError):
        return None


def load_env(path: Path = Path(".env")) -> None:
    """Read KEY=VALUE lines into os.environ without overriding what is already set."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, _, v = line.partition("=")
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def measure_env_flags(session: requests.Session, client_key: str, n: int) -> list[float]:
    headers = {"X-Environment-Key": client_key}

    def call() -> None:
        r = session.get(EDGE + "flags/", headers=headers, timeout=30)
        r.raise_for_status()
        r.json()

    for _ in range(WARMUP):
        call()
    return [timed(call)[0] for _ in range(n)]


def measure_identities(server_key: str, n: int) -> tuple[list[float], dict[str, str | None]]:
    from flagsmith import Flagsmith

    client = Flagsmith(environment_key=server_key, enable_events=False)
    for i in range(WARMUP):
        client.get_identity_flags(f"latency-bench:warmup-{i}", BENCH_TRAITS)
    ms: list[float] = []
    answers: dict[str, str | None] = {}
    for i in range(n):
        ident = f"latency-bench:{i:04d}"
        took, flags = timed(lambda ident=ident: client.get_identity_flags(ident, BENCH_TRAITS))
        ms.append(took)
        answers[ident] = policy_of(flags.get_flag(FLAG_ROUTING).value)
    return ms, answers


def fetch_document(session: requests.Session, server_key: str, n: int = 3) -> tuple[list[float], dict[str, Any]]:
    headers = {"X-Environment-Key": server_key}
    doc: dict[str, Any] = {}
    ms: list[float] = []
    for _ in range(n):

        def call() -> dict[str, Any]:
            r = session.get(EDGE + "environment-document/", headers=headers, timeout=30)
            r.raise_for_status()
            return cast(dict[str, Any], r.json())

        took, doc = timed(call)
        ms.append(took)
    return ms, doc


def local_policy(local: LocalEvaluation, identifier: str) -> str | None:
    context, _ = local.get_identity_context(identifier=identifier, traits=BENCH_TRAITS)
    return policy_of(engine.get_evaluation_result(context=context)["flags"][FLAG_ROUTING]["value"])


def measure_local(local: LocalEvaluation, n: int) -> list[float]:
    for i in range(WARMUP):
        local_policy(local, f"latency-bench:local-warmup-{i}")
    out: list[float] = []
    for i in range(n):
        ident = f"latency-bench:local-{i:06d}"
        t0 = time.perf_counter_ns()
        local_policy(local, ident)
        out.append((time.perf_counter_ns() - t0) / 1e6)
    return out


app = typer.Typer(add_completion=False)


@app.command()
def main(
    n_remote: Annotated[int, typer.Option(help="timed GET /flags/ calls")] = 200,
    n_identities: Annotated[int, typer.Option(help="benchmark identities read remotely")] = 60,
    n_local: Annotated[int, typer.Option(help="local engine evaluations")] = 20000,
    out: Annotated[Path | None, typer.Option(help="JSON output path")] = None,
) -> None:
    load_env()
    client_key = os.environ.get("FLAGSMITH_ENVIRONMENT_API_KEY", "")
    server_key = os.environ.get("FLAGSMITH_ENVIRONMENT_KEY", "")
    if not client_key or not server_key.startswith("ser."):
        raise typer.BadParameter(
            "needs FLAGSMITH_ENVIRONMENT_API_KEY (client-side) and FLAGSMITH_ENVIRONMENT_KEY (ser.)"
        )
    started = datetime.now(UTC)
    session = requests.Session()

    env_ms = measure_env_flags(session, client_key, n_remote)
    id_ms, remote_answers = measure_identities(server_key, n_identities)
    doc_ms, doc = fetch_document(session, server_key)
    local = LocalEvaluation.from_environment_document(cast(EnvironmentModel, doc))
    local_ms = measure_local(local, n_local)
    local_answers = {ident: local_policy(local, ident) for ident in remote_answers}
    matched = sum(1 for k, v in remote_answers.items() if v is not None and local_answers[k] == v)
    policies = sorted({v for v in remote_answers.values() if v})

    report = {
        "what": "time for this client to get agent_routing for one identity from Flagsmith, three ways",
        "measured_at": started.isoformat(timespec="seconds"),
        "finished_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "client": CLIENT_LABEL,
        "edge_api_host": "edge.api.flagsmith.com",
        "versions": {"flagsmith": version("flagsmith"), "flagsmith-flag-engine": version("flagsmith-flag-engine")},
        "warmup_calls": WARMUP,
        "remote_environment_flags_ms": summarise(env_ms),
        "remote_identity_ms": summarise(id_ms),
        "remote_calls_per_task": 2,
        "document_fetch_ms": summarise(doc_ms),
        "local_evaluation_ms": summarise(local_ms),
        "agreement": {
            "checked": len(remote_answers),
            "matched": matched,
            "policies_served": policies,
            "note": "the flag serves one policy to every identity since experiment 3 ended, so this checks that "
            "local and remote evaluation agree, not the split",
        },
        "benchmark_identities": {
            "prefix": "latency-bench:",
            "read": n_identities + WARMUP,
            "note": "Flagsmith creates an identity the first time it is read, so these exist in the study's "
            "environment; "
            "they are not study data and no events were sent for them",
        },
    }
    text = json.dumps(report, indent=2) + "\n"
    if out is None:
        out = Path("analysis/flagsmith") / f"latency-{started.strftime('%Y%m%dT%H%M%SZ')}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(text, encoding="utf-8")
    typer.echo(text)
    typer.echo(f"wrote {out}")


if __name__ == "__main__":
    app()
