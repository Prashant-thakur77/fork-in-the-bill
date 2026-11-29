import type { ReactNode } from "react";
import { fig } from "./sources";
import { repo } from "./data";

// What a reader has to keep in mind next to experiments 4 and 5's figures, in one place so the
// results page, the board and the home page say the same thing. Every figure is a numbers.json key.

const range = (exp: string, key: string) => (
  <>
    {fig(`${exp}.delta.${key}.0`)} to {fig(`${exp}.delta.${key}.1`)}
  </>
);

/** The caveats of a decided experiment, as short sentences; empty for an experiment without any listed here. */
export function caveatsOf(exp: string): { tag: string; text: ReactNode }[] {
  const n = repo.numbers;
  if (exp === "exp4" && n?.exp4) {
    const out: { tag: string; text: ReactNode }[] = [
      {
        tag: "Wide interval",
        text: (
          <>
            The solve-rate interval runs from {range("exp4", "solve_rate_ci")}, so a small loss on bigger fixes is not ruled out.
            {n.exp4.delta.cost_per_solve_pct_ci[1] >= 0 ? (
              <>
                {" "}
                The cost-per-solved-task interval, {range("exp4", "cost_per_solve_pct_ci")}, reaches zero; the registered cost metric, mean cost per task, is clear of
                it ({range("exp4", "cost_mean_pct_ci")}).
              </>
            ) : null}
          </>
        ),
      },
      {
        tag: "Interrupted run",
        text: <>AWS reclaimed the run's spot machine partway through. It resumed from a backup, the few tasks in the gap were retried under the registered rule, and the routing configuration was the same before and after.</>,
      },
    ];
    return out;
  }
  if (exp === "exp5" && n?.exp5) {
    return [
      {
        tag: "Narrow pass",
        text: (
          <>
            The solve-rate condition passed narrowly: P(drop within margin) {fig("exp5.delta.p_solve_drop_within_m")} against a {fig("exp5.decision.bars.guardrail_posterior")}{" "}
            bar. The solve rate changed by {fig("exp5.delta.solve_rate_pp")}, and its interval runs from {range("exp5", "solve_rate_ci")}.
          </>
        ),
      },
      {
        tag: "Reused tasks",
        text: <>The tasks are the ones experiment 3 ran, reused under fresh Flagsmith identities. The comparison inside the experiment is fair, but it is not a fresh sample, and it is not pooled with the replication.</>,
      },
    ];
  }
  return [];
}

/** The caveats as a plate beside the figures. */
export function Caveats({ exp, className = "" }: { exp: string; className?: string }) {
  const list = caveatsOf(exp);
  if (!list.length) return null;
  return (
    <ul className={`exp-caveats ${className}`.trim()} aria-label="Caveats">
      {list.map((c) => (
        <li key={c.tag} className="result-caveat">
          <b>{c.tag}.</b> {c.text}
        </li>
      ))}
    </ul>
  );
}
