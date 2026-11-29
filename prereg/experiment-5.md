# Pre-registration: experiment 5 (is the frontier planner needed?)

Status: registered. This file is hashed in `prereg/HASHES.txt` and tagged `prereg-exp5` before the first task of the run. It is never edited after the tag; any change goes in `prereg/experiment-5-amendment-<n>.md`.

## Why a fifth experiment

Experiments 1 and 3 kept Claude Sonnet 5.5 as the planner, which reads the issue, decides and writes every edit, and moved only the worker lane to Claude Haiku 5.5. That cut the cost per solved task by about half. The next question is whether the frontier planner is needed at all: if Haiku also plans, does the bill fall further, and how many fixes are lost? This experiment compares the rolled-out winner, `lanes_v1`, with `lanes_v3`, which puts Haiku on both lanes. It was decided on 29 November after experiments 1 to 3 had ended and while experiment 4 was running.

## Hypothesis

<!-- hypothesis:start -->
Routing the agent's main (planner) lane to Claude Haiku 5.5 as well as its delegate lane (variation lanes_v3), instead of keeping Claude Sonnet 5.5 as the planner (the rolled-out lanes_v1 policy, control), lowers the mean dollar cost per task (task_cost), while the solve rate (task_solved) drops by no more than 20 percentage points. Units are the SWE-bench-Live tasks experiment 3 ran, reused under fresh Flagsmith identities.
<!-- hypothesis:end -->

## Arms

| Variation key | Main lane | Delegate lane |
|---|---|---|
| `control` (flag value: the `lanes_v1` policy) | claude-sonnet-5-5 | claude-haiku-5-5 |
| `lanes_v3` | claude-haiku-5-5 | claude-haiku-5-5 |

The values are `flagsmith/policies/lanes_v1.json` and `flagsmith/policies/lanes_v3.json`; they differ only in `main.model`, which `RoutingPolicy.clean_ab_diff` checks in `tests/unit/test_kit_policy.py`. Caps, prompts, tools and effort are those of experiment 1. The `lanes_v3` variant is added to `agent_routing` after experiment 4 has ended and before this experiment is created; the flag's own value is then the `lanes_v1` policy, as it was after experiment 3 (D31).

## Units and pool: reused tasks, not a fresh sample

- Pool: `tasks/pools/exp5.jsonl.gz`, the 123 tasks experiment 3 ran (all validated by the arm-blind gold-patch rule then), in instance-id order. `tasks/pools/manifest.json` records it as an amendment.
- **These tasks were used before.** No unused tasks remain in the registered stratum (3 left), and the bigger-fix pool is spent by experiment 4. The models do not learn between runs, so a reused task is as hard as it was. But the population is experiment 3's, not a new sample: this experiment answers its own question (lanes_v3 against lanes_v1) on that population, and is not pooled with experiment 3 or used to re-estimate experiment 1's effect.
- Identity: `exp5:<instance_id>` (the worker's `--identity-prefix exp5:`), so Flagsmith assigns every task afresh and no identity is shared with an earlier experiment. Traits as before.
- N: every task in the pool, about 61 per arm.

## Metrics, decision rule, exclusions and stopping

All exactly as in `prereg/experiment-1.md`: `task_cost` (mean, primary), `task_solved` (occurrence, guardrail), `task_turns` and `task_seconds` (informational). Ship `lanes_v3` only if:
- Flagsmith reports a chance to beat control of at least 95% on `task_cost`;
- our Beta(1,1) posterior gives P(Δsolve > −m) ≥ 0.90 with m = 20 percentage points;
- Flagsmith does not report `task_solved` as losing.

Infrastructure failures are retried once, then excluded and listed; agent failures are never excluded.

Stopping: the run continues until every task in the pool is done or excluded, or until the experiment's spend cap of $12 (`BUDGET_USD_EXP5`, enforced by `harness/budget.py`) is reached. The cap does not look at results; if it stops the run early, the analysis says so, and with fewer than 50 tasks per arm Flagsmith reports no verdict and the rule keeps control.

The decision is applied in Flagsmith by `analysis/decide.py` (D30). If the rule ships `lanes_v3`, the experiment is ended with `lanes_v3` as the rollout decision; otherwise with `control`.

## Limits stated in advance

- Reused tasks (above). The comparison inside the experiment is fair, because both arms draw from the same tasks by random assignment, but its population is experiment 3's.
- Experiment 3 already ran `lanes_v1` on these tasks. Its numbers are not used here; this experiment's `control` arm runs `lanes_v1` again on its own share of the tasks.

## Power

From `analysis/power.py` seeded with experiment 1's 145 tasks (`analysis/out/power-exp2/power.json`), 2000 simulations, seed 20260202. At 60 tasks per arm: a 36% cut in mean cost is detected with 80% power; a solve-rate drop of about 22 points is detected with 80% power; and if `lanes_v3` truly solves as many tasks as control, rule 2 passes 84% of the time. In `lanes_v1` the Sonnet planner carries most of the remaining bill, so a large cost cut is plausible; the open risk is the solve rate, where a drop smaller than about 22 points may go undetected.
