---
name: flagsmith-prove-it-works
description: Prove a change works with a Flagsmith A/B experiment and roll the winner out to everyone, using the Flagsmith CLI. Sets up a multivariate flag with keyed variants and metrics, pre-registers the hypothesis and decision rule (hashed, optionally git-tagged), creates and starts the experiment, reads results compactly, applies the rule, stops for human approval, ends the experiment with the rollout decision, verifies a fresh identity gets the winner, and writes a receipt. Use when asked to A/B test a flag, run or finish a Flagsmith experiment, prove a variant is better, or ship an experiment's winner.
license: MIT
compatibility: Needs the Flagsmith CLI v2 (`flagsmith`), jq and a POSIX shell; git only for --git. Flagsmith Cloud or self-hosted with Experimentation and a warehouse connection on the environment.
---

# Prove it works: a Flagsmith experiment, from hypothesis to rollout

Scripts are in `scripts/` next to this file; call them by path. Each prints one JSON line. Run
them, don't read them. `<dir>` is this experiment's folder in the repo (e.g.
`experiments/checkout-copy`): pre-registration, ids, results snapshot, decision, call log and
receipt live there. Commit it.

## Use it when

- Asked to A/B test or experiment on a flag, prove a variant is better, or ship a winner.
- Asked to finish an experiment started with this skill (start at step 5 with the same `<dir>`).

## Don't use it when

- The job is a toggle, a percentage rollout without a metric, or a kill switch: `flagsmith flag update`.
- The code doesn't yet read the flag with the SDK's experiment call (`get_experiment_flag` or the
  exposure hook) or send the metric events (`track_event`): add that first, or no results appear.
- `inspect.sh` shows `"warehouse":[]`: tell the human; results need a warehouse connection.

## Before you start

- `flagsmith --version` is 2.x. Auth is `flagsmith login` or a Master API key in the environment;
  the repo is bound with `flagsmith init` (or `FLAGSMITH_ENVIRONMENT`). Never print, echo or write a
  key. The scripts show the environment key as `<env>`.
- Agree with the human: flag name, control value, variant key(s) and value(s), metric event names
  exactly as the code sends them, the primary metric, guardrails and thresholds.

## Steps

1. Inspect (read-only): `scripts/inspect.sh <dir> <flag>`
   Shows instance, environment, warehouse, the flag as served, experiments already on it.
2. Flag, keyed variants, metrics (creates what's missing; refuses to change what differs):
   `scripts/setup.sh <dir> <flag> --control @control.json --variant <key>=@<key>.json --metric <event>:<aggregation>:<direction>:<expected>`
   Values are strings (`@file` reads a file). aggregation `occurrence|count|sum|mean`, direction
   `up|down|informational`, expected `increase|decrease|not_increase|not_decrease`. Repeat
   `--variant`/`--metric` as needed.
3. Pre-register, before any data, in one step:
   `scripts/prereg.sh <dir> --name "<name>" --hypothesis "<one paragraph>" --ship <key> --primary <metric>:0.95 --guardrail <metric>:0.05 --min-n 50 --git`
   Writes `<dir>/prereg.md` (hypothesis + rule) and prints its SHA-256; `--git` commits it and tags
   `prereg-<flag>-<sha8>`. Thresholds are Flagsmith's chance to beat control. Never edit the file.
4. Create and start: `scripts/start.sh <dir>`. The hash goes into the experiment's hypothesis.
   Traffic now has to reach the flag through the SDK; nothing in this skill sends traffic.
5. Progress: `scripts/status.sh <dir> --refresh` (Flagsmith allows one refresh per 5 minutes; a
   refusal is reported and the last results shown). Check again later, not in a tight loop.
6. Apply the rule: `scripts/decide.sh <dir>`. Verdicts: `wait` (too little data: back to 5),
   `ship`, `keep_control`, `stop_srm` (sample ratio mismatch: stop and show the human). The first
   `ship`/`keep_control` is final.
7. Approval gate: `scripts/end.sh <dir>` changes nothing and exits 10 with `plan_id` and `will`.
   Show the human `will` word for word and ask. Go on only after an explicit yes.
8. End and verify: `scripts/end.sh <dir> --approve <plan_id> --by "<who approved>"`. Ends the
   experiment with `rollout_decision` (and `rollout_variant`), then checks that the flag's weights
   and a fresh identity's evaluation serve the winner. Re-check any time: `scripts/verify.sh <dir>`.
9. Receipt: `scripts/receipt.sh <dir>` writes `<dir>/receipt.md`. Commit `<dir>`. On a PR:
   `gh pr comment <n> --body-file <dir>/receipt.md`.

## Safety rules

- Never run step 8, pass `--approve`, or change the flag yourself without the human's explicit yes
  to the plan shown in this conversation. Never make up a plan id; never approve on their behalf.
- Never edit `prereg.md` or change thresholds after step 3. If the human turns the plan down,
  stop: the experiment keeps running and nothing changes until they decide.
- Decide only with `decide.sh`, not from the dashboard or your own reading of the numbers.
- Don't delete or archive the flag, variants or metrics in this job; after a rollout the code can
  be cleaned up in a separate change.

## When something fails

- A Flagsmith error is printed as `Flagsmith error (exit N) from: flagsmith ...` followed by
  Flagsmith's own message. Show it to the human as it is. Don't retry the same call and don't work
  around it with other values; fix the cause or ask. Known messages: `references/errors.md`.
- `refused: ...` means a script stopped before sending anything; the message says why.
- Exit 10: approval needed. 11: the plan changed after it was shown (show the new one, ask again).
  12: the flag doesn't serve the winner after ending: report it, don't "fix" the flag.
