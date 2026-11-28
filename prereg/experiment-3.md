# Pre-registration: experiment 3 (replication of experiment 1)

Status: registered. This file is hashed in `prereg/HASHES.txt` and tagged `prereg-exp3` before the first task of the run. It is never edited after the tag; any change goes in `prereg/experiment-3-amendment-<n>.md`.

## Why a third experiment

Experiment 1 found that moving the worker lane from Claude Sonnet 5.5 to Claude Haiku 5.5 roughly halved the cost per solved task, with a solve-rate drop inside the margin (`analysis/results.md`). One experiment on one pool can be a fluke of that pool. This experiment asks the same question again, with the same arms, metrics, margin and rule, on tasks no earlier run has touched. It was decided on 28 November after experiments 1 and 2 had ended, as a direct replication: nothing about the design is chosen from experiment 1's data except the expected size, used only for the power statement below.

## Hypothesis

<!-- hypothesis:start -->
Replicating experiment 1: routing the agent's delegate lane to Claude Haiku 5.5 instead of Claude Sonnet 5.5 (variation lanes_v1) lowers the mean dollar cost per task (task_cost), while the solve rate (task_solved) drops by no more than 20 percentage points. Units are real SWE-bench-Live tasks not used by any earlier run, one Flagsmith identity per task.
<!-- hypothesis:end -->

## Arms

The arms are experiment 1's, unchanged:

| Variation key | Main lane | Delegate lane |
|---|---|---|
| `control` (flag value) | claude-sonnet-5-5 | claude-sonnet-5-5 |
| `lanes_v1` | claude-sonnet-5-5 | claude-haiku-5-5 |

The values are `flagsmith/policies/control.json` and `flagsmith/policies/lanes_v1.json`; they differ only in `delegate.model`, which `RoutingPolicy.clean_ab_diff` checks. Caps, prompts, tools and effort are those of experiment 1.

Because experiment 2 left the `lanes_v1` policy as the flag's own value, the flag's environment value is set back to the `control` policy before this experiment is created (no experiment is running at that moment, and only this project's runner reads the flag). Flagsmith then splits identities 50/50 between the flag's value (`control`) and the `lanes_v1` variant, as in experiment 1. `lanes_v2` stays a variant at 0%.

## Units and pool

- Pool: `tasks/pools/exp3.jsonl.gz`, the 183 tasks that follow `exp2b` in the same seeded order (seed 20261127, same stratum: at most 3 files and 60 changed lines). `tasks/select_tasks.py --exp3 183` reproduces it and `tasks/pools/manifest.json` records it. All were created before 2026-03-01, so the models may have seen some fixes in training; assignment is random, so this affects both arms alike, and `created_month` is reported per arm.
- Validation is the same arm-blind gold-patch rule as before, and validated tasks are enqueued as they pass (D20).
- Identity: `swelive:<instance_id>`. Traits: repo, language, created_month, gold_files, gold_lines.
- N: every valid task in the pool. About 62% of older tasks validated in `exp2b`, so we expect around 113 valid tasks, about 56 per arm.

## Metrics, decision rule, exclusions and stopping

All exactly as in `prereg/experiment-1.md`: `task_cost` (mean, primary), `task_solved` (occurrence, guardrail), `task_turns` and `task_seconds` (informational); ship `lanes_v1` only if Flagsmith reports a chance to beat control of at least 95% on `task_cost`, our Beta(1,1) posterior gives P(Δsolve > −m) ≥ 0.90 with m = 20 percentage points, and Flagsmith does not report `task_solved` as losing. Infrastructure failures are retried once, then excluded and listed; agent failures are never excluded. The run continues until every task in the pool is done, excluded or invalid, with no early stopping.

The decision is applied in Flagsmith by `analysis/decide.py` (D30). If the rule ships `lanes_v1`, the experiment is ended with `lanes_v1` as the rollout decision; otherwise with `control`.

## What counts as a replication

The replication succeeds if the rule ships `lanes_v1` here as it did in experiment 1. Its estimates are reported next to experiment 1's, and pooled estimates across both are labelled secondary.

## Power

From `analysis/power.py` seeded with experiment 1's 145 tasks (`analysis/out/power-exp2/power.json`), 2000 simulations, seed 20260202. At 55 tasks per arm: a 37% cut in mean cost is detected with 80% power (experiment 1 measured a 57% cut); a solve-rate drop of about 22 points is detected with 80% power; and if `lanes_v1` truly solves as many tasks as control, rule 2 passes 80% of the time. Small solve-rate losses cannot be ruled out at this size, as in experiment 1.
