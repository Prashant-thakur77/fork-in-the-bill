# ruff: noqa: E501
"""A real agent session that does the skill's whole job, recorded with the API's own token counts.

    env -i HOME="$HOME" PATH="$PATH" bash -c 'set -a; . selfhost/.state/credentials.env; set +a;
        .venv/bin/python skills/flagsmith-preregistered-rollout/agent-run/agent.py <workdir> <outdir>'

The model gets SKILL.md as its system prompt, the job the operator agreed to as its first message,
and one tool, `bash`, limited to the commands the skill needs. It runs against a self-hosted
Flagsmith (selfhost/bootstrap.sh), in a fresh application repository built the same way as the
scripted demo (`demo/run-demo.sh`), so the two are counted on the same job.

What the harness does, and nothing else:
- answers each gate as the operator, the way the demo's operator did: yes to the plan id the
  skill printed, `--by "demo operator"`, and the environment's name typed as `Demo`;
- plays the simulated traffic through the Flagsmith SDK right after the experiment starts (not
  part of the skill and not counted, as in the demo), and says so to the agent;
- makes the code change the receipt's cleanup plan asks for, when the agent asks for it;
- waits and says so when the agent is waiting for results.
Every one of those messages is written to the transcript as an operator message.

Each API call's `usage` is recorded and priced with harness/pricing.json. The global cap from
harness/budget.py (Redis ledger) and a per-run cap of $5 are checked before every call.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT))

import anthropic  # noqa: E402

from harness import budget as budget_mod  # noqa: E402
from harness import cost  # noqa: E402
from harness.lanes import _estimate_prompt_tokens  # noqa: E402

SKILL_SRC = ROOT / "skills" / "flagsmith-preregistered-rollout"
SKILL_IN_APP = ".agents/skills/flagsmith-preregistered-rollout"
MODEL = "claude-sonnet-5-5"
MAX_TOKENS = 4096
EFFORT = "medium"
MAX_TURNS = 60
RUN_CAP_USD = 5.0
CMD_TIMEOUT_S = 240
OUTPUT_LIMIT = 30_000
DIR = "experiments/agent-routing"
OPERATOR = "demo operator"
ENV_NAME = "Demo"

TASK = f"""You are working in an application repository (your current directory). The skill is installed at
`{SKILL_IN_APP}`, so `<skill>` is that path. Use `<dir>` = `{DIR}`.

The human (the operator) has agreed the following with you; use exactly these values:
- flag `agent_routing`; control value `@config/control.json`; one variant `lanes_v1` = `@config/lanes_v1.json`
- metrics, as the code sends them: `task_cost` (aggregation mean, direction down, expected decrease) and
  `task_solved` (aggregation occurrence, direction up, expected not_decrease); events `task_cost,task_solved`
- experiment name: `lanes_v1 delegate routing vs control (simulated traffic)`
- hypothesis: `Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).`
- ship `lanes_v1`; primary `task_cost` at 0.95; guardrail `task_solved` at 0.05; `--min-n 50`; tag it with `--git`
- the environment counts as production, so every change needs the environment's name typed by the operator

Do the whole job in SKILL.md: steps 1 to 8, then step 9 (cleanup) once the operator tells you the code
change from the receipt's cleanup plan has merged; finish with a receipt after the cleanup.
The operator plays simulated traffic through the Flagsmith SDK as soon as the experiment has started and
tells you when it has finished. Your only tool is `bash`; it runs in the repository root and accepts only
the skill's scripts, `flagsmith`, `jq`, `cat`, `ls` and `git` (grep, add, commit, log, status, show, tag,
diff). When a step needs the human, stop and ask; the operator will answer."""

ALLOWED_GIT = {"grep", "add", "commit", "log", "status", "show", "tag", "diff"}
SEPARATORS = {"&&", "||", ";", "|"}
TOOLS = [
    {
        "name": "bash",
        "description": "Run one shell command in the repository root. Only the skill's scripts, flagsmith, jq, cat, ls "
        "and git grep/add/commit/log/status/show/tag/diff are allowed; no redirection, no subshells.",
        "input_schema": {
            "type": "object",
            "properties": {"command": {"type": "string", "description": "The command to run."}},
            "required": ["command"],
        },
    }
]


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def allowed(command: str) -> str | None:
    """None if the command may run, else the reason it is refused."""
    if "$(" in command or "`" in command or "\n" in command:
        return "subshells and multi-line commands are not allowed"
    try:
        lex = shlex.shlex(command, posix=True, punctuation_chars=True)
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError as exc:
        return f"could not parse the command: {exc}"
    segments: list[list[str]] = [[]]
    for tok in tokens:
        if tok in SEPARATORS:
            segments.append([])
        elif set(tok) <= set("<>&()|;"):
            return f"`{tok}` is not allowed (no redirection, background jobs or subshells)"
        else:
            segments[-1].append(tok)
    for seg in segments:
        if not seg:
            return "empty command segment"
        head = seg[0][2:] if seg[0].startswith("./") else seg[0]
        if head.startswith(f"{SKILL_IN_APP}/scripts/") and head.endswith(".sh") and ".." not in head:
            continue
        if head in {"flagsmith", "jq"}:
            continue
        if head in {"cat", "ls"}:
            if any(a.startswith("/") or ".." in a for a in seg[1:]):
                return f"`{head}` may only read inside the repository"
            continue
        if head == "git" and len(seg) > 1 and seg[1] in ALLOWED_GIT:
            continue
        return f"`{seg[0]}` is not on the allowlist"
    return None


class Redactor:
    def __init__(self, env_key: str, secrets: list[str]) -> None:
        self.pairs = [(s, "<redacted>") for s in sorted(set(secrets), key=len, reverse=True) if len(s) >= 8]
        if env_key:
            self.pairs.insert(0, (env_key, "<env>"))

    def __call__(self, text: str) -> str:
        for value, mask in self.pairs:
            text = text.replace(value, mask)
        return text


def run_cmd(command: str, cwd: Path, env: dict[str, str]) -> tuple[str, int]:
    try:
        p = subprocess.run(
            ["bash", "-c", command], cwd=cwd, env=env, capture_output=True, text=True, timeout=CMD_TIMEOUT_S
        )
        out, rc = p.stdout + p.stderr, p.returncode
    except subprocess.TimeoutExpired:
        out, rc = f"timed out after {CMD_TIMEOUT_S} s", 124
    if len(out) > OUTPUT_LIMIT:
        out = out[:OUTPUT_LIMIT] + f"\n[output cut at {OUTPUT_LIMIT} characters]"
    return out, rc


def setup_app(work: Path) -> Path:
    """The same application repository as demo/run-demo.sh builds."""
    app = work / "app"
    if app.exists():
        shutil.rmtree(app)
    (app / "config").mkdir(parents=True)
    (app / "src").mkdir()
    git = ["git", "-C", str(app)]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "config", "user.name", OPERATOR], check=True)
    subprocess.run([*git, "config", "user.email", "operator@example.invalid"], check=True)
    dest = app / SKILL_IN_APP
    shutil.copytree(SKILL_SRC, dest, ignore=shutil.ignore_patterns("demo", "agent-run", "__pycache__"))
    for name in ("control.json", "lanes_v1.json"):
        shutil.copy(ROOT / "flagsmith" / "policies" / name, app / "config" / name)
    for name in ("lanes.py", "demo.py"):
        shutil.copy(ROOT / "kit" / "forkbill" / name, app / "src" / name)
    subprocess.run([*git, "add", "-A"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "App with the skill installed"], check=True)
    return app


def tool_env() -> dict[str, str]:
    """What the agent's commands see: the self-hosted instance's credentials, never the model key."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("ANTHROPIC")}
    env["FLAGSMITH_PRODUCTION_ENVIRONMENTS"] = ENV_NAME
    env["FLAGSMITH_NO_INPUT"] = "1"
    return env


def read_dotenv(path: Path, names: set[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        name, sep, value = line.partition("=")
        if sep and name.strip() in names:
            out[name.strip()] = value.strip().strip('"').strip("'")
    return out


def parse_json_line(text: str) -> dict[str, Any] | None:
    for line in reversed(text.strip().splitlines()):
        line = line.strip()
        if line.startswith("{") and line.endswith("}"):
            try:
                value = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(value, dict):
                return value
    return None


class Session:
    def __init__(self, work: Path, out: Path) -> None:
        self.work, self.out = work, out
        out.mkdir(parents=True, exist_ok=True)
        self.app = setup_app(work)
        self.env = tool_env()
        env_key = subprocess.run(
            ["flagsmith", "config", "--jq", ".environment.value"], env=self.env, capture_output=True, text=True
        ).stdout.strip()
        secrets = [v for k, v in os.environ.items() if re.search(r"KEY|TOKEN|SECRET|PASSWORD", k) and v]
        dot = read_dotenv(ROOT / ".env", {"ANTHROPIC_API_KEY", "BUDGET_USD_TOTAL"})
        secrets.append(dot.get("ANTHROPIC_API_KEY", ""))
        self.redact = Redactor(env_key, secrets)
        self.client = anthropic.Anthropic(api_key=dot["ANTHROPIC_API_KEY"])
        self.global_budget = budget_mod.from_env("skillrun")
        self.system = [{"type": "text", "text": (SKILL_SRC / "SKILL.md").read_text(encoding="utf-8")}]
        self.messages: list[dict[str, Any]] = [{"role": "user", "content": TASK}]
        self.calls: list[dict[str, Any]] = []
        self.commands: list[dict[str, Any]] = []
        self.gates: list[dict[str, Any]] = []
        self.operator_msgs: list[dict[str, Any]] = []
        self.spent = 0.0
        self.traffic_done = False
        self.code_change_done = False
        self.nudges = 0
        self.log_lines: list[str] = []
        self.transcript = (out / "transcript.jsonl").open("w", encoding="utf-8")
        self._calls_file = (out / "calls.jsonl").open("w", encoding="utf-8")
        self._write(
            {"role": "system", "content": "SKILL.md (full text, " + str(len(self.system[0]["text"])) + " characters)"}
        )
        self._write({"role": "user", "from": "operator", "content": TASK})
        self.log("operator", TASK)

    # ---------------------------------------------------------------- records
    def _write(self, record: dict[str, Any]) -> None:
        record = {"at": now(), **record}
        self.transcript.write(self.redact(json.dumps(record, ensure_ascii=False)) + "\n")
        self.transcript.flush()

    def log(self, who: str, text: str) -> None:
        block = self.redact(text.rstrip())
        self.log_lines.append(f"[{now()}] {who}:\n{block}\n")

    # ---------------------------------------------------------------- model
    def call_model(self, turn: int) -> Any:
        if self.spent >= RUN_CAP_USD:
            raise budget_mod.BudgetExceeded(f"per-run cap ${RUN_CAP_USD:.2f} reached")
        est = _estimate_prompt_tokens(self.system, TOOLS, self.messages)
        reservation = self.global_budget.reserve(cost.worst_case_usd(MODEL, est, MAX_TOKENS))
        actual = 0.0
        t0 = time.monotonic()
        try:
            resp = self.client.messages.create(
                model=MODEL,
                max_tokens=MAX_TOKENS,
                system=self.system,
                tools=TOOLS,
                messages=self.messages,
                output_config={"effort": EFFORT},
                cache_control={"type": "ephemeral"},
            )
            counts = cost.counts_from_usage(resp.usage)
            actual = cost.usd(MODEL, counts)
        finally:
            self.global_budget.settle(reservation, actual)
        self.spent += actual
        self._calls_file.write(json.dumps({"turn": turn, "usd": round(actual, 8), **counts.__dict__}) + "\n")
        self._calls_file.flush()
        self.calls.append(
            {
                "turn": turn,
                "model": MODEL,
                "input_tokens": counts.input,
                "cache_write_5m_tokens": counts.cache_write_5m,
                "cache_write_1h_tokens": counts.cache_write_1h,
                "cache_read_tokens": counts.cache_read,
                "output_tokens": counts.output,
                "usd": round(actual, 8),
                "latency_s": round(time.monotonic() - t0, 3),
                "stop_reason": resp.stop_reason,
                "request_id": getattr(resp, "_request_id", None),
            }
        )
        return resp

    # ---------------------------------------------------------------- operator
    def pending_plan(self) -> dict[str, Any] | None:
        """The newest dry-run plan (exit 10) not yet approved and run."""
        for i in range(len(self.commands) - 1, -1, -1):
            c = self.commands[i]
            if c["exit"] == 10 and c.get("plan_id"):
                later = self.commands[i + 1 :]
                if any("--approve" in x["command"] and c["plan_id"] in x["command"] and x["exit"] == 0 for x in later):
                    return None
                return c
        return None

    def ran(self, needle: str, *, approved: bool = False, ok: bool = True) -> list[dict[str, Any]]:
        return [
            c
            for c in self.commands
            if needle in c["command"] and (not approved or "--approve" in c["command"]) and (not ok or c["exit"] == 0)
        ]

    def job_done(self) -> bool:
        cleaned = self.ran("cleanup.sh", approved=True)
        if not cleaned:
            return False
        last_clean = self.commands.index(cleaned[-1])
        return any("receipt.sh" in c["command"] and c["exit"] == 0 for c in self.commands[last_clean + 1 :])

    def operator_reply(self) -> str | None:
        plan = self.pending_plan()
        if plan is not None:
            answer = (
                f'Yes, I approve plan {plan["plan_id"]} as shown. Pass --by "{OPERATOR}". '
                f"I type the environment's name: {ENV_NAME}"
            )
            self.gates.append(
                {
                    "kind": "plan_approval",
                    "plan_id": plan["plan_id"],
                    "script": plan["script"],
                    "answer": answer,
                    "at": now(),
                }
            )
            return answer
        refused_cleanup = [c for c in self.commands if "cleanup.sh" in c["command"] and c["exit"] not in (0, 10)]
        if refused_cleanup and not self.code_change_done and self.ran("receipt.sh"):
            sha = self.code_change()
            answer = (
                "The code change from the receipt's cleanup plan has merged: src/lanes.py and src/demo.py, the files that "
                "read agent_routing, were replaced by src/policy.py, which names the rolled-out lanes_v1 policy directly "
                f"(commit {sha} on HEAD). Go ahead with step 9 using --ref HEAD."
            )
            self.gates.append({"kind": "code_change", "commit": sha, "answer": answer, "at": now()})
            return answer
        if self.ran("receipt.sh") and self.ran("end.sh", approved=True) and not self.code_change_done:
            sha = self.code_change()
            answer = (
                "The code change from the receipt's cleanup plan has merged: src/lanes.py and src/demo.py, the files that "
                "read agent_routing, were replaced by src/policy.py, which names the rolled-out lanes_v1 policy directly "
                f"(commit {sha} on HEAD). Go ahead with step 9 using --ref HEAD."
            )
            self.gates.append({"kind": "code_change", "commit": sha, "answer": answer, "at": now()})
            return answer
        last_decide = [c for c in self.commands if "decide.sh" in c["command"]]
        if self.traffic_done and last_decide and '"verdict":"wait"' in last_decide[-1]["output"].replace(" ", ""):
            time.sleep(60)
            answer = "A few minutes have passed since the traffic finished. Carry on."
            self.gates.append({"kind": "wait", "answer": answer, "at": now()})
            return answer
        if self.nudges < 3:
            self.nudges += 1
            answer = "Carry on with the next step of the job in SKILL.md. Everything in the task is agreed; ask me only at a gate."
            self.gates.append({"kind": "nudge", "answer": answer, "at": now()})
            return answer
        return None

    def code_change(self) -> str:
        """The operator stands in for the code change the cleanup plan asks for (as demo/run-demo.sh does)."""
        git = ["git", "-C", str(self.app)]
        subprocess.run([*git, "rm", "-q", "src/lanes.py", "src/demo.py"], check=True)
        (self.app / "src").mkdir(exist_ok=True)  # git rm removes the folder with its last file
        (self.app / "src" / "policy.py").write_text('POLICY = "config/lanes_v1.json"\n', encoding="utf-8")
        subprocess.run([*git, "add", "src/policy.py"], check=True)
        subprocess.run([*git, "commit", "-q", "-m", "Use the lanes_v1 policy directly"], check=True)
        self.code_change_done = True
        return subprocess.run([*git, "rev-parse", "--short", "HEAD"], capture_output=True, text=True).stdout.strip()

    def play_traffic(self) -> str:
        api = os.environ["FLAGSMITH_API_URL"].rstrip("/")
        cmd = [
            str(ROOT / ".venv" / "bin" / "forkbill"), "demo", "--n", "200", "--prefix", "agentrun", "--flag", "agent_routing",
            "--kill-flag", "", "--api-url", f"{api}/api/v1/", "--events-api-url", f"{api}/api/", "--out", str(self.work / "traffic"),
        ]  # fmt: skip
        p = subprocess.run(cmd, env=self.env, capture_output=True, text=True, timeout=900)
        summary: dict[str, Any] = {}
        lines = p.stdout.splitlines()
        start = next((i for i, line in enumerate(lines) if line.startswith("{")), None)
        if start is not None:
            try:
                summary = json.loads("\n".join(lines[start:]))
            except json.JSONDecodeError:
                summary = parse_json_line(p.stdout) or {}
        by_variant = summary.get("by_variant", {})
        self.traffic_done = p.returncode == 0
        return (
            json.dumps({k: {"n": v.get("n")} for k, v in by_variant.items()}) if by_variant else f"exit {p.returncode}"
        )

    # ---------------------------------------------------------------- loop
    def run(self) -> dict[str, Any]:
        try:
            return self._run()
        except Exception as exc:
            # A harness failure still writes what was used, so a failed run is never lost.
            self.finish(f"harness error: {type(exc).__name__}: {exc}")
            raise

    def _run(self) -> dict[str, Any]:
        outcome = "turn_cap"
        for turn in range(1, MAX_TURNS + 1):
            try:
                resp = self.call_model(turn)
            except budget_mod.BudgetExceeded as exc:
                outcome = f"budget: {exc}"
                break
            content = [b.model_dump(exclude_none=True) for b in resp.content]
            self.messages.append({"role": "assistant", "content": content})
            self._write({"role": "assistant", "turn": turn, "content": content, "stop_reason": resp.stop_reason})
            for b in resp.content:
                if b.type == "text" and b.text.strip():
                    self.log("agent", b.text)
            uses = [b for b in resp.content if b.type == "tool_use"]
            if not uses:
                if self.job_done():
                    outcome = "completed"
                    break
                reply = self.operator_reply()
                if reply is None:
                    outcome = "stopped: the agent stopped and the operator had nothing to add"
                    break
                self.messages.append({"role": "user", "content": reply})
                self._write({"role": "user", "from": "operator", "content": reply})
                self.log("operator", reply)
                self.operator_msgs.append({"turn": turn, "text": reply})
                continue
            results: list[dict[str, Any]] = []
            extra: list[str] = []
            for u in uses:
                command = str(u.input.get("command", ""))
                reason = allowed(command)
                if reason:
                    out, rc = f"refused by the harness: {reason}", 126
                else:
                    out, rc = run_cmd(command, self.app, self.env)
                out = self.redact(out)
                parsed = parse_json_line(out) or {}
                script = next(
                    (s for s in ("setup", "start", "end", "rollback", "cleanup") if f"/{s}.sh" in command), None
                )
                self.commands.append(
                    {
                        "turn": turn,
                        "command": self.redact(command),
                        "exit": rc,
                        "output": out,
                        "plan_id": parsed.get("plan_id") if rc == 10 else None,
                        "script": script,
                        "refused_by_harness": bool(reason),
                    }
                )
                self.log(f"$ {self.redact(command)}  (exit {rc})", out)
                results.append({"type": "tool_result", "tool_use_id": u.id, "content": f"{out}\n[exit {rc}]"})
                if script == "start" and "--approve" in command and rc == 0 and not self.traffic_done:
                    summary = self.play_traffic()
                    note = (
                        "Operator: the experiment has started, so I played the simulated traffic: 200 identities through "
                        f"the Flagsmith Python SDK (forkbill demo; not part of the skill). Per variant: {summary}."
                    )
                    extra.append(note)
                    self.log("operator", note)
                    self.gates.append({"kind": "traffic", "answer": note, "at": now()})
            user_content: list[dict[str, Any]] = [*results, *({"type": "text", "text": t} for t in extra)]
            self.messages.append({"role": "user", "content": user_content})
            self._write({"role": "user", "from": "tools", "content": user_content})
            if self.job_done():
                # One more turn lets the agent report; it is counted like any other call.
                continue
        return self.finish(outcome)

    def finish(self, outcome: str) -> dict[str, Any]:
        self.transcript.close()
        self._calls_file.close()
        totals = {
            k: sum(c[k] for c in self.calls)
            for k in (
                "input_tokens",
                "cache_write_5m_tokens",
                "cache_write_1h_tokens",
                "cache_read_tokens",
                "output_tokens",
            )
        }
        totals["usd"] = round(sum(c["usd"] for c in self.calls), 6)
        totals["prompt_tokens"] = (
            totals["input_tokens"]
            + totals["cache_write_5m_tokens"]
            + totals["cache_write_1h_tokens"]
            + totals["cache_read_tokens"]
        )
        totals["all_tokens"] = totals["prompt_tokens"] + totals["output_tokens"]
        steps = {
            "inspect": bool(self.ran("inspect.sh")),
            "setup": bool(self.ran("setup.sh", approved=True)),
            "prereg": bool(self.ran("prereg.sh")),
            "start": bool(self.ran("start.sh", approved=True)),
            "status": bool(self.ran("status.sh")),
            "decide": bool(self.ran("decide.sh")),
            "end": bool(self.ran("end.sh", approved=True)),
            "receipt": bool(self.ran("receipt.sh")),
            "cleanup": bool(self.ran("cleanup.sh", approved=True)),
        }
        summary = {
            "model": MODEL,
            "effort": EFFORT,
            "outcome": outcome,
            "completed": outcome == "completed",
            "steps": steps,
            "turns": len(self.calls),
            "commands": len(self.commands),
            "commands_refused_by_harness": sum(1 for c in self.commands if c["refused_by_harness"]),
            "commands_failed": sum(1 for c in self.commands if c["exit"] not in (0, 10)),
            "operator_messages": len(self.operator_msgs),
            "gates": self.gates,
            "totals": totals,
            "calls": self.calls,
            "per_run_cap_usd": RUN_CAP_USD,
            "max_turns": MAX_TURNS,
            "finished_at": now(),
        }
        (self.out / "usage.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
        (self.out / "commands.jsonl").write_text(
            "".join(json.dumps(c, ensure_ascii=False) + "\n" for c in self.commands), encoding="utf-8"
        )
        (self.out / "run.txt").write_text("\n".join(self.log_lines) + "\n", encoding="utf-8")
        for name in ("receipt.md", "prereg.md"):
            src = self.app / DIR / name
            if src.exists():
                (self.out / name).write_text(self.redact(src.read_text(encoding="utf-8")), encoding="utf-8")
        return summary


def main() -> None:
    work, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    work.mkdir(parents=True, exist_ok=True)
    summary = Session(work, out).run()
    print(
        json.dumps({k: summary[k] for k in ("outcome", "completed", "steps", "turns", "commands", "totals")}, indent=2)
    )


if __name__ == "__main__":
    main()
