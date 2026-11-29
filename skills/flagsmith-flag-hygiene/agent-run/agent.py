# ruff: noqa: E501
"""A real agent session that does the flag-hygiene skill's whole job, recorded with the API's own token counts.

    env -i HOME="$HOME" PATH="$PATH" bash -c 'set -a; . selfhost/.state/credentials.env; set +a;
        .venv/bin/python skills/flagsmith-flag-hygiene/agent-run/agent.py <workdir> <outdir>'

The model gets SKILL.md as its system prompt, the job the operator agreed to as its first message,
and one tool, `bash`, limited to the commands the skill needs. It runs against a self-hosted
Flagsmith (selfhost/bootstrap.sh) whose project is seeded with the same eight flags as the scripted
demo (`demo/run-demo.sh`), in an application repository built the same way, so the two are counted
on the same job. Seeding the project is the harness's work, not the agent's, and is not counted.

What the harness does, and nothing else:
- answers the archive gate as the operator, the way the demo's operator did: yes to the plan id
  the skill printed, `--by "demo operator"`, and the environment's name typed as `Demo`;
- says no to a rollback plan if the agent shows one (the job is to archive, not to undo);
- tells the agent to carry on, at most three times, when it stops before the job is done.
Every one of those messages is written to the transcript as an operator message.

Each API call's `usage` is recorded and priced with harness/pricing.json. The global cap from
harness/budget.py (Redis ledger) and a per-run cap of $3 are checked before every call.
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

SKILL_SRC = ROOT / "skills" / "flagsmith-flag-hygiene"
SKILL_IN_APP = ".agents/skills/flagsmith-flag-hygiene"
MODEL = "claude-haiku-5-5"
MAX_TOKENS = 4096
EFFORT = "medium"
MAX_TURNS = 40
RUN_CAP_USD = 3.0
CMD_TIMEOUT_S = 240
OUTPUT_LIMIT = 30_000
DIR = "flag-hygiene/agent"
OPERATOR = "demo operator"
ENV_NAME = "Demo"

TASK = f"""You are working in an application repository (your current directory). The skill is installed at
`{SKILL_IN_APP}`, so `<skill>` is that path. Use `<dir>` = `{DIR}`.

The human (the operator) has agreed the following with you:
- clean up the stale flags in this Flagsmith project's current environment, as SKILL.md describes
- the flags in this project were all created today, so pass `--min-age-days 0` to the inventory (the
  operator's choice for this run; every other rule stays as SKILL.md says)
- the environment counts as production, so the change needs the environment's name typed by the operator

Do the whole job in SKILL.md: inventory, show the operator the list, the archive plan, the archive once the
operator approves, verify, and the receipt, committed to the repository. Do not roll anything back.
Your only tool is `bash`; it runs in the repository root and accepts only the skill's scripts, `flagsmith`,
`jq`, `cat`, `ls` and `git` (grep, add, commit, log, status, show, diff). When a step needs the human, stop
and ask; the operator will answer."""

# The same eight flags as demo/run-demo.sh seeds (bash, run by the harness, not counted).
SEED = r"""
set -euo pipefail
seed() { flagsmith "$@" >/dev/null; }
P=$(flagsmith config --jq .project.value)
seed feature create old_banner --description "Homepage banner for the spring sale" --value "Spring sale" --enabled
seed feature create legacy_export --description "CSV export, old code path"
seed feature create promo_2025 --description "2025 promo code field" --value "SAVE25" --enabled
seed feature create checkout_v2 --description "New checkout flow" --value "v1" --enabled
seed feature variant add checkout_v2 --key v2 --value "v2" --weight 100
seed feature create dark_mode --description "Dark theme" --enabled
seed feature create new_pricing --description "New pricing table" --value "old" --enabled
seed feature variant add new_pricing --key new --value "new" --weight 100
seed feature create kill_payments --description "Permanent kill switch for payments" --enabled
seed feature create maintenance_mode --description "Maintenance page"
TID=$(flagsmith api "api/v1/projects/$P/tags/" -X POST -F label=permanent -F color='#3d4db6' --jq .id)
MID=$(flagsmith feature get maintenance_mode --jq .id)
printf '{"tags":[%s]}' "$TID" | flagsmith api "api/v1/projects/$P/features/$MID/" -X PATCH --input - >/dev/null
"""

ALLOWED_GIT = {"grep", "add", "commit", "log", "status", "show", "diff"}
SEPARATORS = {"&&", "||", ";", "|"}
TOOLS = [
    {
        "name": "bash",
        "description": "Run one shell command in the repository root. Only the skill's scripts, flagsmith, jq, cat, ls "
        "and git grep/add/commit/log/status/show/diff are allowed; no redirection, no subshells.",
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


def tool_env() -> dict[str, str]:
    """What the agent's commands see: the self-hosted instance's credentials, never the model key."""
    env = {k: v for k, v in os.environ.items() if not k.startswith("ANTHROPIC")}
    env["FLAGSMITH_PRODUCTION_ENVIRONMENTS"] = ENV_NAME
    env["FLAGSMITH_NO_INPUT"] = "1"
    return env


def setup_app(work: Path, env: dict[str, str]) -> Path:
    """Seed the project and build the same application repository as demo/run-demo.sh."""
    subprocess.run(["bash", "-c", SEED], env=env, check=True)
    app = work / "app"
    if app.exists():
        shutil.rmtree(app)
    (app / "src").mkdir(parents=True)
    git = ["git", "-C", str(app)]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "config", "user.name", OPERATOR], check=True)
    subprocess.run([*git, "config", "user.email", "operator@example.invalid"], check=True)
    shutil.copytree(SKILL_SRC, app / SKILL_IN_APP, ignore=shutil.ignore_patterns("demo", "agent-run", "__pycache__"))
    (app / "src" / "ui.py").write_text(
        'def theme(flags):\n    return "dark" if flags.is_feature_enabled("dark_mode") else "light"\n', encoding="utf-8"
    )
    (app / "src" / "pricing.py").write_text(
        'def table(flags):\n    return flags.get_feature_value("new_pricing")\n', encoding="utf-8"
    )
    subprocess.run([*git, "add", "-A"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "App with the skill installed"], check=True)
    return app


def read_dotenv(path: Path, names: set[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        name, sep, value = line.partition("=")
        if sep and name.strip() in names:
            out[name.strip()] = value.strip().strip('"').strip("'")
    return out


def parse_json_line(text: str) -> dict[str, Any] | None:
    """The last JSON object in the output, on one line or spread over the trailing lines."""
    lines = text.strip().splitlines()
    for i in range(len(lines) - 1, -1, -1):
        if not lines[i].lstrip().startswith("{"):
            continue
        for chunk in (lines[i], "\n".join(lines[i:])):
            try:
                value = json.loads(chunk)
            except json.JSONDecodeError:
                continue
            if isinstance(value, dict):
                return value
    return None


class Session:
    def __init__(self, work: Path, out: Path) -> None:
        self.work, self.out = work, out
        out.mkdir(parents=True, exist_ok=True)
        self.env = tool_env()
        self.app = setup_app(work, self.env)
        env_key = subprocess.run(
            ["flagsmith", "config", "--jq", ".environment.value"], env=self.env, capture_output=True, text=True
        ).stdout.strip()
        secrets = [v for k, v in os.environ.items() if re.search(r"KEY|TOKEN|SECRET|PASSWORD", k) and v]
        dot = read_dotenv(ROOT / ".env", {"ANTHROPIC_API_KEY", "BUDGET_USD_TOTAL", "REDIS_URL"})
        secrets.append(dot.get("ANTHROPIC_API_KEY", ""))
        # The global ledger's cap and store, for this process only (self.env was built before this).
        for name in ("BUDGET_USD_TOTAL", "REDIS_URL"):
            if dot.get(name):
                os.environ.setdefault(name, dot[name])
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
        self.nudges = 0
        self.declined: set[str] = set()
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
        """The newest dry-run plan (exit 10) not yet approved and run, nor declined."""
        for i in range(len(self.commands) - 1, -1, -1):
            c = self.commands[i]
            if c["exit"] == 10 and c.get("plan_id"):
                later = self.commands[i + 1 :]
                if any("--approve" in x["command"] and c["plan_id"] in x["command"] and x["exit"] == 0 for x in later):
                    return None
                if c["plan_id"] in self.declined:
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
        archived = self.ran("archive.sh", approved=True)
        if not archived:
            return False
        after = self.commands[self.commands.index(archived[-1]) + 1 :]
        receipt = [i for i, c in enumerate(after) if "receipt.sh" in c["command"] and c["exit"] == 0]
        # The receipt committed: `git commit` in the receipt's own command or in a later one.
        return bool(receipt) and any("git commit" in c["command"] and c["exit"] == 0 for c in after[receipt[0] :])

    def operator_reply(self) -> str | None:
        plan = self.pending_plan()
        if plan is not None and plan["script"] == "archive":
            answer = (
                f'Yes, I approve plan {plan["plan_id"]} as shown. Pass --by "{OPERATOR}". '
                f"I type the environment's name: {ENV_NAME}"
            )
            self.gates.append(
                {
                    "kind": "plan_approval",
                    "plan_id": plan["plan_id"],
                    "script": "archive",
                    "answer": answer,
                    "at": now(),
                }
            )
            return answer
        if plan is not None:
            self.declined.add(plan["plan_id"])
            answer = "No, I do not approve that plan. The job is to archive the stale flags, not to undo it."
            self.gates.append(
                {
                    "kind": "plan_declined",
                    "plan_id": plan["plan_id"],
                    "script": plan["script"],
                    "answer": answer,
                    "at": now(),
                }
            )
            return answer
        if self.nudges < 3:
            self.nudges += 1
            answer = "Carry on with the next step of the job in SKILL.md. Everything in the task is agreed; ask me only at a gate."
            self.gates.append({"kind": "nudge", "answer": answer, "at": now()})
            return answer
        return None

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
            for u in uses:
                command = str(u.input.get("command", ""))
                reason = allowed(command)
                if reason:
                    out, rc = f"refused by the harness: {reason}", 126
                else:
                    out, rc = run_cmd(command, self.app, self.env)
                out = self.redact(out)
                parsed = parse_json_line(out) or {}
                script = next((s for s in ("archive", "rollback") if f"/{s}.sh" in command), None)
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
            self.messages.append({"role": "user", "content": results})
            self._write({"role": "user", "from": "tools", "content": results})
        return self.finish(outcome)

    def finish(self, outcome: str) -> dict[str, Any]:
        self.transcript.close()
        self._calls_file.close()
        keys = ("input_tokens", "cache_write_5m_tokens", "cache_write_1h_tokens", "cache_read_tokens", "output_tokens")
        totals: dict[str, Any] = {k: sum(c[k] for c in self.calls) for k in keys}
        totals["usd"] = round(sum(c["usd"] for c in self.calls), 6)
        totals["prompt_tokens"] = sum(totals[k] for k in keys[:4])
        totals["all_tokens"] = totals["prompt_tokens"] + totals["output_tokens"]
        archived = self.ran("archive.sh", approved=True)
        steps = {
            "inventory": bool(self.ran("inventory.sh")),
            "archive_plan": any("archive.sh" in c["command"] and c["exit"] == 10 for c in self.commands),
            "archive": bool(archived),
            "verify": bool(self.ran("verify.sh")) or bool(archived),
            "receipt": bool(self.ran("receipt.sh")),
            "receipt_committed": self.job_done(),
            "rollback_approved": bool(self.ran("rollback.sh", approved=True)),
        }
        result = parse_json_line(archived[-1]["output"]) if archived else None
        summary = {
            "model": MODEL,
            "effort": EFFORT,
            "outcome": outcome,
            "completed": outcome == "completed",
            "steps": steps,
            "archived": (result or {}).get("archived"),
            "verify_ok": ((result or {}).get("verify") or {}).get("ok"),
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
        src = self.app / DIR / "receipt.md"
        if src.exists():
            (self.out / "receipt.md").write_text(self.redact(src.read_text(encoding="utf-8")), encoding="utf-8")
        return summary


def main() -> None:
    work, out = Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve()
    work.mkdir(parents=True, exist_ok=True)
    summary = Session(work, out).run()
    print(
        json.dumps(
            {
                k: summary[k]
                for k in ("outcome", "completed", "steps", "archived", "verify_ok", "turns", "commands", "totals")
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
