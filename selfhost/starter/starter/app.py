"""The starter's sample app and local results dashboard, in one small server.

    python -m starter.app          (the `starter-app` compose service)

Routes:
    GET  /                    sample page: the sign-up button's text comes from the flag
    POST /signup              the conversion: sends the `signup` event for this visitor
    POST /leave               sends `seconds_on_page` (the page's script calls it on leave)
    GET  /results             results dashboard (static page that polls /api/state)
    GET  /api/state           everything the dashboard shows, as JSON
    POST /api/refresh         ask Flagsmith to recompute exposures and results now
    POST /webhooks/flagsmith  Flagsmith's environment webhook (signature checked)
    GET  /healthz

The page reads the flag with the Flagsmith Python SDK (`get_experiment_flag`, which records the
exposure) and sends events with `track_event`. The dashboard's numbers come from the Admin API:
the experiment, its results and exposures, and the flag's current value. The app holds a Master
API key for that, so it listens on 127.0.0.1 only.
"""

from __future__ import annotations

import html
import json
import logging
import os
import signal
import sys
import threading
import time
import urllib.parse
import uuid
from datetime import UTC, datetime
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from starter import results as res
from starter import webhooks
from starter.admin import Admin, AdminError
from starter.provision import load_template
from starter.registration import Registration, load, recorded_hash

log = logging.getLogger("starter")
HERE = Path(__file__).resolve().parent
STATIC = HERE / "static"
DATA_DIR = Path(os.environ.get("STARTER_DATA_DIR", "/var/lib/starter"))
REGISTRATION_PATH = Path(os.environ.get("STARTER_REGISTRATION", HERE.parent / "registration.md"))
TEMPLATE_PATH = Path(os.environ.get("STARTER_TEMPLATE", HERE.parent / "experiment.json"))
COOKIE = "starter_visitor"
SIM_PREFIX = "sim-"
REFRESH_GAP_SECONDS = 300  # Flagsmith accepts one refresh per experiment every 5 minutes
FLUSH_GRACE_SECONDS = 15  # events still in the SDK's buffer when the last planned visitor leaves


def now() -> datetime:
    return datetime.now(UTC)


def iso(t: datetime | None) -> str | None:
    return t.isoformat().replace("+00:00", "Z") if t else None


class Tallies:
    """The sample app's own count of what it served, per arm. Persisted across restarts."""

    def __init__(self, path: Path, planned: int) -> None:
        self.path = path
        self.planned = planned
        self.lock = threading.Lock()
        self.arm_of: dict[str, str] = {}
        self.signed_up: set[str] = set()
        self.seconds: dict[str, list[float]] = {}
        self.sample_done_at: datetime | None = None
        self.webhook_log: list[dict[str, Any]] = []
        self.dirty = False
        self._load()

    def _load(self) -> None:
        try:
            data = json.loads(self.path.read_text())
        except (OSError, ValueError):
            return
        self.arm_of = dict(data.get("arm_of", {}))
        self.signed_up = set(data.get("signed_up", []))
        self.seconds = {k: [float(x) for x in v] for k, v in data.get("seconds", {}).items()}
        self.sample_done_at = res.parse_time(data.get("sample_done_at"))
        self.webhook_log = list(data.get("webhook_log", []))[-50:]

    def save(self) -> None:
        with self.lock:
            if not self.dirty:
                return
            data = {
                "arm_of": self.arm_of,
                "signed_up": sorted(self.signed_up),
                "seconds": self.seconds,
                "sample_done_at": iso(self.sample_done_at),
                "webhook_log": self.webhook_log,
            }
            self.dirty = False
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(data))
        tmp.replace(self.path)

    def expose(self, visitor: str, arm: str) -> None:
        with self.lock:
            if visitor in self.arm_of:
                return
            self.arm_of[visitor] = arm
            self.dirty = True
            if self.sample_done_at is None and len(self.arm_of) >= self.planned:
                self.sample_done_at = now()

    def signup(self, visitor: str) -> None:
        with self.lock:
            if visitor in self.arm_of and visitor not in self.signed_up:
                self.signed_up.add(visitor)
                self.dirty = True

    def leave(self, visitor: str, seconds: float) -> None:
        with self.lock:
            if visitor in self.arm_of:
                self.seconds.setdefault(visitor, []).append(seconds)
                self.dirty = True

    def add_webhook(self, record: dict[str, Any]) -> None:
        with self.lock:
            self.webhook_log = [*self.webhook_log, record][-50:]
            self.dirty = True

    def snapshot(self) -> dict[str, Any]:
        with self.lock:
            arms: dict[str, dict[str, Any]] = {}
            simulated = 0
            for visitor, arm in self.arm_of.items():
                a = arms.setdefault(arm, {"exposed": 0, "signups": 0, "seconds_sum": 0.0, "seconds_n": 0})
                a["exposed"] += 1
                simulated += visitor.startswith(SIM_PREFIX)
                if visitor in self.signed_up:
                    a["signups"] += 1
                secs = self.seconds.get(visitor)
                if secs:
                    a["seconds_sum"] += sum(secs) / len(secs)
                    a["seconds_n"] += 1
            for a in arms.values():
                a["signup_rate"] = a["signups"] / a["exposed"] if a["exposed"] else None
                a["seconds_mean"] = a["seconds_sum"] / a["seconds_n"] if a["seconds_n"] else None
            total = len(self.arm_of)
            return {
                "arms": arms,
                "total_exposed": total,
                "simulated": simulated,
                "browser": total - simulated,
                "planned": self.planned,
                "sample_done_at": iso(self.sample_done_at),
                "webhooks": list(reversed(self.webhook_log)),
            }


class Starter:
    """Holds the SDK client, the Admin API view of the experiment and the tallies."""

    def __init__(self, env: dict[str, str]) -> None:
        self.env = env
        self.template = load_template(TEMPLATE_PATH)
        self.registration: Registration = load(REGISTRATION_PATH)
        self.flag_name: str = self.template["flag"]["name"]
        self.control_value: str = self.template["flag"]["control"]
        self.variant_values = {v["key"]: v["value"] for v in self.template["flag"]["variants"]}
        self.banner_name = next((s["name"] for s in self.template.get("switches", [])), None)
        self.env_key = env["FLAGSMITH_ENVIRONMENT_KEY"]
        self.project = int(env["FLAGSMITH_PROJECT_ID"])
        base = env.get("FLAGSMITH_URL", "http://flagsmith:8000").rstrip("/")
        self.admin = Admin(base, env["FLAGSMITH_ADMIN_KEY"], redact=[self.env_key])
        self.public_flagsmith = env.get("FLAGSMITH_PUBLIC_URL", "http://localhost:8000").rstrip("/")
        self.secret = env.get("STARTER_WEBHOOK_SECRET", "")
        self.evaluation = env.get("STARTER_EVALUATION", "local")
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        self.tallies = Tallies(DATA_DIR / "app-state.json", self.registration.rule.planned_exposures)
        self.lock = threading.Lock()
        self.wake = threading.Event()
        self.experiment: dict[str, Any] | None = None
        self.metric_names: dict[int, str] = {}
        self.feature_id: int | None = None
        self.flag_state: dict[str, Any] = {}
        self.option_keys: dict[int, str] = {}
        self.switch_state: dict[str, bool | None] = {}
        self.results_raw: dict[str, Any] | None = None
        self.exposures_raw: dict[str, Any] | None = None
        self.last_refresh: dict[str, Any] | None = None
        self.last_try: datetime | None = None
        self.last_ok: datetime | None = None
        self.switch_ids: dict[str, int] = {}
        self.errors: list[str] = []
        self.flagsmith = self._sdk(base)

    # ------------------------------------------------------------------ the 10 lines that matter

    def _sdk(self, base: str) -> Any:
        from flagsmith.analytics import EventProcessorConfig

        from flagsmith import Flagsmith

        return Flagsmith(
            environment_key=self.env["FLAGSMITH_SERVER_KEY"],  # server-side key (ser.*)
            api_url=f"{base}/api/v1/",
            enable_local_evaluation=self.evaluation == "local",  # evaluate from the environment document
            environment_refresh_interval_seconds=10,
            enable_events=True,  # exposures and custom events go to Flagsmith's events endpoint
            event_processor_config=EventProcessorConfig(events_api_url=f"{base}/api/", flush_interval_seconds=2),
        )

    def serve_page(self, visitor: str) -> tuple[str, str | None, bool]:
        """(button text, arm, exposed) for this visitor. Records the exposure when enrolled."""
        try:
            flag = self.flagsmith.get_experiment_flag(self.flag_name, visitor)
        except Exception as exc:  # the SDK raises its own error types when Flagsmith is unreachable
            self._error(f"flag read failed: {exc}")
            return self.control_value, None, False
        exposed = bool(flag.enabled and getattr(flag, "experiment", None) and flag.experiment.in_experiment)
        arm = getattr(flag, "variant", None)
        if exposed and arm:
            self.tallies.expose(visitor, str(arm))
        text = str(flag.value) if flag.enabled and flag.value is not None else self.control_value
        return text, (str(arm) if arm else None), exposed

    def track(self, event: str, visitor: str, value: float | None = None) -> None:
        self.flagsmith.track_event(event, identifier=visitor, value=value)

    def banner_on(self) -> bool:
        if not self.banner_name:
            return False
        try:
            return bool(self.flagsmith.get_environment_flags().is_feature_enabled(self.banner_name))
        except Exception:
            return False

    # ------------------------------------------------------------------ Admin API view

    def _error(self, msg: str) -> None:
        log.warning(msg)
        with self.lock:
            self.errors = [*self.errors, f"{iso(now())} {msg}"][-5:]

    def poll_once(self) -> None:
        env = self.env_key
        if self.feature_id is None:
            rows = self.admin.list(f"api/v1/projects/{self.project}/features/?search={self.flag_name}")
            match = next((f for f in rows if f.get("name") == self.flag_name), None)
            self.feature_id = int(match["id"]) if match else None
        if self.feature_id is None:
            return
        exps = [
            e
            for e in self.admin.list(f"api/v1/environments/{env}/experiments/")
            if (e.get("feature") if not isinstance(e.get("feature"), dict) else e["feature"].get("id"))
            == self.feature_id
        ]
        exp = max(exps, key=lambda e: int(e["id"])) if exps else None
        if exp:
            # The list leaves out the rollout (the split); the detail has it.
            exp = self.admin.get(f"api/v1/environments/{env}/experiments/{exp['id']}/")
        if not self.metric_names:
            metrics = self.admin.list(f"api/v1/environments/{env}/experiment-metrics/?page_size=100")
            self.metric_names = {int(m["id"]): str(m["name"]) for m in metrics}
        if not self.option_keys:
            options = self.admin.list(f"api/v1/projects/{self.project}/features/{self.feature_id}/mv-options/")
            self.option_keys = {int(o["id"]): str(o.get("key") or o["id"]) for o in options}
        flag_state = self._env_feature_state(self.feature_id)
        switches: dict[str, bool | None] = {}
        for s in self.template.get("switches", []):
            name = str(s["name"])
            if name not in self.switch_ids:
                rows = self.admin.list(f"api/v1/projects/{self.project}/features/?search={name}")
                match = next((f for f in rows if f.get("name") == name), None)
                if match is None:
                    continue
                self.switch_ids[name] = int(match["id"])
            switches[name] = self._env_feature_state(self.switch_ids[name]).get("enabled")
        results_raw = exposures_raw = None
        if exp:
            results_raw = self.admin.get(f"api/v1/environments/{env}/experiments/{exp['id']}/results/")
            exposures_raw = self.admin.get(f"api/v1/environments/{env}/experiments/{exp['id']}/exposures/")
        with self.lock:
            self.experiment = exp
            self.flag_state = flag_state
            self.switch_state = switches
            self.results_raw = results_raw
            self.exposures_raw = exposures_raw

    def _env_feature_state(self, feature_id: int) -> dict[str, Any]:
        rows = self.admin.list(f"api/v1/environments/{self.env_key}/featurestates/?feature={feature_id}")
        base = next((r for r in rows if r.get("feature_segment") is None and r.get("identity") is None), None)
        if base is None:
            return {}
        return {
            "enabled": base.get("enabled"),
            "value": base.get("feature_state_value"),
            "split": res.serving_split(base.get("multivariate_feature_state_values"), self.option_keys),
        }

    def refresh(self, reason: str) -> dict[str, Any]:
        """Ask Flagsmith to recompute exposures and results (rate limited by Flagsmith)."""
        exp = self.experiment
        if not exp:
            return {"ok": False, "message": "no experiment yet"}
        outcome: dict[str, Any] = {"at": iso(now()), "reason": reason, "ok": True, "replies": {}}
        for what in ("exposures", "results"):
            try:
                self.admin.post(f"api/v1/environments/{self.env_key}/experiments/{exp['id']}/{what}/refresh/")
                outcome["replies"][what] = "accepted"
            except AdminError as exc:
                outcome["ok"] = False
                outcome["replies"][what] = f"HTTP {exc.status}: {exc.body[:200]}"
        with self.lock:
            self.last_refresh = outcome
            self.last_try = now()
            if outcome["ok"]:
                self.last_ok = self.last_try
        self.wake.set()
        return outcome

    def auto_refresh_due(self) -> str | None:
        """Why the poller should ask Flagsmith to recompute now, or None.

        Once, after the planned sample is in and the SDK has had time to send the last events;
        again five minutes later if that request was refused or came too early."""
        exp = self.experiment
        if not exp or exp.get("status") != "running":
            return None
        done = self.tallies.sample_done_at
        if done is None:
            return None
        t = now()
        if (t - done).total_seconds() < FLUSH_GRACE_SECONDS:
            return None
        if self.last_try and (t - self.last_try).total_seconds() < REFRESH_GAP_SECONDS + 5:
            return None
        # Flagsmith's own record of the last accepted refresh also counts (it survives a restart).
        requested = res.parse_time(((self.results_raw or {}).get("results") or {}).get("refresh_requested_at"))
        last_ok = max((x for x in (self.last_ok, requested) if x), default=None)
        if last_ok and (last_ok - done).total_seconds() >= FLUSH_GRACE_SECONDS:
            return None
        return "planned sample reached"

    def background(self) -> None:
        while True:
            try:
                self.poll_once()
                reason = self.auto_refresh_due()
                if reason:
                    out = self.refresh(reason)
                    log.info("refresh (%s): %s", reason, out["replies"])
            except AdminError as exc:
                self._error(str(exc))
            except Exception as exc:  # keep the poller alive whatever Flagsmith answers
                self._error(f"poll failed: {exc!r}")
            try:
                self.tallies.save()
            except OSError as exc:
                self._error(f"could not save state: {exc}")
            self.wake.wait(3)
            self.wake.clear()

    # ------------------------------------------------------------------ dashboard state

    def state(self) -> dict[str, Any]:
        with self.lock:
            exp = dict(self.experiment) if self.experiment else None
            flag_state, switches = dict(self.flag_state), dict(self.switch_state)
            results_raw, exposures_raw = self.results_raw, self.exposures_raw
            last_refresh, errors = self.last_refresh, list(self.errors)
        live = self.tallies.snapshot()
        parsed = res.parse_results(results_raw, self.metric_names)
        rule = self.registration.rule
        decision = res.decide(
            rule,
            parsed,
            live["total_exposed"],
            sample_done_at=self.tallies.sample_done_at,
            experiment_status=exp.get("status") if exp else None,
            rolled_out=self._rolled_out(exp),
        )
        arms = ["control", *self.variant_values]
        held = recorded_hash(exp.get("hypothesis")) if exp else None
        exp_url = None
        if exp:
            exp_url = (
                f"{self.public_flagsmith}/project/{self.project}/environment/{self.env_key}/experiments/{exp['id']}"
            )
        block = (results_raw or {}).get("results") or {}
        exp_block = (exposures_raw or {}).get("exposures") or {}
        exposures: dict[str, int] = {}
        for point in ((exp_block.get("payload") or {}).get("timeseries") or {}).get("points", []):
            for arm, n in (point.get("new_identities") or {}).items():
                exposures[arm] = exposures.get(arm, 0) + int(n)
        return {
            "now": iso(now()),
            "evaluation": self.evaluation,
            "experiment": exp
            and {
                k: exp.get(k)
                for k in ("id", "name", "status", "started_at", "ended_at", "rollout_decision", "rollout_variant")
            }
            | {"url": exp_url},
            "flag": {
                "name": self.flag_name,
                "control": self.control_value,
                "variants": self.variant_values,
                "enabled": flag_state.get("enabled"),
                "value": flag_state.get("value"),
                # who gets which value outside the experiment, and inside it while it runs
                "split": flag_state.get("split"),
                "experiment_split": res.serving_split(
                    (exp.get("experiment_rollout") or {}).get("multivariate_feature_state_values"), self.option_keys
                )
                if exp and exp.get("status") == "running"
                else None,
            },
            "switches": switches,
            "registration": {
                "sha256": self.registration.sha256,
                "recorded": held,
                "matches": held == self.registration.sha256 if held else None,
                "rule": rule.describe(),
                "hypothesis": self.registration.hypothesis,
                "primary_metric": rule.primary_metric,
                "variant": rule.variant,
                "threshold": rule.threshold,
            },
            "live": live,
            "flagsmith": {
                "as_of": block.get("as_of"),
                "refresh_requested_at": block.get("refresh_requested_at"),
                "last_error_at": block.get("last_error_at"),
                "exposures": exposures,
                "exposures_as_of": exp_block.get("as_of"),
                "metrics": res.summary_rows(parsed, arms),
                "srm_p_value": parsed.srm_p_value if parsed else None,
                "last_refresh": last_refresh,
            },
            "decision": decision.as_dict(),
            "arms": arms,
            "links": {"flagsmith": self.public_flagsmith, "experiment": exp_url},
            "errors": errors,
        }

    def _rolled_out(self, exp: dict[str, Any] | None) -> str | None:
        """The arm an ended experiment rolled out: `control`, or the variant's key."""
        if not exp or exp.get("status") != "completed":
            return None
        if exp.get("rollout_decision") == "variant" and exp.get("rollout_variant") is not None:
            return self.option_keys.get(int(exp["rollout_variant"]), f"option {exp['rollout_variant']}")
        return "control" if exp.get("rollout_decision") == "control" else None

    def receive_webhook(self, body: bytes, sig: str | None) -> tuple[int, dict[str, Any]]:
        if not webhooks.verify(body, sig, self.secret):
            return 401, {"error": "bad signature"}
        try:
            record = webhooks.parse(json.loads(body))
        except ValueError as exc:
            return 400, {"error": str(exc)}
        for side in ("before", "after"):
            for w in (record.get(side) or {}).get("weights") or []:
                if isinstance(w.get("option"), int):
                    w["arm"] = self.option_keys.get(w["option"], f"option {w['option']}")
        record["received_at"] = iso(now())
        self.tallies.add_webhook(record)
        if self.evaluation == "local":
            # Pick the change up now rather than at the next environment poll.
            threading.Thread(target=self.flagsmith.update_environment, daemon=True).start()
        self.wake.set()
        return 200, {"ok": True}


# ---------------------------------------------------------------------- HTML


PAGE = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Northwind Notes</title><link rel="stylesheet" href="/static/sample.css"></head>
<body data-variant="{arm}" data-exposed="{exposed}">
{banner}
<main class="hero">
  <p class="eyebrow">Sample app for the self-hosted Flagsmith starter</p>
  <h1>Notes that keep up with you.</h1>
  <p class="lead">Write once, find it anywhere. Every device, every meeting, every half-finished idea.</p>
  <form method="post" action="/signup"><input type="hidden" name="visitor" value="{visitor}">
    <button class="cta" type="submit" id="cta">{label}</button></form>
  <dl class="meta">
    <div><dt>flag</dt><dd><code>{flag}</code></dd></div>
    <div><dt>you got</dt><dd><code>{arm_label}</code></dd></div>
    <div><dt>visitor</dt><dd><code>{visitor}</code></dd></div>
  </dl>
  <p class="foot">Open a private window for a new visitor. Simulated visitors run alongside you.
    <a href="/results">See the results</a></p>
</main>
<script>
const t0 = performance.now();
addEventListener("pagehide", () => {{
  const body = new URLSearchParams({{visitor: {visitor_js}, seconds: ((performance.now() - t0) / 1000).toFixed(1)}});
  navigator.sendBeacon("/leave", body);
}});
</script>
</body></html>
"""

THANKS = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Signed up</title><link rel="stylesheet" href="/static/sample.css"></head>
<body><main class="hero"><h1>You're in.</h1>
<p class="lead">Flagsmith got a <code>signup</code> event for <code>{visitor}</code>.</p>
<p class="foot"><a href="/">Back</a> · <a href="/results">See the results</a></p></main></body></html>
"""


def visitor_from(handler: BaseHTTPRequestHandler, form: dict[str, str]) -> tuple[str, bool]:
    """(visitor id, is new). Simulated visitors name themselves; browsers get a cookie."""
    claimed = form.get("visitor", "")
    if claimed.startswith(SIM_PREFIX) and handler.headers.get("X-Starter-Simulated") == "1":
        return claimed[:64], False
    cookie = SimpleCookie(handler.headers.get("Cookie", ""))
    if COOKIE in cookie and cookie[COOKIE].value.startswith("web-"):
        return cookie[COOKIE].value[:64], False
    return f"web-{uuid.uuid4().hex[:12]}", True


def make_handler(app: Starter) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        server_version = "starter"

        def log_message(self, format: str, *args: Any) -> None:
            return

        def _send(self, code: int, body: bytes, ctype: str, headers: dict[str, str] | None = None) -> None:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            for k, v in (headers or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _json(self, code: int, data: object) -> None:
            self._send(code, json.dumps(data).encode(), "application/json")

        def _body(self, limit: int = 64 * 1024) -> bytes | None:
            n = int(self.headers.get("Content-Length") or 0)
            if n > limit:
                return None
            return self.rfile.read(n) if n else b""

        def _form(self) -> dict[str, str]:
            url = urllib.parse.urlsplit(self.path)
            form = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
            if self.command == "POST":
                raw = self._body() or b""
                form |= {k: v[0] for k, v in urllib.parse.parse_qs(raw.decode(errors="replace")).items()}
            return form

        def do_GET(self) -> None:
            path = urllib.parse.urlsplit(self.path).path
            if path == "/":
                return self.page()
            if path == "/results":
                return self._send(200, (STATIC / "results.html").read_bytes(), "text/html; charset=utf-8")
            if path == "/api/state":
                return self._json(200, app.state())
            if path == "/healthz":
                return self._json(200, {"ok": True})
            if path.startswith("/static/"):
                name = path.removeprefix("/static/")
                f = STATIC / name
                if "/" in name or not f.is_file():
                    return self._json(404, {"error": "not found"})
                ctype = {".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml"}.get(
                    f.suffix, "text/plain"
                )
                return self._send(200, f.read_bytes(), f"{ctype}; charset=utf-8")
            self._json(404, {"error": "not found"})

        def do_POST(self) -> None:
            path = urllib.parse.urlsplit(self.path).path
            if path == "/webhooks/flagsmith":
                body = self._body(webhooks.MAX_BODY_BYTES)
                if body is None:
                    return self._json(413, {"error": "body too large"})
                code, out = app.receive_webhook(body, self.headers.get(webhooks.SIGNATURE_HEADER))
                return self._json(code, out)
            if path == "/api/refresh":
                return self._json(200, app.refresh("asked from the dashboard"))
            form = self._form()
            visitor, _ = visitor_from(self, form)
            if path == "/signup":
                app.track("signup", visitor)
                app.tallies.signup(visitor)
                if "application/json" in self.headers.get("Accept", ""):
                    return self._json(200, {"ok": True})
                return self._send(200, THANKS.format(visitor=html.escape(visitor)).encode(), "text/html; charset=utf-8")
            if path == "/leave":
                try:
                    seconds = min(max(float(form.get("seconds", "")), 0.0), 3600.0)
                except ValueError:
                    return self._json(400, {"error": "seconds must be a number"})
                app.track("seconds_on_page", visitor, seconds)
                app.tallies.leave(visitor, seconds)
                return self._send(204, b"", "text/plain")
            self._json(404, {"error": "not found"})

        def page(self) -> None:
            visitor, new = visitor_from(self, self._form())
            label, arm, exposed = app.serve_page(visitor)
            banner = ""
            if app.banner_on():
                banner = '<div class="banner">Banner switched on in Flagsmith (<code>show_banner</code>).</div>'
            body = PAGE.format(
                arm=html.escape(arm or ""),
                exposed=str(exposed).lower(),
                banner=banner,
                visitor=html.escape(visitor),
                visitor_js=json.dumps(visitor),
                label=html.escape(label),
                flag=html.escape(app.flag_name),
                arm_label=html.escape(f"{arm} (in the experiment)" if exposed else (arm or "no experiment")),
            )
            headers = {}
            if new:
                headers["Set-Cookie"] = f"{COOKIE}={visitor}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly"
            self._send(200, body.encode(), "text/html; charset=utf-8", headers)

    return Handler


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s", stream=sys.stdout)
    logging.getLogger("flagsmith").setLevel(logging.WARNING)
    app = Starter(dict(os.environ))
    threading.Thread(target=app.background, daemon=True).start()
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer(("0.0.0.0", port), make_handler(app))  # published on 127.0.0.1 by compose
    server.daemon_threads = True

    def stop(*_: object) -> None:
        threading.Thread(target=server.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, stop)
    log.info("sample app on :%s (flag %s, %s evaluation)", port, app.flag_name, app.evaluation)
    try:
        server.serve_forever()
    finally:
        app.flagsmith.close()  # sends the events still buffered
        app.tallies.dirty = True
        app.tallies.save()
        time.sleep(0.1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
