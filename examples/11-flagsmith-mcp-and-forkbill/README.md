# 11: Flagsmith's MCP server and forkbill-mcp together

One MCP client, two servers. **Flagsmith's official MCP server** (`flagsmith-mcp`, Flagsmith 3.4.11 at the
time of these runs, 54 tools) gives the agent the Flagsmith Management API: projects, flags, variants,
experiments and their results. **forkbill-mcp** (0.2.1, this repository) adds what that API leaves to
people: a decision rule registered before the experiment starts, a proposal that shows each condition
against its bar, an apply that is refused until a person approves at a terminal, and a hash-chained audit
log.

| | Flagsmith's MCP server | forkbill-mcp |
|---|---|---|
| Read the project, flags, variants, experiments, results | yes (`get_project`, `list_project_features`, `get_feature_flag`, `list_feature_multivariate_options`, `list_experiments`, `get_experiment`, `get_experiment_results`) | results summary per metric (`get_experiment_results`) |
| Register a rule before the start, apply it | no | `register_decision_rule`, `evaluate_decision_rule` |
| End the experiment | can call the Management API directly | `propose_rollout`, then `apply_rollout` only after a signed approval |
| Audit trail | no | hash-chained audit log, `forkbill-mcp verify-log` |

## Running Flagsmith's server

From Flagsmith's documentation ([integration guide](https://docs.flagsmith.com/integrating-with-flagsmith/mcp-server),
[self-hosting](https://docs.flagsmith.com/deployment-self-hosting/mcp-server)):

- **Flagsmith Cloud:** hosted at `https://mcp.flagsmith.com` (Streamable HTTP). Interactive clients sign
  in with OAuth in the browser; non-interactive clients send an Organisation API key as
  `Authorization: Api-Key <key>`.
- **Self-hosted:** run the `flagsmith/flagsmith-mcp` container next to your API with `FLAGSMITH_API_URL`,
  or launch it over stdio with
  `uvx --from "git+https://github.com/Flagsmith/flagsmith.git@<tag>#subdirectory=mcp" flagsmith-mcp`,
  `TRANSPORT=stdio`, `FLAGSMITH_API_URL` and `FLAGSMITH_API_TOKEN` (an API key). Pin the tag to your
  Flagsmith version; the runs here use `v2.295.2`, the self-hosted image's version.
- **The Claude Code plugin** in this repository ([`plugins/flagsmith-experiments`](../../plugins/flagsmith-experiments/README.md))
  now starts both: forkbill-mcp, and Flagsmith's server at `https://mcp.flagsmith.com` (or
  `FLAGSMITH_MCP_URL` for a self-hosted one), signed in through `/mcp` the first time.

## (a) Read-only on the study's Flagsmith Cloud project

[`cloud-read.mjs`](cloud-read.mjs) connects to the hosted server with an Organisation API key and to
forkbill-mcp over stdio, and only reads: experiment 4 was running on the same flag when this was
recorded, so nothing is written. From [`output/cloud-read/run.txt`](output/cloud-read/run.txt):

```text
== Flagsmith's MCP server: Flagsmith 3.4.11, 54 tools
get_project: project 56673 "fork-in-the-bill"
list_project_features: agent_routing (id 306193, type MULTIVARIATE)
list_feature_multivariate_options: option 38243 lanes_v2, option 37431 lanes_v1
list_experiments: 2859 running, 1774 completed, 1423 completed, 822 completed, 713 completed
get_experiment: 1774 "exp3: replication of exp1 on new tasks (lanes_v1) vs control" completed, rollout variant
== forkbill-mcp: the same experiment, summarised per metric
get_experiment_results: completed, exposures {"control":63,"lanes_v1":60}; task_cost: lanes_v1 chance 1.000; ...
```

The rule cannot be evaluated here: forkbill-mcp only accepts a rule registered while the experiment was
`created`, and the study's experiments were registered with git tags instead (`prereg-exp*`). Part (b)
shows the registered path.

## (b) The whole flow on self-hosted Flagsmith, both servers

[`run.sh`](run.sh) on self-hosted Flagsmith 2.295.2 (simulated traffic, not study data), with
[`flow.mjs`](flow.mjs) as one agent session per phase:

1. `forkbill init` creates the flag, variant, metrics and the experiment (created).
2. **Flagsmith's server** inspects: the project, the flag, its variant, the experiment (`created`).
3. **forkbill-mcp** registers the decision rule while the experiment is `created`.
4. The experiment starts and 200 simulated identities run through the Python SDK.
5. **Flagsmith's server** reads the experiment (`running`) and its results; **forkbill-mcp** evaluates the
   rule (`ship -> lanes_v1`), writes the proposal, and its apply is refused because nobody has approved.
6. The approval at a terminal (`script(1)` types the word here, standing in for the person; example 10
   has the run a person approved).
7. **forkbill-mcp** applies it: the experiment is completed with `lanes_v1`; a second apply is refused.
8. **Flagsmith's server** reads it back: `experiment 1 completed, rollout variant (option 1)`.

The recorded run is the GitHub Actions job [`e2e-two-servers`](../../.github/workflows/e2e-two-servers.yml),
which runs it on a clean runner and checks each step; its output is in [`output/selfhost/`](output/selfhost/run.txt)
(run.txt, the approval's terminal session, the audit log and every JSON-RPC message of both servers).

Two readings to know about. When Flagsmith's server read the results during the run they were still
empty (`get_experiment_results` returns the last computed results, and none had been computed yet);
forkbill-mcp's evaluation asked Flagsmith to refresh them first. And `list_feature_multivariate_options`
reports each option's project-level default weight (0%); the rollout's 100% is on the environment's
feature state, which the completed experiment's `rollout_variant` shows.

## Files

| File | What it is |
|---|---|
| [`mcp.mjs`](mcp.mjs) | Connects to both servers and records every JSON-RPC message, with keys removed |
| [`cloud-read.mjs`](cloud-read.mjs) | Part (a), read-only on Flagsmith Cloud |
| [`flow.mjs`](flow.mjs), [`run.sh`](run.sh) | Part (b), the whole flow on self-hosted Flagsmith |
| [`output/cloud-read/`](output/cloud-read/run.txt) | Part (a)'s run and transcripts |
| [`output/selfhost/`](output/selfhost/run.txt) | Part (b)'s CI run, transcripts, approval session and audit log |
