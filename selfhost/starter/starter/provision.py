"""Create the starter's flag, variants, metrics, experiment and webhook in Flagsmith, once.

    python -m starter.provision        (run by selfhost/quickstart.sh inside the app image)

Safe to run again: whatever exists with the same definition is reused, and an existing object
that differs stops the run with a message rather than being changed. The registration file's
hash must match the one quickstart.sh computed before calling this, and an experiment that
already exists must carry the same hash in its hypothesis.

Progress goes to stderr; a JSON summary of the ids goes to stdout.
"""

from __future__ import annotations

import json
import os
import sys
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from typing import Any

from starter.admin import Admin
from starter.registration import Registration, load, recorded_hash

HERE = Path(__file__).resolve().parent
TEMPLATE = Path(os.environ.get("STARTER_TEMPLATE", HERE.parent / "experiment.json"))
REGISTRATION = Path(os.environ.get("STARTER_REGISTRATION", HERE.parent / "registration.md"))

Log = Callable[[str], None]


class ProvisionError(RuntimeError):
    pass


def _stderr(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def load_template(path: Path = TEMPLATE) -> dict[str, Any]:
    data = json.loads(path.read_text())
    flag = data["flag"]
    keys = [v["key"] for v in flag["variants"]]
    if not keys or len(set(keys)) != len(keys):
        raise ProvisionError("experiment.json needs at least one variant, with distinct keys")
    split = data["experiment"]["split"]
    if set(split) - set(keys):
        raise ProvisionError(f"experiment.split names unknown variants: {sorted(set(split) - set(keys))}")
    if sum(split.values()) >= 100:
        raise ProvisionError("experiment.split must leave a share for control (variants add up to less than 100)")
    return data


def _choices(field: Mapping[str, Any] | None) -> set[str]:
    return {str(c["value"]) for c in (field or {}).get("choices", [])}


def check_literals(admin: Admin, env: str, metrics: Sequence[Mapping[str, Any]]) -> None:
    """Stop unless the instance offers every enum literal the template uses."""
    m_post = (admin.options(f"api/v1/environments/{env}/experiment-metrics/") or {}).get("actions", {}).get("POST", {})
    e_post = (admin.options(f"api/v1/environments/{env}/experiments/") or {}).get("actions", {}).get("POST", {})
    offered = {
        "aggregation": _choices(m_post.get("aggregation")),
        "direction": _choices(m_post.get("direction")),
        "expected_direction": _choices(
            e_post.get("metrics", {}).get("child", {}).get("children", {}).get("expected_direction")
        ),
    }
    bad = [
        f"{m['name']}: {field}={m[field]!r} (offered: {', '.join(sorted(values)) or 'none listed'})"
        for m in metrics
        for field, values in offered.items()
        if str(m[field]) not in values
    ]
    if bad:
        raise ProvisionError("this Flagsmith does not accept these metric literals:\n  " + "\n  ".join(bad))


def find_feature(admin: Admin, project: int, name: str) -> dict[str, Any] | None:
    rows = admin.list(f"api/v1/projects/{project}/features/?search={name}&page_size=100")
    return next((f for f in rows if f.get("name") == name), None)


def ensure_flag(admin: Admin, project: int, flag: Mapping[str, Any], log: Log) -> tuple[int, dict[str, int]]:
    """The multivariate flag with its control value and keyed variants. Returns (id, variant ids)."""
    name, control = str(flag["name"]), str(flag["control"])
    feature = find_feature(admin, project, name)
    if feature is None:
        feature = admin.post(
            f"api/v1/projects/{project}/features/",
            {
                "name": name,
                "initial_value": control,
                "default_enabled": True,
                "description": flag.get("description", ""),
            },
        )
        log(f"flag {name}: created ({feature['id']}), value {control!r}")
    else:
        if str(feature.get("initial_value")) != control:
            raise ProvisionError(
                f"flag {name} exists with value {feature.get('initial_value')!r}, not {control!r}; "
                "refusing to change it"
            )
        log(f"flag {name}: exists ({feature['id']})")
    fid = int(feature["id"])
    options = admin.list(f"api/v1/projects/{project}/features/{fid}/mv-options/")
    have = {str(o.get("key")): o for o in options if o.get("key")}
    ids: dict[str, int] = {}
    for v in flag["variants"]:
        key, value = str(v["key"]), str(v["value"])
        if key in have:
            if str(have[key].get("string_value")) != value:
                raise ProvisionError(f"variant {key} of {name} exists with a different value; refusing to change it")
            ids[key] = int(have[key]["id"])
            log(f"variant {key}: exists ({ids[key]})")
            continue
        created = admin.post(
            f"api/v1/projects/{project}/features/{fid}/mv-options/",
            {"feature": fid, "type": "unicode", "string_value": value, "default_percentage_allocation": 0, "key": key},
        )
        ids[key] = int(created["id"])
        log(f"variant {key}: created ({ids[key]}), value {value!r}")
    return fid, ids


def ensure_switches(admin: Admin, project: int, switches: Sequence[Mapping[str, Any]], log: Log) -> dict[str, int]:
    ids: dict[str, int] = {}
    for s in switches:
        name = str(s["name"])
        feature = find_feature(admin, project, name)
        if feature is None:
            feature = admin.post(
                f"api/v1/projects/{project}/features/",
                {
                    "name": name,
                    "default_enabled": bool(s.get("enabled", False)),
                    "description": s.get("description", ""),
                },
            )
            log(f"switch {name}: created ({feature['id']}), {'on' if s.get('enabled') else 'off'}")
        else:
            log(f"switch {name}: exists ({feature['id']}), state left as it is")
        ids[name] = int(feature["id"])
    return ids


def ensure_metrics(admin: Admin, env: str, metrics: Sequence[Mapping[str, Any]], log: Log) -> dict[str, int]:
    existing = {m["name"]: m for m in admin.list(f"api/v1/environments/{env}/experiment-metrics/?page_size=100")}
    ids: dict[str, int] = {}
    for spec in metrics:
        name = str(spec["name"])
        body = {
            "name": name,
            "description": str(spec.get("description", "")),
            "aggregation": spec["aggregation"],
            "direction": spec["direction"],
            "definition": {"version": 1, "event": spec["event"]},
        }
        have = existing.get(name)
        if have is None:
            ids[name] = int(admin.post(f"api/v1/environments/{env}/experiment-metrics/", body)["id"])
            log(f"metric {name}: created ({ids[name]}), {spec['aggregation']}, {spec['direction']}")
            continue
        same = (
            have.get("aggregation") == body["aggregation"]
            and have.get("direction") == body["direction"]
            and (have.get("definition") or {}).get("event") == spec["event"]
        )
        if not same:
            raise ProvisionError(f"metric {name} exists with a different definition; refusing to change it")
        ids[name] = int(have["id"])
        log(f"metric {name}: exists ({ids[name]})")
    return ids


def experiment_body(
    template: Mapping[str, Any],
    registration: Registration,
    feature_id: int,
    variant_ids: Mapping[str, int],
    metric_ids: Mapping[str, int],
) -> dict[str, Any]:
    exp = template["experiment"]
    split: Mapping[str, float] = exp["split"]
    return {
        "feature": feature_id,
        "name": exp["name"],
        "hypothesis": registration.hypothesis_field(),
        "metrics": [
            {"metric": metric_ids[m["name"]], "expected_direction": m["expected_direction"]}
            for m in template["metrics"]
        ],
        "experiment_rollout": {
            "enabled": True,
            "rollout_percentage": exp.get("rollout_percentage", 100),
            "feature_state_value": {"type": "string", "value": template["flag"]["control"]},
            # Flagsmith requires every variant of the flag here; unnamed ones get 0%.
            "multivariate_feature_state_values": [
                {"multivariate_feature_option": vid, "percentage_allocation": split.get(key, 0)}
                for key, vid in variant_ids.items()
            ],
        },
    }


def _feature_id(exp: Mapping[str, Any]) -> int | None:
    f = exp.get("feature")
    if isinstance(f, Mapping):
        f = f.get("id")
    return int(f) if isinstance(f, int | str) and str(f).isdigit() else None


def ensure_experiment(
    admin: Admin,
    env: str,
    template: Mapping[str, Any],
    registration: Registration,
    feature_id: int,
    variant_ids: Mapping[str, int],
    metric_ids: Mapping[str, int],
    log: Log,
) -> dict[str, Any]:
    mine = [e for e in admin.list(f"api/v1/environments/{env}/experiments/") if _feature_id(e) == feature_id]
    if mine:
        exp = max(mine, key=lambda e: int(e["id"]))
        held = recorded_hash(exp.get("hypothesis"))
        if held != registration.sha256:
            raise ProvisionError(
                f"experiment {exp['id']} was created from a registration with sha256 {held}, but registration.md "
                f"now hashes to {registration.sha256}. Put the file back, or start over with quickstart.sh --down."
            )
        log(f"experiment {exp['id']}: exists, {exp.get('status')}, registration hash matches")
    else:
        body = experiment_body(template, registration, feature_id, variant_ids, metric_ids)
        exp = admin.post(f"api/v1/environments/{env}/experiments/", body)
        log(f"experiment {exp['id']}: created with registration sha256 {registration.sha256[:12]}...")
    if exp.get("status") == "created":
        exp = admin.post(f"api/v1/environments/{env}/experiments/{exp['id']}/start/")
        log(f"experiment {exp['id']}: started")
    return {"id": int(exp["id"]), "name": exp.get("name"), "status": exp.get("status")}


def ensure_webhook(admin: Admin, env: str, url: str, secret: str, log: Log) -> int:
    hooks = admin.list(f"api/v1/environments/{env}/webhooks/")
    hook = next((h for h in hooks if h.get("url") == url), None)
    if hook is None:
        hook = admin.post(f"api/v1/environments/{env}/webhooks/", {"url": url, "enabled": True, "secret": secret})
        log(f"webhook: created, Flagsmith posts flag changes to {url}")
    else:
        hook = admin.patch(f"api/v1/environments/{env}/webhooks/{hook['id']}/", {"enabled": True, "secret": secret})
        log(f"webhook: exists, posts to {url}")
    return int(hook["id"])


def provision(
    admin: Admin,
    *,
    project: int,
    env: str,
    template: Mapping[str, Any],
    registration: Registration,
    webhook_url: str,
    webhook_secret: str,
    log: Log = _stderr,
) -> dict[str, Any]:
    check_literals(admin, env, template["metrics"])
    log("metric literals: offered by this instance")
    feature_id, variant_ids = ensure_flag(admin, project, template["flag"], log)
    switch_ids = ensure_switches(admin, project, template.get("switches", []), log)
    metric_ids = ensure_metrics(admin, env, template["metrics"], log)
    experiment = ensure_experiment(admin, env, template, registration, feature_id, variant_ids, metric_ids, log)
    webhook_id = ensure_webhook(admin, env, webhook_url, webhook_secret, log)
    return {
        "project": project,
        "flag": {"name": template["flag"]["name"], "id": feature_id, "variants": variant_ids},
        "switches": switch_ids,
        "metrics": metric_ids,
        "experiment": experiment,
        "webhook": webhook_id,
        "registration_sha256": registration.sha256,
    }


def main() -> int:
    env = os.environ
    registration = load(REGISTRATION)
    expected = env.get("STARTER_REGISTRATION_SHA256", "")
    if expected and expected != registration.sha256:
        _stderr(f"registration.md in the image hashes to {registration.sha256}, not {expected}: rebuild the image")
        return 1
    try:
        summary = provision(
            Admin(
                env.get("FLAGSMITH_URL", "http://flagsmith:8000"),
                env["FLAGSMITH_ADMIN_KEY"],
                redact=[env["FLAGSMITH_ENVIRONMENT_KEY"]],
            ),
            project=int(env["FLAGSMITH_PROJECT_ID"]),
            env=env["FLAGSMITH_ENVIRONMENT_KEY"],
            template=load_template(TEMPLATE),
            registration=registration,
            webhook_url=env.get("STARTER_WEBHOOK_URL", "http://starter-app.internal:8080/webhooks/flagsmith"),
            webhook_secret=env["STARTER_WEBHOOK_SECRET"],
        )
    except (ProvisionError, RuntimeError) as exc:
        _stderr(f"provision failed: {exc}")
        return 1
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    sys.exit(main())
