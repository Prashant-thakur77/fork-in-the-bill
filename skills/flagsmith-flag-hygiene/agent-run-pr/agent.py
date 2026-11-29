# ruff: noqa: E501
"""A real agent session of the flag-hygiene skill's whole job, pull request path included.

    env -i HOME="$HOME" PATH="$PATH" bash -c 'set -a; . selfhost/.state/credentials.env; set +a;
        .venv/bin/python skills/flagsmith-flag-hygiene/agent-run-pr/agent.py <workdir> <outdir>'

The harness of ../agent-run/agent.py (model, prompt caching, pricing, budget ledger, allowlist,
redaction, records), pointed at the job demo/run-demo.sh does: the same eight flags (`dark_mode`
with a segment override), the same application repository, pushed to a local bare git remote, and
demo/gh-stub.sh as `gh`, so the pull request stays on this machine. What changes here:

- a second tool, `write_file`, so the agent can make the code edit itself (any path in the
  repository except .git and .agents; pr.sh is what refuses an edit outside the code sites);
- `git pull` is allowed;
- the operator also answers the pull request gate (yes, `--by "demo operator"`), and once the
  agent stops after opening the PR, the harness merges it as the reviewer (`gh pr merge` on the
  stub) and says so; that is written to the transcript as an operator message;
- the job is done when the flag from the PR is archived after the merge and the receipt is
  committed; the per-run cap is $0.10.
"""

from __future__ import annotations

import importlib.util
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
_spec = importlib.util.spec_from_file_location("hygiene_agent", HERE.parent / "agent-run" / "agent.py")
assert _spec and _spec.loader
base: Any = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(base)

DIR = "flag-hygiene/agent"
base.DIR = DIR
base.RUN_CAP_USD = 0.10
base.ALLOWED_GIT.add("pull")
base.TASK = f"""You are working in an application repository (your current directory). The skill is installed at
`{base.SKILL_IN_APP}`, so `<skill>` is that path. Use `<dir>` = `{DIR}`.

The human (the operator) has agreed the following with you:
- clean up the stale flags in this Flagsmith project's current environment, as SKILL.md describes,
  including step 4 for any flag that code still reads but that is fully rolled out
- the flags in this project were all created today, so pass `--min-age-days 0` to the inventory (the
  operator's choice for this run; every other rule stays as SKILL.md says)
- the environment counts as production, so a Flagsmith change needs the environment's name typed by the operator
- a reviewer merges pull requests; the operator tells you when one is merged

Do the whole job in SKILL.md, ending with the receipt committed to the repository. Do not roll anything back.
Your tools: `bash`, which runs in the repository root and accepts only the skill's scripts, `flagsmith`,
`jq`, `cat`, `ls` and `git` (grep, add, commit, log, status, show, diff, pull); and `write_file`, which
replaces a file's contents. When a step needs the human, stop and ask; the operator will answer."""

base.SEED = base.SEED.replace(
    'seed feature create dark_mode --description "Dark theme" --enabled\n',
    'seed feature create dark_mode --description "Dark theme" --enabled\n'
    'seed segment create beta_users --rules \'{"type":"ALL","rules":[{"type":"ANY","conditions":[{"operator":"EQUAL","property":"plan","value":"beta"}]}]}\'\n'
    "seed flag update dark_mode --disable --segment beta_users --yes\n",
)
assert "beta_users" in base.SEED

base.TOOLS = [
    *base.TOOLS,
    {
        "name": "write_file",
        "description": "Replace the contents of a file in the repository. `path` is relative to the repository root.",
        "input_schema": {
            "type": "object",
            "properties": {"path": {"type": "string"}, "content": {"type": "string"}},
            "required": ["path", "content"],
        },
    },
]

PRICING = """def table(flags):
    if flags.get_feature_value("new_pricing") == "new":
        return ["Starter 9", "Team 29", "Scale 99"]
    return ["Basic 10", "Pro 30"]


def heading(flags):
    return "New pricing" if flags.get_feature_value("new_pricing") == "new" else "Pricing"
"""
WORK: Path = Path(".")
_tool_env = base.tool_env


def tool_env() -> dict[str, str]:
    env = _tool_env()
    env["PATH"] = f"{WORK / 'bin'}:{env['PATH']}"
    env["GH_STUB_DIR"] = str(WORK / "gh")
    env["GH_STUB_REMOTE"] = str(WORK / "remote.git")
    return env


def setup_app(work: Path, env: dict[str, str]) -> Path:
    """The demo's repository: the skill installed, src/ui.py and src/pricing.py, pushed to a bare remote."""
    subprocess.run(["bash", "-c", base.SEED], env=env, check=True)
    (work / "bin").mkdir(parents=True, exist_ok=True)
    gh = work / "bin" / "gh"
    gh.write_bytes((base.SKILL_SRC / "demo" / "gh-stub.sh").read_bytes())
    gh.chmod(0o755)
    app, remote = work / "app", work / "remote.git"
    for p in (app, remote, work / "gh"):
        if p.exists():
            base.shutil.rmtree(p)
    (app / "src").mkdir(parents=True)
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(remote)], check=True)
    git = ["git", "-C", str(app)]
    subprocess.run([*git, "init", "-q", "-b", "main"], check=True)
    subprocess.run([*git, "config", "user.name", base.OPERATOR], check=True)
    subprocess.run([*git, "config", "user.email", "operator@example.invalid"], check=True)
    base.shutil.copytree(
        base.SKILL_SRC,
        app / base.SKILL_IN_APP,
        ignore=base.shutil.ignore_patterns("demo", "agent-run", "agent-run-pr", "__pycache__"),
    )
    (app / "src" / "ui.py").write_text(
        'def theme(flags):\n    return "dark" if flags.is_feature_enabled("dark_mode") else "light"\n', encoding="utf-8"
    )
    (app / "src" / "pricing.py").write_text(PRICING, encoding="utf-8")
    subprocess.run([*git, "add", "-A"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "App with the skill installed"], check=True)
    subprocess.run([*git, "remote", "add", "origin", str(remote)], check=True)
    subprocess.run([*git, "push", "-q", "-u", "origin", "main"], check=True, env=env)
    return app


base.tool_env = tool_env
base.setup_app = setup_app


def write_file(app: Path, path: str, content: str) -> tuple[str, int]:
    rel = Path(path)
    if rel.is_absolute() or ".." in rel.parts or not rel.parts or rel.parts[0] in {".git", ".agents"}:
        return "refused by the harness: write_file only writes inside the repository, outside .git and .agents", 126
    target = app / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(content, encoding="utf-8")
    return f"wrote {len(content.encode())} bytes to {path}", 0


class Session(base.Session):
    merged = False

    def pr_opened(self) -> bool:
        return bool(self.ran("pr.sh", approved=True))

    def job_done(self) -> bool:
        if not self.merged:
            return False
        archived = [c for c in self.ran("archive.sh", approved=True) if "new_pricing" in c["output"]]
        if not archived:
            return False
        after = self.commands[self.commands.index(archived[-1]) + 1 :]
        receipt = [i for i, c in enumerate(after) if "receipt.sh" in c["command"] and c["exit"] == 0]
        return bool(receipt) and any("git commit" in c["command"] and c["exit"] == 0 for c in after[receipt[0] :])

    def operator_reply(self) -> str | None:
        plan = self.pending_plan()
        if plan is not None and plan["script"] == "pr":
            answer = f'Yes, I approve plan {plan["plan_id"]} as shown. Pass --by "{base.OPERATOR}".'
            self.gates.append(
                {
                    "kind": "plan_approval",
                    "plan_id": plan["plan_id"],
                    "script": "pr",
                    "answer": answer,
                    "at": base.now(),
                }
            )
            return answer
        if plan is None and self.pr_opened() and not self.merged:
            merge = subprocess.run(
                ["gh", "pr", "merge", "1"], cwd=self.app, env=self.env, capture_output=True, text=True
            )
            if merge.returncode != 0:
                raise RuntimeError(f"the reviewer's merge failed: {merge.stderr.strip()}")
            self.merged = True
            answer = "The reviewer has merged the pull request. Carry on with the job."
            self.gates.append({"kind": "pr_merged", "answer": answer, "at": base.now()})
            return answer
        if plan is not None:
            return super().operator_reply()
        # A longer job than ../agent-run's, so up to five nudges instead of three.
        if self.nudges < 5:
            self.nudges += 1
            answer = "Carry on with the next step of the job in SKILL.md. Everything in the task is agreed; ask me only at a gate."
            self.gates.append({"kind": "nudge", "answer": answer, "at": base.now()})
            return answer
        return None

    def _run(self) -> dict[str, Any]:
        outcome = "turn_cap"
        for turn in range(1, base.MAX_TURNS + 1):
            try:
                resp = self.call_model(turn)
            except base.budget_mod.BudgetExceeded as exc:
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
                if u.name == "write_file":
                    path = str(u.input.get("path", ""))
                    command = f"write_file {path}"
                    out, rc = write_file(self.app, path, str(u.input.get("content", "")))
                    reason = "write_file refused" if rc == 126 else None
                    self.log(f"write_file {path}  (exit {rc})", str(u.input.get("content", "")))
                else:
                    command = str(u.input.get("command", ""))
                    reason = base.allowed(command)
                    if reason:
                        out, rc = f"refused by the harness: {reason}", 126
                    else:
                        out, rc = base.run_cmd(command, self.app, self.env)
                    self.log(f"$ {self.redact(command)}  (exit {rc})", self.redact(out))
                out = self.redact(out)
                parsed = base.parse_json_line(out) or {}
                script = next((s for s in ("archive", "rollback", "pr") if f"/{s}.sh" in command), None)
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
                results.append({"type": "tool_result", "tool_use_id": u.id, "content": f"{out}\n[exit {rc}]"})
            self.messages.append({"role": "user", "content": results})
            self._write({"role": "user", "from": "tools", "content": results})
        return self.finish(outcome)

    def finish(self, outcome: str) -> dict[str, Any]:
        summary = super().finish(outcome)
        pr = self.ran("pr.sh", approved=True)
        after_merge = [c for c in self.ran("archive.sh", approved=True) if "new_pricing" in c["output"]]
        summary["steps"].update(
            {
                "sites": bool(self.ran("sites.sh")),
                "code_edit": bool(self.ran("write_file")),
                "pr_plan": any("pr.sh" in c["command"] and c["exit"] == 10 for c in self.commands),
                "pr_opened": bool(pr),
                "pr_merged_by_reviewer": self.merged,
                "archived_after_merge": bool(after_merge),
            }
        )
        summary["pr"] = (base.parse_json_line(pr[-1]["output"]) or {}).get("pr") if pr else None
        stub = WORK / "gh" / "1.json"
        if stub.exists():
            branch = json.loads(stub.read_text())["headRefName"]
            summary["pr_files"] = subprocess.run(
                ["git", "--git-dir", str(WORK / "remote.git"), "diff", "--name-only", f"{branch}~1", branch],
                capture_output=True,
                text=True,
            ).stdout.split()
        summary["completed"] = outcome == "completed"
        (self.out / "usage.json").write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")
        body = self.app / DIR / "pr-body.md"
        if body.exists():
            (self.out / "pr-body.md").write_text(self.redact(body.read_text(encoding="utf-8")), encoding="utf-8")
        return summary


def main() -> None:
    global WORK
    WORK = Path(sys.argv[1]).resolve()
    out = Path(sys.argv[2]).resolve()
    WORK.mkdir(parents=True, exist_ok=True)
    summary = Session(WORK, out).run()
    print(
        json.dumps(
            {
                k: summary[k]
                for k in ("outcome", "completed", "steps", "archived", "verify_ok", "turns", "commands", "pr", "totals")
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
