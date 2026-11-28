"""Count what the demo run put in an agent's context, with real tokenizers, offline.

    uv run --with tiktoken python skills/flagsmith-preregistered-rollout/demo/count_tokens.py

Reads SKILL.md and demo/steps.jsonl (written by run-demo.sh) and writes demo/tokens.json and
demo/tokens.md. Counted for the skill run: the name and description (loaded at startup), SKILL.md
(loaded on use), and for every step the command run-demo.sh ran (what an agent would write) plus
everything it printed (what the agent would read). Counted for the naive run: every plain CLI
command and its full output, plus writing the pre-registration and a receipt by hand (counted as
the skill's prereg.md and the receipt's summary without its call log and cleanup plan). Not
counted in either: the operator's answers at the gates, the simulated traffic, the stand-in code
change, and any help text or docs a plain run would need to find the endpoints.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import tiktoken

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent / "SKILL.md"
ENCODINGS = ("cl100k_base", "o200k_base")
PHASES = [
    ("1", "Inspect"),
    ("2", "Flag, variant, metrics"),
    ("3", "Pre-register"),
    ("4", "Create and start"),
    ("5", "Progress / results"),
    ("6", "Apply the rule"),
    ("7", "End with the rollout decision + verify"),
    ("8", "Receipt"),
    ("9", "Rollback ready (dry run)"),
    ("10", "Cleanup: archive the flag once the code stops reading it"),
    ("11", "Final receipt"),
]


def main() -> None:
    encs = {name: tiktoken.get_encoding(name) for name in ENCODINGS}

    def n(text: str) -> dict[str, int]:
        return {name: len(enc.encode(text)) for name, enc in encs.items()}

    def add(a: dict[str, int], b: dict[str, int]) -> dict[str, int]:
        return {k: a.get(k, 0) + b.get(k, 0) for k in ENCODINGS}

    skill_md = SKILL.read_text()
    front = skill_md.split("---")[1]
    meta = "\n".join(line for line in front.splitlines() if line.startswith(("name:", "description:")))
    steps = [json.loads(line) for line in (HERE / "steps.jsonl").read_text().splitlines()]

    rows: list[dict[str, object]] = []
    for kind in ("transcript", "naive"):
        for s in (x for x in steps if x["kind"] == kind):
            cmd, out = n(s["command"]), n(s["stdout"] + s["stderr"])
            phase = re.match(r"(\d+)", s["title"])
            rows.append(
                {
                    "run": "skill" if kind == "transcript" else "naive",
                    "phase": phase.group(1) if phase else "?",
                    "title": s["title"],
                    "exit": s["exit"],
                    "command": cmd,
                    "output": out,
                }
            )
    receipt = (HERE / "receipt.md").read_text().split("## Cleanup plan")[0]
    by_hand = [
        ("3", "write prereg.md by hand", n((HERE / "prereg.md").read_text())),
        ("8", "write a receipt by hand (summary, no cleanup plan or call log)", n(receipt)),
    ]
    for phase, title, count in by_hand:
        rows.append({"run": "naive", "phase": phase, "title": title, "exit": 0, "command": count, "output": n("")})

    def total(run: str, part: str | None = None, phase: str | None = None) -> dict[str, int]:
        t = {k: 0 for k in ENCODINGS}
        for r in rows:
            if r["run"] != run or (phase is not None and r["phase"] != phase):
                continue
            for p in ("command", "output") if part is None else (part,):
                t = add(t, r[p])  # type: ignore[arg-type]
        return t

    fixed = {"metadata (name + description)": n(meta), "SKILL.md (whole file, on use)": n(skill_md)}
    refs = {p.name: n(p.read_text()) for p in sorted((HERE.parent / "references").glob("*.md"))}
    skill_steps = total("skill")
    skill_all = add(skill_steps, fixed["SKILL.md (whole file, on use)"])
    naive_all = total("naive")
    summary = {
        "tokenizers": list(ENCODINGS),
        "fixed": fixed,
        "references_on_demand_not_loaded_in_demo": refs,
        "skill": {
            "commands": total("skill", "command"),
            "outputs": total("skill", "output"),
            "steps": skill_steps,
            "with_skill_md": skill_all,
        },
        "naive": {"commands": total("naive", "command"), "outputs": total("naive", "output"), "total": naive_all},
        "phases": {
            f"{num}. {name}": {"skill": total("skill", phase=num), "naive": total("naive", phase=num)}
            for num, name in PHASES
        },
        "rows": rows,
    }
    (HERE / "tokens.json").write_text(json.dumps(summary, indent=2) + "\n")

    c = "cl100k_base"
    lines = [
        "# Token counts for the demo run",
        "",
        f"Counted with tiktoken `{c}` (and `o200k_base` in brackets) by `count_tokens.py`, from",
        "`steps.jsonl`: every command `run-demo.sh` ran (what an agent following SKILL.md would write) and",
        "everything it printed (what that agent would read), exactly as in the transcripts.",
        "",
        "| | skill | naive (plain CLI, full JSON) |",
        "|---|---:|---:|",
        f"| Commands (an agent would write) | {summary['skill']['commands'][c]:,} "
        f"| {summary['naive']['commands'][c]:,} |",
        f"| Output (an agent would read) | {summary['skill']['outputs'][c]:,} | {summary['naive']['outputs'][c]:,} |",
        f"| SKILL.md, loaded on use | {fixed['SKILL.md (whole file, on use)'][c]:,} | - |",
        f"| **Whole job** | **{skill_all[c]:,}** [{skill_all['o200k_base']:,}] "
        f"| **{naive_all[c]:,}** [{naive_all['o200k_base']:,}] |",
        "",
        f"Always in context (name + description): {fixed['metadata (name + description)'][c]} tokens. "
        "Loaded only after a failure, not in this run: "
        + ", ".join(f"`references/{k}` {v[c]:,}" for k, v in refs.items())
        + ".",
        "",
        "## By phase",
        "",
        "| Phase | skill | naive |",
        "|---|---:|---:|",
    ]
    for key, v in summary["phases"].items():
        lines.append(f"| {key} | {v['skill'][c]:,} | {v['naive'][c]:,} |")
    lines += ["", "## Every step of the skill run", "", "| Step | exit | command | output |", "|---|---:|---:|---:|"]
    for r in rows:
        if r["run"] == "skill":
            lines.append(f"| {r['title']} | {r['exit']} | {r['command'][c]:,} | {r['output'][c]:,} |")  # type: ignore[index]
    lines += ["", "## Every step of the naive run", "", "| Step | exit | command | output |", "|---|---:|---:|---:|"]
    for r in rows:
        if r["run"] == "naive":
            lines.append(f"| {r['title']} | {r['exit']} | {r['command'][c]:,} | {r['output'][c]:,} |")  # type: ignore[index]
    (HERE / "tokens.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines[:14]))


if __name__ == "__main__":
    main()
