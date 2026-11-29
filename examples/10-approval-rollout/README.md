# 10: approval before rollout

An agent that ends a Flagsmith experiment the way the study's rule says to, but only after a
person approves. The agent here is [`client.mjs`](client.mjs), a scripted MCP client with no
dependencies. It drives `forkbill-mcp` 0.2.1 over stdio and does everything up to the change
itself: it reads the results, applies the registered rule and writes the proposal. Its first
attempt to apply is refused. The approval is then given at a terminal, and the second attempt
goes through and is checked from outside the server.

There are three recorded runs. The main one is [`output-person-v021/`](output-person-v021/run.txt)
(2026-11-29, `forkbill-mcp` 0.2.1, on self-hosted Flagsmith on the owner's laptop): the run stopped at the
approval step, the owner ran `approve.sh` at their own terminal, and the server read the approver from the GitHub
CLI's signed-in login, so the signed approval says `github:Prashant-thakur77` and `via: tty` with nothing typed
but the word `approve`
([`approve-tty.typescript`](output-person-v021/approve-tty.typescript),
[`approval.json`](output-person-v021/approval.json), [`audit.jsonl`](output-person-v021/audit.jsonl)). The
rollout followed 1.7 s after the approval and a second apply with the same approval was refused.

The two earlier runs used 0.2.0, where the approver's name was passed as text. In [`output-person/`](output-person/run.txt) (2026-11-29) a person
approved: the run stopped at the approval step, and the team's own GitHub login,
`Prashant-thakur77`, read the proposal at a terminal of their own over SSH and typed `approve`
4 minutes 32 seconds after it was written. In [`output/`](output/run.txt) (2026-11-28) the demo
script typed the word, standing in for a person ([who typed it](#who-typed-approve)).

## For judges

| Criterion | Evidence in this example |
|---|---|
| Flagsmith CLI, API or MCP server | The agent's only interface is the MCP server (stdio, any MCP client). Behind it the server calls Flagsmith's Admin API for the experiment, its results, the results refresh, End Experiment and the feature state, and Flagsmith's Node SDK for the flag that three new identities get afterwards. The Flagsmith CLI creates and starts the experiment (steps 1 and 3) and checks the flag from outside the server (step 9). |
| Saves real time | [Time](#time): in the person's run the agent went from results to a proposal in 1.5 s, and from the approval to a verified rollout in 1.6 s. The approver's part is to read one proposal and type one word; the person took 4 min 32 s, all of it reading. When the study did the same step without the server, a person ran three or four commands, read the decision and, for experiment 1, looked up the winning option's id. |
| A human approves changes | A person approved at their own terminal: the session is [`output-person/approve-tty.typescript`](output-person/approve-tty.typescript), the signed approval says `"via": "tty"` and names them ([`approval.json`](output-person/approval.json)), and the audit log records it at seq 5. `apply_rollout` was refused before the approval ([`run.txt`](output-person/run.txt) step 5), a piped "approve" was refused (step 6), and a second apply with the same approval was refused (audit seq 7). Who typed in each run is [below](#who-typed-approve), and the trust model is in [the server's README](../../kit/mcp/README.md#what-the-approval-step-prevents-and-what-it-does-not). |
| Clear output | The proposal and the receipt below are copied from the run. Each says what changes, why (each of the rule's three conditions with its figure and bar) and what Flagsmith serves afterwards. |

## Run it

```sh
selfhost/bootstrap.sh                          # once, see ../README.md
(cd kit && npm ci && npm run build)            # the server this example runs
examples/10-approval-rollout/run.sh            # about 36 seconds
```

With `APPROVER=<name>`, `run.sh` stops at step 7 and waits (up to an hour, `APPROVAL_WAIT_SECONDS`)
for that person to run `examples/10-approval-rollout/approve.sh` at a terminal of their own, for
example `ssh -t <host> <repo>/examples/10-approval-rollout/approve.sh`. That script shows the
proposal, asks for the word and records the session with `script(1)`; it refuses to run without a
terminal.

It creates its own flag (`ex10_routing`), kill switch (`ex10_kill`) and experiment, so the
experiment the other examples share keeps running. For a second run on the same instance, use
`FLAG=ex10_routing_b KILL_FLAG=ex10_kill_b examples/10-approval-rollout/run.sh`. To use the
package from the registry, set
`FORKBILL_MCP_COMMAND="npx -y forkbill-mcp@0.2.1"`.

The server gets what an MCP host's configuration would give it: the SDK key and URLs from
`selfhost/.state/credentials.env`, the environment key, the Admin API URL and the instance's
master key as `FLAGSMITH_ADMIN_API_KEY`, a state directory under `work/`, and
`FORKBILL_APPROVAL_SECRET_FILE` pointing at a secret that `run.sh` generates with
`openssl rand -hex 32`. The client passes those variables on to the server. It never reads the
secret's value, and no tool result contains it.

## What happened

From [`output/run.txt`](output/run.txt), on Flagsmith 2.295.2 self-hosted, 2026-11-28:

1. `forkbill init` creates experiment 1 on `ex10_routing` and does not start it: status `created`.
2. The agent calls `register_decision_rule` with [`rule.json`](rule.json). The server checks that
   the experiment is `created`, that `lanes_v1` is a variant and that the three metrics exist,
   then records the file's SHA-256 (`c3ee2dd5...`) and its text at audit seq 0.
3. The experiment is started.
4. `forkbill demo` sends 200 simulated identities through the Python SDK. Flagsmith stored all
   885 events.
5. The agent's session (2.2 s):
   - `get_experiment_results` refreshes the results and summarises them. On task_cost, control
     has n=96 and mean 0.5054, lanes_v1 has n=104 and mean 0.3546, with chance_to_win 1.000,
     lift -0.298 and interval [-0.364, -0.233].
   - `evaluate_decision_rule` with an edited copy of the rule (cost bar 0.5 instead of 0.95) is
     refused, because its hash `a2a46fcc...` is not the registered `c3ee2dd5...`.
   - `evaluate_decision_rule` with the registered rule passes all three conditions.
   - `propose_rollout` writes proposal `rp-098f818026336e15` (below).
   - `apply_rollout` is refused: `nobody has approved proposal rp-098f818026336e15 yet. Nothing
     was sent to Flagsmith.` The experiment is still `running`.
6. `printf 'approve\n' | forkbill-mcp approve rp-098f818026336e15` exits 2: `stdin is not a
   terminal`.
7. `forkbill-mcp approve` runs in a pseudo-terminal. It shows the proposal, reads `approve` and
   writes an approval signed with the secret, valid for 60 minutes (audit seq 5).
8. The agent's second session (1.4 s): `apply_rollout` sends End Experiment, reads everything back
   and returns the receipt (below). A second `apply_rollout` with the same approval is refused:
   `already applied (audit seq 6); an approval is good for one apply`.
9. Checked without the server: the Admin API says `completed`, `rollout_decision: variant`,
   `rollout_variant: 1`. `flagsmith flag get` shows `lanes_v1` at weight 100 and no segment
   override. Five more new identities read through the Python SDK all get `policy=lanes_v1`.
10. The audit log's eight records verify with `forkbill-mcp verify-log` and with the
    repository's `integrity/verify_ledger.py`.

### The proposal

What `propose_rollout` returned, and what the person saw first at the terminal:

```text
SHIP lanes_v1: end experiment 1 ("example 10: approval before rollout (simulated traffic, not study data)") on flag ex10_routing with {"rollout_decision":"variant","rollout_variant":1}.
Why: every condition of the rule registered before the experiment started (rule.json, sha256 c3ee2dd5b357) holds on Flagsmith's results as of 2026-11-28T20:09:57.309569Z:
  [pass] primary: chance to beat control on task_cost 1.000 is at least the bar 0.95
  [pass] guardrail: P(lanes_v1 rate - control rate > -0.2) under Beta(1,1) priors, from 60/104 and 25/96 = 1.000, at least the bar 0.9
  [pass] no_guardrail_loss: chance to beat control on task_solved 0.998 is not below the losing line 0.05
After: every identity gets lanes_v1 (policy lanes_v1).
Nothing has been sent to Flagsmith. It changes only when a person approves this proposal.
```

Under it, the terminal showed the details: the proposal's hash, the rule's hash and when it was
registered, the hash of Flagsmith's raw answer, and the exact request,
`POST http://localhost:8000/api/v1/environments/{environment}/experiments/1/complete/` with
`{"rollout_decision":"variant","rollout_variant":1}`. The whole proposal is
[`output/proposal.json`](output/proposal.json).

### The receipt

```text
APPLIED: experiment 1 is completed with rollout variant (lanes_v1). Approved by demo approver (tty) at 2026-11-28T20:10:02.110Z.
Sent: POST http://localhost:8000/api/v1/environments/{environment}/experiments/1/complete/ {"rollout_decision":"variant","rollout_variant":1}
Flag ex10_routing now: own value policy control, variant weights {"lanes_v1":100}; 3 new identities read through the SDK got policy lanes_v1.
Checks: experiment_completed yes, rollout_decision_matches yes, rollout_variant_matches yes, variant_weight_100 yes, new_identities_get_rollout yes.
```

The flag's own value is still the control policy. Flagsmith rolls a variant out by setting its
weight to 100 on the environment's feature state, which is what example 03 found too, so every
identity gets `lanes_v1`.

## Time

Measured in both runs (step 11 of each `run.txt`, from the script's clock and the audit log's
timestamps):

| Step | [Person's run](output-person/run.txt) | [Scripted run](output/run.txt) |
|---|---|---|
| Agent: start the server, results, rule, proposal, refused apply | 1.5 s | 2.2 s |
| Proposal written to approval signed | 272.1 s: a person reading the proposal and typing `approve` | 3.5 s, of which the script waits 3 s before typing |
| Agent: start the server, apply, read the experiment, the flag and three identities back | 1.6 s | 1.4 s |

The person's part is to read one proposal and type `approve`.

By hand against through the server, from the study's own records:

| From the results to the change in Flagsmith | By hand, experiment 1 | Through the server, the person's run here |
|---|---|---|
| Results read | pulled at 12:02:42Z ([`analysis/flagsmith/exp1/results-20261127T120242Z.json`](../../analysis/flagsmith/exp1/results-20261127T120242Z.json)), 8 min after the last task finished (11:54:32Z, last `task_done` in [`runs/exp1/ledger.jsonl`](../../runs/exp1/ledger.jsonl)) | read by `propose_rollout` and turned into a proposal in 1.5 s, starting the server included |
| Rule applied, request written | by hand: `make analyse`, read the decision in `numbers.json`, look up the variant's numeric option id, write the CLI call | done by the tools; the proposal shows every condition against its bar and the exact request |
| Change sent to Flagsmith | 12:05Z ([D25](../../DECISIONS.md#d25-ending-experiment-1-and-making-the-winner-the-flags-own-value)): about 2.3 min after the results were pulled, 10.5 min after the last task | 1.6 s after the person approved, then read back and checked from outside |
| What the person did | four commands and two lookups | read one proposal for 4 min 32 s and typed one word |

The server saves the commands and the lookups, and the chance of a wrong option id; it does not
save the reading. Experiments 2 and 3 were applied by `analysis/decide.py`, which also removes the
commands but has no approval step at all.

The study did this step without the server, twice. What the repository records:

| | Experiment 1 ([D25](../../DECISIONS.md#d25-ending-experiment-1-and-making-the-winner-the-flags-own-value)) | Experiment 2 ([D30](../../DECISIONS.md#d30-the-registered-rule-not-a-person-ends-the-experiment)) | This example |
|---|---|---|---|
| Commands a person ran | pull the results (`analysis.pull_results`), recompute (`make analyse`), then End Experiment by hand with the CLI: `flagsmith api .../experiments/822/complete/ -X POST -F rollout_decision=variant -F rollout_variant=<id>` | `analysis.pull_results`, `make analyse`, `analysis.decide --exp exp2` (dry run), `analysis.decide --exp exp2 --apply` | `forkbill-mcp approve <id>`, then the word `approve` |
| Looked up or checked by hand | the decision in `numbers.json`, and the variant's numeric option id (the API refuses a variant key) | the dry run's output | nothing: the proposal shows the rule's hash, each figure against its bar, and the exact request |
| Approval step | none apart from who typed the command | none: `--apply` applies | required, signed, expiring, single use |
| Last task to End Experiment | about 10 minutes (11:54:32Z, the last `task_done` in `runs/exp1/ledger.jsonl`, to 12:05Z in D25) | 22 hours (20:58:36Z on 2026-11-27 to 18:59:38Z on 2026-11-28, `runs/exp2/ledger.jsonl`), most of it waiting until the next evening | 2.2 s to the proposal; then however long the person takes |

What the server saves is the person's steps, and the ways each one can go wrong: the commands,
the id lookup and the hand check against the bars. It does not remove the wait for a person,
because that wait is the approval step. For experiment 2 that wait was most of the 22 hours.
With approval by GitHub comment ([server README](../../kit/mcp/README.md#approving)), the person
can approve from wherever they are, without a shell on the machine.

## Who typed "approve"

In [`output-person/`](output-person/run.txt), a person: the team's GitHub login
`Prashant-thakur77`, at a terminal on their own laptop, connected to the machine running the
example with `ssh -t` and running `approve.sh`. That run used `forkbill-mcp` 0.2.0, where the
approver's name was passed as text (`--as`). Since 0.2.1 the name is not typed: `approve` reads
the GitHub CLI's signed-in login (`github:<login>`) or else the OS account (`os:<user>@<host>`),
and when `FORKBILL_APPROVERS` is set only those GitHub logins can approve at a terminal. The proposal they read and the word they typed are
in [`output-person/approve-tty.typescript`](output-person/approve-tty.typescript), recorded on
the server side by `script(1)`.

In [`output/`](output/run.txt), no person. `script(1)` gives the `approve` command a
pseudo-terminal, and `run.sh` types `approve` into it 3 seconds after starting it, standing in for
the person. The prompt, the
proposal shown and the answer are recorded as they appeared, in
[`output/approve-tty.typescript`](output/approve-tty.typescript) (raw, with carriage returns) and
step 7 of `run.txt` (cleaned).

This is also the honest limit of the terminal check. It stops a program that only pipes an
answer in (step 6). It does not stop a program that can start a pseudo-terminal, which is any
program with a shell. What an agent with only the MCP tools cannot do is sign an approval: that
takes the secret, and the server never returns it. An agent that can run commands as the
server's user can read the secret and approve by itself. The
[trust model](../../kit/mcp/README.md#what-the-approval-step-prevents-and-what-it-does-not) says
how to keep that from happening.

## What is simulated

The traffic, and in the scripted run the approver. The 200 identities are `forkbill demo`'s deterministic fake agent
loop (no model calls, illustrative prices), and the experiment is named "simulated traffic, not
study data". `lanes_v1` wins because the fake loop is written that way, so the numbers say
nothing about real routing. In `output/`, "demo approver" is the name `run.sh` passed with
`--as` in 0.2.0; since 0.2.1 the scripted run records the machine's OS account instead.

Everything on the Flagsmith side is real: the experiment, the stored events, the results
Flagsmith computed, the End Experiment call and the flag read back afterwards.

## Files

| File | What it is |
|---|---|
| [`rule.json`](rule.json) | The decision rule, registered at step 2 |
| [`client.mjs`](client.mjs) | The scripted MCP client: `register`, `propose` and `apply` sessions |
| [`run.sh`](run.sh) | The whole example |
| [`output/run.txt`](output/run.txt) | What it printed, secrets filtered by `examples/capture.sh` (none were printed) |
| [`output/transcript-register.jsonl`](output/transcript-register.jsonl), [`-propose`](output/transcript-propose.jsonl), [`-apply`](output/transcript-apply.jsonl) | Every JSON-RPC message of the three sessions |
| [`output/approve-tty.typescript`](output/approve-tty.typescript) | The terminal session of the approval, as `script(1)` recorded it |
| [`output/proposal.json`](output/proposal.json), [`output/approval.json`](output/approval.json) | The proposal and the signed approval |
| [`output/audit.jsonl`](output/audit.jsonl) | The audit log: eight hash-chained records |
| [`output/flagsmith-results.json`](output/flagsmith-results.json) | Flagsmith's raw results answer the proposal was computed from |
| [`approve.sh`](approve.sh) | The person's side of `APPROVER=<name> run.sh` |
| [`output-person/`](output-person/run.txt) | The same files from the run a person approved (2026-11-29); `run.txt` was saved with `tee` and checked with gitleaks (no secrets) |

Check the audit log yourself:

```sh
node kit/mcp/dist/src/cli.js verify-log examples/10-approval-rollout/output-person/audit.jsonl
uv run python -m integrity.verify_ledger examples/10-approval-rollout/output-person/audit.jsonl
uv run python -m integrity.verify_ledger examples/10-approval-rollout/output/audit.jsonl
```
