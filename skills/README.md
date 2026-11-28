# Agent skills

## For judges (Track 04: Flagsmith Agent Skills)

| Criterion | Evidence |
|---|---|
| **Completes the whole job** | [`demo/transcript.md`](flagsmith-preregistered-rollout/demo/transcript.md), a real run on self-hosted Flagsmith from an empty instance: step 1 inspect, 2 flag + keyed variant + metrics, 3 pre-registration (SHA-256, git commit and tag), 4 experiment created and started, 5 results, 6 the registered rule says `ship`, 7c experiment ended with `rollout_decision=variant` and a fresh identity gets `lanes_v1` with `SPLIT; weight=100.0`, 8 receipt ([`demo/receipt.md`](flagsmith-preregistered-rollout/demo/receipt.md)), 9 the rollback plan ready. Test: `test_whole_job_ships_the_winner_and_leaves_a_trail` ([`tests/unit/test_flagsmith_skill.py:182`](../tests/unit/test_flagsmith_skill.py#L182)) |
| **Token efficiency** | [The token table below](#token-count-of-the-demo-run), per step in [`demo/tokens.md`](flagsmith-preregistered-rollout/demo/tokens.md), counted with tiktoken `cl100k_base` (and `o200k_base`) by [`demo/count_tokens.py`](flagsmith-preregistered-rollout/demo/count_tokens.py) against the same job with plain CLI calls ([`demo/naive-transcript.md`](flagsmith-preregistered-rollout/demo/naive-transcript.md)). Every script prints one JSON line built from `--jq`-selected fields, e.g. the results filter at [`scripts/status.sh:43`](flagsmith-preregistered-rollout/scripts/status.sh#L43) |
| **Creative use of the CLI** | [The techniques list below](#cli-techniques), each with its file and line |
| **Safety around production changes** | [The safety list below](#safety); the gate at [`scripts/lib.sh:197`](flagsmith-preregistered-rollout/scripts/lib.sh#L197); transcript steps 2a, 4a and 7a (dry runs with the exact calls), 7b (approval without the typed environment name refused, exit 13) and 9 (one-command rollback planned from the saved state). Tests: `test_approval_gate`, `test_production_needs_its_name_typed`, `test_rollback_*`, `test_flagsmith_error_is_shown_as_is_and_not_retried` |

## flagsmith-preregistered-rollout

[`flagsmith-preregistered-rollout/`](flagsmith-preregistered-rollout/) is an [Agent Skill](https://agentskills.io/specification)
that takes a coding agent through one whole Flagsmith job with the Flagsmith CLI v2: **test a
change with a pre-registered A/B experiment, roll the winner out to everyone, and clean up.** It
covers Track 04's "set up an experiment and roll the winner out to everyone" idea end to end:

1. inspect the instance, environment, warehouse, flag, and whether the code uses the flag and events;
2. create or reuse a multivariate flag with keyed variants and the metrics;
3. pre-register the hypothesis and decision rule in one step (file, SHA-256, git commit and tag);
4. create and start the experiment with the hash in its hypothesis;
5. read progress and results with the fields the rule needs and nothing else;
6. apply the pre-written rule to Flagsmith's numbers;
7. stop for the human before ending, stating exactly what will change, then end with the rollout
   decision and check that a fresh identity gets the winner;
8. leave a receipt (hash, results, decision, approvals, rollback state, every CLI call).

```text
flagsmith-preregistered-rollout/
├── SKILL.md              frontmatter (name, description, license, compatibility) + the steps
├── scripts/              POSIX sh + jq, one JSON line each
│   ├── lib.sh            CLI wrapper (exact errors, key redaction, call log), gate, rollback snapshot
│   ├── inspect.sh        read-only: context, production check, warehouse, flag, experiments, git grep
│   ├── setup.sh          gated: flag, keyed variants, metrics
│   ├── prereg.sh         pre-registration file, SHA-256, git commit + tag
│   ├── start.sh          gated: create and start the experiment
│   ├── status.sh         refresh and read results, reduced
│   ├── decide.sh         the registered rule over Flagsmith's numbers
│   ├── end.sh            gated: end with the rollout decision, then verify
│   ├── verify.sh         weights + a fresh identity's evaluation
│   ├── rollback.sh       gated: back to control from the saved state
│   └── receipt.sh        receipt.md, optionally posted with gh
├── references/           loaded only when needed
│   ├── errors.md         Flagsmith messages met on this job, exit codes, behaviour
│   └── cli-calls.md      the CLI call behind every step
└── demo/                 the recorded run, its token counts and the scripts that produced them
```

### Install

The skill is a folder; installing it is copying it where the agent looks for skills, e.g. the
project's `.agents/skills/` (or the agent's own skills folder):

```sh
mkdir -p .agents/skills
cp -r skills/flagsmith-preregistered-rollout .agents/skills/
rm -rf .agents/skills/flagsmith-preregistered-rollout/demo   # optional: the demo is evidence, not needed at run time
```

It needs the Flagsmith CLI v2 (`curl -fsSL https://get.flagsmith.com | sh`), `jq`, a POSIX shell,
and `git` (for the registration tag). `gh` is only used by `receipt.sh --pr`. The agent then picks
the skill up from its `description` when asked to A/B test a flag or ship an experiment's winner.

### Run the demo yourself

The demo needs self-hosted Flagsmith with Experimentation (this repo's [`selfhost/`](../selfhost/))
and the repo's kit for simulated traffic (`uv sync`):

```sh
selfhost/bootstrap.sh                                    # Flagsmith on localhost, CLI bound to it
set -a; . selfhost/.state/credentials.env; set +a
skills/flagsmith-preregistered-rollout/demo/run-demo.sh /tmp/skill-demo   # FORKBILL=.venv/bin/forkbill if not on PATH
cp /tmp/skill-demo/out/* skills/flagsmith-preregistered-rollout/demo/
uv run --with tiktoken python skills/flagsmith-preregistered-rollout/demo/count_tokens.py
```

`run-demo.sh` installs the skill into a fresh git repo by copying the folder, runs every step as
an agent would (the human's "yes" and typed environment name are given by the operator, and
recorded as notes in the transcript), drives 200 **simulated** identities through the Flagsmith
Python SDK with `forkbill demo` (no model is called), and then does the same job with plain CLI
calls and full JSON output on a second flag for the comparison. The recorded run used
self-hosted Flagsmith 2.295.2 and CLI v2.0.0 on a cloud VM, bound to 127.0.0.1, and was torn
down with `docker compose down -v` afterwards.

## Token count of the demo run

Counted with tiktoken **`cl100k_base`** (`o200k_base` in brackets), offline, by
[`demo/count_tokens.py`](flagsmith-preregistered-rollout/demo/count_tokens.py) from
[`demo/steps.jsonl`](flagsmith-preregistered-rollout/demo/steps.jsonl): every command the agent wrote and
everything it printed, exactly as in the two transcripts.

| Demo run, whole job | skill | same job, plain CLI with full JSON |
|---|---:|---:|
| Commands the agent writes | 586 | 1,895 |
| Output the agent reads | 1,705 | 5,325 |
| `SKILL.md`, loaded once on use | 1,642 | - |
| **Total** | **3,933** [3,947] | **7,220** [7,237] |

The skill's steps cost 2,291 tokens against 7,220, 68% less; with `SKILL.md` itself the whole job
is 46% less, while doing more: three dry-run plans, the production check, the registration's git
check, verification and a ready rollback plan. The name and description, always in context, are
140 tokens. `references/` (1,823 tokens) is read only after a failure and wasn't needed here.

| Phase | skill | plain CLI |
|---|---:|---:|
| 1. Inspect | 98 | 1,368 |
| 2. Flag, variant, metrics (plan + apply) | 470 | 1,144 |
| 3. Pre-register | 184 | 409 |
| 4. Create and start (plan + apply) | 347 | 1,164 |
| 5. Progress and results | 165 | 1,235 |
| 6. Apply the rule | 283 | 0 (the agent reads the numbers itself) |
| 7. End with the rollout decision, verify (plan, refused approval, apply) | 458 | 1,144 |
| 8. Receipt | 105 | 756 (written by hand) |
| 9. Rollback plan (dry run) | 181 | - |

How the comparison was made: the plain run did the same job on the same instance with a second
flag and its own metrics, calling the CLI without `--jq` (`--json` where the command has it), and
is counted the same way. Writing the registration and a receipt by hand is counted as the skill's
`prereg.md` and the receipt's summary without its call log. Not counted on either side: the
human's replies, the simulated traffic, and the help text or docs the plain run would need to
find the Experimentation endpoints. The results response here is small because the experiment ran
for a minute; its time series grows with every day an experiment runs, and the skill's reduced
view does not.

## CLI techniques

- `--jq` on every call, so only the fields the next step needs come back: e.g. results reduced to
  n, chance to win and lift per arm ([`status.sh:43`](flagsmith-preregistered-rollout/scripts/status.sh#L43)).
- `flagsmith api` for the Experimentation endpoints the CLI has no command for yet: create, start,
  refresh, results, complete ([`start.sh`](flagsmith-preregistered-rollout/scripts/start.sh), [`end.sh:64`](flagsmith-preregistered-rollout/scripts/end.sh#L64)).
- `-F rollout_decision=variant -F rollout_variant=<id>` typed fields to end with the winner
  ([`end.sh:64`](flagsmith-preregistered-rollout/scripts/end.sh#L64)).
- `flagsmith evaluate <flag> --identity <fresh id>` to check what a new user is served after the
  rollout, with `reason` showing `SPLIT; weight=100.0` ([`verify.sh:23`](flagsmith-preregistered-rollout/scripts/verify.sh#L23)).
- `flagsmith environment get` to name the environment and decide whether it counts as production
  ([`lib.sh:177`](flagsmith-preregistered-rollout/scripts/lib.sh#L177)).
- `git grep` to count tracked files that mention the flag and each event before anything is
  created ([`inspect.sh:38`](flagsmith-preregistered-rollout/scripts/inspect.sh#L38)).
- `git commit -- prereg.md` and `git tag prereg-<flag>-<sha8>` for the registration, then
  `git show <tag>:prereg.md | sha256sum` and `git log -1 --format=%ct <tag>` to prove it predates
  the start ([`prereg.sh:84`](flagsmith-preregistered-rollout/scripts/prereg.sh#L84), [`decide.sh:28`](flagsmith-preregistered-rollout/scripts/decide.sh#L28)).
- `gh pr comment <n> --body-file receipt.md` to put the receipt on the pull request
  ([`receipt.sh:75`](flagsmith-preregistered-rollout/scripts/receipt.sh#L75)).
- `flagsmith flag update <flag> --weight <key>=0 --yes` as the one-command revert after a rollout
  ([`rollback.sh`](flagsmith-preregistered-rollout/scripts/rollback.sh)).

## Safety

- **Dry run by default.** `setup.sh`, `start.sh`, `end.sh` and `rollback.sh` change nothing until
  they are rerun with `--approve <plan_id> --by <name>`. The plan id is a hash of the saved plan,
  so an approval only works for the plan the person saw; if anything changed (decision, variant
  value, flag), the old id is refused with exit 11 ([`lib.sh:197`](flagsmith-preregistered-rollout/scripts/lib.sh#L197)).
- **The exact change is shown first**: `will` says what changes for whom in which environment,
  `sends` lists the exact calls (transcript 2a, 4a, 7a).
- **Production needs its name typed.** An environment counts as production when
  `FLAGSMITH_PRODUCTION_ENVIRONMENTS` lists it, its name or dashboard banner says prod or live,
  or it requires change request approvals. Then `--confirm-env` must equal its name as the person
  typed it, or the script stops with exit 13 (transcript 7b, [`lib.sh:177`](flagsmith-preregistered-rollout/scripts/lib.sh#L177)).
- **Rollback recorded and one command away.** Before start, end and rollback the flag's value,
  enabled state and variant weights are saved ([`lib.sh:229`](flagsmith-preregistered-rollout/scripts/lib.sh#L229));
  `rollback.sh` ends a running experiment with control, or restores the saved weights after a
  rollout, and checks a fresh identity gets control (transcript 9).
- **The rule decides, once.** The decision rule is hashed and git-tagged before the experiment
  exists, the hash is in Flagsmith's hypothesis, and every later step refuses if the file changed.
  The first `ship` or `keep_control` is final ([`decide.sh:13`](flagsmith-preregistered-rollout/scripts/decide.sh#L13)).
- **Flagsmith's own errors, never retried blindly.** A failed call prints the CLI's error and
  response body as they came and stops; a 429 on refresh is reported, not retried
  ([`lib.sh:79`](flagsmith-preregistered-rollout/scripts/lib.sh#L79)).
- **No keys printed.** Credentials stay with the CLI; the environment key, which the CLI puts in
  its error URLs, is replaced by `<env>` in every output, plan and log ([`lib.sh:59`](flagsmith-preregistered-rollout/scripts/lib.sh#L59)).
- **Verified after the change**: weights and a fresh identity's evaluation; exit 12 if the flag
  doesn't serve what it should, with the instruction to report rather than "fix" it.

## Tests

`tests/unit/test_flagsmith_skill.py` runs the scripts under `/bin/sh` against a fake `flagsmith`
on `PATH` ([`tests/fixtures/fake_flagsmith.py`](../tests/fixtures/fake_flagsmith.py)) that keeps
state, applies `--jq` with the real `jq` and prints errors the way CLI v2 does. Nine tests: the
whole job, a Flagsmith error shown as-is and not retried, the refresh rate limit, the approval
gate (dry run, wrong id, changed plan, missing `--by`, already ended), production confirmation,
rollback after a rollout and while running, each metric judged on its own numbers, and an edited
registration refused.

```sh
uv run pytest tests/unit/test_flagsmith_skill.py -q
```
