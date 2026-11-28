"""A fake `flagsmith` CLI for testing skills/flagsmith-preregistered-rollout without a Flagsmith instance.

State lives in the JSON file named by FAKE_FS_STATE and is updated by mutating calls, so a test
can run the scripts in order. `--jq` is applied with the real `jq` (strings print raw, like the
CLI). Every call is appended to state["calls"]. A failure is injected with state["fail"]: a list
of {"match": substring of the joined argv, "stderr": text, "exit": code}, used once each.
Errors are printed the way CLI v2 prints them: the response body and an `Error: ...` line on stderr.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

STATE_PATH = Path(os.environ["FAKE_FS_STATE"])
API = "http://fake.flagsmith.test"


class CliError(Exception):
    def __init__(self, stderr: str, code: int = 1) -> None:
        super().__init__(stderr)
        self.stderr = stderr
        self.code = code


def http_error(state: dict[str, Any], method: str, path: str, status: str, body: dict[str, Any]) -> CliError:
    url = f"{API}/{path}"
    return CliError(f"{json.dumps(body)}\nError: {method} {url} returned {status}\n")


def opt(args: list[str], name: str) -> str | None:
    return args[args.index(name) + 1] if name in args else None


def opts(args: list[str], name: str) -> list[str]:
    return [args[i + 1] for i, a in enumerate(args) if a == name]


def feature(state: dict[str, Any], name: str) -> dict[str, Any]:
    f = state["features"].get(name)
    if f is None:
        raise CliError(f'Error: feature "{name}" not found in project 1\nRun `flagsmith feature list` to see them.\n')
    return f


def running_on(state: dict[str, Any], fid: int) -> bool:
    return any(e["feature"] == fid and e["status"] == "running" for e in state["experiments"])


def experiment_view(state: dict[str, Any], e: dict[str, Any]) -> dict[str, Any]:
    f = next(f for f in state["features"].values() if f["id"] == e["feature"])
    return {**e, "feature": {"id": f["id"], "name": f["name"], "type": "MULTIVARIATE"}}


def flag_view(state: dict[str, Any], f: dict[str, Any]) -> dict[str, Any]:
    return {
        "feature": f["name"],
        "type": "multivariate" if f["variants"] else "standard",
        "enabled": f["enabled"],
        "value": f["value"],
        "segment_overrides": 1 if running_on(state, f["id"]) else 0,
        "variants": f["variants"],
    }


def api(state: dict[str, Any], args: list[str]) -> Any:
    path = args[0]
    method = opt(args, "-X") or ("POST" if "-F" in args else "GET")
    fields = dict(f.split("=", 1) for f in opts(args, "-F"))
    body = json.loads(sys.stdin.read()) if opt(args, "--input") == "-" else {}
    env = state["env_key"]
    m = re.match(rf"api/v1/environments/{env}/(.*)$", path)
    if not m:
        raise http_error(state, method, path, "404 Not Found", {"detail": "Not found."})
    rest = m.group(1)
    if rest.startswith("warehouse-connections/"):
        return [{"name": "fake", "warehouse_type": "postgres", "status": "connected"}]
    if rest.startswith("experiment-metrics/"):
        if method == "GET":
            return {"count": len(state["metrics"]), "results": state["metrics"]}
        metric = {"id": state["next_id"], **body}
        state["next_id"] += 1
        state["metrics"].append(metric)
        return metric
    if re.match(r"experiments/(\?.*)?$", rest):
        if method == "GET":
            return {
                "count": len(state["experiments"]),
                "results": [experiment_view(state, e) for e in state["experiments"]],
            }
        exp = {
            "id": state["next_id"],
            "feature": body["feature"],
            "name": body["name"],
            "hypothesis": body["hypothesis"],
            "status": "created",
            "started_at": None,
            "ended_at": None,
            "rollout_decision": None,
            "rollout_variant": None,
            "body": body,
        }
        state["next_id"] += 1
        state["experiments"].append(exp)
        return {k: v for k, v in exp.items() if k != "body"}
    em = re.match(r"experiments/(\d+)/(.*)$", rest)
    if not em:
        raise http_error(state, method, path, "404 Not Found", {"detail": "Not found."})
    exp = next((e for e in state["experiments"] if e["id"] == int(em.group(1))), None)
    if exp is None:
        raise http_error(state, method, path, "404 Not Found", {"detail": "Not found."})
    action = em.group(2)
    if action == "":
        return experiment_view(state, exp)
    if action == "start/":
        if exp["status"] != "created":
            raise http_error(
                state, method, path, "400 Bad Request", {"detail": "Unable to transition experiment status."}
            )
        exp.update(status="running", started_at=datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%fZ"))
        return experiment_view(state, exp)
    if action in ("exposures/refresh/", "results/refresh/"):
        if state.get("rate_limited"):
            raise http_error(
                state,
                method,
                path,
                "429 Too Many Requests",
                {"detail": "A refresh was requested recently. Try again later. Expected available in 300 seconds."},
            )
        if action == "results/refresh/" and state["results"].get(str(exp["id"])):
            state["results"][str(exp["id"])]["as_of"] = "2026-11-29T01:00:00Z"
        return None
    if action == "results/":
        return {"results": state["results"].get(str(exp["id"]))}
    if action == "complete/":
        decision = fields.get("rollout_decision")
        if decision not in ("control", "variant", "disable"):
            raise http_error(
                state, method, path, "400 Bad Request", {"rollout_decision": [f'"{decision}" is not a valid choice.']}
            )
        f = next(f for f in state["features"].values() if f["id"] == exp["feature"])
        if decision == "variant":
            vid = int(fields.get("rollout_variant", "0"))
            variant = next((v for v in f["variants"] if v["id"] == vid), None)
            if variant is None:
                raise http_error(
                    state,
                    method,
                    path,
                    "400 Bad Request",
                    {"rollout_variant": ["Variant not found for the experiment's feature."]},
                )
            for v in f["variants"]:
                v["weight"] = 100 if v["id"] == vid else 0
        exp.update(
            status="completed",
            ended_at="2026-11-29T02:00:00Z",
            rollout_decision=decision,
            rollout_variant=int(fields["rollout_variant"]) if decision == "variant" else None,
        )
        return experiment_view(state, exp)
    raise http_error(state, method, path, "404 Not Found", {"detail": "Not found."})


def run(state: dict[str, Any], args: list[str]) -> Any:
    head = args[:3]
    if head[:1] == ["config"]:
        return {
            "apiUrl": {"value": API, "source": "env"},
            "project": {"value": 1, "source": "config"},
            "environment": {"value": state["env_key"], "name": state.get("env_name", "Test"), "source": "config"},
        }
    if head[:2] == ["auth", "status"]:
        return {"apiUrl": API, "kind": "master", "credentialSource": "$FLAGSMITH_API_KEY"}
    if head[:2] == ["environment", "get"]:
        if args[2] != state["env_key"]:
            raise CliError(f'Error: environment "{args[2]}" not found\n')
        return {
            "name": state.get("env_name", "Test"),
            "banner_text": state.get("banner"),
            "minimum_change_request_approvals": state.get("cr"),
            "api_key": state["env_key"],
        }
    if head[:2] == ["flag", "get"]:
        return flag_view(state, feature(state, args[2]))
    if head[:2] == ["flag", "update"]:
        f = feature(state, args[2])
        if "--yes" not in args:
            raise CliError(f'Error: pass --yes to confirm "Update {f["name"]}?" without an interactive terminal\n')
        for spec in opts(args, "--weight"):
            for pair in spec.split(","):
                key, weight = pair.split("=")
                for v in f["variants"]:
                    if v["key"] == key:
                        v["weight"] = float(weight)
        if "--enable" in args or "--disable" in args:
            f["enabled"] = "--enable" in args
        return flag_view(state, f)
    if head[:2] == ["feature", "get"]:
        f = feature(state, args[2])
        return {
            "id": f["id"],
            "name": f["name"],
            "default_value": f["value"],
            "enabled": f["enabled"],
            "variants": f["variants"],
        }
    if head[:2] == ["feature", "update"]:
        f = feature(state, args[2])
        if "--archive" in args or "--unarchive" in args:
            f["archived"] = "--archive" in args
        return {"id": f["id"], "name": f["name"]}
    if head[:2] == ["feature", "list"]:
        keep = "--include-archived" in args
        return [{"id": f["id"], "name": f["name"]} for f in state["features"].values() if keep or not f.get("archived")]
    if head[:2] == ["feature", "create"]:
        name = args[2]
        f = {
            "id": state["next_id"],
            "name": name,
            "value": opt(args, "--value"),
            "enabled": "--enabled" in args,
            "variants": [],
        }
        state["next_id"] += 1
        state["features"][name] = f
        return {"id": f["id"], "name": name, "default_value": f["value"], "enabled": f["enabled"]}
    if head == ["feature", "variant", "list"]:
        return feature(state, args[3])["variants"]
    if head == ["feature", "variant", "add"]:
        f = feature(state, args[3])
        v = {
            "id": state["next_id"],
            "value": opt(args, "--value"),
            "weight": float(opt(args, "--weight") or 0),
            "key": opt(args, "--key"),
        }
        state["next_id"] += 1
        f["variants"].append(v)
        return None
    if head[:1] == ["evaluate"]:
        f = feature(state, args[1])
        winner = next((v for v in f["variants"] if v["weight"] == 100), None)
        if winner:
            return {
                "name": f["name"],
                "enabled": f["enabled"],
                "value": winner["value"],
                "reason": "SPLIT; weight=100.0",
                "variant": winner["key"],
            }
        reason = "TARGETING_MATCH; segment=experiment-rollout" if running_on(state, f["id"]) else "STATIC"
        return {"name": f["name"], "enabled": f["enabled"], "value": f["value"], "reason": reason, "variant": "control"}
    if head[:1] == ["api"]:
        return api(state, args[1:])
    raise CliError(f"Error: unknown command {' '.join(args)}\n")


def emit(result: Any, jq: str | None) -> None:
    if result is None:
        return
    if jq is None:
        print(json.dumps(result))
        return
    proc = subprocess.run(["jq", "-c", jq], input=json.dumps(result), capture_output=True, text=True, check=False)
    if proc.returncode != 0:
        raise CliError(f"Error: invalid --jq expression: {proc.stderr}")
    for line in proc.stdout.splitlines():
        value = json.loads(line)
        print(value if isinstance(value, str) else line)


def main() -> int:
    args = sys.argv[1:]
    state = json.loads(STATE_PATH.read_text())
    state["calls"].append(args)
    joined = " ".join(args)
    code = 0
    try:
        for i, fail in enumerate(state.get("fail", [])):
            if fail["match"] in joined:
                state["fail"].pop(i)
                raise CliError(fail["stderr"], fail.get("exit", 1))
        emit(run(state, args), opt(args, "--jq"))
    except CliError as exc:
        sys.stderr.write(exc.stderr)
        code = exc.code
    STATE_PATH.write_text(json.dumps(state))
    return code


if __name__ == "__main__":
    sys.exit(main())
