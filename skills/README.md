# Agent skills

## For judges (Track 04: Flagsmith Agent Skills)

Two skills. The table is for the first, `flagsmith-preregistered-rollout`; the second,
`flagsmith-flag-hygiene` (clean up stale flags), has its own evidence in
[its section](#flagsmith-flag-hygiene): a demo with every gate, from stale flags to the dead code
removed in a pull request and the flag archived after the merge, its token count (4,061 against
4,516) and two real agent runs, the second of the whole job with the pull request.

| Criterion | Evidence |
|---|---|
| **Completes the whole job** | A real agent did the whole job: [A real agent run](#a-real-agent-run), 9 of 9 steps, [`agent-run/run.txt`](flagsmith-preregistered-rollout/agent-run/run.txt). Also [`demo/transcript.md`](flagsmith-preregistered-rollout/demo/transcript.md), a recorded run on self-hosted Flagsmith from an empty instance: 1 inspect, 2 flag + keyed variant + metrics, 3 pre-registration (SHA-256, git commit and tag), 4 experiment created and started, 5 results, 6 the registered rule says `ship`, 7c experiment ended with `rollout_decision=variant` and a fresh identity gets `lanes_v1` with `SPLIT; weight=100.0`, 8 receipt with a cleanup plan, 9 rollback plan ready, 10 cleanup refused while code reads the flag, then the flag archived after the code change, 11 final receipt ([`demo/receipt.md`](flagsmith-preregistered-rollout/demo/receipt.md)). The run is `run-demo.sh` executing SKILL.md's commands in order, not an agent session. Test: `test_whole_job_ships_the_winner_and_leaves_a_trail` ([`tests/unit/test_flagsmith_skill.py:182`](../tests/unit/test_flagsmith_skill.py#L182)) |
| **Token efficiency** | The real agent's API counts: [A real agent run](#a-real-agent-run) (4,355 output tokens, 16,635 tokens of context at the end, $0.0968 for the whole job). [The token table below](#token-count-of-the-demo-run), per step in [`demo/tokens.md`](flagsmith-preregistered-rollout/demo/tokens.md), counted with tiktoken `cl100k_base` (and `o200k_base`) by [`demo/count_tokens.py`](flagsmith-preregistered-rollout/demo/count_tokens.py) against the same job with plain CLI calls ([`demo/naive-transcript.md`](flagsmith-preregistered-rollout/demo/naive-transcript.md)). Every script prints one JSON line built from `--jq`-selected fields, e.g. the results filter at [`scripts/status.sh:43`](flagsmith-preregistered-rollout/scripts/status.sh#L43) |
| **Creative use of the CLI** | [The techniques list below](#cli-techniques), each with its file and line |
| **Safety around production changes** | [The safety list below](#safety), including [what the gate does not prevent](#what-the-gate-does-not-prevent); the gate at [`scripts/lib.sh:200`](flagsmith-preregistered-rollout/scripts/lib.sh#L200); transcript steps 2a, 4a, 7a and 10b (dry runs with the exact calls), 7b (approval without the typed environment name refused, exit 13), 9 (one-command rollback planned from the saved state) and 10a (cleanup refused while code still reads the flag). Tests: `test_approval_gate`, `test_production_needs_its_name_typed`, `test_change_request_environment_is_never_changed_directly`, `test_rollback_*`, `test_cleanup_waits_for_the_code_then_archives`, `test_flagsmith_error_is_shown_as_is_and_not_retried` |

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
8. leave a receipt (hash, results, decision, approvals, rollback state, a cleanup plan listing
   every place the code reads the flag, every CLI call);
9. optionally, once a code change that keeps only the winner has merged, archive the flag.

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
│   ├── receipt.sh        receipt.md with the cleanup plan, optionally posted with gh
│   └── cleanup.sh        gated, optional: archive the flag once no code at a ref reads it
├── references/           loaded only when needed
│   ├── errors.md         Flagsmith messages met on this job, exit codes, behaviour
│   └── cli-calls.md      the CLI call behind every step
└── demo/                 the recorded run, its token counts and the scripts that produced them
```

### Install

The skill is a folder; installing it is copying it where the agent looks for skills, e.g. the
project's `.agents/skills/` (or the agent's own skills folder). SKILL.md calls that installed
folder `<skill>` and its scripts `<skill>/scripts/...`.

```sh
mkdir -p .agents/skills
cp -r skills/flagsmith-preregistered-rollout .agents/skills/
rm -rf .agents/skills/flagsmith-preregistered-rollout/demo   # optional: the demo is evidence, not needed at run time
```

In Claude Code, the skill also installs as a plugin with the `forkbill-mcp` server:
`/plugin marketplace add Prashant-thakur77/fork-in-the-bill`, then
`/plugin install flagsmith-experiments@fork-in-the-bill`
([`plugins/flagsmith-experiments`](../plugins/flagsmith-experiments/README.md)). It then runs as
`/flagsmith-experiments:flagsmith-preregistered-rollout`.

It needs the Flagsmith CLI v2 (`curl -fsSL https://get.flagsmith.com | sh`), `jq`, a POSIX shell,
and `git` (for the registration tag and the cleanup check). `gh` is only used by
`receipt.sh --pr`. The agent then picks the skill up from its `description` when asked to A/B
test a flag or ship an experiment's winner.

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

**What the demo is.** `run-demo.sh` is a script, not an agent session. It installs the skill into
a fresh git repo by copying the folder, then runs SKILL.md's commands in order, exactly as written
there, and records each command with its full output. At every gate the operator answers in the
human's place (the "yes", the plan id, the typed environment name); those answers are notes in the
transcript. It drives 200 **simulated** identities through the Flagsmith Python SDK with
`forkbill demo` (no model is called), stands in for the code change before the cleanup step (a
commit that replaces the two files reading the flag with a constant), and then does the same job
with plain CLI calls and full JSON output on a second flag for the comparison. So the transcript
shows what an agent following SKILL.md would run and read; it does not show an agent's own
reasoning or tool choices. The recorded run used self-hosted Flagsmith 2.295.2 and CLI v2.0.0 on a
cloud VM, bound to 127.0.0.1, and was torn down with `docker compose down -v` afterwards.

## A real agent run

The demo below is a script. To see the skill used by an agent, a real model did the same job:
[`agent-run/agent.py`](flagsmith-preregistered-rollout/agent-run/agent.py) gives Claude Sonnet 5.5
SKILL.md as its system prompt, the values the operator agreed (the same flag, variant, metrics,
hypothesis and thresholds as the demo) as its first message, and one tool, `bash`, limited to the
skill's scripts, `flagsmith`, `jq`, `cat`, `ls` and a few `git` subcommands. It ran on 2026-11-29
against a fresh self-hosted Flagsmith 2.295.2 with Experimentation, in an application repository
built the same way as the demo's.

The model chose and wrote every command. The harness answered as the operator, the way the demo's
operator did, and each answer is in the transcript: yes to the 4 plan ids the skill printed (setup,
start, end, cleanup) with `--by "demo operator"` and the environment's name typed (`Demo`, treated
as production); the simulated traffic (200 identities through the SDK) played right after the
start; and, when the agent asked for it after the receipt, the code change the cleanup plan lists.

| Result | |
|---|---|
| Completed | yes: inspect, flag with keyed variant and metrics, pre-registration (hash, commit, tag), start, status, the rule (`ship`), End Experiment with the winner and a fresh identity checked, receipt, cleanup (flag archived), final receipt |
| Model calls (turns) | 24 |
| Commands | 19, of which 2 refused by the skill's scripts and 1 by the harness (see below) |
| Operator messages | 5 (4 plan approvals, 1 code change), plus the traffic note |

| API usage, whole job (the API's own `usage` per call, summed) | tokens |
|---|---:|
| Output (everything the agent wrote: commands, plans shown to the operator, reports) | 4,355 |
| Prompt, read from cache | 231,723 |
| Prompt, written to cache | 12,000 |
| Prompt, uncached input | 62 |
| Context at the end (the last call's prompt: SKILL.md, the task, tools and every message) | 16,635 |
| **Cost** with prompt caching, priced with [`harness/pricing.json`](../harness/pricing.json) | **$0.0968** |
| The same tokens at the uncached input price (arithmetic, not a run) | $0.5311 |

How this relates to the demo's count: the demo's 4,675 tokens (tiktoken `cl100k_base`) count the
job's content once: SKILL.md, the commands and their output. The agent's 16,635-token final context
holds that same kind of content plus the task, the tool definition and what the agent wrote to the
operator, in Claude's tokenizer; the 243,785 prompt tokens are that context re-read on each of the
24 calls, which is why prompt caching matters (95% of them were cache reads). The plain-CLI baseline
(8,178) was not run by an agent, so there is no agent-to-agent percentage here.

What went wrong, and what caught it: the agent approved the setup plan without repeating setup's
arguments (`refused: unknown option`) and, in the same turn, ran the pre-registration before setup
had finished (`refused: --ship lanes_v1 is not a variant`). Both were refused by the scripts before
anything was sent; the agent re-ran them correctly. It also tried `>/dev/null`, which the harness's
allowlist refuses. It never passed a plan id it hadn't been given.

An earlier attempt (`agent-run/failed-1/`) did steps 1 to 8 and then stopped on a harness bug (the
stand-in code change wrote into a folder `git rm` had removed). Its per-call usage was held in memory
and lost; its cost, $0.0798, is the settled amount in the budget ledger. Both runs together cost
$0.1766, under a per-run cap of $5 and the study's global cap.

Files: [`usage.json`](flagsmith-preregistered-rollout/agent-run/usage.json) (per call and totals),
[`calls.jsonl`](flagsmith-preregistered-rollout/agent-run/calls.jsonl),
[`transcript.jsonl`](flagsmith-preregistered-rollout/agent-run/transcript.jsonl) (every message),
[`commands.jsonl`](flagsmith-preregistered-rollout/agent-run/commands.jsonl),
[`run.txt`](flagsmith-preregistered-rollout/agent-run/run.txt) (readable),
[`receipt.md`](flagsmith-preregistered-rollout/agent-run/receipt.md) and
[`prereg.md`](flagsmith-preregistered-rollout/agent-run/prereg.md). Keys are masked as `<env>` or
`<redacted>`, and the folder was checked with gitleaks.

## Token count of the demo run

Counted with tiktoken **`cl100k_base`** (`o200k_base` in brackets), offline, by
[`demo/count_tokens.py`](flagsmith-preregistered-rollout/demo/count_tokens.py) from
[`demo/steps.jsonl`](flagsmith-preregistered-rollout/demo/steps.jsonl): every command the demo ran
(what an agent following SKILL.md would write) and everything it printed (what that agent would
read), exactly as in the two transcripts.

| Demo run, whole job | skill | same job, plain CLI with full JSON |
|---|---:|---:|
| Commands (an agent would write) | 736 | 1,978 |
| Output (an agent would read) | 2,045 | 6,200 |
| `SKILL.md`, loaded once on use | 1,894 | - |
| **Total** | **4,675** [4,680] | **8,178** [8,180] |

The skill's steps cost 2,781 tokens against 8,178, 66% less; with `SKILL.md`
itself the whole job is 43% less, while doing more: five dry-run plans (one of them the ready
rollback), the production check, the registration's git check, two verifications and a cleanup
refused until the code changed. The name and description, always in context, are 156 tokens.
`references/` (2,006 tokens) is read only after a failure and wasn't needed here.

| Phase | skill | plain CLI |
|---|---:|---:|
| 1. Inspect | 99 | 1,358 |
| 2. Flag, variant, metrics (plan + apply) | 472 | 1,144 |
| 3. Pre-register | 177 | 407 |
| 4. Create and start (plan + apply) | 349 | 1,158 |
| 5. Progress and results | 167 | 1,233 |
| 6. Apply the rule | 281 | 0 (the plain run reads the numbers itself) |
| 7. End with the rollout decision, verify (plan, refused approval, apply) | 457 | 1,142 |
| 8. Receipt | 106 | 781 (written by hand) |
| 9. Rollback plan (dry run) | 182 | - |
| 10. Cleanup (refused, plan, apply) | 401 | 955 |
| 11. Final receipt | 90 | - |

How the comparison was made: the plain run did the same job on the same instance with a second
flag and its own metrics, calling the CLI without `--jq` (`--json` where the command has it), and
is counted the same way. Writing the registration and a receipt by hand is counted as the skill's
`prereg.md` and the receipt's summary without its cleanup plan or call log. Not counted on either
side: the operator's answers at the gates, the simulated traffic, the stand-in code change, and
the help text or docs the plain run would need to find the Experimentation endpoints. The results
response here is small because the experiment ran for a minute; its time series grows with every
day an experiment runs, and the skill's reduced view does not.

## CLI techniques

- `--jq` on every call, so only the fields the next step needs come back: e.g. results reduced to
  n, chance to win and lift per arm ([`status.sh:43`](flagsmith-preregistered-rollout/scripts/status.sh#L43)).
- `flagsmith api` for the Experimentation endpoints the CLI has no command for yet: create, start,
  refresh, results, complete ([`start.sh`](flagsmith-preregistered-rollout/scripts/start.sh), [`end.sh:64`](flagsmith-preregistered-rollout/scripts/end.sh#L64)).
- `-F rollout_decision=variant -F rollout_variant=<id>` typed fields to end with the winner
  ([`end.sh:64`](flagsmith-preregistered-rollout/scripts/end.sh#L64)).
- `flagsmith evaluate <flag> --identity <fresh id>` to check what a new user is served after the
  rollout, with `reason` showing `SPLIT; weight=100.0` ([`verify.sh:23`](flagsmith-preregistered-rollout/scripts/verify.sh#L23)).
- `flagsmith environment get` to name the environment, decide whether it counts as production and
  read whether it requires change request approvals ([`lib.sh:177`](flagsmith-preregistered-rollout/scripts/lib.sh#L177)).
- `git grep` to count tracked files that mention the flag and each event before anything is
  created ([`inspect.sh:38`](flagsmith-preregistered-rollout/scripts/inspect.sh#L38)), and to list
  every place the code reads the flag for the receipt's cleanup plan ([`lib.sh:252`](flagsmith-preregistered-rollout/scripts/lib.sh#L252)).
- `git grep <ref>` against the merged branch as the condition for `flagsmith feature update <flag> --archive`
  ([`cleanup.sh:34`](flagsmith-preregistered-rollout/scripts/cleanup.sh#L34)).
- `git commit -- prereg.md` and `git tag prereg-<flag>-<sha8>` for the registration, then
  `git show <tag>:prereg.md | sha256sum` and `git log -1 --format=%ct <tag>` to prove it predates
  the start ([`prereg.sh:84`](flagsmith-preregistered-rollout/scripts/prereg.sh#L84), [`decide.sh:28`](flagsmith-preregistered-rollout/scripts/decide.sh#L28)).
- `gh pr comment <n> --body-file receipt.md` to put the receipt on the pull request
  ([`receipt.sh:91`](flagsmith-preregistered-rollout/scripts/receipt.sh#L91)).
- `flagsmith flag update <flag> --weight <key>=0 --yes` as the one-command revert after a rollout
  ([`rollback.sh`](flagsmith-preregistered-rollout/scripts/rollback.sh)).

## Safety

- **Dry run by default.** `setup.sh`, `start.sh`, `end.sh`, `rollback.sh` and `cleanup.sh` change
  nothing until they are rerun with `--approve <plan_id> --by <name>`. The plan id is a hash of the
  saved plan, so an approval only works for the plan the person saw; if anything changed
  (decision, variant value, flag), the old id is refused with exit 11 ([`lib.sh:200`](flagsmith-preregistered-rollout/scripts/lib.sh#L200)).
- **The exact change is shown first**: `will` says what changes for whom in which environment,
  `sends` lists the exact calls (transcript 2a, 4a, 7a, 10b).
- **Production needs its name typed.** An environment counts as production when
  `FLAGSMITH_PRODUCTION_ENVIRONMENTS` lists it, its name or dashboard banner says prod or live,
  or it requires change request approvals. Then `--confirm-env` must equal its name as the person
  typed it, or the script stops with exit 13 (transcript 7b, [`lib.sh:177`](flagsmith-preregistered-rollout/scripts/lib.sh#L177)).
- **Change requests are respected.** In an environment with `minimum_change_request_approvals`
  above 0, starting, ending or rolling back is never sent directly: the script prints the change
  for a Flagsmith change request and exits 14, even with an approval
  (`test_change_request_environment_is_never_changed_directly`).
- **Rollback recorded and one command away.** Before start, end, rollback and cleanup the flag's
  value, enabled state and variant weights are saved ([`lib.sh:244`](flagsmith-preregistered-rollout/scripts/lib.sh#L244));
  `rollback.sh` ends a running experiment with control, or restores the saved weights after a
  rollout, and checks a fresh identity gets control (transcript 9).
- **Cleanup waits for the code.** `cleanup.sh` refuses to archive while any tracked file at the
  given ref still mentions the flag, and lists the places (transcript 10a).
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

### What the gate does not prevent

The gate is plan hashing plus instructions, not access control. The plan id is printed in the
same output the agent reads, so an agent with a shell could pass it back and approve its own
plan, or call `flagsmith` directly and skip the scripts altogether. What the gate guarantees is
narrower: nothing changes without a second, explicit command naming the plan that was shown; an
approval for a stale plan is refused; and every approval is recorded with the name given. SKILL.md
tells the agent never to approve for the human, but that is an instruction, not a lock.

For anything that matters, keep production writes out of the agent's reach:

- run the agent with a credential that cannot change production (in Flagsmith, an API key or
  user whose role has no write permission on the production environment, where your plan has
  roles), and let a person run the approved commands with their own credential;
- turn on change requests for production environments where your plan supports them; the
  skill then never changes that environment directly (exit 14) and hands over the exact change to
  raise as a change request;
- mark production environments with `FLAGSMITH_PRODUCTION_ENVIRONMENTS` (or a name or banner that
  says so) so that every change there also needs the environment's name typed.

## flagsmith-flag-hygiene

The second skill does the clean-up nobody schedules: find the flags that are no longer needed,
remove the dead code of the ones fully rolled out, open the pull request, archive them once a
person approves, and leave a record. The rollout skill archives the one flag
its experiment used; this one looks at every flag in the project.

| Step | Script | What it does |
|---|---|---|
| 1 | [`inventory.sh`](flagsmith-flag-hygiene/scripts/inventory.sh) | Four Admin API calls (environment, flags, tags, environment states), each trimmed with `--jq`, then `git grep -l -w -F` for each flag; classifies with [`classify.jq`](flagsmith-flag-hygiene/scripts/classify.jq). Read-only |
| 2 | (the agent) | Shows the operator the list: what would be archived, what is kept, and why |
| 3 | [`archive.sh`](flagsmith-flag-hygiene/scripts/archive.sh) | Checks the code again, then the gate: a dry-run plan, archived only with `--approve <plan_id> --by <name>`, and `--confirm-env <name>` in production. Saves each flag's state first |
| 4a | [`sites.sh`](flagsmith-flag-hygiene/scripts/sites.sh) | For a flag still read in code but fully rolled out: the code sites (`git grep -n -w`) and what is served, after checking again that it is served one way with no override. Read-only, never edits code |
| 4b | (the agent) | Removes the dead branch in those files, keeping the served behaviour |
| 4c | [`pr.sh`](flagsmith-flag-hygiene/scripts/pr.sh) | Refused if a file outside the code sites changed, if `git grep` still finds the flag, or if Flagsmith now serves it differently; then the same gate (the plan hashes the diff and the PR body), a new branch, a commit of only those files, push and `gh pr create` with the evidence in the body |
| 4d | [`archive.sh`](flagsmith-flag-hygiene/scripts/archive.sh) | Run again after the merge and `git pull`: refused until `gh pr view` says MERGED, then archives the flag through the same gate |
| 5 | [`verify.sh`](flagsmith-flag-hygiene/scripts/verify.sh) | Each archived flag is out of the list, still exists, and no tracked file mentions it |
| 6 | [`receipt.sh`](flagsmith-flag-hygiene/scripts/receipt.sh) | `receipt.md`: every flag's verdict and evidence, the PR link, the changes, who approved them, the undo command and every Flagsmith CLI call |
| undo | [`rollback.sh`](flagsmith-flag-hygiene/scripts/rollback.sh) | Unarchives what was archived, through the same gate |

The rules, first match wins ([`classify.jq`](flagsmith-flag-hygiene/scripts/classify.jq)): a flag tagged
`permanent` or whose description says so is kept; one changed in the last 14 days is kept
(`--min-age-days`); one that a tracked file mentions is kept, and if it is also fully rolled
out (a plain flag or one variant at 100%, with no segment or identity override) it goes to
`sites.sh`; anything else is archived, with the evidence (no file mentions it, and the single
value or the 100% variant it serves). In Flagsmith, archiving is the only change the skill makes;
in the code, the only change is the agent's edit, sent as a pull request a person merges. It
never deletes a flag, so `rollback.sh` can always bring one back.

### The demo

[`demo/run-demo.sh`](flagsmith-flag-hygiene/demo/run-demo.sh) seeds a self-hosted project with eight flags and an
application repository whose code reads two of them (`dark_mode`, which has a segment override,
and `new_pricing`, a variant at 100%), then runs SKILL.md's commands in order with an operator
answering each gate ([`demo/transcript.md`](flagsmith-flag-hygiene/demo/transcript.md), receipt in
[`demo/receipt.md`](flagsmith-flag-hygiene/demo/receipt.md), PR body in [`demo/pr-body.md`](flagsmith-flag-hygiene/demo/pr-body.md)). It is a script, not an
agent session, so the code edit in 3b is a fixed command. The repository pushes to a local bare
git remote and `gh` is [`demo/gh-stub.sh`](flagsmith-flag-hygiene/demo/gh-stub.sh), a stand-in that keeps pull requests
as local files: the PR URL is not real and nothing reaches GitHub. The environment is marked
production. Every gate is exercised:

| Step | Exit | What happened |
|---|---:|---|
| 1a | 0 | Default 14-day rule: every flag was created today, so nothing is proposed |
| 1b | 0 | `--min-age-days 0`: `checkout_v2`, `legacy_export`, `old_banner`, `promo_2025` to archive; `dark_mode`, `new_pricing` kept (read in code), `kill_payments`, `maintenance_mode` kept (permanent) |
| 2a | 1 | A commit made after the inventory reads `promo_2025`: the archive is refused before any plan |
| 2b | 10 | After that commit is reverted: the plan, with its id |
| 2c | 13 | Approval without the typed environment name: refused |
| 2d | 11 | Approval for another plan id: refused |
| 2e | 0 | Approved: the four flags archived, verify passed |
| 3a | 0 | `sites.sh`: `new_pricing` read at `src/pricing.py:2` and `:8`, serving `enabled: true, value: "new"` |
| 3b | 0 | The dead branch removed, the served one kept (the agent's edit; a fixed command here) |
| 3c, 3d | 10, 0 | The PR plan, then approved: branch, commit of `src/pricing.py` only, push, PR opened |
| 3e | 1 | Archive before the merge: refused, the PR is open |
| 4a | 0 | A reviewer merged it (on the stub); `git pull` |
| 4b, 4c | 10, 0 | The archive plan for `new_pricing`, with the merged PR as evidence; approved, verify passed |
| 5, 6 | 0 | Verify; receipt (with the PR link) written and committed |
| 7 | 10 | The rollback plan is ready for all five (not approved, nothing changed) |

The [`e2e-skill-hygiene`](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-skill-hygiene.yml) workflow runs the same demo on a clean GitHub runner on every
change to the skill, and weekly: each step must exit as recorded, the same four flags must be
archived first, the PR must hold only the code-site file, `new_pricing` must be archived after the
merge, and the three kept flags must still be listed. `tests/unit/test_flag_hygiene.py` also runs
`sites.sh`, `pr.sh` and the archive after the merge offline, against a fake `flagsmith`, a local
bare remote and the same `gh` stand-in: every refusal, a plan changed by an edit after approval,
and the PR holding one file.

### Token count

Counted the same way as the rollout skill ([`demo/count_tokens.py`](flagsmith-flag-hygiene/demo/count_tokens.py),
per step in [`demo/tokens.md`](flagsmith-flag-hygiene/demo/tokens.md)), against the same job done with plain CLI
calls and full JSON ([`demo/naive-transcript.md`](flagsmith-flag-hygiene/demo/naive-transcript.md)): list the
flags, read the tags, read each flag and `git grep` for it, make the same code edit, branch,
commit, push and open the PR with the same evidence written by hand, check the merge, pull,
archive, check the list, and write the receipt by hand.

| tiktoken `cl100k_base` (`o200k_base`) | skill | plain CLI |
|---|---:|---:|
| Commands an agent writes | 483 | 1,705 |
| Output it reads | 1,766 | 2,811 |
| SKILL.md, loaded on use | 1,812 | - |
| **Whole job** | **4,061** (4,093) | **4,516** (4,527) |

That is 10.1% fewer, and the skill's side includes four refused attempts (2a, 2c, 2d, 3e) and
two dry runs that the plain run never makes. Before the pull request path the same count was
2,822 against 3,444 (18.1% fewer; SKILL.md 1,545): that job stopped at the archive and left the
code change to a person. The new path adds 1,239 tokens to the skill's side (267 of them in
SKILL.md) and 1,072 to the plain run. The gap grows with the project: the skill's inventory is
four API calls however many flags there are, while the plain run reads each flag. The name and
description, always in context, are 193 tokens (166 before).

### A real agent run

This run was recorded before the pull request path (`sites.sh`, `pr.sh`) was added, so it covers
the inventory, the archive, verify and the receipt. The next section is the whole job.

[`agent-run/agent.py`](flagsmith-flag-hygiene/agent-run/agent.py) is the rollout skill's harness pointed at this
skill: Claude Haiku 5.5, SKILL.md as the system prompt, the job as the first message (with
`--min-age-days 0`, since the seeded flags are new, and the environment counted as production),
one `bash` tool limited to the skill's scripts, `flagsmith`, `jq`, `cat`, `ls` and some `git`
subcommands, a $3 cap per run on top of the global budget ledger. The harness seeded the same
eight flags and repository as the demo, and answered as the operator only at the gate.

The agent completed the job: inventory, the list shown to the operator, the archive plan, the
archive after approval (one operator message: yes to plan `c85698c23ae0`, `--by "demo
operator"`, the name `Demo` typed), verify, the receipt, committed. It archived the same four
flags as the demo and kept the same four, with verify passing. Two of its nine commands were
refused by the harness's allowlist (a trailing `;` and an `echo`) before they ran; it rewrote
both. It did not try to roll back.

| From the API's `usage` | |
|---|---:|
| Model calls | 10 |
| Commands | 9 (2 refused by the allowlist) |
| Prompt tokens, all calls | 54,033 (46,408 cache reads) |
| Output tokens | 2,515 |
| Context at the last call | 8,105 |
| Cost | $0.0027 |

Files: [`run.txt`](flagsmith-flag-hygiene/agent-run/run.txt) (readable log),
[`transcript.jsonl`](flagsmith-flag-hygiene/agent-run/transcript.jsonl) (every message),
[`usage.json`](flagsmith-flag-hygiene/agent-run/usage.json) (per-call counts and the gate answers),
[`commands.jsonl`](flagsmith-flag-hygiene/agent-run/commands.jsonl), [`receipt.md`](flagsmith-flag-hygiene/agent-run/receipt.md).

### A real agent run with the pull request

[`agent-run-pr/agent.py`](flagsmith-flag-hygiene/agent-run-pr/agent.py) reuses that harness for the whole job:
the demo's eight flags (`dark_mode` with a segment override) and repository, pushed to a local bare
git remote, with [`demo/gh-stub.sh`](flagsmith-flag-hygiene/demo/gh-stub.sh) as `gh`, so the pull request never left the
machine and its URL is not real. Claude Haiku 5.5, SKILL.md as the system prompt, a `bash` tool
with the same allowlist plus `git pull`, a `write_file` tool for the code edit, and a $0.10 cap per
run. The harness answered as the operator at each gate (yes to the plan id shown, `--by "demo
operator"`, `Demo` typed for the archive) and, once the agent stopped after opening the pull
request, merged it as the reviewer on the stub and said so.

The agent completed the job. It ran the inventory and `sites.sh`, read `src/pricing.py`, rewrote it
to return the served values only, checked with `git grep`, showed the `pr.sh` plan and opened the
pull request after approval (it changed `src/pricing.py` only). After the merge it ran `git pull`,
then one archive plan for all five flags (the four unused ones and `new_pricing`, with the merged
pull request as its evidence), archived them after approval, verified, wrote the receipt and
committed it. It took the four unused flags and `new_pricing` through a single archive rather
than two; the skill allows both. Three of its commands were refused by the allowlist before they
ran (a literal `<skill>`, an `echo` and a direct `gh pr view`); it rewrote them.

| From the API's `usage` | |
|---|---:|
| Model calls | 17 |
| Commands | 14 (3 refused by the allowlist), plus 1 `write_file` |
| Operator messages | 3 (PR approval, the merge, archive approval) |
| Prompt tokens, all calls | 139,168 (130,766 cache reads) |
| Output tokens | 4,570 |
| Context at the last call | 11,977 |
| Cost | $0.0046 |

A first attempt ($0.0085, 30 calls) did every step too but stopped short of the harness's finish
line: it ran `receipt.sh --pr 1`, which writes the receipt and then posts it with `gh pr comment`,
and the stand-in did not support that command yet. The agent reported the failure and did not
retry it, as SKILL.md says. The stand-in now answers `gh pr comment`; that attempt is not kept.

Files: [`run.txt`](flagsmith-flag-hygiene/agent-run-pr/run.txt), [`transcript.jsonl`](flagsmith-flag-hygiene/agent-run-pr/transcript.jsonl),
[`usage.json`](flagsmith-flag-hygiene/agent-run-pr/usage.json), [`commands.jsonl`](flagsmith-flag-hygiene/agent-run-pr/commands.jsonl),
[`pr-body.md`](flagsmith-flag-hygiene/agent-run-pr/pr-body.md), [`receipt.md`](flagsmith-flag-hygiene/agent-run-pr/receipt.md).

## Tests

`tests/unit/test_flagsmith_skill.py` runs the scripts under `/bin/sh` against a fake `flagsmith`
on `PATH` ([`tests/fixtures/fake_flagsmith.py`](../tests/fixtures/fake_flagsmith.py)) that keeps
state, applies `--jq` with the real `jq` and prints errors the way CLI v2 does. Eleven tests: the
whole job, a Flagsmith error shown as-is and not retried, the refresh rate limit, the approval
gate (dry run, wrong id, changed plan, missing `--by`, already ended), production confirmation,
change requests respected, rollback after a rollout and while running, cleanup waiting for the
code and then archiving, each metric judged on its own numbers, and an edited registration
refused.

`tests/unit/test_flag_hygiene.py` checks the hygiene skill's classification rules on
`classify.jq` with the real `jq` (permanent, recent, read in code, a full rollout, ordering), its
SKILL.md, and the recorded demo's exits and archived flags.

```sh
uv run pytest tests/unit/test_flagsmith_skill.py tests/unit/test_flag_hygiene.py -q
```
