"""Recompute the headline figures from the raw task logs, without the analysis code, and compare.

Plain Python and the standard library only: one row per identity (its last attempt, by attempt
then finished_at), an identity excluded if exclusions.jsonl lists it or its kept attempt ended in
an infrastructure error (the rule in analysis/analyse.py and the registrations). Prints a
Markdown table and exits 1 if any figure differs from analysis/out/numbers.json.

Usage: python -m tools.recompute_headline [--summary FILE]
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
EXPS = ("exp1", "exp2", "exp3")


def rows(path: Path) -> list[dict]:
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").split("\n") if line.strip()]


def arms(exp: str) -> dict[str, dict[str, float]]:
    tasks = rows(ROOT / "runs" / exp / "tasks.jsonl")
    excluded = {e["identity"] for e in rows(ROOT / "runs" / exp / "exclusions.jsonl")}
    kept: dict[str, dict] = {}
    for t in tasks:
        key = (t.get("attempt") or 0, t.get("finished_at") or "")
        cur = kept.get(t["identity"])
        if cur is None or key > ((cur.get("attempt") or 0), cur.get("finished_at") or ""):
            kept[t["identity"]] = t
    out: dict[str, dict[str, float]] = {}
    for t in kept.values():
        if t["identity"] in excluded or t.get("outcome") == "infra_error":
            continue
        a = out.setdefault(t["variant"], {"n": 0, "solves": 0, "usd": 0.0})
        a["n"] += 1
        a["solves"] += 1 if t.get("solved") else 0
        a["usd"] += float(t.get("usd") or 0.0)
    for a in out.values():
        a["cost_mean"] = a["usd"] / a["n"]
        a["cost_per_solve"] = a["usd"] / a["solves"] if a["solves"] else float("nan")
        a["solve_rate"] = a["solves"] / a["n"]
    return out


def main() -> int:
    numbers = json.loads((ROOT / "analysis" / "out" / "numbers.json").read_text(encoding="utf-8"))
    lines = [
        "| Experiment | Arm | n | Solves | Mean cost | Cost per solved task | Solve rate | Matches numbers.json |",
        "|---|---|---|---|---|---|---|---|",
    ]
    bad = 0
    for exp in EXPS:
        if exp not in numbers:
            continue
        mine = arms(exp)
        for arm, v in sorted(mine.items(), key=lambda kv: (kv[0] != "control", kv[0])):
            pub = numbers[exp]["arms"][arm]
            ok = (
                v["n"] == pub["n_analysed"]
                and v["solves"] == pub["solves"]
                and abs(v["cost_mean"] - pub["cost_mean"]) < 5e-7
                and abs(v["cost_per_solve"] - pub["cost_per_solve"]) < 5e-7
            )
            bad += 0 if ok else 1
            lines.append(
                f"| {exp} | {arm} | {v['n']} | {v['solves']} | ${v['cost_mean']:.4f} | ${v['cost_per_solve']:.4f} "
                f"| {v['solve_rate'] * 100:.1f}% | {'yes' if ok else 'NO'} |"
            )
        treat = numbers[exp]["delta"]["treatment"]
        c, t = mine["control"], mine[treat]
        d = {
            "cost_mean_pct": (t["cost_mean"] / c["cost_mean"] - 1) * 100,
            "cost_per_solve_pct": (t["cost_per_solve"] / c["cost_per_solve"] - 1) * 100,
            "solve_rate_pp": (t["solve_rate"] - c["solve_rate"]) * 100,
        }
        for k, val in d.items():
            ok = abs(val - numbers[exp]["delta"][k]) < 5e-6
            bad += 0 if ok else 1
            lines.append(f"| {exp} | delta {k} | | | | | {val:+.1f} | {'yes' if ok else 'NO'} |")
    table = "\n".join(lines)
    print(table)
    if "--summary" in sys.argv:
        with open(sys.argv[sys.argv.index("--summary") + 1], "a", encoding="utf-8") as f:
            f.write("\n### Headline figures recomputed from the raw task logs\n\n" + table + "\n")
    print(f"\n{'all figures match' if not bad else f'{bad} figure(s) differ'}")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
