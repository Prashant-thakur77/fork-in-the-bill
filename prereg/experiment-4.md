# Pre-registration: experiment 4 (experiment 1's question on bigger fixes)

Status: registered. This file is hashed in `prereg/HASHES.txt` and tagged `prereg-exp4` before the first task of the run. It is never edited after the tag; any change goes in `prereg/experiment-4-amendment-<n>.md`.

## Why a fourth experiment

Experiments 1 and 3 found that moving the worker lane from Claude Sonnet 5.5 to Claude Haiku 5.5 roughly halved the cost per solved task, with a solve-rate drop inside the margin. Both used a difficulty stratum of small fixes: a gold patch touching at most 3 files and at most 60 changed lines. Bigger fixes are where a small worker is most likely to fall short, and where the frontier model's bill is largest. This experiment asks experiment 1's question again, with the same arms, metrics, margin and rule, on the bigger fixes that stratum left out. It was decided on 29 November after experiments 1 to 3 had ended; nothing in its design is chosen from their data except the expected effect size, used only for the power statement below.

## Hypothesis

<!-- hypothesis:start -->
On bigger bug fixes (gold patch of 4 to 6 files, or 61 to 250 changed lines), routing the agent's delegate lane to Claude Haiku 5.5 instead of Claude Sonnet 5.5 (variation lanes_v1) lowers the mean dollar cost per task (task_cost), while the solve rate (task_solved) drops by no more than 20 percentage points. Units are real SWE-bench-Live tasks not used by any earlier run, one Flagsmith identity per task.
<!-- hypothesis:end -->

## Arms

Experiment 1's arms, unchanged:

| Variation key | Main lane | Delegate lane |
|---|---|---|
| `control` (flag value) | claude-sonnet-5-5 | claude-sonnet-5-5 |
| `lanes_v1` | claude-sonnet-5-5 | claude-haiku-5-5 |

The values are `flagsmith/policies/control.json` and `flagsmith/policies/lanes_v1.json`; they differ only in `delegate.model`. Caps, prompts, tools and effort are those of experiment 1 (40 turns, $0.60 and 1,200 s per task). Bigger fixes may hit a cap more often; a task that hits a cap counts as unsolved in both arms, and the rate of cap hits per arm is reported.

As for experiment 3, the flag's environment value is set back to the `control` policy before this experiment is created (no experiment is running then, and only this project's runner reads the flag), so Flagsmith splits identities 50/50 between `control` and the `lanes_v1` variant. `lanes_v2` stays a variant at 0%.

## Units and pool

- Pool: `tasks/pools/exp4.jsonl.gz`, 200 tasks. Selection (`tasks/select_tasks.py --seed 20261127 --include-cpp --exp4-large 200`): the instances the registered stratum excluded for size and no other reason, with a gold patch of at most 6 files and at most 250 changed lines and an issue of at most 12,000 characters, disjoint from every earlier pool, in a seeded order salted `exp4`. `tasks/pools/manifest.json` records it as an amendment; every earlier pool file is unchanged.
- The pool mixes dates: 51 tasks created after 2026-07-01 (after every model's training cutoff), 71 from March to June 2026, 78 older. `created_month` and the tier are traits and are reported per arm.
- Validation is the same arm-blind gold-patch rule as before, and validated tasks are enqueued as they pass (D20).
- Identity: `swelive:<instance_id>`. Traits: repo, language, created_month, gold_files, gold_lines.
- N: every valid task in the pool, expected about 110 to 120 (about 55 to 60 per arm).

## Metrics, decision rule, exclusions and stopping

All exactly as in `prereg/experiment-1.md`: `task_cost` (mean, primary), `task_solved` (occurrence, guardrail), `task_turns` and `task_seconds` (informational); ship `lanes_v1` only if Flagsmith reports a chance to beat control of at least 95% on `task_cost`, our Beta(1,1) posterior gives P(Δsolve > −m) ≥ 0.90 with m = 20 percentage points, and Flagsmith does not report `task_solved` as losing. Infrastructure failures are retried once, then excluded and listed; agent failures are never excluded.

Stopping: the run continues until every task in the pool is done, excluded or invalid, or until the experiment's spend cap of $14 (`BUDGET_USD_EXP4`, enforced by `harness/budget.py`) is reached, whichever comes first. The cap does not look at results. If it stops the run early, the analysis uses every finished task and says so; if fewer than 50 tasks per arm finish, Flagsmith reports no verdict and the rule keeps `control` by its own terms.

The decision is applied in Flagsmith by `analysis/decide.py` (D30). If the rule ships `lanes_v1`, the experiment is ended with `lanes_v1` as the rollout decision; otherwise with `control`, and the `lanes_v1` policy is then restored as the flag's own value as it was before this experiment.

## What the result means

If the rule ships `lanes_v1`, the saving from experiment 1 extends to bigger fixes. If it keeps `control`, the cheaper worker is shown not to pay on bigger fixes at this margin, which narrows where experiment 1's result applies. Either way the result is published in full. Experiment 1's and experiment 3's decisions are unchanged by it.

## Power

From `analysis/power.py` seeded with experiment 1's 145 tasks (`analysis/out/power-exp2/power.json`), 2000 simulations, seed 20260202. At 55 tasks per arm: a 37% cut in mean cost is detected with 80% power; a solve-rate drop of about 22 points is detected with 80% power; and if `lanes_v1` truly solves as many tasks as control, rule 2 passes 80% of the time. These figures come from small fixes; bigger fixes probably cost more and vary more, so the real power on cost may be lower than stated.
