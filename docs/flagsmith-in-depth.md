# Flagsmith in depth

How each Flagsmith feature is used in this study, in detail. The overview and the feature table are in the [README](../README.md#flagsmith-at-the-core).

## Flags, variants and keys

| Flag | Type | Value | Id |
|---|---|---|---|
| `agent_routing` | multivariate | [`flagsmith/policies/control.json`](../flagsmith/policies/control.json) | 306193 |
| `agent_routing` variant `lanes_v1` | keyed variant | [`flagsmith/policies/lanes_v1.json`](../flagsmith/policies/lanes_v1.json) | option 37431 |
| `routing_kill` | boolean, off | none | 306194 |

The flag value is the whole routing policy as JSON (models per lane, token limits, caps, prompt variant), validated against a schema on every read. Ids are recorded in [`flagsmith/ids.json`](../flagsmith/ids.json).

## Identities and traits

One task is one identity: `swelive:<instance_id>` ([`harness/schema.py`](../harness/schema.py)). The runner sends the traits `repo`, `language`, `created_month`, `gold_files` and `gold_lines` ([`runner/worker.py`](../runner/worker.py), `traits_for`). Exposures and events use the same identifier, which is how Flagsmith joins them.

## The exposure point

[`harness/policy.py`](../harness/policy.py) `assign()` runs once per task, called from [`runner/worker.py:121`](../runner/worker.py#L121):

- line 86 reads `routing_kill` with `get_identity_flags`, which records no exposure;
- line 91 calls `get_experiment_flag("agent_routing", identifier=..., traits=...)`, which records the exposure;
- line 94 flushes it at once, because the Python SDK drops the oldest buffered event when a second one arrives before the first is sent ([D9](../DECISIONS.md#d9-flush-after-every-exposure-and-event)).

An invalid flag value fails closed to the control policy and is logged.

## Metrics and events

[`harness/events.py`](../harness/events.py) sends these after grading, one flush per event. Definitions are in [`flagsmith/metrics.json`](../flagsmith/metrics.json).

| Metric | Aggregation | Direction | Event value | Sent | Role |
|---|---|---|---|---|---|
| `task_cost` (737) | mean | down | US dollars | every exposed task, including capped and failed ones | primary |
| `task_solved` (738) | occurrence | up | 1 | only when every FAIL_TO_PASS and PASS_TO_PASS test passes in a fresh grading container | guardrail |
| `task_turns` (739) | mean | informational | agent turns | every exposed task | secondary |
| `task_seconds` (740) | mean | informational | seconds from assignment to end of grading | every exposed task | secondary |

Flagsmith has no ratio metric, so dollars per solved task is computed in [`analysis/analyse.py`](../analysis/analyse.py) as mean cost divided by solve rate and shown as arithmetic in the results.

## The experiment

[`flagsmith/experiment-1.json`](../flagsmith/experiment-1.json) is the request body: all four metrics, 100% rollout, 50% to `lanes_v1` and the rest to `control`. Flagsmith implements the split as a system segment override (`experiment-822-rollout`) on the flag, and the flag is locked while the experiment runs. The results page reports lift, a 95% interval, chance to beat control and a sample-ratio check; [D12](../DECISIONS.md#d12-how-flagsmith-computes-the-verdict-and-how-our-replication-differs) records how Flagsmith computes them, read from its open-source `api/experimentation/stats.py`. [`analysis/pull_results.py`](../analysis/pull_results.py) refreshes and saves the raw results response under [`analysis/flagsmith/`](../analysis/flagsmith/).

![Flagsmith's results page for experiment 1: lanes_v1 confirmed as the winner on task_cost, rolled out to everyone](img/flagsmith-results.png)

The screenshot was taken after experiment 2's variant `lanes_v2` had been added to the flag, which is why it appears there with no data. Flagsmith's lift is computed on its own posterior, so it can differ from our bootstrap figure in the last decimal ([D12](../DECISIONS.md#d12-how-flagsmith-computes-the-verdict-and-how-our-replication-differs)).

![The experiments list: experiment 1 completed, experiment 2 running on the same flag](img/flagsmith-experiments.png)


## Kill switch

When `routing_kill` is on, a task runs the control policy, sends no exposure and no events, and is logged to the ledger as `kill_switch` ([D5](../DECISIONS.md#d5-kill-switch-tasks-carry-no-exposure)). The experiment's data never contains a task the runner forced into an arm. The prereg allows the switch for safety only and requires any use to be logged.

## End Experiment and same-flag rollout

After the decision, the experiment is ended in Flagsmith with the winning variation as the rollout decision. Flagsmith then serves the winner to every identity through the flag itself: it sets that variation's weight to 100% on the environment default and removes the experiment's override ([D25](../DECISIONS.md#d25-ending-experiment-1-and-making-the-winner-the-flags-own-value)). A fresh batch ([`tasks/pools/rollout.txt`](../tasks/pools/rollout.txt), 20 tasks disjoint from every other pool) then runs with `make rollout`, on the same flag and with no code change. Experiment 2 starts from that state: [`flagsmith/experiment-2.json`](../flagsmith/experiment-2.json) assumes the exp1 winner is the control value and adds `lanes_v2`.

## Exact CLI v2 commands

<details>
<summary>The commands, in the order they were run</summary>

Setup goes through the [Flagsmith CLI v2](https://docs.flagsmith.com/) only. The scripts wrap these calls and stop with Flagsmith's own error on any failure:

```sh
flagsmith login                                   # or a master API key in FLAGSMITH_API_KEY
flagsmith init --project <project-id> --environment <environment-key>

# flagsmith/setup.sh
flagsmith feature create agent_routing --value "$(cat flagsmith/policies/control.json)" --enabled \
  --description "Routing policy JSON for the agent's main and delegate lanes"
flagsmith feature variant add agent_routing --value "$(cat flagsmith/policies/lanes_v1.json)" --key lanes_v1 --weight 0
flagsmith feature create routing_kill --description "On: every task runs the control policy and records no exposure"
printf '%s' "$METRIC_BODY" | flagsmith api api/v1/environments/<env>/experiment-metrics/ -X POST --input -

# flagsmith/create_experiment.sh and start_experiment.sh
printf '%s' "$BODY" | flagsmith api api/v1/environments/<env>/experiments/ -X POST --input -
flagsmith api api/v1/environments/<env>/experiments/<id>/start/ -X POST

# analysis/pull_results.py
flagsmith api api/v1/environments/<env>/experiments/<id>/results/refresh/ --method POST
flagsmith api api/v1/environments/<env>/experiments/<id>/results/

# integrity/snapshot_env.py
flagsmith environment document --no-input

# ending an experiment (the form printed by flagsmith/smoke_test.sh)
flagsmith api api/v1/environments/<env>/experiments/<id>/complete/ -X POST -F rollout_decision=variant -F rollout_variant=<option id>   # or rollout_decision=control
```

</details>

## Offline assignment re-derivation

Flagsmith assigns a variant by hashing the identity, so the arm each task should have run is fixed by the environment document. [`integrity/verify_assignment.py`](../integrity/verify_assignment.py) evaluates every identity in a run's `tasks.jsonl` against the saved start-of-run document with Flagsmith's own `flag-engine`, the code path the SDK's local evaluation uses, and fails if any recorded arm differs. CI runs it for every committed run.

## What Flagsmith costs per task (measured)

Measured after the study ([D33](../DECISIONS.md#d33-what-flagsmith-costs-per-task-measured-after-the-study)) with [`analysis/flag_latency.py`](../analysis/flag_latency.py), from one client (a laptop on a mobile network) against the study's own Flagsmith Cloud environment, at <!--n:flagsmith_overhead.measured_at:str-->2026-11-29T06:13:31+00:00<!--/n-->. Each call is timed on its own, after warm-up calls. The runner itself ran on AWS in us-east-1, which was shut down after the study, so these are this client's figures, not the runner's.

| How a task's arm is read | p50 | p90 | Calls timed |
|---|---|---|---|
| Remote, environment flags (`GET /api/v1/flags/`, client-side key) | <!--n:flagsmith_overhead.remote_environment_flags_ms.p50:f3-->52.715<!--/n--> ms | <!--n:flagsmith_overhead.remote_environment_flags_ms.p90:f3-->60.596<!--/n--> ms | <!--n:flagsmith_overhead.remote_environment_flags_ms.n:int-->200<!--/n--> |
| Remote, one identity with its traits (the runner's call: Python SDK, server-side key) | <!--n:flagsmith_overhead.remote_identity_ms.p50:f3-->84.102<!--/n--> ms | <!--n:flagsmith_overhead.remote_identity_ms.p90:f3-->91.546<!--/n--> ms | <!--n:flagsmith_overhead.remote_identity_ms.n:int-->60<!--/n--> |
| Local evaluation (Flagsmith's flag-engine in process) | <!--n:flagsmith_overhead.local_evaluation_ms.p50:f3-->0.034<!--/n--> ms | <!--n:flagsmith_overhead.local_evaluation_ms.p90:f3-->0.052<!--/n--> ms | <!--n:flagsmith_overhead.local_evaluation_ms.n:int-->20,000<!--/n--> |
| Environment document fetch, once per process for local evaluation | <!--n:flagsmith_overhead.document_fetch_ms.p50:f3-->58.098<!--/n--> ms | <!--n:flagsmith_overhead.document_fetch_ms.p90:f3-->104.498<!--/n--> ms | <!--n:flagsmith_overhead.document_fetch_ms.n:int-->3<!--/n--> |

The runner reads the flags twice per task (the kill switch, then the experiment flag), so reading the arm took about <!--n:flagsmith_overhead.per_task.remote_ms:int-->168<!--/n--> ms of a median task's <!--n:flagsmith_overhead.tasks.seconds_median:int-->284<!--/n--> seconds, <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.059<!--/n-->% of its time, over the <!--n:flagsmith_overhead.tasks.n:int-->544<!--/n--> tasks of every committed batch. It adds <!--n:flagsmith_overhead.model_cost_usd:usd2-->$0.00<!--/n--> to the model bill, against a mean of <!--n:flagsmith_overhead.tasks.cost_mean_usd:usd4-->$0.0427<!--/n--> per task. Local evaluation would cut the two reads to <!--n:flagsmith_overhead.per_task.local_ms:f3-->0.067<!--/n--> ms. For the <!--n:flagsmith_overhead.agreement.checked:int-->60<!--/n--> identities read remotely, local evaluation gave the same policy for <!--n:flagsmith_overhead.agreement.matched:int-->60<!--/n-->; the flag now serves one policy to everyone, so this checks that the two paths agree, not the split, which [the offline re-derivation](#offline-assignment-re-derivation) checks for every task. The benchmark identities (`latency-bench:*`) exist in the environment because Flagsmith creates an identity on first read; they are not study data and sent no events.

## Summary

| What Flagsmith does here | File |
|---|---|
| Flag, keyed variant, kill switch, metrics | [`flagsmith/setup.sh`](../flagsmith/setup.sh), [`flagsmith/metrics.json`](../flagsmith/metrics.json) |
| Experiment body with the prereg hypothesis | [`flagsmith/create_experiment.sh`](../flagsmith/create_experiment.sh), [`flagsmith/experiment-1.json`](../flagsmith/experiment-1.json) |
| Assignment and exposure, once per task | [`harness/policy.py`](../harness/policy.py) |
| Outcome events | [`harness/events.py`](../harness/events.py) |
| Results pull, saved raw | [`analysis/pull_results.py`](../analysis/pull_results.py) |
| Environment snapshots into the ledger | [`integrity/snapshot_env.py`](../integrity/snapshot_env.py) |
| Offline re-derivation of every arm | [`integrity/verify_assignment.py`](../integrity/verify_assignment.py) |
| Flags as code, drift check (beyond the experiment) | [`infra/flagsmith/`](../infra/flagsmith/README.md) |
| Flag-change webhook receiver (beyond the experiment) | [`board/worker/src/flags.ts`](../board/worker/src/flags.ts) |
| Feature health reporter (beyond the experiment) | [`runner/health.py`](../runner/health.py) |
| Remote, local, Edge Proxy and OpenFeature clients | [`kit/forkbill/`](../kit/forkbill/__init__.py), [`kit/ts/`](../kit/ts/README.md) |
| The same loop as MCP tools for any agent | [`kit/mcp/`](../kit/mcp/README.md) |
| Flagsmith's official MCP server next to ours (read the project, flags, variants, experiments and results) | [`examples/11-flagsmith-mcp-and-forkbill/`](../examples/11-flagsmith-mcp-and-forkbill/README.md) |
| Self-hosted Flagsmith with Experimentation | [`selfhost/`](../selfhost/README.md) |
| Smoke test of the whole path | [`flagsmith/smoke_test.sh`](../flagsmith/smoke_test.sh) |

## Beyond the experiment

These are not needed to run or to check the experiment. They are here because a team adopting the method would want them.

<details>
<summary>Flags as code, flag-change webhooks, feature health, and evaluation modes (remote, local, Edge Proxy, OpenFeature)</summary>

### Flags as code and the drift check

[`infra/flagsmith/`](../infra/flagsmith/README.md) describes both flags, the `lanes_v1` option, the environment defaults and the experiment's segment override as Terraform. It is only ever planned, never applied: an apply mid-run would publish new feature-state versions on the flag the experiment is splitting ([D23](../DECISIONS.md#d23-flags-as-code-are-read-only-during-an-experiment)). `make flags-drift` runs a read-only `terraform plan` against the live project and exits 0 only when nothing changed; with `LEDGER=runs/exp1/ledger.jsonl` the result and the plan's hash go into the run ledger.

### Webhooks to the live board

The board's Cloudflare Worker receives Flagsmith's environment webhooks at `/flagsmith/webhook`: payloads are signed with HMAC-SHA256 and checked before anything is stored ([`board/worker/src/flags.ts`](../board/worker/src/flags.ts), [`docs/interfaces.md`](interfaces.md#flag-history-flagsmith-webhooks)). The board shows each flag change on a timeline, with weights and value hashes only: no author, no identity and no raw policy is kept. The webhook was left unconnected while the experiments ran, because adding one changes the environment in the middle of a run; it was connected on 28 November after experiment 2 ended, and its first delivery (the smoke-test flag being switched off) is on the [public flag history](https://forkbill.prashantthakur.dev/flags/history?feature=fib_smoke).

The site reads two flags live from Flagsmith: `site_notice` sets the text of the notice sign on every page, and `agent_routing`'s policy label drives the "Routing now" indicator and the routing badge at the top of this README. Both come through a cached Worker route (`/site/flags`, `/badge/routing.json`), and a webhook delivery for either flag clears the cache and pushes the new value to open pages, so a change made in Flagsmith shows on the site within seconds.

The flag also carries its own record in Flagsmith: the description of `agent_routing` lists each experiment's registration tag and hash and the decision the rule made, so anyone looking at the flag in Flagsmith can trace its current value back to this repository.

### Feature health

[`runner/health.py`](../runner/health.py) can report the health of `agent_routing` to a Flagsmith Feature health webhook. Like the flag-change webhook, it is built and tested and was not connected during the runs. It reads only the infra-error rate over recent tasks and total spend against the budget cap. It never reads solve rates or per-arm costs, so health reports can't become a way to look at the experiment early.

### Evaluation modes in the kit

The kit ([`kit/forkbill/client.py`](../kit/forkbill/client.py), [`kit/ts`](../kit/ts/README.md)) runs the same experiment in four modes, checked on self-hosted Flagsmith 2.295.2 ([`selfhost/README.md`](../selfhost/README.md)):

| Mode | Flags come from | Exposure recorded |
|---|---|---|
| `remote` | core API, one identity request per task | yes |
| `local` | environment document, evaluated in process (Python SDK 6.5.0 or later) | yes |
| `edge` | Edge Proxy 2.24.0 identity endpoint | no: the proxy drops the variant and experiment metadata |
| `edge-local` | the Edge Proxy's copy of the environment document, evaluated in process | yes |

An OpenFeature adapter ([`kit/forkbill/openfeature.py`](../kit/forkbill/openfeature.py)) drives the same loop through the official Flagsmith OpenFeature provider.

</details>

## What we found in Flagsmith along the way

Running a real experiment end to end turned up behaviour worth knowing before you plan one. Each point has the file where it is recorded or reproduced.

- **No verdict below 50 identities per variant.** Flagsmith shows no inference for a metric until each variant has 50 identities, and checks the sample ratio only from 100 in total. Experiment 1's pool was first sized under that floor and had to grow by amendment ([D22](../DECISIONS.md#d22-experiment-1-grows-by-amendment-to-clear-flagsmiths-50-per-variant-floor)). Size the pool for the floor first.
- **A one-item event buffer can drop the exposure.** In the Python SDK 6.7 with `max_buffer_items=1`, tracking a second event before the first is sent drops the oldest one. The runner flushes after the exposure and after every event ([D9](../DECISIONS.md#d9-flush-after-every-exposure-and-event)).
- **The Edge Proxy's identity endpoint drops the experiment.** Edge Proxy 2.24.0 answers an identity request without the variant key or the experiment metadata, so an exposure can't be recorded in plain proxy mode. Evaluating the proxy's copy of the environment document in process works ([`selfhost/README.md`](../selfhost/README.md)). Reported to Flagsmith as [edge-proxy#207](https://github.com/Flagsmith/edge-proxy/issues/207).
- **The verdict is a normal approximation on relative lift.** The metric aggregations we used are `mean` and `occurrence`; the headline ratio, cost per solved task, is computed in [`analysis/analyse.py`](../analysis/analyse.py) from the same events ([D12](../DECISIONS.md#d12-how-flagsmith-computes-the-verdict-and-how-our-replication-differs)).
- **Experiments are driven through `flagsmith api`.** CLI v2 has commands for features, flags and the environment document; creating, starting, refreshing and ending an experiment go through its `api` command ([`flagsmith/create_experiment.sh`](../flagsmith/create_experiment.sh)).
- **End Experiment rolls a variant out by weight.** Ending with a variant as the decision sets that variant to 100% on the environment default and removes the experiment's override; the flag's base value stays as it was. Before experiment 2 the winner was made the flag's own value ([D25](../DECISIONS.md#d25-ending-experiment-1-and-making-the-winner-the-flags-own-value)).
- **Every publish gives feature states new ids.** With v2 feature versioning, a Terraform apply during a run would publish new versions on the flag being split, so flags as code are plan-only while an experiment runs ([D23](../DECISIONS.md#d23-flags-as-code-are-read-only-during-an-experiment)).
- **The OpenFeature exposure hook covers split traffic only.** The kit's adapter records the exposure itself so the control arm is counted ([`kit/forkbill/openfeature.py`](../kit/forkbill/openfeature.py)).
