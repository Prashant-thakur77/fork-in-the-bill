---
name: flagsmith-preregistered-rollout
description: Run a pre-registered Flagsmith A/B experiment and roll the winner out to everyone, using the Flagsmith CLI. Sets up a multivariate flag with keyed variants and metrics, writes the hypothesis and decision rule to a file that is hashed and git-tagged before any data, creates and starts the experiment, reads results compactly, applies the rule, ends the experiment with the rollout decision after human approval, verifies a fresh identity gets the winner, keeps a one-command rollback, writes a receipt and, once the code stops reading the flag, archives it. Use when asked to A/B test a flag, run or finish a Flagsmith experiment, show a variant is better, or ship an experiment's winner.
license: MIT
compatibility: Needs the Flagsmith CLI v2 (`flagsmith`), jq and a POSIX shell; git for the registration tag and the cleanup check, gh only to post the receipt. Flagsmith Cloud or self-hosted with Experimentation and a warehouse connection on the environment.
---

# Pre-registered rollout: a Flagsmith experiment, from hypothesis to everyone

`<skill>` is the folder this file is in, wherever the skill was installed (for example
`.agents/skills/flagsmith-preregistered-rollout`). Run `<skill>/scripts/<name>.sh` from the
repository root. Each prints one JSON line; run them, don't read them. `<dir>` is this
experiment's folder in the repository, relative to the root (e.g. `experiments/checkout-copy`):
registration, ids, results, decision, plans, call log, rollback state and receipt live there.
Commit it.

## Use it when

- Asked to A/B test or experiment on a flag, show a variant is better, or ship a winner.
- Asked to finish an experiment started with this skill (start at step 5 with the same `<dir>`).

## Don't use it when

- The job is a toggle, a percentage rollout without a metric, or a kill switch: `flagsmith flag update`.
- The code doesn't read the flag with the SDK's experiment call (`get_experiment_flag` or the
  exposure hook) or doesn't send the metric events (`track_event`): add that first.
- `inspect.sh` shows `"warehouse":[]`: tell the human; results need a warehouse connection.

## Before you start

- `flagsmith --version` is 2.x. Auth is `flagsmith login` or a Master API key in the environment;
  the repo is bound with `flagsmith init` (or `FLAGSMITH_ENVIRONMENT`). Never print, echo or write
  a key. The scripts show the environment key as `<env>`.
- Agree with the human: flag, control value, variant key(s) and value(s), metric event names
  exactly as the code sends them, the primary metric, guardrails and thresholds.

## Every change goes through one gate

`setup.sh`, `start.sh`, `end.sh`, `rollback.sh` and `cleanup.sh` are dry runs by default: they
change nothing, save the plan and exit 10 with `plan_id`, `will` (what changes, in which
environment) and `sends` (the exact calls). Show `will` and `sends` to the human word for word
and ask. Only after an explicit yes, run the same command again with
`--approve <plan_id> --by "<their name>"`. If the plan has `production`, also ask them to type the
environment's name and pass exactly what they typed as `--confirm-env "<name>"`. Exit 11: the plan
changed since they saw it (show the new one). Exit 13: production name missing or wrong. Exit 14:
the environment requires change request approvals, so nothing is sent; give the human the printed
change for a change request in Flagsmith.

## Steps

1. Inspect (read-only): `<skill>/scripts/inspect.sh <dir> <flag> --events <event>,<event>`
   Instance, environment (and whether it counts as production), warehouse, the flag as served,
   experiments on it, and how many tracked files mention the flag and each event (`git grep`).
   A 0 means the code doesn't use it yet: stop and say so.
2. Flag, keyed variants, metrics (gated; reuses what exists, refuses to change what differs):
   `<skill>/scripts/setup.sh <dir> <flag> --control @control.json --variant <key>=@<key>.json --metric <event>:<aggregation>:<direction>:<expected>`
   Values are strings (`@file` reads one). aggregation `occurrence|count|sum|mean`, direction
   `up|down|informational`, expected `increase|decrease|not_increase|not_decrease`.
3. Pre-register, before any data, in one step (no Flagsmith call):
   `<skill>/scripts/prereg.sh <dir> --name "<name>" --hypothesis "<one paragraph>" --ship <key> --primary <metric>:0.95 --guardrail <metric>:0.05 --min-n 50 --git`
   Writes `<dir>/prereg.md` (hypothesis + rule), prints its SHA-256, commits it and tags
   `prereg-<flag>-<sha8>`. Thresholds are Flagsmith's chance to beat control. `--min-n` is the
   number of identities each arm needs before the rule decides; below it the verdict is `wait`.
   50 matches Flagsmith's own floor for showing inference. Never edit the file.
4. Create and start (gated): `<skill>/scripts/start.sh <dir>`. The hash goes into the
   experiment's hypothesis; how the flag was served is saved first. Traffic must reach the flag
   through the SDK.
5. Progress: `<skill>/scripts/status.sh <dir> --refresh` (one refresh per 5 minutes; a refusal is
   reported and the last results shown). Check again later, not in a tight loop.
6. Apply the rule: `<skill>/scripts/decide.sh <dir>`. Verdicts: `wait` (back to 5), `ship`,
   `keep_control`, `stop_srm` (sample ratio mismatch: stop, show the human). The first `ship` or
   `keep_control` is final. It also checks the git tag holds this exact file and predates the start.
7. End with the rollout decision (gated): `<skill>/scripts/end.sh <dir>`. After approval it ends
   the experiment (`rollout_decision`, `rollout_variant`), then checks the flag's weights and a
   fresh identity's evaluation serve the winner. Re-check any time: `<skill>/scripts/verify.sh <dir>`.
8. Receipt: `<skill>/scripts/receipt.sh <dir>` writes `<dir>/receipt.md`, including a cleanup plan:
   every place the code reads the flag (`git grep`). Add `--pr <n>` to post it with `gh`. Commit `<dir>`.
9. Cleanup (optional, gated, later): once a code change that keeps only the winner's branch has
   merged, `<skill>/scripts/cleanup.sh <dir> --ref <merged branch>` archives the flag. It is refused,
   with the places listed, while any tracked file at that ref still mentions the flag.

Undo, at any point after step 4 (gated): `<skill>/scripts/rollback.sh <dir>`. While running it ends
the experiment with control; after a rollout it restores the weights saved before step 7.

## Safety rules

- Never pass `--approve` or `--confirm-env` without the human's explicit yes to the plan shown in
  this conversation, and never with a plan id or name you made up or typed for them.
- Never change the flag, experiment or metrics outside these scripts during the job, and never
  work around exit 14 by changing the environment's settings.
- Never edit `prereg.md` or change thresholds after step 3. If the human turns a plan down, stop:
  nothing changes until they decide.
- Decide only with `decide.sh`, not from the dashboard or your own reading of the numbers.

## When something fails

- A Flagsmith error is printed as `Flagsmith error (exit N) from: flagsmith ...` followed by
  Flagsmith's own message. Show it to the human as it is. Don't retry the same call and don't work
  around it with other values; fix the cause or ask. Known messages: `<skill>/references/errors.md`.
- `refused: ...` means a script stopped before sending anything; the message says why.
- Exit 12: after ending, rolling back or archiving, Flagsmith doesn't show what it should: report
  it, don't "fix" the flag.
