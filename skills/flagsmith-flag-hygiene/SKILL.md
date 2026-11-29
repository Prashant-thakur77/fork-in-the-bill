---
name: flagsmith-flag-hygiene
description: Find and clean up stale Flagsmith flags with the Flagsmith CLI. Lists every flag in the project with how this environment serves it, its tags, description and last change, counts the tracked files that still mention it, and classifies each one (permanent, changed recently, still in code, or safe to archive). For a flag still read in code but fully rolled out, lists the code sites and the served branch, and after the dead branch is removed opens the pull request with the evidence; the flag is archived once it merges. Archives only after a person approves that exact plan (production needs its name typed; environments that require change requests are refused), saves each flag's state for a one-command rollback, verifies, and writes a receipt. Use when asked to clean up, audit or archive old, unused, stale or fully rolled-out feature flags, remove dead flag code, or reduce flag debt.
license: MIT
compatibility: Needs the Flagsmith CLI v2 (`flagsmith`), jq, git and a POSIX shell; gh for the pull request. Flagsmith Cloud or self-hosted, with an Admin API key or `flagsmith login`.
---

# Flag hygiene: find stale Flagsmith flags and archive them safely

`<skill>` is the folder this file is in, wherever the skill was installed (for example
`.agents/skills/flagsmith-flag-hygiene`). Run `<skill>/scripts/<name>.sh` from the repository root.
Each prints one JSON line; run them, don't read them. `<dir>` is this clean-up's folder in the
repository, relative to the root (e.g. `flag-hygiene/2026-11`): inventory, plans, call log, rollback
state and receipt live there. Commit it.

## Use it when

- Asked to clean up, audit or archive old, unused, stale or fully rolled-out flags, or to reduce
  flag debt in a Flagsmith project.

## Don't use it when

- The job is to end an experiment or roll a variant out: that is a different job (an experiment
  skill or `flagsmith flag update`).
- The flags live in a project this repository's code doesn't cover: the "still in code" check only
  sees this repository. Point `--repo` at the code that reads the flags, or don't archive.

## Before you start

- `flagsmith --version` is 2.x. Auth is `flagsmith login` or a Master API key in the environment;
  the repo is bound with `flagsmith init` (or `FLAGSMITH_ENVIRONMENT`). Never print, echo or write a
  key. The scripts show the environment key as `<env>`.
- Agree with the human: which repository path holds the code that reads the flags (`--repo`,
  default the repository root) and how many days a flag must have gone unchanged before it can be
  archived (`--min-age-days`, default 14).

## Every change goes through one gate

`archive.sh`, `pr.sh` and `rollback.sh` are dry runs by default: they change nothing, save the plan
and exit 10 with `plan_id`, `will` (what changes, in which project and environment) and `sends` (the
exact calls). Show `will`, `sends` and, for the archive, the evidence for each flag to the human
word for word and ask. Only after an explicit yes, run the same command again with
`--approve <plan_id> --by "<their name>"`. If the plan has `production`, also ask them to type the
environment's name and pass exactly what they typed as `--confirm-env "<name>"`. Exit 11: the plan
changed since they saw it (show the new one). Exit 13: production name missing or wrong. Exit 14: the
environment requires change request approvals, so nothing is sent; give the human the printed change.

## Steps

1. Inventory and classify (read-only): `<skill>/scripts/inventory.sh <dir> --repo <path> --min-age-days <n>`
   Four Admin API calls, whatever the number of flags. Writes `<dir>/inventory.json` and prints
   `to_archive` and `keep` with the reason for each. The rules, first match wins:
   `marked permanent` (a `permanent` tag, or "permanent" in the description: never archived),
   `changed N day(s) ago` (under `--min-age-days`: left alone), `read in N tracked file(s)` (kept;
   if it is also fully rolled out, i.e. one value for everyone with no override, the reason says
   `sites.sh`: step 4), otherwise `no tracked file mentions it` (archive).
2. Show the human the list. If they want a flag kept that the rules would archive, tag it
   `permanent` in Flagsmith (or add the word to its description) and run step 1 again. Don't edit
   `inventory.json`.
3. The archive plan (gated): `<skill>/scripts/archive.sh <dir>`. It checks again that no tracked file
   mentions any candidate (refused if the code changed since step 1: run step 1 again), then prints
   the plan. After approval it saves each flag's state, archives them one by one, and runs
   `verify.sh`.
4. Dead code, for flags whose reason says `sites.sh`:
   a. `<skill>/scripts/sites.sh <dir>` (read-only) prints each flag's code sites (`path:line:text`)
      and `serves` (`enabled`, `value`).
   b. Edit only those files yourself: each read becomes what is served (an enabled check becomes
      `true` or `false`, a value read becomes the value), and the branch that can no longer run
      goes, with anything in those files that only it used. Run the tests.
   c. `<skill>/scripts/pr.sh <dir>` (gated). Refused if another file changed or `git grep` still
      finds the flag. After approval it opens the PR (new branch, evidence in the body) and goes
      back to the base branch.
   d. When the human says it is merged: `git pull`, then `archive.sh <dir>` again. It archives only
      what was not archived yet, once `gh pr view` says MERGED; before that it is refused.
5. Verify (read-only, any time): `<skill>/scripts/verify.sh <dir>`: every archived flag is out of the
   flag list, still exists, and no tracked file mentions it. Archived flags are still served as
   before; they leave the list, they don't stop serving.
6. Receipt: `<skill>/scripts/receipt.sh <dir>` writes `<dir>/receipt.md` (every flag, verdict,
   evidence, the PR, what was archived, who approved, the verify result, the rollback command and
   every CLI call). Add `--pr <n>` to post it with `gh`. Commit `<dir>`.

Undo, at any point after step 3 (gated): `<skill>/scripts/rollback.sh <dir>` unarchives every flag
it archived and checks they are listed again.

## Safety rules

- Never pass `--approve` or `--confirm-env` without the human's explicit yes to the plan shown in
  this conversation, and never with a plan id or name you made up or typed for them.
- Never archive, delete or change flags outside these scripts during the job, never delete a flag
  (archive only), and never work around exit 14 by changing the environment's settings.
- Never archive a flag marked permanent or one any tracked file mentions, even if asked to skip the
  check: tell the human why and stop.
- Edit code only in the files `sites.sh` lists, and never merge the PR yourself.

## When something fails

- A Flagsmith error is printed as `Flagsmith error (exit N) from: flagsmith ...` followed by
  Flagsmith's own message. Show it to the human as it is. Don't retry the same call; fix the cause or
  ask. Known messages: `<skill>/references/errors.md`.
- `refused: ...` means a script stopped before sending anything; the message says why.
- Exit 12: after archiving or rolling back, Flagsmith doesn't show what it should: report it, don't
  "fix" the flags.
