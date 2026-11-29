# forkbill-mcp

An MCP server that puts an agent's model routing behind a Flagsmith experiment. The agent asks
the server which models to use for a task, Flagsmith picks the arm, the agent reports how the
task ended, and anyone can later re-derive the arm offline from a saved environment document.

It is the [Fork in the Bill](https://forkbill.prashantthakur.dev) experiment loop as tools: that
project ran a pre-registered A/B test on a coding agent's routing (planning on a large model,
grunt work on a small one) and measured dollars per solved task. This server lets any agent that
speaks MCP run the same kind of test on its own routing. All of the logic comes from the
[`forkbill`](https://www.npmjs.com/package/forkbill) kit; the server adds the MCP surface and
checks that Flagsmith accepted what was sent.

The server never chooses an arm. If Flagsmith cannot serve a valid policy, the tool returns
Flagsmith's error and no models.

Since 0.2.0 it also ends the experiment, with a person in the middle. The agent reads
Flagsmith's results, applies a decision rule that was registered before the experiment started,
and proposes the End Experiment call the rule calls for. Nothing changes in Flagsmith until a
person approves that exact proposal at a terminal (or with a GitHub comment). The agent then
applies it and gets a receipt, and every step goes into a hash-chained audit log. See
[Rolling out the winner](#rolling-out-the-winner-after-a-person-approves).

Since 0.3.0 the same approval covers any flag change. `propose_flag_change` writes a proposal to
turn a feature on or off in an environment, or to set its value or its variant weights, and
`apply_flag_change` sends it only after a person approves that exact proposal with the same
`forkbill-mcp approve <id>`. `watch_experiment` polls an experiment's results and writes the
rollout proposal the first time the registered rule holds; it never applies. See
[Changing a flag after a person approves](#changing-a-flag-after-a-person-approves).

## For judges (Track 02: AI agents and feature flags)

| Criterion | Evidence |
|---|---|
| Flagsmith CLI, API or MCP server | The agent works through this MCP server only (stdio, any MCP client). Behind it the server calls Flagsmith's Admin API for experiments, results, the results refresh, End Experiment and feature states, over HTTP with an organisation key or through the Flagsmith CLI (`FORKBILL_ADMIN_VIA=cli`). It reads flags with Flagsmith's Node SDK: remote, local evaluation or an Edge Proxy for the routing tools, and three new identities after a rollout. [Example 10](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/examples/10-approval-rollout) also uses the Flagsmith CLI to create and start the experiment and to check the flag from outside the server. |
| Saves real time | In example 10's run that a person approved, the agent went from results to a proposal in 1.5 s and from the approval to a verified rollout in 1.6 s; the person's part was to read one proposal and type one word, which took them 4 min 32 s. By hand, experiment 1's step from the results being pulled to End Experiment took about 2.3 minutes of commands and lookups (the make step, reading the decision, looking up the variant's numeric id, the CLI call); through the server the machine's part is about 3 s, and what is left is the person reading ([the comparison](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/examples/10-approval-rollout#time)). The study ended its own three experiments without this server: experiment 1 by hand (three or four commands, reading the decision and looking up the winning option's numeric id) and experiments 2 and 3 with `analysis/decide.py`, which applies the rule with no approval step. From the last task to End Experiment took about 10 minutes for experiment 1, 22 hours for experiment 2 and three and a half hours for experiment 3, most of it waiting for a person overnight. So this server's approval step has run in example 10's two recordings on simulated traffic (one where a person read the proposal at their own terminal and typed the word, one where the demo script typed it) and in the tests (the GitHub path against a stand-in `gh`). The server removes the commands and the checks, not the wait for a person; [example 10's Time section](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/examples/10-approval-rollout#time) has the sources. Since 0.3.0 `watch_experiment` also takes over the checking back: it polls the results every 6 minutes by default (Flagsmith refreshes them at most once per 5) and has the rollout proposal waiting the first time the rule holds. |
| A human approves changes | `apply_rollout` refuses until a person approves that exact proposal with `forkbill-mcp approve <id>` at a terminal. In [example 10's person run](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/examples/10-approval-rollout/output-person) a person did exactly that at a terminal of their own, and the audit log names them. Since 0.2.1 the approver's name is not typed: it is read from the GitHub CLI's signed-in login, or else the OS account, and `FORKBILL_APPROVERS` limits who can approve. The approval is HMAC-signed, expires and is used up by one apply, and the command refuses a piped answer. A `/approve <id>` comment from an allowed GitHub login also counts. The [trust model](#what-the-approval-step-prevents-and-what-it-does-not) says what this stops and what it does not. Since 0.3.0 this covers any flag change, not only ending an experiment: `apply_flag_change` (on, off, a value or variant weights) refuses the same way, and an environment listed in `FORKBILL_PROTECTED_ENVIRONMENTS` also needs its name typed at approval. [Example 12](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/examples/12-flag-change-approval) runs both on a clean runner on every change. |
| Clear output | The proposal and the receipt are a few lines each: what changes, why (each of the rule's three conditions with its figure and its bar), what the flag serves afterwards, and the checks read back from Flagsmith. Real excerpts are [below](#rolling-out-the-winner-after-a-person-approves). |

## Run it

Node 22 or later. The server speaks MCP over stdio, so an MCP client starts it:

```json
{
  "mcpServers": {
    "forkbill": {
      "command": "npx",
      "args": ["-y", "forkbill-mcp"],
      "env": {
        "FLAGSMITH_SERVER_KEY": "<your environment key>"
      }
    }
  }
}
```

That block works in any MCP client that reads the usual `mcpServers` configuration. Keep the key
in the client's configuration or secret store, not in a file you commit.

In Claude Code, the server also installs as a plugin together with the repository's Flagsmith
skill: `/plugin marketplace add Prashant-thakur77/fork-in-the-bill`, then
`/plugin install flagsmith-experiments@fork-in-the-bill`. The plugin passes the variables below
through from your environment; see
[`plugins/flagsmith-experiments`](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/plugins/flagsmith-experiments).

Flagsmith needs four things before the first task: a multivariate flag whose value is a routing
policy (`agent_routing`), a keyed variant per arm, the four metrics, and a running experiment on
the flag. The repository's `forkbill init` command creates all of them from policy files; see
[Use the kit on your own agent](https://github.com/Prashant-thakur77/fork-in-the-bill#use-the-kit-on-your-own-agent).
A boolean flag named `routing_kill` is the kill switch.

## Tools

| Tool | What it does | Talks to Flagsmith |
|---|---|---|
| `get_routing_policy` | Returns the routing policy for one task and records the exposure. | yes |
| `report_outcome` | Sends the task's cost, solve, turns and seconds as metric events. | yes |
| `get_kill_switch` | Reads the kill switch flag. | yes, one read |
| `explain_assignment` | Re-derives an identity's arm from a saved environment document and shows the working. | no |
| `price_usage` | Turns token counts into dollars with the pricing table. | no |
| `register_decision_rule` | Records a rule file's SHA-256 for an experiment that has not started. | reads the experiment |
| `get_experiment_results` | Summarises Flagsmith's results per metric: n, mean, chance to win, lift, interval, sample-ratio p. | reads (and refreshes) results |
| `evaluate_decision_rule` | Applies the registered rule and says ship or keep, with the reason per condition. | reads results |
| `propose_rollout` | Writes a proposal with the exact End Experiment request and the approve command. | no write |
| `apply_rollout` | Sends that request once a valid approval exists, reads it back, returns a receipt. | yes, after approval |
| `watch_experiment` | Polls the results on an interval (default 6 min, up to a time limit) and writes the rollout proposal the first time the rule holds. Never applies. | reads (and refreshes) results |
| `propose_flag_change` | Writes a proposal to turn a feature on or off, set its value or its variant weights: the state read now, the exact Admin API request, what is served afterwards. | reads |
| `apply_flag_change` | Sends that request once a valid approval exists, reads the flag back, returns a receipt. | yes, after approval |

### get_routing_policy

Input: `identity` (one per task), optional `traits`, optional `fallback_policy`.

The server reads the kill switch, then calls the SDK's `getExperimentFlag` for the routing flag,
which records the exposure when the identity is enrolled in a running experiment. The exposure is
flushed at once. The result has the policy (model, token limit and effort for the `main` and
`delegate` lanes, the per-task caps for turns, dollars and seconds, and `prompt_variant`), the
`variant` key, `from_experiment`, and `exposure_recorded`, which is true only when Flagsmith's
events API accepted the exposure. `source` says how the policy was chosen: `experiment`, `flag`
(no experiment enrols this identity), `kill_switch` or `fail_closed`.

It is an error, with Flagsmith's own message in it, when the kill switch or the flag cannot be
read, when the flag's value is not a valid policy, and when the exposure was not accepted. No
policy comes back in those cases. The one exception is `fallback_policy`: pass a complete policy
and the server returns it for an unreadable or invalid flag and for the kill switch, marked
`source: "fail_closed"` with the reason in `fail_reason`. Without it, the kill switch serves the
flag's own environment value, which is the control arm.

A second call for the same identity in one session returns the first answer and does not ask
Flagsmith again, so a task cannot be exposed twice or change arm.

### report_outcome

Input: `identity`, `cost_usd`, `solved`, `turns`, `seconds`, optional
`exposure_recorded_elsewhere`.

Sends `task_cost`, `task_turns` and `task_seconds` for every task and `task_solved` (value 1)
only when `solved` is true, each flushed before the next, with the same identifier as the
exposure. These are the events the study's harness sends. Report unsolved and capped tasks too:
leaving them out makes an arm look cheaper than it is.

Nothing is sent for an identity that was not exposed (kill switch on, no running experiment), and
the result says so. A second report for the same identity is refused, because it would count the
task twice. If the server restarted between the two calls it no longer knows about the exposure;
set `exposure_recorded_elsewhere` to true to send anyway. The result lists the events Flagsmith
accepted and the call is an error if any was refused.

### get_kill_switch

No input. Reads `routing_kill` at environment level and returns `enabled`. When the switch is on,
`get_routing_policy` serves the control policy and records no exposure, so tasks keep running but
stay out of the experiment's data.

### explain_assignment

Input: `identity`, and either `environment_document_path` or `environment_document` (the JSON
that `flagsmith environment document` prints), plus optional `flag`, `traits` and
`expected_variant`.

Flagsmith buckets by hashing, so the arm an identity gets is fixed by the environment document.
The tool recomputes it the way `integrity/verify_assignment.py` does and prints each step: the
hashing key, the md5 of every segment check, the remainder mod 9999, the percentage, the feature
state chosen, the md5 of the split and the range it lands in. It then evaluates the same document
with Flagsmith's own engine (the SDK in offline mode) and reports whether the two agree. With
`expected_variant`, or when the identity was assigned in this session, it also says whether that
matches.

It needs no key and makes no request. The environment key inside the document is never printed;
hash inputs show `<api_key>` in its place. The md5 recomputation covers percentage-split
segments, which is what an experiment rollout uses. For a document with other segment rules the
working is left out and the engine's answer is reported.

### price_usage

Input: `calls`, a list of token counts (`input_tokens`, `output_tokens`, `cache_write_5m_tokens`,
`cache_write_1h_tokens`, `cache_read_tokens`), each with a `model` or a `lane`; optional
`identity`.

Returns dollars per call, per lane and in total, rounded to six places as `task_cost` is. With
`identity`, a call that names only a lane is priced with that task's policy, and the total is
compared with the policy's `usd_per_task` cap. Prices are flat per-token rates; a higher tier that
a provider charges above some prompt length is not applied.

## Rolling out the winner after a person approves

The agent does the reading and the arithmetic, and a person makes the change. The agent can, on its
own:

- register a decision rule for an experiment that has been created but not started;
- read the experiment's results from Flagsmith;
- apply the registered rule to them and say ship or keep, condition by condition;
- write a proposal: the exact End Experiment request, what the flag will serve afterwards, and
  the command that approves it.

It stops there. Ending the experiment changes what every identity gets, so `apply_rollout`
refuses until a person has approved that exact proposal. Here is the flow as
[example 10](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/examples/10-approval-rollout)
ran it against a self-hosted Flagsmith with simulated traffic, copied from its output. The rule
was registered while the experiment was `created`. An edited copy of it was refused
(`hashes to a2a46fcc..., but the rule registered for experiment 1 ... is c3ee2dd5...`). Then
`propose_rollout` returned:

```text
SHIP lanes_v1: end experiment 1 ("example 10: approval before rollout (simulated traffic, not study data)") on flag ex10_routing with {"rollout_decision":"variant","rollout_variant":1}.
Why: every condition of the rule registered before the experiment started (rule.json, sha256 c3ee2dd5b357) holds on Flagsmith's results as of 2026-11-28T20:09:57.309569Z:
  [pass] primary: chance to beat control on task_cost 1.000 is at least the bar 0.95
  [pass] guardrail: P(lanes_v1 rate - control rate > -0.2) under Beta(1,1) priors, from 60/104 and 25/96 = 1.000, at least the bar 0.9
  [pass] no_guardrail_loss: chance to beat control on task_solved 0.998 is not below the losing line 0.05
After: every identity gets lanes_v1 (policy lanes_v1).
Nothing has been sent to Flagsmith. It changes only when a person approves this proposal.
```

The agent's `apply_rollout` straight after that:

```text
Refused: nobody has approved proposal rp-098f818026336e15 yet. Nothing was sent to Flagsmith. Ask the person to review the proposal and run `forkbill-mcp approve rp-098f818026336e15` if they agree.
```

A person ran `forkbill-mcp approve rp-098f818026336e15`, read the same proposal with its
details, and typed `approve`. The agent's next `apply_rollout` returned the receipt:

```text
APPLIED: experiment 1 is completed with rollout variant (lanes_v1). Approved by demo approver (tty) at 2026-11-28T20:10:02.110Z.
Sent: POST http://localhost:8000/api/v1/environments/{environment}/experiments/1/complete/ {"rollout_decision":"variant","rollout_variant":1}
Flag ex10_routing now: own value policy control, variant weights {"lanes_v1":100}; 3 new identities read through the SDK got policy lanes_v1.
Checks: experiment_completed yes, rollout_decision_matches yes, rollout_variant_matches yes, variant_weight_100 yes, new_identities_get_rollout yes.
```

(The run's approve command and refusal carry `FORKBILL_STATE_DIR=...` in front, because the
example keeps its state under `work/`.)

### The decision rule

A JSON file, written before the experiment starts. Its SHA-256 is what gets registered, so the
bytes of the file are the rule:

```json
{
  "forkbill_rule": 1,
  "name": "roll out lanes_v1 if it costs less and solves no fewer tasks",
  "control": "control",
  "treatment": "lanes_v1",
  "primary": { "metric": "task_cost", "min_chance_to_win": 0.95 },
  "guardrail": { "metric": "task_solved", "margin": 0.2, "min_probability": 0.9, "prior": [1, 1] },
  "no_guardrail_loss": { "metric": "task_solved", "losing_below": 0.05 }
}
```

Ship the treatment only if all three hold: Flagsmith's chance to beat control on the primary
metric is at least `min_chance_to_win`; the probability that the guardrail metric fell by no more
than `margin` is at least `min_probability` (Beta posteriors for an occurrence metric, integrated
numerically; a normal approximation for a mean); and Flagsmith's chance to beat control on the
guardrail is not below `losing_below`. A metric with no verdict yet fails its condition. Unknown
fields are refused, so a typo cannot drop a condition. The evaluation is the kit's
`evaluateDecisionRule`; on experiment 2's saved Flagsmith answer, with the study's registered
thresholds, it keeps control because the cost and guardrail conditions both fail, which is the
decision the study applied.

### The tools

`register_decision_rule` (`experiment_id`, `rule_path`) reads the experiment and refuses unless
its status is `created`: a rule registered after results exist is not a pre-registration. It
also refuses a treatment that is not a variant of the flag, a metric the experiment does not
have, and a second, different rule for the same experiment. The record, with the rule's text, goes
into the audit log.

`get_experiment_results` (`experiment_id`, `refresh`, default true) asks Flagsmith to recompute
the results, waits for it, and returns per metric and variant the identities, mean and standard
deviation, and Flagsmith's chance to win, lift and interval, plus exposures per variant and the
sample-ratio p-value. The raw answer is saved under the state directory with its SHA-256.

`evaluate_decision_rule` (`experiment_id`, `rule_path`, `refresh`, default false) refuses a rule
file whose hash is not the registered one, naming both hashes, and otherwise returns `ship` or
`keep` with each condition's value, bar and reason.

`propose_rollout` (`experiment_id`, `rule_path`) evaluates the rule again and writes a proposal
for a running experiment: the rule's hash and registration, the results' time and hash, the
outcome with its reasons, the request (`POST .../experiments/<id>/complete/` with
`rollout_decision: "variant"` and the winning option's id, or `rollout_decision: "control"`),
what the flag will serve afterwards, and a one-paragraph summary. The proposal id is `rp-` and the
first 16 hex digits of the SHA-256 of that content, so any change to it is a different proposal.
The result carries the command a person runs to approve it. Nothing is sent to Flagsmith.

`apply_rollout` (`proposal_id`) checks, in this order, that the proposal file still hashes to its
id and is in the log, that it was not applied before, that the audit log's chain verifies, that
the rule is still the registered one, that a valid approval exists, and that the experiment is
still running. Then it sends the request, reads the experiment and the environment's feature
state back, reads the flag for three new identities through the SDK when an environment key is
configured, and returns a receipt with `checks` and `verified`. A refusal sends nothing and is
logged with its reason.

### Changing a flag after a person approves

`propose_flag_change` (`feature`, and any of `enabled`, `value`, `weights`, plus an optional
`reason`) reads the feature's environment-level state from Flagsmith and writes a proposal: the
environment and whether it is protected, the state now, the state afterwards, the exact request
(`PATCH .../environments/{environment}/featurestates/<id>/` with only the fields that change) and
a short summary. `weights` maps variant keys to whole percentages, 0 to 100 and at most 100 in
all. The id is `fc-` and 16 hex digits of the content's SHA-256. It refuses a feature the project
does not have, a variant the flag does not have, weights on a flag with no variants, a change
that changes nothing, and an environment on Flagsmith's feature versioning (v2), whose changes go
through versions this server does not write. Nothing is sent. A flag change is approved at a terminal only; the GitHub comment path is for rollouts.

`apply_flag_change` (`proposal_id`) checks the proposal against its hash and the audit log, that
it was not applied before, that the log's chain verifies, that a valid approval exists, that the
environment was not made protected after the proposal, and that the flag still reads what the
proposal read: a flag someone else changed in between is refused, so an approval cannot
overwrite a change the person never saw. Then it sends the request, reads the feature state back
and, with an environment key configured, what three new identities get, and returns a receipt
with `checks` and `verified`.

`watch_experiment` (`experiment_id`, `rule_path`, `interval_seconds` default 360, `max_minutes`
default 60, `refresh` default true) evaluates the registered rule on each poll. With `refresh` it
refuses an interval under 300 s, because Flagsmith accepts one results refresh per 5 minutes. It
stops the first time the rule says ship, and writes the rollout proposal (as `propose_rollout`
does), when the experiment is no longer running, or at the time limit, and returns every poll
it made: when, the results' time, the outcome and the conditions that failed. A poll before
Flagsmith has any results counts as `no_results`. It never applies.

[Example 12](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/examples/12-flag-change-approval)
watches a small simulated experiment until it proposes, then turns its kill switch on and off,
each after a scripted terminal approval, against a self-hosted Flagsmith.

### Approving

```sh
export FORKBILL_APPROVAL_SECRET_FILE=~/.forkbill-approval-secret   # the same secret the server has
forkbill-mcp approve rp-1a2b3c4d5e6f7a8b
```

`approve` refuses at once when stdin is not a terminal. Otherwise it checks the proposal against
its id and the audit log, prints it (experiment, rule hash and registration, results, each
condition, the exact request, what the flag serves afterwards), and asks for the word `approve`.
Anything else declines, and the decline is logged. On `approve` it writes an approval signed with
HMAC-SHA256 over the proposal id and hash, the approver, and the approval's time and expiry
(`--valid-minutes`, default 60). The approver is not typed: it is the GitHub CLI's signed-in login,
recorded as `github:<login>` (from `gh api user`), or else the operating-system account, recorded
as `os:<user>@<host>`; `--identity github` requires the first. When `FORKBILL_APPROVERS` lists
GitHub logins, only those logins can approve at a terminal, as for comments. The server holds the same secret
only to verify approvals; it never puts it in a result, a log line or an error. One approval
is good for one apply. The command takes either kind of proposal, `rp-` or `fc-`. For a flag
change to an environment listed in `FORKBILL_PROTECTED_ENVIRONMENTS` it then also asks for the
environment's name, and anything other than the exact name declines.

Approval by GitHub comment is the other way in. Set `FORKBILL_GITHUB_REPO` (`owner/name`) and
`FORKBILL_APPROVERS` (logins), and `propose_rollout` opens an issue holding the proposal with the
GitHub CLI's login. A comment whose whole text is `/approve <proposal-id>`, by a listed login,
never edited, written after the proposal and less than `FORKBILL_GITHUB_APPROVAL_MINUTES` (1440)
old, approves it. The server reads comments and never writes one.

### What the approval step prevents, and what it does not

It prevents an agent that can only call this server's tools from changing the flag on its own.
No tool sends End Experiment or a flag change without an approval that verifies with a secret the agent never
sees. An approval is bound to one proposal's hash, expires, and is used up by one apply, so it
cannot be replayed for a different request or a second time. The rule cannot be swapped once the
experiment is running, and an edit to an earlier audit record stops every later apply.

It does not stop an agent that can run commands as the same operating-system user as the
server. HMAC is symmetric: the server has to hold the secret to verify, so anything that can read
the server's environment, the MCP client's configuration or the secret file can sign an approval.
The terminal check is not a boundary either: `script(1)` gives any program a pseudo-terminal, which
is how example 10 types the person's answer. Other limits:

- The audit log is hash-chained, not signed. It shows an edited record, but someone who can write
  the file can rewrite the whole chain consistently. Keep the last hash somewhere else (a commit,
  a ticket) if that matters.
- The Admin API key in the server's environment can do anything Flagsmith lets it do. An agent
  that can read it does not need this server at all.
- A protected environment's typed name is a check that the person read which environment it is,
  not a second factor: it is typed at the same terminal.
- A flag change is refused if the flag changed after the proposal read it, but only for the
  fields the proposal covers at the environment level; segment and identity overrides are not
  compared.
- A proposal is only as right as Flagsmith's answer. The raw answer is saved and hashed so that
  a person can check it. The approved request is sent as it was approved: if traffic continues
  after the proposal, the results can move, and the expiry bounds how far.

So run the agent without a shell as the server's user, for example with the server in its own
container or under its own account, and keep the secret in a file only that account can read
(`FORKBILL_APPROVAL_SECRET_FILE`). The stronger option is GitHub: the approval then comes from
the approver's own GitHub account on another machine. The server only reads it, and if the
server's `gh` login is a reader that is not in `FORKBILL_APPROVERS`, even an agent with that
login cannot approve.

### Configuration

| Variable | Meaning | Default |
|---|---|---|
| `FLAGSMITH_ENVIRONMENT` | The environment key the Admin API paths use. It is never written to a file or shown; files record a hash of it. | none |
| `FORKBILL_ADMIN_VIA` | `http`, or `cli` to send Admin API calls through the Flagsmith CLI's own login (`flagsmith api`). | `http` |
| `FLAGSMITH_ADMIN_API_URL` | Admin API base, for example `http://localhost:8000/api/v1/` or `https://api.flagsmith.com/api/v1/`. | none |
| `FLAGSMITH_ADMIN_API_KEY` | An organisation API key, sent as `Authorization: Api-Key <key>`. | none |
| `FLAGSMITH_BIN` | The Flagsmith CLI, with `FORKBILL_ADMIN_VIA=cli`. | `flagsmith` |
| `FORKBILL_STATE_DIR` | Proposals, approvals, saved results and `audit.jsonl`. | `~/.forkbill` |
| `FORKBILL_APPROVAL_SECRET` | The approval secret, 32 characters or more. `FORKBILL_APPROVAL_SECRET_FILE` reads it from a file instead. | none |
| `FORKBILL_GITHUB_REPO`, `FORKBILL_APPROVERS` | Approval by issue comment: the repository, and the GitHub logins allowed to approve. Since 0.2.1, `FORKBILL_APPROVERS` also limits approvals at a terminal to those logins (read from the GitHub CLI). | off |
| `FORKBILL_PROTECTED_ENVIRONMENTS` | Comma-separated environment names. Approving a flag change to one of them also needs its name typed. | none |
| `FORKBILL_GITHUB_APPROVAL_MINUTES`, `FORKBILL_GH_BIN` | How long an approving comment counts, and the GitHub CLI. | 1440, `gh` |

```json
{
  "mcpServers": {
    "forkbill": {
      "command": "npx",
      "args": ["-y", "forkbill-mcp@0.3.0"],
      "env": {
        "FLAGSMITH_SERVER_KEY": "<server-side key>",
        "FLAGSMITH_SDK_API_URL": "http://localhost:8000/api/v1/",
        "FLAGSMITH_EVENTS_API_URL": "http://localhost:8000/api/",
        "FLAGSMITH_ENVIRONMENT": "<environment key>",
        "FLAGSMITH_ADMIN_API_URL": "http://localhost:8000/api/v1/",
        "FLAGSMITH_ADMIN_API_KEY": "<organisation API key>",
        "FORKBILL_STATE_DIR": "/home/you/.forkbill",
        "FORKBILL_APPROVAL_SECRET_FILE": "/home/you/.forkbill-approval-secret"
      }
    }
  }
}
```

The person who approves needs the same `FORKBILL_STATE_DIR` and the same secret
(`openssl rand -hex 32 > ~/.forkbill-approval-secret; chmod 600 ~/.forkbill-approval-secret`).

### The audit log

`<state>/audit.jsonl` uses the repository's ledger format (`integrity/ledger.py`): one record per
line, `hash = sha256(prev_hash + canonical_json(payload))`, kind `config`, and the step in
`payload.event`: `rule_registered`, `rule_evaluated`, `rollout_proposed`, `rollout_issue_opened`,
`apply_refused`, `rollout_declined`, `rollout_approved`, `rollout_applied`, `apply_failed`. The
canonical JSON is byte for byte Python's, so either verifier checks it:

```sh
forkbill-mcp verify-log                                  # this package
python -m integrity.verify_ledger ~/.forkbill/audit.jsonl   # the repository's verifier
```

## Resources and prompt

| URI | Contents |
|---|---|
| `forkbill://pricing` | The pricing table in use, its source and the date it was checked. |
| `forkbill://config` | Mode, API hosts, flag names and whether exposures are recorded. The key shows as set or not set. |
| `forkbill://routing-policy` | The policy format field by field, with an example. |

The prompt `route_behind_experiment` (arguments `agent` and `identity_scheme`, both optional)
gives an agent the whole loop as instructions: one identity per task, the policy before the first
model call, the outcome after the last, and what to do when Flagsmith fails.

## Environment variables

Configuration is by environment variable only. The names are the ones the rest of the kit uses.

| Variable | Meaning | Default |
|---|---|---|
| `FLAGSMITH_SERVER_KEY` | Flagsmith environment key. `FLAGSMITH_ENVIRONMENT_KEY` is read if this is not set. The local modes need a server-side key (`ser.`). | none |
| `FLAGSMITH_SDK_API_URL` | SDK API base of a self-hosted Flagsmith, ending in `/api/v1/`. `FLAGSMITH_API_URL_SDK` is read too. | Flagsmith Cloud |
| `FLAGSMITH_EVENTS_API_URL` | Events API base, ending in `/api/`. Required whenever the line above is set. | Flagsmith Cloud |
| `FLAGSMITH_EDGE_API_URL` | Edge Proxy SDK base, for the `edge` and `edge-local` modes. | none |
| `FORKBILL_MODE` | `remote`, `local`, `edge` or `edge-local`. | `remote` |
| `FORKBILL_FLAG` | Name of the routing flag. | `agent_routing` |
| `FORKBILL_KILL_FLAG` | Name of the kill switch flag. `none` turns the check off. | `routing_kill` |
| `FORKBILL_PRICING_FILE` | Path of a pricing table to use in place of the built-in one. | built-in |
| `FORKBILL_REQUEST_TIMEOUT_SECONDS` | Timeout of a flag read. | 10 |
| `FORKBILL_RETRIES` | Retries of a flag read after a network error. | 3 |
| `FORKBILL_LOG_LEVEL` | `debug`, `info`, `warn`, `error` or `silent`. | `warn` |

Logs go to stderr as JSON lines. The key is never logged and is stripped from every tool result
and error before it leaves the server.

With no key set, the server still starts: `explain_assignment` and `price_usage` work, and the
other routing tools return an error that names the variable to set. The rollout tools have their
own settings, listed under [Configuration](#configuration), and say the same when one is missing.

A pricing table is JSON shaped like this, in US dollars per million tokens:

```json
{
  "checked_on": "2026-11-27",
  "models": {
    "<model id>": { "input": 2.0, "output": 10.0, "cache_write_5m": 2.5, "cache_write_1h": 4.0, "cache_read": 0.1 }
  }
}
```

### Evaluation modes

| Mode | Flags come from | Exposure recorded |
|---|---|---|
| `remote` | the core API, one identity request per read | yes |
| `local` | the environment document, evaluated in the server process | yes |
| `edge` | an Edge Proxy's identity endpoint | no |
| `edge-local` | the Edge Proxy's copy of the environment document, evaluated in process | yes |

An Edge Proxy identity response carries no variant and no experiment, so in `edge` mode the right
value is served but nothing is exposed and `report_outcome` sends nothing. Use `edge-local` to
run an experiment through a proxy. Events always go to the core API.

## A worked example

One task, start to finish. The output below is from the server running against the test
suite's local stand-in for Flagsmith, with some of the JSON trimmed.

The agent asks for the policy:

```text
get_routing_policy {"identity": "task:0002", "traits": {"repo": "acme/widgets", "language": "go"}}
```

```json
{
  "identity": "task:0002",
  "flag": "agent_routing",
  "variant": "lanes_v1",
  "source": "experiment",
  "from_experiment": true,
  "exposure_recorded": true,
  "policy": {
    "policy": "lanes_v1",
    "schema": 1,
    "main": { "model": "claude-sonnet-5-5", "max_tokens": 8000, "cache": true, "effort": "medium" },
    "delegate": { "model": "claude-haiku-5-5", "max_tokens": 2048, "max_context_tokens": 24000, "effort": "low" },
    "caps": { "turns": 40, "usd_per_task": 0.6, "seconds": 1200 },
    "prompt_variant": "delegate_v1"
  },
  "fail_reason": null,
  "reused": false,
  "note": "Run the task with these models and caps, then call report_outcome once with the same identity."
}
```

It runs the task with those two models, counting tokens per lane, and prices them:

```text
price_usage {"identity": "task:0002", "calls": [
  {"lane": "main", "input_tokens": 20000, "output_tokens": 2000},
  {"lane": "delegate", "input_tokens": 150000, "output_tokens": 6000}]}
```

```json
{
  "calls": [
    { "lane": "main", "model": "claude-sonnet-5-5", "tokens": 22000, "usd": 0.06 },
    { "lane": "delegate", "model": "claude-haiku-5-5", "tokens": 156000, "usd": 0.018 }
  ],
  "total_tokens": 178000,
  "total_usd": 0.078,
  "cap_usd": 0.6,
  "over_budget": false
}
```

When the task ends it reports the outcome:

```text
report_outcome {"identity": "task:0002", "cost_usd": 0.078, "solved": true, "turns": 5, "seconds": 61.5}
```

```json
{
  "identity": "task:0002",
  "variant": "lanes_v1",
  "events": [
    { "event": "task_cost", "value": 0.078 },
    { "event": "task_solved", "value": 1 },
    { "event": "task_turns", "value": 5 },
    { "event": "task_seconds", "value": 61.5 }
  ],
  "delivered": true,
  "note": "Flagsmith accepted 4 events for variant lanes_v1."
}
```

Later, someone checks the assignment against the saved environment document:

```text
explain_assignment {"identity": "task:0002", "environment_document_path": "kit/ts/test/fixtures/environment.json"}
```

```text
agent_routing for identity task:0002
1. Hashing key: <api_key>_task:0002 (the environment key, an underscore, the identity).
2. Segment experiment-1-rollout (7001): md5("7001,<api_key>_task:0002") = d81ced072a3f61c08058fa520d713015; as an integer mod 9999 = 4484; 4484 / 9998 x 100 = 44.8490; <= 60, inside the segment.
3. Feature state used: the override from segment experiment-1-rollout, id 9002, enabled, experiment 1 "fixture experiment", in_experiment true.
4. Split: md5("9002,<api_key>_task:0002") = c9f94df4b39dfb8ed396747f3b529d26; as an integer mod 9999 = 658; 658 / 9998 x 100 = 6.5813.
5. Ranges in variant id order: lanes_v1 [0, 30), lanes_v2 [30, 60), control [60, 100). 6.5813 falls in lanes_v1.
Variant: lanes_v1.
Flagsmith's engine: variant lanes_v1 (SPLIT; weight=30). The two agree.
This session was served lanes_v1 for the identity: matches.
```

And when Flagsmith is down, the next task gets an error instead of a guess:

```text
get_routing_policy {"identity": "task:0003"}

Flagsmith did not serve a routing policy for "task:0003": kill switch "routing_kill" unreadable:
getIdentityFlags failed and no default flag handler was provided: Invalid request made to
Flagsmith API. Response status code: 503. No arm was chosen and no policy was substituted. Fix
the cause and call again, or pass fallback_policy to say what to run when Flagsmith is unavailable.
```

## Self-hosted Flagsmith

The repository's [`selfhost/`](https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/selfhost)
folder brings up open-source Flagsmith with Experimentation on `127.0.0.1:8000` from a
docker-compose file and creates the flag, the variant, the kill switch, the metrics and a running
experiment:

```sh
selfhost/bootstrap.sh   # compose up, environment, keys, warehouse
selfhost/demo.sh        # forkbill init + start the experiment
```

`bootstrap.sh` writes `selfhost/.state/credentials.env` with `FLAGSMITH_SERVER_KEY`,
`FLAGSMITH_SDK_API_URL` and `FLAGSMITH_EVENTS_API_URL`, the names this server reads. Start the
server with that file loaded:

```sh
set -a; source selfhost/.state/credentials.env; set +a
npx -y forkbill-mcp
```

or put the same three values in the client's configuration:

```json
{
  "mcpServers": {
    "forkbill": {
      "command": "npx",
      "args": ["-y", "forkbill-mcp"],
      "env": {
        "FLAGSMITH_SERVER_KEY": "<server-side key from credentials.env>",
        "FLAGSMITH_SDK_API_URL": "http://localhost:8000/api/v1/",
        "FLAGSMITH_EVENTS_API_URL": "http://localhost:8000/api/"
      }
    }
  }
}
```

The server refuses to start talking to Flagsmith if the SDK URL is set without the events URL.
The SDK would otherwise send exposures and events to Flagsmith Cloud's events API while reading
flags from yours. For the Edge Proxy (`selfhost/demo.sh all` starts one on port 8001), add
`FORKBILL_MODE=edge-local` and `FLAGSMITH_EDGE_API_URL=http://localhost:8001/api/v1/`.

To check an assignment, save the document with `flagsmith environment document > env.json` and
pass its path to `explain_assignment`.

This path was run on 2026-11-27 against the `selfhost/` instance (Flagsmith 2.295.2), with the
built server on stdio: 8 identities in `remote` mode and 8 in `local` mode. Flagsmith stored 16
exposures and 56 task events, which is every one the server reported as accepted, and
`explain_assignment` re-derived the arm Flagsmith had served for all 16 from the instance's
environment document.

## Use it as a library

```ts
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createForkbillServer } from "forkbill-mcp";

const app = createForkbillServer({ env: process.env });
await app.server.connect(new StdioServerTransport());
```

`createForkbillServer` also takes a `fetch`, which is how the tests put a fake Flagsmith under
the real SDK, and `adminFetch`, `now` and `home` for the rollout tools. `Rollout`,
`RolloutState`, `signApproval`, `approvalProblem` and `runApprove` are exported for a host that
wants the same flow without MCP.

## Develop and test

The package lives in `kit/mcp` of the repository, in an npm workspace with the kit:

```sh
cd kit
npm ci
npm run build --workspace forkbill   # the server imports the built kit
npm test --workspace forkbill-mcp
```

The tests never reach a real Flagsmith. The unit tests run every tool through the MCP protocol
in process, with the real `@flagsmith/nodejs` client and a fake HTTP layer underneath, and fail
if a request goes anywhere else. The end-to-end test starts the built server over stdio and
points it at a fake HTTP server on `127.0.0.1`. The bucketing tests compare against values written
by the Python implementation (`kit/ts/test/fixtures/make_fixtures.py`), and one test re-derives
every arm recorded in the repository's committed experiment run from its saved snapshot.

The rollout tests run against a fake Admin API on `127.0.0.1` that serves a real results answer
from a self-hosted Flagsmith. They cover registration (only while `created`, only once), the
refusal of an edited rule, the proposal's exact request and that it sends nothing, `apply_rollout`
refusing with no approval, a wrong secret, an edited approval, another proposal's approval, an
expired one and an edited proposal, the one End Experiment call a valid approval allows, a
Flagsmith error on that call, `approve` refusing a pipe and signing at a stand-in terminal, the
GitHub comment rules with a fake `gh`, and the audit log verifying in TypeScript and, when a
Python with the repository's packages is found (`FORKBILL_PYTHON`), in `integrity/verify_ledger.py`.

## Licence

MIT.
