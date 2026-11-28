"""SIMULATED traffic for the starter's sample app. Not real users.

    python -m starter.traffic          (the `starter-traffic` compose service)

Plays TRAFFIC_VISITORS visitors (default 4,000, the registered sample) at TRAFFIC_RATE per
second. Each one loads the sample page like a browser would, so Flagsmith assigns the arm and
records the exposure; then, with a fixed probability for the arm it was shown, presses the
sign-up button, and finally reports its seconds on the page. Every simulated visitor's id starts
with `sim-` and every request carries `X-Starter-Simulated: 1`.

The probabilities are the experiment's known right answer:

    control      signs up 10% of the time, ~34 s on the page
    free_trial   signs up 13% of the time, ~31 s on the page

Each visitor's choices come from a generator seeded with its id, so a rerun replays the same
visitors. Progress is kept in /var/lib/starter/traffic.json, so a restart carries on where it
stopped instead of sending visitors twice.
"""

from __future__ import annotations

import contextlib
import json
import os
import random
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

SIGNUP_RATE = {"control": 0.10, "free_trial": 0.13}
SECONDS_ON_PAGE = {"control": (34.0, 12.0), "free_trial": (31.0, 12.0)}  # mean, sd
DEFAULT_RATE = 0.10
DEFAULT_SECONDS = (34.0, 12.0)
_VARIANT = re.compile(r'data-variant="([^"]*)" data-exposed="(true|false)"')


@dataclass(frozen=True)
class Visit:
    visitor: str
    arm: str
    signed_up: bool
    seconds: float


def visitor_id(i: int) -> str:
    return f"sim-{i:05d}"


def plan(visitor: str, arm: str, seed: int) -> tuple[bool, float]:
    """The visitor's choices for the arm it was shown: (signs up, seconds on page)."""
    rng = random.Random(f"{seed}:{visitor}")
    signed_up = rng.random() < SIGNUP_RATE.get(arm, DEFAULT_RATE)
    mean, sd = SECONDS_ON_PAGE.get(arm, DEFAULT_SECONDS)
    seconds = round(min(max(rng.gauss(mean, sd), 2.0), 600.0), 1)
    return signed_up, seconds


class Client:
    def __init__(self, base: str, timeout: float = 10) -> None:
        self.base = base.rstrip("/")
        self.timeout = timeout

    def _call(self, method: str, path: str, form: dict[str, str] | None = None) -> str:
        data = urllib.parse.urlencode(form).encode() if form is not None and method == "POST" else None
        if form is not None and method == "GET":
            path = f"{path}?{urllib.parse.urlencode(form)}"
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("X-Starter-Simulated", "1")
        req.add_header("Accept", "application/json" if method == "POST" else "text/html")
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            return resp.read().decode(errors="replace")

    def wait_until_up(self, seconds: float = 120) -> bool:
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            try:
                self._call("GET", "/healthz")
                return True
            except (urllib.error.URLError, OSError):
                time.sleep(1)
        return False

    def visit(self, visitor: str, seed: int, attempts: int = 30) -> Visit | None:
        """Load the page until the visitor is enrolled (the app may not have the experiment yet)."""
        for _ in range(attempts):
            page = self._call("GET", "/", {"visitor": visitor})
            m = _VARIANT.search(page)
            if m and m.group(2) == "true" and m.group(1):
                arm = m.group(1)
                signed_up, seconds = plan(visitor, arm, seed)
                if signed_up:
                    self._call("POST", "/signup", {"visitor": visitor})
                self._call("POST", "/leave", {"visitor": visitor, "seconds": str(seconds)})
                return Visit(visitor, arm, signed_up, seconds)
            time.sleep(1)
        return None


class Progress:
    """Completed visitor indexes; persists the lowest index not yet done."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.lock = threading.Lock()
        self.done: set[int] = set()
        self.start = 0
        with contextlib.suppress(OSError, ValueError):
            self.start = int(json.loads(path.read_text()).get("done_below", 0))
        self.below = self.start

    def mark(self, i: int) -> None:
        with self.lock:
            self.done.add(i)
            while self.below in self.done:
                self.done.discard(self.below)
                self.below += 1

    def save(self) -> None:
        with self.lock:
            below = self.below
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps({"done_below": below}))
        tmp.replace(self.path)


def run(base: str, total: int, rate: float, workers: int, seed: int, state: Path) -> int:
    progress = Progress(state)
    if progress.start >= total:
        print(f"all {total} simulated visitors were sent before; nothing to do", flush=True)
        return 0
    client = Client(base)
    if not client.wait_until_up():
        print(f"the sample app at {base} did not answer /healthz for 120 s; no visitors sent", flush=True)
        return 1
    arms: Counter[str] = Counter()
    signups: Counter[str] = Counter()
    failed: list[str] = []
    lock = threading.Lock()
    print(
        f"SIMULATED traffic: visitors {visitor_id(progress.start)} to {visitor_id(total - 1)} "
        f"at {rate:g}/s against {base} (signup rates {SIGNUP_RATE})",
        flush=True,
    )

    def one(i: int) -> None:
        v = None
        try:
            v = client.visit(visitor_id(i), seed)
        except (urllib.error.URLError, OSError) as exc:
            with lock:
                failed.append(f"{visitor_id(i)}: {exc}")
        with lock:
            if v is not None:
                arms[v.arm] += 1
                signups[v.arm] += v.signed_up
            elif not failed or not failed[-1].startswith(visitor_id(i)):
                failed.append(f"{visitor_id(i)}: never enrolled in the experiment")
        progress.mark(i)

    t0 = time.monotonic()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        for n, i in enumerate(range(progress.start, total)):
            due = t0 + n / rate
            if (wait := due - time.monotonic()) > 0:
                time.sleep(wait)
            pool.submit(one, i)
            if (i + 1) % 500 == 0:
                with lock:
                    shown = ", ".join(f"{a} {arms[a]}" for a in sorted(arms))
                print(f"  {i + 1}/{total} visitors started ({shown} done so far)", flush=True)
                progress.save()
    progress.save()
    took = time.monotonic() - t0
    for arm in sorted(arms):
        print(f"  {arm}: {arms[arm]} visitors, {signups[arm]} signed up ({signups[arm] / arms[arm]:.1%})", flush=True)
    print(f"SIMULATED traffic done: {sum(arms.values())} visitors in {took:.0f} s, {len(failed)} failed", flush=True)
    for f in failed[:10]:
        print(f"  failed {f}", flush=True)
    return 1 if failed else 0


def main() -> int:
    env = os.environ
    return run(
        base=env.get("STARTER_APP_URL", "http://starter-app:8080"),
        total=int(env.get("TRAFFIC_VISITORS", "4000")),
        rate=float(env.get("TRAFFIC_RATE", "40")),
        workers=int(env.get("TRAFFIC_WORKERS", "16")),
        seed=int(env.get("TRAFFIC_SEED", "20261129")),
        state=Path(env.get("STARTER_DATA_DIR", "/var/lib/starter")) / "traffic.json",
    )


if __name__ == "__main__":
    sys.exit(main())
