# ruff: noqa: E501
"""Count what the demo run put in an agent's context, with real tokenizers, offline.

    uv run --with tiktoken python skills/flagsmith-flag-hygiene/demo/count_tokens.py

Reads SKILL.md and demo/steps.jsonl (written by run-demo.sh) and writes demo/tokens.json and
demo/tokens.md. Counted for the skill run: SKILL.md (loaded on use), and for every step the command
run-demo.sh ran (what an agent would write) plus everything it printed (what the agent would read).
Counted for the naive run: every plain CLI command and its full output, plus writing a receipt by
hand (counted as the skill's receipt without its call log). Not counted in either: seeding the
project, the operator's answers at the gates and the stand-in code change.
"""

from __future__ import annotations

import json
from pathlib import Path

import tiktoken

HERE = Path(__file__).resolve().parent
SKILL = HERE.parent / "SKILL.md"
ENCODINGS = ("cl100k_base", "o200k_base")
# The same count for the demo before it had the pull request path (commit 58e662e: archive and
# receipt only, the code change for new_pricing left to a person). Kept to compare, not recomputed.
PREVIOUS = {"skill": 2822, "skill_md": 1545, "naive": 3444, "saving_pct": 18.1}


def main() -> None:
    encs = {name: tiktoken.get_encoding(name) for name in ENCODINGS}

    def n(text: str) -> dict[str, int]:
        return {name: len(enc.encode(text)) for name, enc in encs.items()}

    def add(a: dict[str, int], b: dict[str, int]) -> dict[str, int]:
        return {k: a.get(k, 0) + b.get(k, 0) for k in ENCODINGS}

    skill_md = SKILL.read_text()
    front = skill_md.split("---")[1]
    meta = "\n".join(line for line in front.splitlines() if line.startswith(("name:", "description:")))
    steps = [json.loads(line) for line in (HERE / "steps.jsonl").read_text().split("\n") if line.strip()]

    rows: list[dict[str, object]] = []
    for kind in ("transcript", "naive"):
        for s in (x for x in steps if x["kind"] == kind):
            rows.append(
                {
                    "run": "skill" if kind == "transcript" else "naive",
                    "title": s["title"],
                    "exit": s["exit"],
                    "command": n(s["command"]),
                    "output": n(s["stdout"] + s["stderr"]),
                }
            )
    receipt = (HERE / "receipt.md").read_text().split("## Flagsmith CLI calls")[0]
    rows.append({"run": "naive", "title": "write a receipt by hand", "exit": 0, "command": n(receipt), "output": n("")})

    def total(run: str, part: str | None = None) -> dict[str, int]:
        t = {k: 0 for k in ENCODINGS}
        for r in rows:
            if r["run"] != run:
                continue
            for p in ("command", "output") if part is None else (part,):
                t = add(t, r[p])  # type: ignore[arg-type]
        return t

    fixed = {"metadata (name + description)": n(meta), "SKILL.md (whole file, on use)": n(skill_md)}
    skill_steps = total("skill")
    skill_all = add(skill_steps, fixed["SKILL.md (whole file, on use)"])
    naive_all = total("naive")
    c = "cl100k_base"
    summary = {
        "tokenizers": list(ENCODINGS),
        "fixed": fixed,
        "skill": {
            "commands": total("skill", "command"),
            "outputs": total("skill", "output"),
            "steps": skill_steps,
            "with_skill_md": skill_all,
        },
        "naive": {"commands": total("naive", "command"), "outputs": total("naive", "output"), "total": naive_all},
        "saving_pct": round((1 - skill_all[c] / naive_all[c]) * 100, 1),
        "previous_cl100k_base": PREVIOUS,
        "rows": rows,
    }
    (HERE / "tokens.json").write_text(json.dumps(summary, indent=2) + "\n")

    lines = [
        "# Token counts for the demo run",
        "",
        f"Counted with tiktoken `{c}` (and `o200k_base` in brackets) by `count_tokens.py`, from",
        "`steps.jsonl`: every command `run-demo.sh` ran (what an agent following SKILL.md would write) and",
        "everything it printed (what that agent would read), exactly as in the transcripts. Eight flags;",
        "the job now includes removing `new_pricing`'s dead branch, its pull request (to a local bare",
        "remote through `gh-stub.sh`, not GitHub) and archiving it after the merge. The naive run does the",
        "same with plain commands and writes the PR body by hand.",
        "",
        "| | skill | naive (plain CLI, full JSON) |",
        "|---|---:|---:|",
        f"| Commands (an agent would write) | {summary['skill']['commands'][c]:,} | {summary['naive']['commands'][c]:,} |",
        f"| Output (an agent would read) | {summary['skill']['outputs'][c]:,} | {summary['naive']['outputs'][c]:,} |",
        f"| SKILL.md, loaded on use | {fixed['SKILL.md (whole file, on use)'][c]:,} | - |",
        f"| **Whole job** | **{skill_all[c]:,}** [{skill_all['o200k_base']:,}] | **{naive_all[c]:,}** [{naive_all['o200k_base']:,}] |",
        "",
        f"Saving: {summary['saving_pct']}% with `{c}`. Always in context (name + description): "
        f"{fixed['metadata (name + description)'][c]} tokens.",
        "",
        f"Before the pull request path (commit 58e662e, `{c}`): skill {PREVIOUS['skill']:,} (SKILL.md "
        f"{PREVIOUS['skill_md']:,}), naive {PREVIOUS['naive']:,}, saving {PREVIOUS['saving_pct']}%. That job "
        "stopped at the archive; the code change for `new_pricing` was left to a person.",
        "",
        "## Every step of the skill run",
        "",
        "| Step | exit | command | output |",
        "|---|---:|---:|---:|",
    ]
    for r in rows:
        if r["run"] == "skill":
            lines.append(f"| {r['title']} | {r['exit']} | {r['command'][c]:,} | {r['output'][c]:,} |")  # type: ignore[index]
    lines += ["", "## Every step of the naive run", "", "| Step | exit | command | output |", "|---|---:|---:|---:|"]
    for r in rows:
        if r["run"] == "naive":
            lines.append(f"| {r['title']} | {r['exit']} | {r['command'][c]:,} | {r['output'][c]:,} |")  # type: ignore[index]
    (HERE / "tokens.md").write_text("\n".join(lines) + "\n")
    print("\n".join(lines[:20]))


if __name__ == "__main__":
    main()
