# Fork in the Bill

[![routing (Flagsmith)](https://img.shields.io/endpoint?url=https%3A%2F%2Fforkbill.prashantthakur.dev%2Fbadge%2Frouting.json)](https://forkbill.prashantthakur.dev/live)
[![ci](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/ci.yml/badge.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/Prashant-thakur77/fork-in-the-bill.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/releases)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Prashant-thakur77/fork-in-the-bill)

**A pre-registered A/B test of a coding agent's model routing, run on Flagsmith Experimentation, challenged and then repeated on new tasks.** Does handing the agent's grunt work to a small model cut the dollars spent per solved bug? Toggle Wars entry, entered in all four tracks ([the case for each](#entered-in-four-tracks)).

**Result.** With the worker lane on Haiku (`lanes_v1`), the agent spent <!--n:exp1.arms.lanes_v1.cost_per_solve:usd4-->$0.0837<!--/n--> per solved task against <!--n:exp1.arms.control.cost_per_solve:usd4-->$0.1753<!--/n--> for all-Sonnet `control` (<!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->), on <!--n:exp1.arms.control.n_analysed:int-->76<!--/n--> control and <!--n:exp1.arms.lanes_v1.n_analysed:int-->69<!--/n--> lanes_v1 real SWE-bench-Live bug fixes. The registered primary metric, mean cost per task, fell by <!--n:exp1.delta.cost_mean_pct:pct1-->−56.7%<!--/n-->; cost per solved task is the same events divided by the solves. It solved <!--n:exp1.arms.lanes_v1.solve_rate:prob1-->40.6%<!--/n--> of its tasks against <!--n:exp1.arms.control.solve_rate:prob1-->44.7%<!--/n-->: a difference of <!--n:exp1.delta.solve_rate_pp:pp1-->−4.2 pp<!--/n--> with an interval from <!--n:exp1.delta.solve_rate_ci.0:pp1-->−19.8 pp<!--/n--> to <!--n:exp1.delta.solve_rate_ci.1:pp1-->+11.8 pp<!--/n-->, so a large drop is ruled out and a small one is not, and on post-cutoff tasks alone the solve-rate check did not clear its bar ([by tier](#by-tier-secondary-not-part-of-the-decision)). The rule registered before the run said ship <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->, and Flagsmith's End Experiment rolled it out on the same flag.

**Replicated.** Experiment 3 asked the same question again, [registered](prereg/experiment-3.md) as a direct replication, on <!--n:exp3.arms.control.n_analysed:int-->61<!--/n--> control and <!--n:exp3.arms.lanes_v1.n_analysed:int-->60<!--/n--> lanes_v1 tasks no earlier run had touched. Cost per solved task went from <!--n:exp3.arms.control.cost_per_solve:usd4-->$0.1253<!--/n--> to <!--n:exp3.arms.lanes_v1.cost_per_solve:usd4-->$0.0605<!--/n--> (<!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n-->), the solve rate was <!--n:exp3.arms.lanes_v1.solve_rate:prob1-->51.7%<!--/n--> against <!--n:exp3.arms.control.solve_rate:prob1-->54.1%<!--/n--> (<!--n:exp3.delta.solve_rate_pp:pp1-->−2.4 pp<!--/n-->), Flagsmith's chance to beat control was <!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->, and the same rule shipped <!--n:exp3.decision.ship:str-->lanes_v1<!--/n--> again. [`analysis/decide.py`](analysis/decide.py) ended the Flagsmith experiment with that rollout, straight from the rule's output. Pooled across both experiments (secondary, as registered): <!--n:replication.pooled.n:int-->266<!--/n--> tasks, cost per solved task <!--n:replication.pooled.cost_per_solve_pct:pct1-->−52.5%<!--/n-->, solve rate <!--n:replication.pooled.solve_rate_pp:pp1-->−3.2 pp<!--/n-->.

**At a glance**

| The result | The work behind it | How you can check it |
|---|---|---|
| **<!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->** cost per solved bug in experiment 1 | **<!--n:scale.tasks_run:int-->468<!--/n-->** task records on real SWE-bench-Live bug fixes in **<!--n:scale.languages:int-->8<!--/n-->** languages | **<!--n:integrity.assignment_total.matched:int-->430<!--/n--> of <!--n:integrity.assignment_total.checked:int-->430<!--/n-->** recorded arms re-derived offline with Flagsmith's own engine |
| **<!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n-->** in the registered replication on new tasks | **<!--n:scale.model_calls:int-->6,344<!--/n-->** model calls and **<!--n:scale.tokens:int-->43,084,065<!--/n-->** tokens, each priced | **<!--n:scale.ledger_records:int-->1,313<!--/n-->** hash-chained ledger records, a Merkle root per run |
| **<!--n:replication.pooled.cost_per_solve_pct:pct1-->−52.5%<!--/n-->** pooled over **<!--n:replication.pooled.n:int-->266<!--/n-->** tasks (secondary) | **<!--n:scale.tests_executed:int-->1,762,767<!--/n-->** test results read by the grader | **<!--n:scale.env_snapshots:int-->122<!--/n-->** Flagsmith environment snapshots; the routing flag unchanged within every run |
| **<!--n:exp1.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->** and **<!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->**: Flagsmith's chance to beat control, experiments 1 and 3 | **<!--n:scale.events_sent:int-->1,495<!--/n-->** events sent to Flagsmith | **<!--n:scale.unit_tests:int-->520<!--/n-->** unit tests and a figure-consistency gate on every commit |
| Three pre-registered experiments, three decisions applied in Flagsmith: <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->, <!--n:exp2.decision.ship:str-->control<!--/n-->, <!--n:exp3.decision.ship:str-->lanes_v1<!--/n--> | **<!--n:spend.total_usd:usd2-->$23.34<!--/n-->** total model spend | **<!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.064<!--/n-->%** of a task's time spent reading its arm from Flagsmith |

Every figure in this README is filled from [`numbers.json`](analysis/out/numbers.json) by `make analyse`, and CI fails if one goes stale.

![Experiment 1, its replication and the pooled estimate: cost per solved task down about half each time, solve-rate intervals clear of the margin](analysis/charts/replication.png)

![Flagsmith's results page for experiment 1: lanes_v1 confirmed as the winner on task_cost and rolled out to everyone](docs/img/flagsmith-results.png)

**What Flagsmith does here**

- **Assigns every task.** Each task is one Flagsmith identity, and the experiment's bucketing picks its arm. The runner never chooses ([`harness/policy.py`](harness/policy.py)).
- **Carries the treatment.** The whole routing policy (the model for each lane and the caps) is the JSON value of the multivariate flag `agent_routing`. The two arms differ in one field.
- **Measures and decides.** Flagsmith receives a `task_cost` and a `task_solved` event per task and computes the lift and the chance to beat control. The registered decision rule reads that verdict.
- **Ships the winner.** End Experiment made `lanes_v1` the flag's value for everyone, with no deploy, and a fresh batch then ran on it.

**Check it yourself** (no keys or accounts; about a minute after the clone)

```sh
git clone https://github.com/Prashant-thakur77/fork-in-the-bill && cd fork-in-the-bill && uv sync --no-dev
uv run python -m integrity.verify_ledger runs/exp1                            # hash chain and Merkle root of the run log
uv run python -m integrity.verify_assignment --run runs/exp1 --out /dev/null  # every arm re-derived with Flagsmith's own engine
uv run python -m analysis.check_consistency                                   # every marked figure in this README matches the analysis output
```

[Paper (PDF)](docs/paper.pdf) · [slide deck (PDF)](docs/deck.pdf) · [live site and board](https://forkbill.prashantthakur.dev) · [full results](analysis/results.md) · [releases](https://github.com/Prashant-thakur77/fork-in-the-bill/releases) · [references](docs/references.md)

> Status: all three experiments are complete and decided. Experiment 1 shipped `lanes_v1` and rolled it out on the same flag; experiment 2, a follow-up on that flag, kept it (a negative result, reported in full below); experiment 3, a [registered](prereg/experiment-3.md) replication of experiment 1 on tasks no earlier run touched, shipped `lanes_v1` again, and the decision script rolled it out. The `lanes_v1` policy is now the flag's own value, which is what the routing badge reads.

## Why it matters

- **Coding is where AI money goes.** Menlo Ventures puts coding at $34.0B of a $77.3B enterprise AI application market: "Coding ($34.0B) and chatbots ($25.0B) make up 76% of the $77.3B app market" ([2026: The State of Enterprise AI](https://menlovc.com/wp-content/uploads/2026/11/menlo_ventures_enterprise_ai_report-2026-110326.pdf), November 2026; annualized run rates; Menlo Ventures is an investor in Anthropic, whose models this study uses).
- **Agents multiply the tokens.** "agents typically use about 4× more tokens than chat interactions" ([Anthropic Engineering](https://www.anthropic.com/engineering/multi-agent-research-system), June 2025).
- **Almost every developer is in.** "84% of respondents are using or planning to use AI tools in their development process", and "51% of professional developers use AI tools daily" ([Stack Overflow Developer Survey 2025](https://survey.stackoverflow.co/2025/ai)).
- **Routing is known to save money on benchmarks** ([FrugalGPT](https://arxiv.org/abs/2305.05176), [RouteLLM](https://arxiv.org/abs/2406.18665)). What a team cannot take from a paper is whether it holds for its own agent on its own work without losing fixes. That takes a controlled experiment, and a feature-flag platform is where a team already decides who gets which version.
- **What this project measured.** On real bug fixes, the cost per solved bug fell by about half, twice, with the solve-rate guardrail passing both times. As arithmetic on the measured figures, a thousand solved bugs cost <!--n:projection.per_1000_solved.control:usd2-->$175.28<!--/n--> with the frontier model on every lane and <!--n:projection.per_1000_solved.lanes_v1:usd2-->$83.75<!--/n--> with the small worker ([projection](#by-the-numbers)). Flagsmith made each call in <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.064<!--/n-->% of a task's time ([measured](#what-flagsmith-costs-per-task-measured)).

## What makes this different

- **The flag's value is the whole agent policy.** `agent_routing` serves a JSON policy (a model per lane, caps, prompt role), so an experiment on model routing is a Flagsmith experiment, not a script with a flag check in it. Champion and challenger ran on the same flag, with no deploy between them.
- **The rule decides, and code applies it in Flagsmith.** The hypothesis and decision rule were hashed and tagged before the first task, and [`analysis/decide.py`](analysis/decide.py) ended experiments 2 and 3 in Flagsmith straight from the rule's output, writing the call into the run's ledger.
- **You can check it without trusting us.** Every recorded arm is re-derived offline with Flagsmith's own engine (<!--n:integrity.assignment_total.matched:int-->430<!--/n--> of <!--n:integrity.assignment_total.checked:int-->430<!--/n-->), the routing flag's configuration is hashed in every environment snapshot, and any single task can be proven against the published Merkle root [in a browser](https://forkbill.prashantthakur.dev/verify#proof).
- **A loss and a replication are published like the win.** Experiment 2's challenger lost under the same rule and is reported in full; experiment 3 asked experiment 1's question again on tasks no run had touched and got the same answer. Its tasks are all older than the models' training cutoff, so the newest-task caveat stays open ([limits](#limits)).
- **A person approves the rollout, and anyone can reuse it.** The project's MCP server proposes the exact End Experiment request and waits; a person approved one at their own terminal ([recording](examples/10-approval-rollout/output-person/approve-tty.typescript)). The same loop ships as `npm i forkbill`, `npx -y forkbill-mcp`, a Python kit, a self-hosted starter, a Flagsmith CLI skill and ten runnable examples.

## For judges

The project is entered in all four tracks; each track's case, criterion by criterion, is in [Entered in four tracks](#entered-in-four-tracks).

| Track or criterion | Start here |
|---|---|
| Track 01, Test Something Real | [Track 01](#track-01-one-experiment-done-well-then-repeated): one experiment, a hashed hypothesis, two versions behind one flag, metrics from real graded events, results with their caveat, then a challenger and a replication |
| Track 02, AI Agents and Feature Flags | [Track 02](#track-02-an-agent-that-proposes-the-winner-and-waits-for-a-person): an MCP server that proposes the rollout and waits; a person approved one at their own terminal |
| Track 03, Build on Open Source Flagsmith | [Track 03](#track-03-a-one-command-experimentation-starter-for-self-hosted-flagsmith): one command to self-hosted Flagsmith with Experimentation, a sample app, a pre-registered experiment and a results dashboard |
| Track 04, Flagsmith Agent Skills | [Track 04](#track-04-the-flagsmith-skill): a CLI skill for the whole job, with its token count and production gates |
| Use of Flagsmith | [Flagsmith at the core](#flagsmith-at-the-core): every Flagsmith feature used, where in the code, and the evidence |
| Impact | [Why it matters](#why-it-matters), [use the kit on your own agent](#use-the-kit-on-your-own-agent), [real task transcripts](examples/transcripts/README.md) |
| Creativity | [What makes this different](#what-makes-this-different) |
| Demo video | Link added when uploaded |

## Contents

- [Why it matters](#why-it-matters)
- [What makes this different](#what-makes-this-different)
- [For judges](#for-judges)
- [The problem](#the-problem)
- [Hypothesis and pre-registration](#hypothesis-and-pre-registration)
- [Entered in four tracks](#entered-in-four-tracks)
- [How Flagsmith is used](#how-flagsmith-is-used): [at the core](#flagsmith-at-the-core), [with the rest of the stack](#how-flagsmith-combines-with-the-rest)
- [What we found in Flagsmith along the way](#what-we-found-in-flagsmith-along-the-way)
- [From the research to the code](#from-the-research-to-the-code)
- [By the numbers](#by-the-numbers)
- [Results](#results)
- [Integrity and how to verify](#integrity-and-how-to-verify)
- [Architecture](#architecture)
- [Setup](#setup)
- [Use the kit on your own agent](#use-the-kit-on-your-own-agent)
- [Examples](#examples)
- [Background and references](#background-and-references)
- [Limits](#limits)
- [Cite](#cite)
- [Repo map](#repo-map)
- [Licence](#licence)

## The problem

A coding agent spends most of its tokens on work that needs little judgement: searching a repository, reading long files, running a test suite and reading the log. If that work runs on the same frontier model that plans the fix, the bill for the cheap work is paid at the frontier price.

The price gap is large. In [`harness/pricing.json`](harness/pricing.json) (copied from the [provider's pricing page](https://platform.claude.com/docs/en/about-claude/pricing) on 2026-11-27), Claude Sonnet 5.5 costs $2 per million input tokens and $10 per million output tokens, and Claude Haiku 5.5 costs $0.10 and $0.50, a 20x difference. In this project's own pilot ([`prereg/pilot-report.md`](prereg/pilot-report.md)), the delegate lane accounted for 61% of the all-Sonnet arm's cost.

Moving that lane to the small model is the obvious saving. The open question is whether the agent then solves fewer tasks, so that each solved task costs the same or more. A routing claim measured on someone else's benchmark doesn't answer that for your own work. A controlled experiment on real tasks, with the arm chosen by something other than the person running it, does.

## Hypothesis and pre-registration

The hypothesis, verbatim from [`prereg/experiment-1.md`](prereg/experiment-1.md) and pasted unchanged into the Flagsmith experiment's `hypothesis` field by [`flagsmith/create_experiment.sh`](flagsmith/create_experiment.sh):

> Routing the agent's delegate lane to Claude Haiku 5.5 instead of Claude Sonnet 5.5 (variation lanes_v1) lowers the mean dollar cost per task (task_cost), while the solve rate (task_solved) drops by no more than 20 percentage points. Units are real SWE-bench-Live tasks created after the models' training cutoff, one Flagsmith identity per task.

The two arms differ in one field of the flag value, `delegate.model`:

| Variation key | Planner (main lane) | Worker (delegate lane) |
|---|---|---|
| `control` (the flag's own value) | `claude-sonnet-5-5` | `claude-sonnet-5-5` |
| `lanes_v1` | `claude-sonnet-5-5` | `claude-haiku-5-5` |

Prompts, tools, tool order, effort per lane, token limits and the per-task caps (40 planner turns, $0.60, 1200 seconds of agent time) are identical. `RoutingPolicy.clean_ab_diff` checks this, and [`flagsmith/setup.sh`](flagsmith/setup.sh) refuses to create a variant that differs in anything else ([D2](DECISIONS.md#d2-no-temperature-arms-share-effort-and-thinking-settings-instead)).

Decision rule, fixed before the first task: ship `lanes_v1` only if all three hold.

1. Flagsmith reports a chance to beat control of at least 95% on `task_cost`.
2. Our Beta(1,1) posterior gives P(Δsolve > −m) ≥ 0.90, with m = 20 percentage points.
3. Flagsmith does not report `task_solved` as losing (chance to beat control below 5%).

Otherwise `control` stays and the reason is published. There is no early stopping; the run ends when every task is done, excluded or invalid.

### Registration record

| | Value |
|---|---|
| Pre-registration file | [`prereg/experiment-1.md`](prereg/experiment-1.md) |
| SHA-256 | `44d715bd6bd7f8580e8bb1950a21ea852dfea4daaf040c84009f391bf56e19c2` ([`prereg/HASHES.txt`](prereg/HASHES.txt)) |
| Git tag | `prereg-exp1` (annotated, on commit `c0856c6`) |
| Commit time | 2026-11-26 22:57:35 UTC |
| CI run on that commit | [45908009314](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/runs/45908009314), created 22:57:42 UTC, passed |
| Flagsmith experiment | 822, started 2026-11-26 23:02:34 UTC ([`PROGRESS.md`](PROGRESS.md)) |

The CI run shows the registration was on GitHub about five minutes before the experiment started, and no task can run before the experiment starts. The tag is annotated but not signed; no signing key was available.

### Amendment 1

[`prereg/experiment-1-amendment-1.md`](prereg/experiment-1-amendment-1.md) (SHA-256 `f54a0cbbf415237a8c4fed55817e4d0d8055e6da8cde2bb2e146fb7bc1cc63c6`, tag `prereg-exp1-amend1`, commit `3b00eca` at 23:14:42 UTC, [CI run 45909781252](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/runs/45909781252)) was written after the experiment had started. Flagsmith shows no inference for a metric until each variant has 50 identities, and the fresh pool was expected to give about 43 per arm, so rule 1 could never have passed. The original registration missed this.

The amendment adds the next 80 pre-cutoff tasks (created 2026-03-01 to 2026-06-30, same stratum, same seeded order) as `tasks/pools/exp1b.jsonl.gz` ([ids](tasks/pools/exp1b.txt)). When it was written, three tasks had finished and the author had seen only exposure and event counts, no result per arm and no cost. The arms, flag values, caps, metrics, margin, decision rule and stopping rule are unchanged. The fresh and pre-cutoff tiers are reported separately as a secondary analysis that does not enter the decision. See [D22](DECISIONS.md#d22-experiment-1-grows-by-amendment-to-clear-flagsmiths-50-per-variant-floor).

## Entered in four tracks

This is one project, entered in all four Toggle Wars tracks. Experiment 1 and its follow-ups are the Track 01 entry; the other three tracks build on the same flag, the same kit and the same evidence. Each subsection takes the track's judging criteria in its own words.

| Track | The entry | The case |
|---|---|---|
| 01 Test Something Real | Three pre-registered experiments on one flag: the main one (ship `lanes_v1`), a challenger that lost, and a replication that agreed | [Track 01](#track-01-one-experiment-done-well-then-repeated) |
| 02 AI Agents and Feature Flags | `forkbill-mcp` 0.2.0: an agent reads Flagsmith's results, applies the written rule, proposes the rollout and stops until a person approves | [Track 02](#track-02-an-agent-that-proposes-the-winner-and-waits-for-a-person) |
| 03 Build on Open Source Flagsmith | One command brings up self-hosted Flagsmith with Experimentation, a sample app on a flag, a pre-registered experiment and a live results dashboard | [Track 03](#track-03-a-one-command-experimentation-starter-for-self-hosted-flagsmith) |
| 04 Flagsmith Agent Skills | A Flagsmith CLI skill that takes an agent from a pre-registered experiment to the winner rolled out and the flag cleaned up, with its token count | [Track 04](#track-04-the-flagsmith-skill) |

### Track 01: one experiment done well, then repeated

Experiment 1 is the entry. Experiments 2 and 3 use the same flag, metrics and rule: one challenges the winner, the other asks the same question again on tasks no run had touched.

| Criterion | What this entry does | Evidence | Figure |
|---|---|---|---|
| One experiment done well beats many features | One question (does a small worker model cut the cost per solved bug?), one flag, one registered rule, run to the end of its pool with no early stop | [Results](#results), [`prereg/experiment-1.md`](prereg/experiment-1.md) | <!--n:exp1.arms.control.n_analysed:int-->76<!--/n--> + <!--n:exp1.arms.lanes_v1.n_analysed:int-->69<!--/n--> tasks analysed |
| A clear hypothesis to test | Hypothesis, metrics, margin and decision rule hashed and tagged before the first task, and copied word for word into the Flagsmith experiment | [Hypothesis and pre-registration](#hypothesis-and-pre-registration), [`prereg/HASHES.txt`](prereg/HASHES.txt) | sha256 <!--n:exp1.prereg.sha256:hash12-->44d715bd6bd7<!--/n--> |
| Versions behind a flag | Two routing policies as the JSON values of `agent_routing`, differing in one field; Flagsmith's experiment picks each task's version | [Flags, variants and keys](#flags-variants-and-keys), [`harness/policy.py`](harness/policy.py) | sample-ratio p = <!--n:exp1.srm.p:f3-->0.561<!--/n--> |
| A metric from real events | `task_cost` and `task_solved` sent to Flagsmith as events from real bug fixes, graded by each repository's own tests in a fresh container | [Metrics and events](#metrics-and-events), [`harness/events.py`](harness/events.py) | <!--n:scale.events_sent:int-->1,495<!--/n--> events across the study |
| Results you can explain | Cost per solved task with intervals, the solve-rate guardrail and its caveat on the newest tasks, a challenger that lost, and a replication that agreed | [Results](#results), [Limits](#limits) | <!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->, then <!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n--> |
| Use of Flagsmith (scorecard) | Flagsmith assigns, carries the treatment, records exposures, receives events, gives the verdict, rolls out the winner, and drives the site | [Flagsmith at the core](#flagsmith-at-the-core) | <!--n:integrity.assignment_total.checked:int-->430<!--/n--> identities assigned |
| Impact (scorecard) | A measured answer to a cost question every agent team has, and a kit to ask it of their own agent | [Why it matters](#why-it-matters), [use the kit](#use-the-kit-on-your-own-agent) | <!--n:projection.per_1000_solved.saved:usd2-->$91.53<!--/n--> saved per thousand solved bugs (projection) |
| Creativity (scorecard) | The agent's policy as a flag value, a registered rule applied by code, every arm re-derivable with Flagsmith's own engine | [What makes this different](#what-makes-this-different) | |
| Demo video (scorecard) | Link added when uploaded | | |

Why it is a strong Track 01 entry: one question answered three times on one flag (decided, challenged, repeated), with every arm, event and decision checkable from the repository.

### Track 02: an agent that proposes the winner and waits for a person

`forkbill-mcp` 0.2.0 ([npm](https://www.npmjs.com/package/forkbill-mcp)) gives any MCP client five tools that end a Flagsmith experiment with a person in the middle. The agent does the reading and the arithmetic. A person makes the change.

| Criterion | What this entry does | Evidence |
|---|---|---|
| Flagsmith CLI, API or MCP server | An MCP server over Flagsmith's Admin API (experiments, results and their refresh, End Experiment, feature states) and the Node SDK; example 10 also uses the Flagsmith CLI to set up and to check the flag from outside the server | [`kit/mcp/README.md`](kit/mcp/README.md), [example 10](examples/10-approval-rollout/README.md) |
| Saves real time | In the run a person approved, the agent went from Flagsmith's results to a proposal in 1.5 s and from the approval to a checked rollout in 1.6 s. The person's part was reading one proposal and typing one word | [example 10, time](examples/10-approval-rollout/README.md#time) |
| A human approves changes | `apply_rollout` refuses until a person approves that exact proposal at a terminal: HMAC-signed, expiring, single use, piped answers refused. A person approved at their own terminal; the approval is signed `via: tty`, the audit log names them, and a second apply with the same approval was refused | [`approve-tty.typescript`](examples/10-approval-rollout/output-person/approve-tty.typescript), [`audit.jsonl`](examples/10-approval-rollout/output-person/audit.jsonl) |
| Clear output | The proposal and the receipt say what changes, why (each of the rule's three conditions with its figure and its bar) and what Flagsmith serves afterwards, in a few lines | [the proposal](examples/10-approval-rollout/README.md#the-proposal) |

Why it is a strong Track 02 entry: the agent does everything except the change, and the record shows who made it and when. On experiment 2's and experiment 3's real saved results, the same rule code returns the decisions the study applied ([`kit/ts/test/decision.test.ts`](kit/ts/test/decision.test.ts)).

<details>
<summary>The five tools, and where the approval step has run</summary>

1. `register_decision_rule`, while the experiment is still `created`, records the SHA-256 of a
   JSON rule file: a chance-to-beat-control bar on the primary metric, a guardrail metric with a
   margin, and no guardrail loss.
2. `get_experiment_results` reads the results through Flagsmith's Admin API: n, mean, chance to
   win, lift, interval and the sample-ratio p-value, per metric.
3. `evaluate_decision_rule` applies the registered rule and says ship or keep, with the figure and
   the bar for each condition. A rule file with any other hash is refused.
4. `propose_rollout` writes the exact End Experiment request and what the flag will serve
   afterwards, then returns the command that approves it. It sends nothing.
5. `apply_rollout` refuses until a person has approved that exact proposal with
   `forkbill-mcp approve <id>` at a terminal. The approval is HMAC-signed, expires and works
   once; the command refuses a piped answer. A `/approve <id>` comment from an allowed GitHub
   login also counts. After approval the tool sends the request, reads the experiment and the
   flag back, and returns a receipt.

Every step goes into a hash-chained audit log in this repository's ledger format, which `integrity/verify_ledger.py` verifies. [Example 10](examples/10-approval-rollout/README.md) runs the whole flow against a self-hosted Flagsmith with simulated traffic: the rule registered before the start, an edited copy of it refused, the apply refused before anyone approved, a person reading the proposal at a terminal of their own and typing `approve`, the rollout applied and checked from outside the server, and a second apply with the same approval refused. The study's own three experiments were ended without this server, by hand for experiment 1 and by `analysis/decide.py` for experiments 2 and 3, so the approval step has run in example 10's two recordings (one approved by a person, one by the demo script) and in the tests. What the approval step does and does not prevent is written down in [kit/mcp/README.md](kit/mcp/README.md#what-the-approval-step-prevents-and-what-it-does-not).

</details>

### Track 03: a one-command experimentation starter for self-hosted Flagsmith

[`selfhost/quickstart.sh`](selfhost/quickstart.sh) turns a machine with Docker into a working experimentation setup on open-source Flagsmith 2.295.2. It is also published on its own as a GitHub template repository, [flagsmith-experiment-starter](https://github.com/Prashant-thakur77/flagsmith-experiment-starter), with its own CI, so a team can start from it without this study's code.

```sh
git clone https://github.com/Prashant-thakur77/fork-in-the-bill.git && cd fork-in-the-bill
selfhost/quickstart.sh        # then open http://localhost:8080/results
```

| Criterion | What this entry does | Evidence |
|---|---|---|
| Self-hosted Flagsmith | Open-source Flagsmith 2.295.2 and Postgres with Experimentation on, in Docker Compose, then a sample app whose sign-up button is a flag, a pre-registered A/B experiment on 4,000 simulated visitors and a results dashboard | [`selfhost/quickstart.sh`](selfhost/quickstart.sh), [`docs/self-hosted-starter.md`](docs/self-hosted-starter.md) |
| Integrations and plugins | Flagsmith's webhook feeds the dashboard's flag-change view; the Python kit, the OpenFeature provider and the Edge Proxy re-ran against the starter's instance (examples 01, 05 and 09); the TypeScript kit and the MCP server ran against the same self-hosted stack (examples 02, 04 and 10) | [`docs/self-hosted-starter.md`](docs/self-hosted-starter.md), [Examples](#examples) |
| Developer tools | `--decide` ends the experiment with the registered rule's outcome, `--down` removes everything, `selfhost/starter/export.sh` copies the starter into a folder of its own, and Make targets wrap each step | [`selfhost/starter/`](selfhost/starter/export.sh), [`Makefile`](Makefile) |
| Easy for others to reuse | One command from a fresh clone: ready in 3 min 11 s and decided in 5 min 12 s with the Flagsmith and Postgres images already pulled (a first run also downloads them), with a walkthrough, screenshots, troubleshooting and how to swap in your own app; published on its own as a template repository ("Use this template") | [log](docs/self-hosted-starter/quickstart-cold.txt), [`docs/self-hosted-starter.md`](docs/self-hosted-starter.md), [template repository](https://github.com/Prashant-thakur77/flagsmith-experiment-starter) |

Why it is a strong Track 03 entry: it turns open-source Flagsmith into a running, decided A/B experiment on one machine, with the same rule, kit and checks the study used on Flagsmith Cloud.

![The starter's results dashboard: Flagsmith's results, the registered rule's outcome, the flag's split and the webhook feed](docs/self-hosted-starter/results-dashboard.png)

### Track 04: the Flagsmith skill

[`skills/flagsmith-preregistered-rollout/`](skills/flagsmith-preregistered-rollout/) is an Agent Skill that takes a coding agent through a whole Flagsmith job with the Flagsmith CLI: test a change with a pre-registered A/B experiment, roll the winner out to everyone, and clean up.

| Criterion | What this entry does | Evidence |
|---|---|---|
| Completes the whole job | From an empty instance: inspect, flag with a keyed variant and metrics, pre-registration (SHA-256, git commit and tag), experiment created and started, results, the registered rule, End Experiment with the winner once a person approves the plan, a fresh identity checked, a receipt with a cleanup plan, and the flag archived after the code change. A real agent (Claude Sonnet 5.5, SKILL.md as its only instructions) then did the same job end to end: <!--n:skill_agent_run.steps_done:int-->9<!--/n--> of <!--n:skill_agent_run.steps_total:int-->9<!--/n--> steps in <!--n:skill_agent_run.turns:int-->24<!--/n--> model calls and <!--n:skill_agent_run.commands:int-->19<!--/n--> commands | [demo transcript](skills/flagsmith-preregistered-rollout/demo/transcript.md), [receipt](skills/flagsmith-preregistered-rollout/demo/receipt.md); [the agent's run](skills/flagsmith-preregistered-rollout/agent-run/run.txt) and [its receipt](skills/flagsmith-preregistered-rollout/agent-run/receipt.md) |
| Token efficiency | The whole job took <!--n:skill.whole_job:int-->4,675<!--/n--> tokens (tiktoken `cl100k_base`, including `SKILL.md`) against <!--n:skill.naive_whole_job:int-->8,178<!--/n--> for the same job with plain CLI calls and full JSON, a change of <!--n:skill.saving_pct:pct1-->−42.8%<!--/n-->. The real agent's own API counts for the whole job: <!--n:skill_agent_run.output_tokens:int-->4,355<!--/n--> tokens written, <!--n:skill_agent_run.final_context_tokens:int-->16,635<!--/n--> tokens of context at the end, and <!--n:skill_agent_run.usd:usd4-->$0.0968<!--/n--> for all <!--n:skill_agent_run.turns:int-->24<!--/n--> calls with prompt caching (<!--n:skill_agent_run.usd_if_uncached:usd4-->$0.5311<!--/n--> at the uncached price) | [`skills/README.md`](skills/README.md#a-real-agent-run), [`usage.json`](skills/flagsmith-preregistered-rollout/agent-run/usage.json) |
| Creative use of the CLI | `--jq` on every call, `flagsmith api` for the Experimentation endpoints, typed `-F` fields to end with the winner, `flagsmith evaluate` on a fresh identity, and `git grep` and git tags for the registration and the cleanup | [CLI techniques](skills/README.md#cli-techniques) |
| Safety around production changes | Every change is a dry-run plan approved by its id; a production environment also needs its name typed; one that requires change requests is never changed directly; the flag's state is saved before each change and `rollback.sh` reverts in one command; what the gate does not prevent is written down | [Safety](skills/README.md#safety) |

Why it is a strong Track 04 entry: it covers the job from an empty instance to an archived flag, gates every write, and counts what it costs in tokens, both as content (tiktoken, the scripted demo) and as a real agent's API usage. In the agent run the model chose and wrote every command; the harness ([`agent.py`](skills/flagsmith-preregistered-rollout/agent-run/agent.py)) answered as the operator: yes to the <!--n:skill_agent_run.plan_approvals:int-->4<!--/n--> plan ids the skill printed, with the environment's name typed, the simulated traffic after the start, and the code change the cleanup plan asks for. The agent made two mistakes (approving setup without its arguments, and pre-registering before setup had finished); the scripts refused both before anything was sent, and the agent corrected them. An earlier attempt stopped on a harness bug and is kept in [`failed-1/`](skills/flagsmith-preregistered-rollout/agent-run/failed-1/usage.json). The scripted demo is [`run-demo.sh`](skills/flagsmith-preregistered-rollout/demo/run-demo.sh). The gate is plan hashing plus instructions, not a lock: an agent with a shell could approve its own plan, so the skill's README recommends a credential that cannot write production.

## How Flagsmith is used

Flagsmith decides which arm every task runs, records the exposure, receives the outcome events and computes the verdict the decision rule reads. The runner never picks an arm.

### Flagsmith at the core

Every Flagsmith feature the project uses, what it does here, and where to see it.

| Flagsmith feature | What it does in this project | Where | Evidence |
|---|---|---|---|
| Multivariate flag with a JSON value and keyed variants | `agent_routing` serves the whole routing policy; `lanes_v1` and `lanes_v2` are keyed variants | [`flagsmith/setup.sh`](flagsmith/setup.sh), [`flagsmith/policies/`](flagsmith/policies/control.json) | the arms differ in one field |
| Identities and traits | One identity per task, with repository, language, creation month and gold-patch size as traits | [`runner/worker.py`](runner/worker.py) | <!--n:integrity.assignment_total.checked:int-->430<!--/n--> identities assigned by experiments |
| Experimentation: exposures, metrics and the Bayesian verdict | `get_experiment_flag` records the exposure; four metrics; the chance to beat control is read by the registered rule | [`harness/policy.py`](harness/policy.py), [`harness/events.py`](harness/events.py), [`analysis/pull_results.py`](analysis/pull_results.py) | <!--n:scale.events_sent:int-->1,495<!--/n--> events; chance to beat control <!--n:exp1.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->, <!--n:exp2.flagsmith.chance_to_beat_control_cost:prob1-->72.6%<!--/n-->, <!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n--> |
| Experiment segment override | The 50/50 split runs as a system segment override on the flag, locked while the experiment runs | [`flagsmith/experiment-1.json`](flagsmith/experiment-1.json) | sample-ratio p = <!--n:exp1.srm.p:f3-->0.561<!--/n--> |
| End Experiment with a rollout decision | The winner rolled out on the same flag with no deploy (experiments 1 and 3) or the flag kept (experiment 2), applied from the rule's output | [`analysis/decide.py`](analysis/decide.py) | <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->, <!--n:exp2.decision.ship:str-->control<!--/n-->, <!--n:exp3.decision.ship:str-->lanes_v1<!--/n--> |
| Kill switch flag | `routing_kill` forces the control policy with no exposure, logged to the ledger | [`harness/policy.py`](harness/policy.py), [example 06](examples/06-kill-switch/README.md) | not needed in any run |
| Local evaluation with Flagsmith's flag-engine | Every recorded arm re-derived offline from the saved environment document, in CI | [`integrity/verify_assignment.py`](integrity/verify_assignment.py) | <!--n:integrity.assignment_total.matched:int-->430<!--/n--> of <!--n:integrity.assignment_total.checked:int-->430<!--/n--> match |
| Edge API | The flag reads each task makes, timed | [`analysis/flag_latency.py`](analysis/flag_latency.py) | <!--n:flagsmith_overhead.remote_identity_ms.p50:f3-->84.102<!--/n--> ms per identity read (p50) |
| Environment document | Snapshotted at the start, every 15 minutes and at the end of each run, and hashed into the ledger | [`integrity/snapshot_env.py`](integrity/snapshot_env.py) | <!--n:scale.env_snapshots:int-->122<!--/n--> snapshots |
| CLI v2 and the Admin API | Setup, experiment creation and start, results refresh, End Experiment, flag descriptions | [`flagsmith/`](flagsmith/setup.sh), [the commands](#exact-cli-v2-commands) | every experiment call scripted |
| Flag descriptions | `agent_routing`'s description records each registration hash and decision, so the flag points back to this repository | [D31](DECISIONS.md#d31-experiment-3-decided-and-rolled-out-by-the-same-script-the-winner-made-the-flags-value-again) | three decisions recorded |
| Environment webhooks | HMAC-signed flag changes into the site's Worker; `site_notice` and `agent_routing` drive the site live | [`board/worker/src/flags.ts`](board/worker/src/flags.ts) | [flag history](https://forkbill.prashantthakur.dev/flags/history) |
| Python and Node SDKs, OpenFeature, Edge Proxy | The kit runs the same loop in remote, local, Edge Proxy and OpenFeature modes | [`kit/forkbill/`](kit/forkbill/__init__.py), [`kit/ts/`](kit/ts/README.md) | examples 01, 02, 05 and 09 |
| Self-hosted Flagsmith with Experimentation | Flagsmith 2.295.2 in Docker Compose, the Track 03 starter | [`selfhost/`](selfhost/README.md) | cold start in [the log](docs/self-hosted-starter/quickstart-cold.txt) |
| Terraform provider | Flags as code with a read-only drift check | [`infra/flagsmith/`](infra/flagsmith/README.md) | planned, never applied mid-run |
| Feature health | A reporter for the infra-error rate and spend, built and tested, not connected during the runs | [`runner/health.py`](runner/health.py) | |
| The Admin API from an agent | `forkbill-mcp`: results, the rule, a proposal and an approval-gated End Experiment | [`kit/mcp/`](kit/mcp/README.md) | a person-approved run |
| The CLI from an agent | The Flagsmith skill, from setup to an archived flag | [`skills/`](skills/README.md) | <!--n:skill.whole_job:int-->4,675<!--/n--> tokens for the whole job |

Why Flagsmith fits this job:

- It is open source ([BSD-3-Clause](https://github.com/Flagsmith/flagsmith), 10,540 GitHub stars when checked on 29 November 2026) and runs as SaaS, private cloud or [self-hosted](https://flagsmith.com/on-premises-and-private-cloud-hosting), so the same experiment runs on Flagsmith Cloud and on the Track 03 starter.
- Its [Edge API](https://docs.flagsmith.com/performance/edge-api) is "replicated across 8 AWS regions, with latency-based routing and global failover"; reading a task's arm took <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.064<!--/n-->% of the task's time.
- Flagsmith is a governance board member of [OpenFeature](https://docs.flagsmith.com/integrating-with-flagsmith/openfeature), the CNCF standard the kit's adapter uses.
- [Experimentation](https://docs.flagsmith.com/experimentation/) (beta) puts the split, the events and a [Bayesian results engine](https://docs.flagsmith.com/experimentation/statistics) with a chance to beat control on the flag the code already reads. That is what lets one flag carry the treatment, the decision and the rollout.

### How Flagsmith combines with the rest

```mermaid
flowchart LR
  FS{{Flagsmith<br/>agent_routing flag<br/>experiments and metrics}}
  Q[Redis Streams queue<br/>leases and heartbeats] --> H[Agent harness<br/>planner and worker lanes]
  H -- identity and traits --> FS
  FS -- arm and policy JSON --> H
  H -- model calls --> AN[Anthropic API<br/>Sonnet and Haiku]
  H --> G[Docker graders<br/>AWS EC2 via Terraform]
  G -- task_cost and task_solved events --> FS
  H --> LG[Hash-chained ledger<br/>Merkle root per run]
  FS -- environment snapshots --> LG
  FS -- results API --> A[DuckDB and Parquet analysis]
  LG --> A
  A --> N[numbers.json<br/>render_docs and consistency gate]
  A -- decide.py, End Experiment --> FS
  N --> CI[GitHub Actions CI<br/>SLSA-attested releases]
  FS -- signed webhooks and site flags --> W[Cloudflare Worker and D1<br/>live site and board]
  M[MCP server, npm kits<br/>OpenFeature provider] -- Admin API and SDK --> FS
  S[Self-hosted Flagsmith<br/>same APIs] -. same kit and rule .- M
```

<details>
<summary>Every layer and the technology behind it</summary>

| Layer | Technology | Where |
|---|---|---|
| Experiment control | Flagsmith Cloud, CLI v2, Admin API, Python SDK 6.7 | [`flagsmith/`](flagsmith/setup.sh), [`harness/policy.py`](harness/policy.py) |
| Flags as code | Terraform Flagsmith provider, plan only | [`infra/flagsmith/`](infra/flagsmith/README.md) |
| Portability | Self-hosted Flagsmith 2.295.2 with Experimentation, Edge Proxy 2.24.0 | [`selfhost/`](selfhost/README.md) |
| Agent integration | MCP server on stdio (TypeScript, `@modelcontextprotocol/sdk`, zod) over the TypeScript kit | [`kit/mcp/`](kit/mcp/README.md) |
| Tasks | SWE-bench-Live MultiLang at a pinned dataset revision | [`tasks/`](tasks/select_tasks.py), [`tasks/pools/manifest.json`](tasks/pools/manifest.json) |
| Sandbox | Docker Engine and the Docker SDK for Python, CPU and memory limits | [`runner/containers.py`](runner/containers.py) |
| Orchestration | Redis Streams consumer group with leases | [`runner/queue.py`](runner/queue.py) |
| Agent | Own two-lane loop on the Anthropic Messages API | [`harness/agent.py`](harness/agent.py), [`harness/lanes.py`](harness/lanes.py) |
| Cost and budget | Per-call pricing table, reserved-spend global cap | [`harness/cost.py`](harness/cost.py), [`harness/budget.py`](harness/budget.py) |
| Telemetry | OpenTelemetry GenAI conventions, Collector, ClickHouse, Grafana | [`otel_setup/tracing.py`](otel_setup/tracing.py), [`otel/`](otel/docker-compose.yml) |
| Analysis | Parquet, DuckDB, NumPy and SciPy | [`analysis/`](analysis/analyse.py) |
| Integrity | Hash-chained ledger, Merkle root, env snapshots, flag-engine re-derivation | [`integrity/`](integrity/verify_ledger.py) |
| Live board and site | Cloudflare Workers, D1, Server-Sent Events, React and Vite | [`board/`](board/worker/wrangler.toml) |
| Infra | Terraform on AWS EC2 with a budget alarm, cloud-init | [`infra/`](infra/README.md) |
| CI | GitHub Actions: ruff, pyright, pytest with recorded API replays, gitleaks, consistency gate, ledger and assignment checks, board and kit builds, kit and MCP server tests | [`.github/workflows/ci.yml`](.github/workflows/ci.yml) |
| Packaging | uv with a lockfile, Makefile, container images pinned by digest | [`pyproject.toml`](pyproject.toml), [`Makefile`](Makefile) |

</details>

![The three flags in the Flagsmith dashboard: agent_routing, the smoke-test flag and the routing_kill switch](docs/img/flagsmith-flags.png)


### Flags, variants and keys

| Flag | Type | Value | Id |
|---|---|---|---|
| `agent_routing` | multivariate | [`flagsmith/policies/control.json`](flagsmith/policies/control.json) | 306193 |
| `agent_routing` variant `lanes_v1` | keyed variant | [`flagsmith/policies/lanes_v1.json`](flagsmith/policies/lanes_v1.json) | option 37431 |
| `routing_kill` | boolean, off | none | 306194 |

The flag value is the whole routing policy as JSON (models per lane, token limits, caps, prompt variant), validated against a schema on every read. Ids are recorded in [`flagsmith/ids.json`](flagsmith/ids.json).

### Identities and traits

One task is one identity: `swelive:<instance_id>` ([`harness/schema.py`](harness/schema.py)). The runner sends the traits `repo`, `language`, `created_month`, `gold_files` and `gold_lines` ([`runner/worker.py`](runner/worker.py), `traits_for`). Exposures and events use the same identifier, which is how Flagsmith joins them.

### The exposure point

[`harness/policy.py`](harness/policy.py) `assign()` runs once per task, called from [`runner/worker.py:121`](runner/worker.py#L121):

- line 86 reads `routing_kill` with `get_identity_flags`, which records no exposure;
- line 91 calls `get_experiment_flag("agent_routing", identifier=..., traits=...)`, which records the exposure;
- line 94 flushes it at once, because the Python SDK drops the oldest buffered event when a second one arrives before the first is sent ([D9](DECISIONS.md#d9-flush-after-every-exposure-and-event)).

An invalid flag value fails closed to the control policy and is logged.

### Metrics and events

[`harness/events.py`](harness/events.py) sends these after grading, one flush per event. Definitions are in [`flagsmith/metrics.json`](flagsmith/metrics.json).

| Metric | Aggregation | Direction | Event value | Sent | Role |
|---|---|---|---|---|---|
| `task_cost` (737) | mean | down | US dollars | every exposed task, including capped and failed ones | primary |
| `task_solved` (738) | occurrence | up | 1 | only when every FAIL_TO_PASS and PASS_TO_PASS test passes in a fresh grading container | guardrail |
| `task_turns` (739) | mean | informational | agent turns | every exposed task | secondary |
| `task_seconds` (740) | mean | informational | seconds from assignment to end of grading | every exposed task | secondary |

Flagsmith has no ratio metric, so dollars per solved task is computed in [`analysis/analyse.py`](analysis/analyse.py) as mean cost divided by solve rate and shown as arithmetic in the results.

### The experiment

[`flagsmith/experiment-1.json`](flagsmith/experiment-1.json) is the request body: all four metrics, 100% rollout, 50% to `lanes_v1` and the rest to `control`. Flagsmith implements the split as a system segment override (`experiment-822-rollout`) on the flag, and the flag is locked while the experiment runs. The results page reports lift, a 95% interval, chance to beat control and a sample-ratio check; [D12](DECISIONS.md#d12-how-flagsmith-computes-the-verdict-and-how-our-replication-differs) records how Flagsmith computes them, read from its open-source `api/experimentation/stats.py`. [`analysis/pull_results.py`](analysis/pull_results.py) refreshes and saves the raw results response under [`analysis/flagsmith/`](analysis/flagsmith/).

![Flagsmith's results page for experiment 1: lanes_v1 confirmed as the winner on task_cost, rolled out to everyone](docs/img/flagsmith-results.png)

The screenshot was taken after experiment 2's variant `lanes_v2` had been added to the flag, which is why it appears there with no data. Flagsmith's lift is computed on its own posterior, so it can differ from our bootstrap figure in the last decimal ([D12](DECISIONS.md#d12-how-flagsmith-computes-the-verdict-and-how-our-replication-differs)).

![The experiments list: experiment 1 completed, experiment 2 running on the same flag](docs/img/flagsmith-experiments.png)


### Kill switch

When `routing_kill` is on, a task runs the control policy, sends no exposure and no events, and is logged to the ledger as `kill_switch` ([D5](DECISIONS.md#d5-kill-switch-tasks-carry-no-exposure)). The experiment's data never contains a task the runner forced into an arm. The prereg allows the switch for safety only and requires any use to be logged.

### End Experiment and same-flag rollout

After the decision, the experiment is ended in Flagsmith with the winning variation as the rollout decision. Flagsmith then serves the winner to every identity through the flag itself: it sets that variation's weight to 100% on the environment default and removes the experiment's override ([D25](DECISIONS.md#d25-ending-experiment-1-and-making-the-winner-the-flags-own-value)). A fresh batch ([`tasks/pools/rollout.txt`](tasks/pools/rollout.txt), 20 tasks disjoint from every other pool) then runs with `make rollout`, on the same flag and with no code change. Experiment 2 starts from that state: [`flagsmith/experiment-2.json`](flagsmith/experiment-2.json) assumes the exp1 winner is the control value and adds `lanes_v2`.

### Exact CLI v2 commands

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

### Offline assignment re-derivation

Flagsmith assigns a variant by hashing the identity, so the arm each task should have run is fixed by the environment document. [`integrity/verify_assignment.py`](integrity/verify_assignment.py) evaluates every identity in a run's `tasks.jsonl` against the saved start-of-run document with Flagsmith's own `flag-engine`, the code path the SDK's local evaluation uses, and fails if any recorded arm differs. CI runs it for every committed run.

### What Flagsmith costs per task (measured)

Measured after the study ([D33](DECISIONS.md#d33-what-flagsmith-costs-per-task-measured-after-the-study)) with [`analysis/flag_latency.py`](analysis/flag_latency.py), from one client (a laptop on a mobile network in India) against the study's own Flagsmith Cloud environment, at <!--n:flagsmith_overhead.measured_at:str-->2026-11-29T06:13:31+00:00<!--/n-->. Each call is timed on its own, after warm-up calls. The runner itself ran on AWS in us-east-1, which was shut down after the study, so these are this client's figures, not the runner's.

| How a task's arm is read | p50 | p90 | Calls timed |
|---|---|---|---|
| Remote, environment flags (`GET /api/v1/flags/`, client-side key) | <!--n:flagsmith_overhead.remote_environment_flags_ms.p50:f3-->52.715<!--/n--> ms | <!--n:flagsmith_overhead.remote_environment_flags_ms.p90:f3-->60.596<!--/n--> ms | <!--n:flagsmith_overhead.remote_environment_flags_ms.n:int-->200<!--/n--> |
| Remote, one identity with its traits (the runner's call: Python SDK, server-side key) | <!--n:flagsmith_overhead.remote_identity_ms.p50:f3-->84.102<!--/n--> ms | <!--n:flagsmith_overhead.remote_identity_ms.p90:f3-->91.546<!--/n--> ms | <!--n:flagsmith_overhead.remote_identity_ms.n:int-->60<!--/n--> |
| Local evaluation (Flagsmith's flag-engine in process) | <!--n:flagsmith_overhead.local_evaluation_ms.p50:f3-->0.034<!--/n--> ms | <!--n:flagsmith_overhead.local_evaluation_ms.p90:f3-->0.052<!--/n--> ms | <!--n:flagsmith_overhead.local_evaluation_ms.n:int-->20,000<!--/n--> |
| Environment document fetch, once per process for local evaluation | <!--n:flagsmith_overhead.document_fetch_ms.p50:f3-->58.098<!--/n--> ms | <!--n:flagsmith_overhead.document_fetch_ms.p90:f3-->104.498<!--/n--> ms | <!--n:flagsmith_overhead.document_fetch_ms.n:int-->3<!--/n--> |

The runner reads the flags twice per task (the kill switch, then the experiment flag), so reading the arm took about <!--n:flagsmith_overhead.per_task.remote_ms:int-->168<!--/n--> ms of a median task's <!--n:flagsmith_overhead.tasks.seconds_median:int-->261<!--/n--> seconds, <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.064<!--/n-->% of its time, over the <!--n:flagsmith_overhead.tasks.n:int-->423<!--/n--> tasks of every committed batch. It adds <!--n:flagsmith_overhead.model_cost_usd:usd2-->$0.00<!--/n--> to the model bill, against a mean of <!--n:flagsmith_overhead.tasks.cost_mean_usd:usd4-->$0.0479<!--/n--> per task. Local evaluation would cut the two reads to <!--n:flagsmith_overhead.per_task.local_ms:f3-->0.067<!--/n--> ms. For the <!--n:flagsmith_overhead.agreement.checked:int-->60<!--/n--> identities read remotely, local evaluation gave the same policy for <!--n:flagsmith_overhead.agreement.matched:int-->60<!--/n-->; the flag now serves one policy to everyone, so this checks that the two paths agree, not the split, which [the offline re-derivation](#offline-assignment-re-derivation) checks for every task. The benchmark identities (`latency-bench:*`) exist in the environment because Flagsmith creates an identity on first read; they are not study data and sent no events.

### Summary

| What Flagsmith does here | File |
|---|---|
| Flag, keyed variant, kill switch, metrics | [`flagsmith/setup.sh`](flagsmith/setup.sh), [`flagsmith/metrics.json`](flagsmith/metrics.json) |
| Experiment body with the prereg hypothesis | [`flagsmith/create_experiment.sh`](flagsmith/create_experiment.sh), [`flagsmith/experiment-1.json`](flagsmith/experiment-1.json) |
| Assignment and exposure, once per task | [`harness/policy.py`](harness/policy.py) |
| Outcome events | [`harness/events.py`](harness/events.py) |
| Results pull, saved raw | [`analysis/pull_results.py`](analysis/pull_results.py) |
| Environment snapshots into the ledger | [`integrity/snapshot_env.py`](integrity/snapshot_env.py) |
| Offline re-derivation of every arm | [`integrity/verify_assignment.py`](integrity/verify_assignment.py) |
| Flags as code, drift check (beyond the experiment) | [`infra/flagsmith/`](infra/flagsmith/README.md) |
| Flag-change webhook receiver (beyond the experiment) | [`board/worker/src/flags.ts`](board/worker/src/flags.ts) |
| Feature health reporter (beyond the experiment) | [`runner/health.py`](runner/health.py) |
| Remote, local, Edge Proxy and OpenFeature clients | [`kit/forkbill/`](kit/forkbill/__init__.py), [`kit/ts/`](kit/ts/README.md) |
| The same loop as MCP tools for any agent | [`kit/mcp/`](kit/mcp/README.md) |
| Self-hosted Flagsmith with Experimentation | [`selfhost/`](selfhost/README.md) |
| Smoke test of the whole path | [`flagsmith/smoke_test.sh`](flagsmith/smoke_test.sh) |

### Beyond the experiment

These are not needed to run or to check the experiment. They are here because a team adopting the method would want them.

<details>
<summary>Flags as code, flag-change webhooks, feature health, and evaluation modes (remote, local, Edge Proxy, OpenFeature)</summary>

#### Flags as code and the drift check

[`infra/flagsmith/`](infra/flagsmith/README.md) describes both flags, the `lanes_v1` option, the environment defaults and the experiment's segment override as Terraform. It is only ever planned, never applied: an apply mid-run would publish new feature-state versions on the flag the experiment is splitting ([D23](DECISIONS.md#d23-flags-as-code-are-read-only-during-an-experiment)). `make flags-drift` runs a read-only `terraform plan` against the live project and exits 0 only when nothing changed; with `LEDGER=runs/exp1/ledger.jsonl` the result and the plan's hash go into the run ledger.

#### Webhooks to the live board

The board's Cloudflare Worker receives Flagsmith's environment webhooks at `/flagsmith/webhook`: payloads are signed with HMAC-SHA256 and checked before anything is stored ([`board/worker/src/flags.ts`](board/worker/src/flags.ts), [`docs/interfaces.md`](docs/interfaces.md#flag-history-flagsmith-webhooks)). The board shows each flag change on a timeline, with weights and value hashes only: no author, no identity and no raw policy is kept. The webhook was left unconnected while the experiments ran, because adding one changes the environment in the middle of a run; it was connected on 28 November after experiment 2 ended, and its first delivery (the smoke-test flag being switched off) is on the [public flag history](https://forkbill.prashantthakur.dev/flags/history?feature=fib_smoke).

The site reads two flags live from Flagsmith: `site_notice` sets the text of the notice sign on every page, and `agent_routing`'s policy label drives the "Routing now" indicator and the routing badge at the top of this README. Both come through a cached Worker route (`/site/flags`, `/badge/routing.json`), and a webhook delivery for either flag clears the cache and pushes the new value to open pages, so a change made in Flagsmith shows on the site within seconds.

The flag also carries its own record in Flagsmith: the description of `agent_routing` lists each experiment's registration tag and hash and the decision the rule made, so anyone looking at the flag in Flagsmith can trace its current value back to this repository.

#### Feature health

[`runner/health.py`](runner/health.py) can report the health of `agent_routing` to a Flagsmith Feature health webhook. Like the flag-change webhook, it is built and tested and was not connected during the runs. It reads only the infra-error rate over recent tasks and total spend against the budget cap. It never reads solve rates or per-arm costs, so health reports can't become a way to look at the experiment early.

#### Evaluation modes in the kit

The kit ([`kit/forkbill/client.py`](kit/forkbill/client.py), [`kit/ts`](kit/ts/README.md)) runs the same experiment in four modes, checked on self-hosted Flagsmith 2.295.2 ([`selfhost/README.md`](selfhost/README.md)):

| Mode | Flags come from | Exposure recorded |
|---|---|---|
| `remote` | core API, one identity request per task | yes |
| `local` | environment document, evaluated in process (Python SDK 6.5.0 or later) | yes |
| `edge` | Edge Proxy 2.24.0 identity endpoint | no: the proxy drops the variant and experiment metadata |
| `edge-local` | the Edge Proxy's copy of the environment document, evaluated in process | yes |

An OpenFeature adapter ([`kit/forkbill/openfeature.py`](kit/forkbill/openfeature.py)) drives the same loop through the official Flagsmith OpenFeature provider.

</details>

## What we found in Flagsmith along the way

Running a real experiment end to end turned up behaviour worth knowing before you plan one. Each point has the file where it is recorded or reproduced.

- **No verdict below 50 identities per variant.** Flagsmith shows no inference for a metric until each variant has 50 identities, and checks the sample ratio only from 100 in total. Experiment 1's pool was first sized under that floor and had to grow by amendment ([D22](DECISIONS.md#d22-experiment-1-grows-by-amendment-to-clear-flagsmiths-50-per-variant-floor)). Size the pool for the floor first.
- **A one-item event buffer can drop the exposure.** In the Python SDK 6.7 with `max_buffer_items=1`, tracking a second event before the first is sent drops the oldest one. The runner flushes after the exposure and after every event ([D9](DECISIONS.md#d9-flush-after-every-exposure-and-event)).
- **The Edge Proxy's identity endpoint drops the experiment.** Edge Proxy 2.24.0 answers an identity request without the variant key or the experiment metadata, so an exposure can't be recorded in plain proxy mode. Evaluating the proxy's copy of the environment document in process works ([`selfhost/README.md`](selfhost/README.md)). Reported to Flagsmith as [edge-proxy#207](https://github.com/Flagsmith/edge-proxy/issues/207).
- **The verdict is a normal approximation on relative lift.** The metric aggregations we used are `mean` and `occurrence`; the headline ratio, cost per solved task, is computed in [`analysis/analyse.py`](analysis/analyse.py) from the same events ([D12](DECISIONS.md#d12-how-flagsmith-computes-the-verdict-and-how-our-replication-differs)).
- **Experiments are driven through `flagsmith api`.** CLI v2 has commands for features, flags and the environment document; creating, starting, refreshing and ending an experiment go through its `api` command ([`flagsmith/create_experiment.sh`](flagsmith/create_experiment.sh)).
- **End Experiment rolls a variant out by weight.** Ending with a variant as the decision sets that variant to 100% on the environment default and removes the experiment's override; the flag's base value stays as it was. Before experiment 2 the winner was made the flag's own value ([D25](DECISIONS.md#d25-ending-experiment-1-and-making-the-winner-the-flags-own-value)).
- **Every publish gives feature states new ids.** With v2 feature versioning, a Terraform apply during a run would publish new versions on the flag being split, so flags as code are plan-only while an experiment runs ([D23](DECISIONS.md#d23-flags-as-code-are-read-only-during-an-experiment)).
- **The OpenFeature exposure hook covers split traffic only.** The kit's adapter records the exposure itself so the control arm is counted ([`kit/forkbill/openfeature.py`](kit/forkbill/openfeature.py)).

## From the research to the code

Each statistical and integrity method in this repository comes from a source in [docs/references.md](docs/references.md). The table says where each one is implemented and what it shows on experiment 1. The first eight rows were fixed before any result was seen: by the registration, and in the case of the tier split by the amendment. The last four were added after experiment 1 had ended and been decided ([D29](DECISIONS.md#d29-secondary-analyses-added-after-experiment-1-ended)). They are secondary robustness readings, they run for every experiment whose logs are committed, and none of them changes a registered decision.

| Source | Idea | Implemented in | What it shows here |
|---|---|---|---|
| [Nosek et al., 2018](https://doi.org/10.1073/pnas.1708274114) | Fix the hypothesis, metrics and decision rule before the data exist | [`prereg/experiment-1.md`](prereg/experiment-1.md), [`prereg/HASHES.txt`](prereg/HASHES.txt) | Registration <!--n:exp1.prereg.sha256:hash12-->44d715bd6bd7<!--/n--> hashed and tagged before the first task, margin m = <!--n:exp1.prereg.m:prob1-->20.0%<!--/n--> of solve rate |
| [Fabijan et al., 2019](https://doi.org/10.1145/3292500.3330722) | If the arms' shares drift from the planned split, the pipeline is broken and the result is not trusted | `srm_test` in [`analysis/analyse.py`](analysis/analyse.py) | Chi-square <!--n:exp1.srm.chi2:f3-->0.338<!--/n-->, p = <!--n:exp1.srm.p:f3-->0.561<!--/n-->; flagged: <!--n:exp1.srm.flag:str-->False<!--/n--> |
| [Deng et al., 2013](https://doi.org/10.1145/2433396.2433413) (CUPED) | Take out the part of the outcome that a pre-experiment covariate predicts | `cuped` in [`analysis/analyse.py`](analysis/analyse.py) | A pilot-trained cost covariate gives a variance reduction of <!--n:exp1.cuped.variance_reduction_pct:pct1-->+3.4%<!--/n--> |
| [Efron and Tibshirani, 1994](https://www.routledge.com/An-Introduction-to-the-Bootstrap/Efron-Tibshirani/p/book/9780412042317) | Resample the tasks to get an interval without assuming a distribution | `bootstrap_arm` in [`analysis/analyse.py`](analysis/analyse.py) | Mean cost per task changed by <!--n:exp1.delta.cost_mean:usd4-->−$0.0444<!--/n-->, interval <!--n:exp1.delta.cost_mean_ci.0:usd4-->−$0.0632<!--/n--> to <!--n:exp1.delta.cost_mean_ci.1:usd4-->−$0.0281<!--/n--> |
| [Gelman et al., 2013](https://doi.org/10.1201/b16018) (BDA) | A Beta prior and binomial data give a Beta posterior for each arm's solve rate | `beta_posterior` in [`analysis/analyse.py`](analysis/analyse.py) | P(Δsolve > −m) = <!--n:exp1.delta.p_solve_drop_within_m:prob1-->97.7%<!--/n--> |
| [Haber and Stornetta, 1991](https://doi.org/10.1007/BF00196791) | Each record carries the hash of the one before, so an edit breaks every later hash | [`integrity/ledger.py`](integrity/ledger.py), [`integrity/verify_ledger.py`](integrity/verify_ledger.py) | <!--n:integrity.task_done_records:int-->146<!--/n--> `task_done` records under the Merkle root <!--n:integrity.merkle_root:hash12-->7ed364648c75<!--/n--> |
| [FDA, 2016](https://web.archive.org/web/20261117192132/https://www.fda.gov/regulatory-information/search-fda-guidance-documents/non-inferiority-clinical-trials) | A guardrail is a non-inferiority test against a margin fixed in advance | rule 2 of the registration, `analyse_experiment` in [`analysis/analyse.py`](analysis/analyse.py) | The posterior <!--n:exp1.delta.p_solve_drop_within_m:prob1-->97.7%<!--/n--> clears the <!--n:exp1.decision.bars.guardrail_posterior:prob1-->90.0%<!--/n--> bar at m = <!--n:exp1.prereg.m:prob1-->20.0%<!--/n--> |
| [Liang, Garg and Moghaddam, 2025](https://arxiv.org/abs/2506.12286) | Models can remember benchmark tasks, so tasks created after the training cutoff are reported apart | `by_tier` in [`analysis/analyse.py`](analysis/analyse.py) | On the fresh tier alone the guardrail posterior is <!--n:exp1.by_tier.fresh.delta.p_solve_drop_within_m:prob1-->78.9%<!--/n-->, below the bar |
| [Johari et al., 2017](https://doi.org/10.1145/3097983.3097992) | A p-value that stays valid however often a running test is looked at (mixture sequential probability ratio test) | [`analysis/always_valid.py`](analysis/always_valid.py) | Replayed in the order tasks finished, cost crossed <!--n:exp1.secondary.always_valid.alpha:f3-->0.050<!--/n--> after task <!--n:exp1.secondary.always_valid.cost.first_cross_at:int-->72<!--/n--> of <!--n:exp1.secondary.always_valid.n_tasks:int-->145<!--/n--> and ended at p = <!--n:exp1.secondary.always_valid.cost.p_final:p3--><0.001<!--/n-->. Solve rate ended at p = <!--n:exp1.secondary.always_valid.solve.p_final:p3-->0.630<!--/n-->; crossed in the harmful direction: <!--n:exp1.secondary.always_valid.solve.crossed_harmful:str-->False<!--/n--> ([chart](analysis/charts/exp1-always-valid.png)) |
| [Kapoor et al., 2024](https://arxiv.org/abs/2407.01502) | Report an agent's cost next to its accuracy and draw the Pareto frontier | [`analysis/frontier.py`](analysis/frontier.py) | <!--n:frontier.n_on_frontier:int-->3<!--/n--> of <!--n:frontier.n_arms:int-->9<!--/n--> arms are on the frontier: <!--n:frontier.on_frontier:str-->exp3 lanes_v1, rollout lanes_v1, exp2 control (lanes_v1 policy)<!--/n-->. The batches used different task pools, so this describes them and tests nothing ([chart](analysis/charts/frontier.png)) |
| [RFC 6962](https://www.rfc-editor.org/info/rfc6962); [Crosby and Wallach, 2009](https://www.usenix.org/conference/usenixsecurity09/technical-sessions/presentation/efficient-data-structures-tamper-evident) | Prove that one entry is in a published log with a short audit path | [`integrity/merkle.py`](integrity/merkle.py), [`integrity/prove.py`](integrity/prove.py) | <!--n:integrity.proofs.exp1.verified:int-->146<!--/n--> of <!--n:integrity.proofs.exp1.leaves:int-->146<!--/n--> experiment 1 records verify against the published root, with at most <!--n:integrity.proofs.exp1.path_length_max:int-->8<!--/n--> hashes each. The tree rule is this project's, not RFC 6962's, so the root is unchanged |
| [Gelman and Loken, 2013](https://sites.stat.columbia.edu/gelman/research/unpublished/p_hacking.pdf) | A result can depend on analysis choices even when nobody went fishing | [`analysis/multiverse.py`](analysis/multiverse.py) | Over <!--n:exp1.secondary.multiverse.n_specs:int-->72<!--/n--> specifications, cost per solved task is lower under `lanes_v1` in <!--n:exp1.secondary.multiverse.cost_direction:int-->72<!--/n--> and the guardrail holds in <!--n:exp1.secondary.multiverse.guardrail_pass:int-->48<!--/n-->. Every failure uses the <!--n:exp1.secondary.multiverse.guardrail_fail_task_sets:str-->fresh tier<!--/n--> alone, as in [by tier](#by-tier-secondary-not-part-of-the-decision) ([chart](analysis/charts/exp1-specification-curve.png)) |

| Always-valid p-value as the run went | Cost and accuracy of every arm the project ran |
|---|---|
| ![Always-valid p-value for the cost difference and the solve-rate difference after each finished task](analysis/charts/exp1-always-valid.png) | ![Mean cost per task against solve rate for each arm, with the Pareto frontier marked](analysis/charts/frontier.png) |

![Specification curve: the cost-per-solved-task change and the guardrail posterior under every combination of reasonable analysis choices](analysis/charts/exp1-specification-curve.png)

To check one record against the published root yourself:

```sh
uv run python -m integrity.prove --run runs/exp1 --task swelive:gui-cs__Terminal.Gui-4860
```

That identity ran twice, so the command proves both of its records. The proof of every record is in [`analysis/out/proofs/`](analysis/out/proofs/exp1.json) for the site to check in the browser.

## By the numbers

Every figure here is counted from the committed runs and the repository by `make analyse` (key `scale` in [`numbers.json`](analysis/out/numbers.json)); the site's [by-the-numbers page](https://forkbill.prashantthakur.dev/scale) reads the same keys.

| | |
|---|---|
| Task records across every committed run (pilot, dry runs, experiments, rollout) | <!--n:scale.tasks_run:int-->468<!--/n--> |
| Task attempts, including infra retries | <!--n:scale.task_attempts:int-->472<!--/n--> |
| Test results read by the grader | <!--n:scale.tests_executed:int-->1,762,767<!--/n--> |
| Model calls, each priced | <!--n:scale.model_calls:int-->6,344<!--/n--> |
| Tokens through the models | <!--n:scale.tokens:int-->43,084,065<!--/n--> |
| Model spend | <!--n:spend.total_usd:usd2-->$23.34<!--/n--> |
| Ledger records, hash-chained | <!--n:scale.ledger_records:int-->1,313<!--/n--> |
| Events sent to Flagsmith | <!--n:scale.events_sent:int-->1,495<!--/n--> |
| Flagsmith environment snapshots | <!--n:scale.env_snapshots:int-->122<!--/n--> |
| Planner transcripts and graded patches published | <!--n:scale.transcripts:int-->434<!--/n--> |
| Repositories and languages in experiment 1 | <!--n:scale.repos:int-->67<!--/n--> repositories, <!--n:scale.languages:int-->8<!--/n--> languages |
| Unit tests in the repository (Python and TypeScript) | <!--n:scale.unit_tests:int-->520<!--/n--> |
| Runnable examples, npm packages, tagged registrations | <!--n:scale.examples:int-->10<!--/n--> examples, <!--n:scale.npm_packages:int-->2<!--/n--> packages, <!--n:scale.prereg_tags:int-->4<!--/n--> registrations |

What the saving means at scale, as arithmetic on the measured cost per solved task (a projection, not a measurement): per thousand solved bugs, <!--n:projection.per_1000_solved.control:usd2-->$175.28<!--/n--> with the worker lane on the frontier model against <!--n:projection.per_1000_solved.lanes_v1:usd2-->$83.75<!--/n--> with it on the small model, <!--n:projection.per_1000_solved.saved:usd2-->$91.53<!--/n--> saved. The list prices behind it are <!--n:pricing.frontier_input_per_mtok:usd2-->$2.00<!--/n--> against <!--n:pricing.small_input_per_mtok:usd2-->$0.10<!--/n--> per million input tokens, a ratio of <!--n:pricing.frontier_to_small_ratio:int-->20<!--/n-->.

## Results

Every figure in this section is a marker filled from [`analysis/out/numbers.json`](docs/interfaces.md#numbersjson) by [`analysis/render_docs.py`](analysis/render_docs.py). [`analysis/check_consistency.py`](analysis/check_consistency.py) fails CI if any marker is stale or if a bare number appears between the results markers. The full generated tables, including the per-trait breakdowns, go to `analysis/results.md`.

<!--results:start-->
### Experiment `exp1`: `lanes_v1` against `control`

| | `control` | `lanes_v1` |
|---|---|---|
| Tasks exposed | <!--n:exp1.arms.control.n_exposed:int-->76<!--/n--> | <!--n:exp1.arms.lanes_v1.n_exposed:int-->69<!--/n--> |
| Excluded (infra failures, listed) | <!--n:exp1.arms.control.n_excluded:int-->0<!--/n--> | <!--n:exp1.arms.lanes_v1.n_excluded:int-->0<!--/n--> |
| Analysed | <!--n:exp1.arms.control.n_analysed:int-->76<!--/n--> | <!--n:exp1.arms.lanes_v1.n_analysed:int-->69<!--/n--> |
| Mean cost per task | <!--n:exp1.arms.control.cost_mean:usd4-->$0.0784<!--/n--> | <!--n:exp1.arms.lanes_v1.cost_mean:usd4-->$0.0340<!--/n--> |
| Mean cost, bootstrap interval | <!--n:exp1.arms.control.cost_mean_ci.0:usd4-->$0.0632<!--/n--> to <!--n:exp1.arms.control.cost_mean_ci.1:usd4-->$0.0962<!--/n--> | <!--n:exp1.arms.lanes_v1.cost_mean_ci.0:usd4-->$0.0282<!--/n--> to <!--n:exp1.arms.lanes_v1.cost_mean_ci.1:usd4-->$0.0406<!--/n--> |
| Solves | <!--n:exp1.arms.control.solves:int-->34<!--/n--> | <!--n:exp1.arms.lanes_v1.solves:int-->28<!--/n--> |
| Solve rate | <!--n:exp1.arms.control.solve_rate:prob1-->44.7%<!--/n--> | <!--n:exp1.arms.lanes_v1.solve_rate:prob1-->40.6%<!--/n--> |
| Solve rate, posterior interval | <!--n:exp1.arms.control.solve_rate_ci.0:prob1-->34.1%<!--/n--> to <!--n:exp1.arms.control.solve_rate_ci.1:prob1-->55.9%<!--/n--> | <!--n:exp1.arms.lanes_v1.solve_rate_ci.0:prob1-->29.8%<!--/n--> to <!--n:exp1.arms.lanes_v1.solve_rate_ci.1:prob1-->52.4%<!--/n--> |
| Cost per solved task | <!--n:exp1.arms.control.cost_per_solve:usd4-->$0.1753<!--/n--> | <!--n:exp1.arms.lanes_v1.cost_per_solve:usd4-->$0.0837<!--/n--> |
| Cost per solved task, bootstrap interval | <!--n:exp1.arms.control.cost_per_solve_ci.0:usd4-->$0.1233<!--/n--> to <!--n:exp1.arms.control.cost_per_solve_ci.1:usd4-->$0.2607<!--/n--> | <!--n:exp1.arms.lanes_v1.cost_per_solve_ci.0:usd4-->$0.0614<!--/n--> to <!--n:exp1.arms.lanes_v1.cost_per_solve_ci.1:usd4-->$0.1191<!--/n--> |
| Delegate lane share of cost | <!--n:exp1.arms.control.delegate_share_cost:prob1-->62.5%<!--/n--> | <!--n:exp1.arms.lanes_v1.delegate_share_cost:prob1-->11.5%<!--/n--> |
| Mean turns | <!--n:exp1.arms.control.turns_mean:f3-->4.921<!--/n--> | <!--n:exp1.arms.lanes_v1.turns_mean:f3-->5.145<!--/n--> |
| Mean seconds | <!--n:exp1.arms.control.seconds_mean:int-->623<!--/n--> | <!--n:exp1.arms.lanes_v1.seconds_mean:int-->442<!--/n--> |

Cost per solved task is mean cost divided by solve rate:

- `control`: <!--n:exp1.arms.control.cost_mean:usd4-->$0.0784<!--/n--> ÷ <!--n:exp1.arms.control.solve_rate:prob1-->44.7%<!--/n--> = <!--n:exp1.arms.control.cost_per_solve:usd4-->$0.1753<!--/n-->
- `lanes_v1`: <!--n:exp1.arms.lanes_v1.cost_mean:usd4-->$0.0340<!--/n--> ÷ <!--n:exp1.arms.lanes_v1.solve_rate:prob1-->40.6%<!--/n--> = <!--n:exp1.arms.lanes_v1.cost_per_solve:usd4-->$0.0837<!--/n-->
- change: <!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->

Differences, `lanes_v1` minus `control`:

- Mean cost: <!--n:exp1.delta.cost_mean:usd4-->−$0.0444<!--/n--> per task (<!--n:exp1.delta.cost_mean_pct:pct1-->−56.7%<!--/n-->), bootstrap interval <!--n:exp1.delta.cost_mean_ci.0:usd4-->−$0.0632<!--/n--> to <!--n:exp1.delta.cost_mean_ci.1:usd4-->−$0.0281<!--/n-->.
- Solve rate: <!--n:exp1.delta.solve_rate_pp:pp1-->−4.2 pp<!--/n-->, posterior interval <!--n:exp1.delta.solve_rate_ci.0:pp1-->−19.8 pp<!--/n--> to <!--n:exp1.delta.solve_rate_ci.1:pp1-->+11.8 pp<!--/n-->.
- Posterior probability that the solve-rate drop is within the registered margin m: <!--n:exp1.delta.p_solve_drop_within_m:prob1-->97.7%<!--/n-->.

Flagsmith's readout and our replication:

- Chance to beat control on `task_cost`: <!--n:exp1.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->.
- Guardrail `task_solved` status: <!--n:exp1.flagsmith.solve_rate_status:str-->inconclusive<!--/n-->.
- Results pulled at <!--n:exp1.flagsmith.pulled_at:str-->20261127T120242Z<!--/n-->.
- Gap between our mean cost and Flagsmith's: <!--n:exp1.agreement.cost_mean_abs_diff.control:usd4-->$0.0000<!--/n--> for `control`, <!--n:exp1.agreement.cost_mean_abs_diff.lanes_v1:usd4-->$0.0001<!--/n--> for `lanes_v1`.
- Sample ratio: chi-square <!--n:exp1.srm.chi2:f3-->0.338<!--/n-->, p = <!--n:exp1.srm.p:f3-->0.561<!--/n-->, flagged: <!--n:exp1.srm.flag:str-->False<!--/n-->.

Decision: ship <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->. Flagsmith chance to beat control at the bar: <!--n:exp1.decision.rule_met.flagsmith_95:str-->True<!--/n-->. Guardrail posterior at the bar: <!--n:exp1.decision.rule_met.guardrail_90:str-->True<!--/n-->. No Flagsmith guardrail loss: <!--n:exp1.decision.rule_met.no_guardrail_loss:str-->True<!--/n-->.

| Cost per solved task | Solve-rate posteriors |
|---|---|
| ![Cost per solved task per arm with bootstrap intervals](analysis/charts/exp1-cost-per-solve.png) | ![Posterior densities of the solve rate per arm](analysis/charts/exp1-solve-posteriors.png) |
| **Cost per task, distribution** | **Solve rate by difficulty** |
| ![Distribution of cost per task per arm](analysis/charts/exp1-cost-distribution.png) | ![Solve rate per arm by difficulty band](analysis/charts/exp1-by-difficulty.png) |

The charts are drawn by [`analysis/charts.py`](analysis/charts.py) from the same run logs as every figure here; `make analyse` redraws them. More, by language and by the month a task was created, are in [`analysis/charts/`](analysis/charts/).

#### By tier (secondary, not part of the decision)

On the fresh tier alone (<!--n:exp1.by_tier.fresh.control.n:int-->54<!--/n--> control and <!--n:exp1.by_tier.fresh.lanes_v1.n:int-->40<!--/n--> lanes_v1 tasks), `lanes_v1` solved <!--n:exp1.by_tier.fresh.lanes_v1.solve_rate:prob1-->37.5%<!--/n--> against <!--n:exp1.by_tier.fresh.control.solve_rate:prob1-->50.0%<!--/n--> for `control`: a difference of <!--n:exp1.by_tier.fresh.delta.solve_rate_pp:pp1-->−12.5 pp<!--/n-->, posterior interval <!--n:exp1.by_tier.fresh.delta.solve_rate_ci.0:pp1-->−31.1 pp<!--/n--> to <!--n:exp1.by_tier.fresh.delta.solve_rate_ci.1:pp1-->+7.9 pp<!--/n-->. The posterior probability that this drop is within m is <!--n:exp1.by_tier.fresh.delta.p_solve_drop_within_m:prob1-->78.9%<!--/n-->, below the <!--n:exp1.decision.bars.guardrail_posterior:prob1-->90.0%<!--/n--> bar that the guardrail clears on the full pool. On the pre-cutoff tier (<!--n:exp1.by_tier.pre_cutoff.control.n:int-->22<!--/n--> and <!--n:exp1.by_tier.pre_cutoff.lanes_v1.n:int-->29<!--/n--> tasks) the difference runs the other way, <!--n:exp1.by_tier.pre_cutoff.delta.solve_rate_pp:pp1-->+13.0 pp<!--/n--> (interval <!--n:exp1.by_tier.pre_cutoff.delta.solve_rate_ci.0:pp1-->−14.0 pp<!--/n--> to <!--n:exp1.by_tier.pre_cutoff.delta.solve_rate_ci.1:pp1-->+36.5 pp<!--/n-->). Cost per solved task changed by <!--n:exp1.by_tier.fresh.delta.cost_per_solve_pct:pct1-->−40.9%<!--/n--> on fresh tasks and <!--n:exp1.by_tier.pre_cutoff.delta.cost_per_solve_pct:pct1-->−70.3%<!--/n--> on pre-cutoff tasks. The registered decision uses both tiers together, and neither tier alone is large enough for a verdict. But a reader who cares only about tasks the models cannot have seen should take the fresh-tier figures: the saving holds there, and a real solve-rate loss of ten points or more is not ruled out. Tables are in [`analysis/results.md`](analysis/results.md).

### Rollout on the same flag

After End Experiment, <!--n:exp1.decision.ship:str-->lanes_v1<!--/n--> became the value of `agent_routing`. A fresh batch from [`tasks/pools/rollout.txt`](tasks/pools/rollout.txt) then ran on the same flag with no code change: <!--n:rollout.n:int-->13<!--/n--> valid tasks at a mean cost of <!--n:rollout.cost_mean:usd4-->$0.0369<!--/n--> and a solve rate of <!--n:rollout.solve_rate:prob1-->53.8%<!--/n-->. It has no comparison arm, so it shows the winner working as the flag's own value rather than a second estimate of the effect.

### Experiment `exp2`: `lanes_v2` against the exp1 winner

A follow-up on the same flag: `control` is the rolled-out winner of `exp1`, and `lanes_v2` lets the small model draft the patch while the frontier model reviews it. The two differ only in `prompt_variant`. Registered as <!--n:exp2.prereg.tag:str-->prereg-exp2<!--/n--> (sha256 <!--n:exp2.prereg.sha256:hash12-->a04a2e207ed7<!--/n-->) before its first task, and run as its own Flagsmith experiment on the same flag.

| | `control` (the `exp1` winner) | `lanes_v2` (small model drafts) |
|---|---|---|
| Analysed | <!--n:exp2.arms.control.n_analysed:int-->67<!--/n--> | <!--n:exp2.arms.lanes_v2.n_analysed:int-->77<!--/n--> |
| Mean cost per task | <!--n:exp2.arms.control.cost_mean:usd4-->$0.0414<!--/n--> | <!--n:exp2.arms.lanes_v2.cost_mean:usd4-->$0.0350<!--/n--> |
| Solve rate | <!--n:exp2.arms.control.solve_rate:prob1-->62.7%<!--/n--> | <!--n:exp2.arms.lanes_v2.solve_rate:prob1-->50.6%<!--/n--> |
| Cost per solved task | <!--n:exp2.arms.control.cost_per_solve:usd4-->$0.0660<!--/n--> | <!--n:exp2.arms.lanes_v2.cost_per_solve:usd4-->$0.0691<!--/n--> |

- Mean cost per task: <!--n:exp2.delta.cost_mean_pct:pct1-->−15.4%<!--/n-->, bootstrap interval <!--n:exp2.delta.cost_mean_pct_ci.0:pct1-->−51.5%<!--/n--> to <!--n:exp2.delta.cost_mean_pct_ci.1:pct1-->+39.2%<!--/n-->.
- Solve rate: <!--n:exp2.delta.solve_rate_pp:pp1-->−12.0 pp<!--/n-->, posterior interval <!--n:exp2.delta.solve_rate_ci.0:pp1-->−27.3 pp<!--/n--> to <!--n:exp2.delta.solve_rate_ci.1:pp1-->+4.3 pp<!--/n-->. Posterior probability that the drop is within m: <!--n:exp2.delta.p_solve_drop_within_m:prob1-->84.8%<!--/n-->.
- Cost per solved task: <!--n:exp2.delta.cost_per_solve_pct:pct1-->+4.8%<!--/n-->. Drafting saved money per task but lost enough solves that each solved bug cost more.
- Flagsmith's chance that `lanes_v2` beats control on `task_cost`: <!--n:exp2.flagsmith.chance_to_beat_control_cost:prob1-->72.6%<!--/n-->. Sample ratio: p = <!--n:exp2.srm.p:f3-->0.455<!--/n-->, flagged: <!--n:exp2.srm.flag:str-->False<!--/n-->.

Decision by the registered rule: keep <!--n:exp2.decision.ship:str-->control<!--/n-->, which is the `lanes_v1` policy rolled out after `exp1`. Flagsmith's chance at the bar: <!--n:exp2.decision.rule_met.flagsmith_95:str-->False<!--/n-->; guardrail posterior at the bar: <!--n:exp2.decision.rule_met.guardrail_90:str-->False<!--/n-->. This is the negative result the study registered it would publish in full: letting the small model write the first draft does not pay at these prices. The rule was applied in Flagsmith by code, not by hand: `uv run python -m analysis.decide --exp exp2 --apply` read the verdict, checked the registration hash, ended the Flagsmith experiment with `control` as the rollout decision and wrote a `decision_applied` record to the run's ledger ([`analysis/decide.py`](analysis/decide.py)).

### Experiment `exp3`: a replication of `exp1` on unused tasks

The same arms, metrics, margin and rule as `exp1`, on a new pool that follows the `exp2` pool in the same seeded order. Registered as <!--n:exp3.prereg.tag:str-->prereg-exp3<!--/n--> (sha256 <!--n:exp3.prereg.sha256:hash12-->76be18a040e5<!--/n-->) before its first task, and run as its own Flagsmith experiment with the flag's value set back to the all-Sonnet `control` policy, as the registration says.

| | `control` (all Sonnet) | `lanes_v1` (Haiku on the worker lane) |
|---|---|---|
| Analysed | <!--n:exp3.arms.control.n_analysed:int-->61<!--/n--> | <!--n:exp3.arms.lanes_v1.n_analysed:int-->60<!--/n--> |
| Mean cost per task | <!--n:exp3.arms.control.cost_mean:usd4-->$0.0678<!--/n--> | <!--n:exp3.arms.lanes_v1.cost_mean:usd4-->$0.0312<!--/n--> |
| Solve rate | <!--n:exp3.arms.control.solve_rate:prob1-->54.1%<!--/n--> | <!--n:exp3.arms.lanes_v1.solve_rate:prob1-->51.7%<!--/n--> |
| Cost per solved task | <!--n:exp3.arms.control.cost_per_solve:usd4-->$0.1253<!--/n--> | <!--n:exp3.arms.lanes_v1.cost_per_solve:usd4-->$0.0605<!--/n--> |

- Mean cost per task: <!--n:exp3.delta.cost_mean_pct:pct1-->−53.9%<!--/n-->, bootstrap interval <!--n:exp3.delta.cost_mean_pct_ci.0:pct1-->−62.9%<!--/n--> to <!--n:exp3.delta.cost_mean_pct_ci.1:pct1-->−42.8%<!--/n-->.
- Solve rate: <!--n:exp3.delta.solve_rate_pp:pp1-->−2.4 pp<!--/n-->, posterior interval <!--n:exp3.delta.solve_rate_ci.0:pp1-->−19.7 pp<!--/n--> to <!--n:exp3.delta.solve_rate_ci.1:pp1-->+15.1 pp<!--/n-->. Posterior probability that the drop is within m: <!--n:exp3.delta.p_solve_drop_within_m:prob1-->97.7%<!--/n-->.
- Cost per solved task: <!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n-->, against <!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n--> in `exp1`.
- Flagsmith's chance that `lanes_v1` beats control on `task_cost`: <!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->; `task_solved` reported as losing: <!--n:exp3.flagsmith.guardrail_loss:str-->False<!--/n-->. Sample ratio: p = <!--n:exp3.srm.p:f3-->0.787<!--/n-->, flagged: <!--n:exp3.srm.flag:str-->False<!--/n-->.

Decision by the registered rule: ship <!--n:exp3.decision.ship:str-->lanes_v1<!--/n-->, the same answer as `exp1`, so the replication succeeded by the registration's own definition. `uv run python -m analysis.decide --exp exp3 --apply` ended the Flagsmith experiment with `lanes_v1` as the rollout decision and wrote the `decision_applied` record into the run's ledger; fresh identities then received `lanes_v1`.

#### Both experiments together (secondary)

The registration said pooled estimates would be reported and labelled secondary. The two pools differ (`exp3` used older tasks), so the pooled figures describe the combined evidence and the decision stays with each experiment's own rule.

| | `exp1` | `exp3` | Pooled |
|---|---|---|---|
| Tasks analysed | <!--n:replication.experiments.exp1.n:int-->145<!--/n--> | <!--n:replication.experiments.exp3.n:int-->121<!--/n--> | <!--n:replication.pooled.n:int-->266<!--/n--> |
| Cost per solved task | <!--n:replication.experiments.exp1.cost_per_solve_pct:pct1-->−52.2%<!--/n--> | <!--n:replication.experiments.exp3.cost_per_solve_pct:pct1-->−51.7%<!--/n--> | <!--n:replication.pooled.cost_per_solve_pct:pct1-->−52.5%<!--/n--> (<!--n:replication.pooled.cost_per_solve_pct_ci.0:pct1-->−65.9%<!--/n--> to <!--n:replication.pooled.cost_per_solve_pct_ci.1:pct1-->−33.2%<!--/n-->) |
| Solve rate | <!--n:replication.experiments.exp1.solve_rate_pp:pp1-->−4.2 pp<!--/n--> | <!--n:replication.experiments.exp3.solve_rate_pp:pp1-->−2.4 pp<!--/n--> | <!--n:replication.pooled.solve_rate_pp:pp1-->−3.2 pp<!--/n--> (<!--n:replication.pooled.solve_rate_ci.0:pp1-->−14.9 pp<!--/n--> to <!--n:replication.pooled.solve_rate_ci.1:pp1-->+8.8 pp<!--/n-->) |
| P(drop within m) | <!--n:replication.experiments.exp1.p_solve_drop_within_m:prob1-->97.7%<!--/n--> | <!--n:replication.experiments.exp3.p_solve_drop_within_m:prob1-->97.7%<!--/n--> | <!--n:replication.pooled.p_solve_drop_within_m:prob1-->99.7%<!--/n--> |
| Rule's decision | <!--n:replication.experiments.exp1.ship:str-->lanes_v1<!--/n--> | <!--n:replication.experiments.exp3.ship:str-->lanes_v1<!--/n--> | not a decision |

![The first experiment, its replication and the pooled estimate on both registered metrics](analysis/charts/replication.png)

[![The replication: cost per solved task with bootstrap intervals](analysis/charts/exp3-cost-per-solve.png)](analysis/charts/exp3-cost-per-solve.png)

Total model spend across the study: <!--n:spend.total_usd:usd2-->$23.34<!--/n-->.
<!--results:end-->

### Power, and what was chosen after seeing data

The power figures come from [`analysis/power.py`](analysis/power.py) on the pilot (18 tasks, 2000 simulations, seed 20260202), as stated in the registration and the amendment. At 70 tasks per arm, a 25% cut in mean cost is detected with 80% power, and a solve-rate drop of 20 points is detected with 80% power. If `lanes_v1` truly solves as many tasks as control, rule 2 passes 87% of the time. Small solve-rate losses can't be ruled out: a drop of 5 points would go undetected, and ruling it out would need roughly 800 tasks per arm.

The margin m = 20 points was chosen after the pilot had been run and looked at, and before any experiment task ran. It was set so that an arm truly as good as control passes the guardrail more often than not at this sample size ([D19](DECISIONS.md#d19-the-guardrail-margin-is-20-points-because-the-fresh-pool-is-small)). A reader who would have wanted a tighter margin should read rule 2 as a check against large losses only.

### Harness changes before registration

Three changes made during the dry runs shaped the arms, and all three apply identically to both:

- [D16](DECISIONS.md#d16-delegation-is-the-expected-way-to-do-grunt-work): the shared planner prompt tells the agent to delegate surveys, long reads and test runs, after a dry run in which it never delegated.
- [D17](DECISIONS.md#d17-the-main-lane-sees-short-tool-output-long-output-goes-through-the-delegate): the planner's shell output was cut to 1 KB, which still produced no delegation.
- [D18](DECISIONS.md#d18-planner-and-worker-the-main-lane-has-no-shell): the planner lost its shell entirely. It has `view_file`, `edit_file`, `delegate` and `submit`; the worker has `bash` in the same container.

Without these, the two arms would have run the same model on nearly every call and measured nothing. They were in place before the pilot, so the pilot, the registration and the experiment all use the same harness. The result applies to this planner/worker design, not to an agent that does its own grunt work.

## Integrity and how to verify

Each run writes a hash-chained ledger (`runs/<exp>/ledger.jsonl`): every record's hash is `sha256(prev_hash + canonical_json(payload))`, so changing any record's payload, or deleting or reordering records, breaks every hash after it. A record's `ts`, `kind` and `seq` fields sit outside the hash; `verify_ledger` checks that `seq` runs without gaps, and the time and kind of every event that matters are also inside its payload. The ledger holds task completions, events sent, exclusions, environment snapshots, config checks and kill-switch uses. Environment snapshots ([D21](DECISIONS.md#d21-environment-snapshots)) are taken at the start, every 15 minutes and at the end of a run, and would show any change to the flag or the split.

For experiment 1: Merkle root over <!--n:integrity.task_done_records:int-->146<!--/n--> `task_done` records is <!--n:integrity.merkle_root:str-->7ed364648c7513ef22280eaed97a2ab77e92d91b8f88f5bbfab08d747a989929<!--/n-->. <!--n:integrity.env_snapshots:int-->56<!--/n--> environment snapshots were taken, with <!--n:integrity.env_snapshot_distinct_hashes:int-->1<!--/n--> distinct hashes. <!--n:integrity.assignment.matched:int-->146<!--/n--> of <!--n:integrity.assignment.checked:int-->146<!--/n--> recorded arms match Flagsmith's engine offline. In experiment 3 the whole environment document has <!--n:integrity.by_experiment.exp3.env_snapshot_distinct_hashes:int-->2<!--/n--> distinct hashes because the site's notice text was edited during the run; the routing flag, its split and its kill switch have <!--n:integrity.by_experiment.exp3.routing_config_distinct_hashes:int-->1<!--/n--> across all <!--n:integrity.by_experiment.exp3.env_snapshots:int-->25<!--/n--> snapshots, and so does every other run ([D32](DECISIONS.md#d32-the-routing-only-snapshot-hash)).

```mermaid
flowchart LR
  T1[task_done record n-1] -->|hash| H1[hash n-1]
  H1 --> T2[task_done record n]
  T2 -->|"sha256(prev_hash + canonical JSON)"| H2[hash n]
  H2 --> T3[next record]
  subgraph Merkle[Merkle root over task_done records]
    LF[leaf hashes] --> NODES[pairwise sha256, odd node paired with itself] --> ROOT[published root]
  end
  T2 -.leaf.-> LF
  ENV[Flagsmith environment document, snapshotted every 15 minutes] -->|sha256| SNAP[env_snapshot records]
  ENV -->|flag-engine, offline| RE[every arm re-derived from the identity] -->|compare| T2
```

One command each, from a clean clone after `uv sync`:

```sh
# Hash chain of a run, and its Merkle root over task_done records
uv run python -m integrity.verify_ledger runs/exp1

# Every recorded arm recomputed with Flagsmith's flag-engine from the start-of-run snapshot
uv run python -m integrity.verify_assignment --run runs/exp1

# Every marked figure in this README matches numbers.json
uv run python -m analysis.check_consistency

# The registration files match their published hashes
sha256sum -c prereg/HASHES.txt

# All of the above for every committed run
make verify
```

Every task attempt's planner transcript and graded patch is public too: [`runs/exp1/transcripts/`](runs/exp1/transcripts/), [`runs/rollout/transcripts/`](runs/rollout/transcripts/), [`runs/exp2/transcripts/`](runs/exp2/transcripts/) and [`runs/exp3/transcripts/`](runs/exp3/transcripts/) hold the raw files, and [`examples/transcripts/`](examples/transcripts/README.md) renders four of them (a solved and an unsolved task from each arm) so you can read what the agent did.

Four things a careful reader will ask about:

- **The ledger has one more `task_done` record than the results table has tasks.** `swelive:gui-cs__Terminal.Gui-4860` ran twice in `lanes_v1`, because the worker was interrupted and its lease was re-queued as an infra retry; both attempts were unsolved. The analysis keeps the last attempt. Both attempts sent events to Flagsmith, which departs from the registration's "events are sent only for a task's final attempt"; the effect on the arm's mean cost in Flagsmith is about a hundredth of a cent, visible in the agreement check in [`analysis/results.md`](analysis/results.md).
- **One snapshot file has no ledger record.** The snapshot count above is of files in `runs/exp1/env/`. `030-end.json` was written when a ledger parsing bug stopped the worker and the snapshotter (ledger record 317 describes the incident and the fix); its hash is the same as every other snapshot's.
- **Could someone else have sent events?** The environment's client-side key is public by design and is in the snapshots, because the offline re-derivation needs it ([D28](DECISIONS.md#d28-environment-snapshots-keep-the-client-side-environment-key)). Only identities in our ledger enter our analysis, and Flagsmith's count and mean for each arm are compared with the ledger's in the agreement check, so outside traffic would show up as a mismatch.
- **Flagsmith's experiment 3 control mean differs from ours by about a fifth of a cent.** Flagsmith counts every identity that sent events: <!--n:exp3.arms.control.n_exposed:int-->63<!--/n--> in control, including the <!--n:exp3.arms.control.n_excluded:int-->2<!--/n--> tasks the registered rule excludes as infrastructure failures, against our <!--n:exp3.arms.control.n_analysed:int-->61<!--/n-->. The gap is listed in the agreement check in [`analysis/results.md`](analysis/results.md), and the decision reads Flagsmith's verdict on its own counts.

`verify_ledger` prints the Merkle root; compare it with the one above. The Merkle rule (raw 32-byte leaves, odd node paired with itself) is in [`docs/interfaces.md`](docs/interfaces.md#ledger) and [`integrity/merkle.py`](integrity/merkle.py).

## Architecture

[![The live site's home page](docs/img/site-home.png)](https://forkbill.prashantthakur.dev)

The site at [forkbill.prashantthakur.dev](https://forkbill.prashantthakur.dev) is the same data as this repository: the [live board](https://forkbill.prashantthakur.dev/live) reads the runner's feed, the [results](https://forkbill.prashantthakur.dev/results) are filled from `numbers.json` at build, and [verify](https://forkbill.prashantthakur.dev/verify) checks a real ledger's hash chain in your browser.

```mermaid
flowchart LR
  subgraph Tasks
    P[Seeded task pools<br/>tasks/pools] --> V[Arm-blind validation<br/>gold patch, tests]
  end
  V --> Q[Redis Streams queue<br/>leases, heartbeats]
  Q --> W[Runner worker<br/>runner/worker.py]
  W -- get_experiment_flag --> FS[(Flagsmith<br/>agent_routing, routing_kill,<br/>metrics, experiment 822)]
  W --> C[Task container<br/>no network]
  C <--> L[Planner lane: Sonnet<br/>Worker lane: Sonnet or Haiku]
  C --> G[Grading container<br/>FAIL_TO_PASS, PASS_TO_PASS]
  G -- task_cost, task_solved,<br/>task_turns, task_seconds --> FS
  W --> LG[Hash-chained ledger<br/>+ env snapshots]
  W -- OTLP --> O[OTel Collector<br/>ClickHouse, Grafana]
  W -- HMAC ingest --> B[Cloudflare Worker + D1<br/>live board, SSE]
  FS -- signed webhooks --> B
  W -. health .-> FS
  FS -- results API --> A[Analysis<br/>DuckDB, bootstrap, Beta posteriors]
  LG --> A
  A --> N[numbers.json] --> D[README, results.md, board seed]
```

### One task, step by step

```mermaid
sequenceDiagram
  autonumber
  participant Q as Queue (Redis Streams)
  participant W as Runner worker
  participant F as Flagsmith
  participant A as Agent (planner and worker lanes)
  participant G as Grading container
  participant L as Ledger
  Q->>W: lease a validated task
  W->>F: get_experiment_flag(identity = swelive:TASK_ID, traits)
  F-->>W: variant key + routing policy JSON (hash bucketing, 50/50)
  W->>F: exposure event (recorded once, before the agent starts)
  W->>A: run the policy: planner on Sonnet, worker lane on Sonnet or Haiku
  A-->>W: patch, turns, tokens, dollars per call
  W->>G: apply the patch in a fresh container, run FAIL_TO_PASS and PASS_TO_PASS
  G-->>W: solved or not
  W->>F: task_cost, task_turns, task_seconds, and task_solved when solved
  W->>L: append task_done (hash-chained to the record before it)
  W-->>Q: ack
```

The runner never chooses an arm: step 3 is the only place the arm comes from, and step 4 records that Flagsmith served it. A kill switch flag (`routing_kill`) short-circuits step 2 to the control policy with no exposure and no events.

### How the experiment was run and decided

```mermaid
flowchart TD
  P[Pilot: both policies forced on the same small pool] --> R[Registration written: hypothesis, metrics, margin, decision rule]
  R --> H[Hashed into prereg/HASHES.txt, committed and tagged before the first task]
  H --> C[Experiment created in Flagsmith from the registration: hypothesis pasted verbatim, four metrics, 50/50 split]
  C --> S[Started: every task is an identity, Flagsmith assigns its arm]
  S --> RUN[Run until every task in the pool is done, excluded or invalid: no early stop]
  RUN --> PULL[Flagsmith results pulled and saved raw; our own replication from the ledger]
  PULL --> D1{Flagsmith chance to beat control on task_cost at least 95%?}
  D1 -- no --> KEEP[Keep control, publish why]
  D1 -- yes --> D2{Posterior that the solve-rate drop is within the margin at least 0.90?}
  D2 -- no --> KEEP
  D2 -- yes --> D3{Flagsmith not reporting task_solved as losing?}
  D3 -- no --> KEEP
  D3 -- yes --> SHIP[Ship: End Experiment with the variant as the rollout decision]
  SHIP --> ROLL[Same flag serves the winner to everyone; a fresh batch runs with no code change]
  ROLL --> NEXT[Next experiment registered against the rolled-out winner]
```

### Timeline of the study (UTC, from tags, ledgers and DECISIONS.md)

```mermaid
gantt
  dateFormat YYYY-MM-DDTHH:mm
  axisFormat %d %b %H:%M
  section Experiment 1
  Pilot runs                           :done, 2026-11-26T21:37, 2026-11-26T22:49
  Registration tagged (prereg-exp1)    :milestone, 2026-11-26T22:57, 0m
  Experiment 822 running               :done, 2026-11-26T23:02, 2026-11-27T11:54
  Amendment tagged (prereg-exp1-amend1):milestone, 2026-11-26T23:14, 0m
  End Experiment, lanes_v1 rolled out  :milestone, 2026-11-27T12:05, 0m
  section Rollout
  Fresh batch on the same flag         :done, 2026-11-27T12:05, 2026-11-27T12:37
  section Experiment 2
  Registration tagged (prereg-exp2)    :milestone, 2026-11-27T12:53, 0m
  Experiment 1423 running              :done, 2026-11-27T12:56, 2026-11-27T20:58
  Rule applied by decide.py (control)  :milestone, 2026-11-28T18:59, 0m
  section Experiment 3 (replication)
  Registration tagged (prereg-exp3)    :milestone, 2026-11-28T19:25, 0m
  Experiment 1774 running              :done, 2026-11-28T19:26, 2026-11-29T00:51
  Rule applied by decide.py (lanes_v1) :milestone, 2026-11-29T04:25, 0m
  section Releases
  v0.1.0                               :milestone, 2026-11-27T12:20, 0m
  v0.2.0                               :milestone, 2026-11-27T13:50, 0m
  v0.3.0                               :milestone, 2026-11-27T15:30, 0m
  v0.4.0                               :milestone, 2026-11-28T21:22, 0m
```

### Technology map

Every layer and its technology is listed under [How Flagsmith combines with the rest](#how-flagsmith-combines-with-the-rest).

## Setup

Needs Python 3.12+, [uv](https://docs.astral.sh/uv/), Node 22, Docker, `jq` and the Flagsmith CLI v2 (`curl -fsSL https://get.flagsmith.com | sh`).

```sh
git clone https://github.com/Prashant-thakur77/fork-in-the-bill
cd fork-in-the-bill
make setup          # uv sync, npm ci for the board and the kit's npm workspace
make check          # lint, types, unit tests, consistency gate (no network, no spend)
```

### Reproduce it

No key, no Docker and no spend. From a clone, or from a codespace on this repository:

```sh
uv sync --locked
sha256sum -c prereg/HASHES.txt            # the registrations are the tagged ones
make verify                               # hash chains, Merkle roots, every arm recomputed with Flagsmith's engine
make analyse                              # numbers.json rebuilt from the run logs, then the consistency gate
uv run python -m tools.compare_numbers    # the rebuilt numbers against the committed ones, value by value
git restore analysis/out/numbers.json analysis/results.md
```

[`docs/reproduce.md`](docs/reproduce.md) shows the output to expect at each step and lists what cannot be reproduced without keys. Release assets carry a `SHA256SUMS` file, and releases built by the release workflow carry a build provenance attestation (`gh attestation verify <file> --repo Prashant-thakur77/fork-in-the-bill`).

To run the same ledger and assignment checks on a run directory in another repository:

```yaml
- uses: Prashant-thakur77/fork-in-the-bill/.github/actions/verify-run@<tag>
  with:
    run-dir: runs/my-experiment
```

### Environment

Copy [`.env.example`](.env.example) to `.env` (gitignored). Variable names:

| Name | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | model calls |
| `BUDGET_USD_TOTAL`, `BUDGET_USD_DRYRUN`, `BUDGET_USD_PILOT`, `BUDGET_USD_EXP1`, `BUDGET_USD_ROLLOUT`, `BUDGET_USD_EXP2` | hard spend cap and per-phase allowances |
| `FLAGSMITH_ENVIRONMENT_KEY` | server-side SDK key |
| `FLAGSMITH_ENVIRONMENT_API_KEY` | environment key in Admin API paths |
| `FLAGSMITH_API_KEY` | master API key for the CLI (or use `flagsmith login`) |
| `FLAGSMITH_USER_TOKEN` | optional, Admin API only |
| `FLAGSMITH_API_URL_SDK`, `FLAGSMITH_EVENTS_API_URL` | self-hosted SDK and events URLs |
| `REDIS_URL`, `OTEL_EXPORTER_OTLP_ENDPOINT` | queue and telemetry |
| `BOARD_INGEST_URL`, `BOARD_INGEST_SECRET` | live board ingest |
| `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` | optional, higher image pull limits |

Two scripts read extra names: `FLAGSMITH_HEALTH_WEBHOOK_URL` ([`runner/health.py`](runner/health.py)) and `FLAGSMITH_ENVIRONMENT_ID` ([`analysis/pull_results.py`](analysis/pull_results.py)).

### Cloud path

Flagsmith Cloud's managed warehouse needs to be enabled on the environment before results appear.

```sh
flagsmith login
flagsmith init --project <project-id> --environment <environment-key>
make flagsmith-setup   # flags, keyed variant, kill switch, metrics -> flagsmith/ids.json
make smoke             # throwaway flag and experiment, checks exposures and events end to end
make services-up       # Redis, OTel Collector, ClickHouse, Grafana
make pools             # seeded, disjoint task pools
make validate POOL=pilot
make pilot && make power

# write prereg/experiment-1.md, then register it
sha256sum prereg/experiment-1.md >> prereg/HASHES.txt
git tag -a prereg-exp1 -m "Pre-registration for experiment 1" && git push --follow-tags

flagsmith/create_experiment.sh flagsmith/experiment-1.json prereg/experiment-1.md
flagsmith/start_experiment.sh <experiment-id>
uv run python -m integrity.snapshot_env --exp exp1 --label start
make exp1
uv run python -m analysis.pull_results --exp exp1
make analyse
```

Then End Experiment with the winner, `make rollout`, register experiment 2 the same way and `make exp2`, and register the replication and `make exp3`; `uv run python -m analysis.decide --exp <exp> --apply` ends each experiment with its rule's outcome. `make help` lists every target, and `make infra-up` creates the EC2 runner ([`infra/README.md`](infra/README.md); billable).

### Self-hosted path

[`selfhost/`](selfhost/README.md) brings up open-source Flagsmith with `EXPERIMENTATION_ENABLED=true` and runs the kit against it. It uses a fake agent loop: no model is called and no money is spent.

```sh
selfhost/bootstrap.sh   # compose up, initialise, environment, keys, warehouse, CLI binding
selfhost/demo.sh        # forkbill init + start experiment, forkbill demo, refresh, results
selfhost/demo.sh all    # the same experiment in remote, local, edge and edge-local modes
```

After `set -a; source selfhost/.state/credentials.env; set +a`, the scripts in `flagsmith/` work against the local instance too.

## Use the kit on your own agent

The kit turns any agent loop into a two-lane loop driven by a Flagsmith experiment flag. It reads the policy once per task, records the exposure, prices every call and sends the four events with the exposure's identifier.

Create the flag, variant, kill switch, metrics and experiment from your own policy files:

```sh
uv run forkbill init --control flagsmith/policies/control.json \
  --variant lanes_v1=flagsmith/policies/lanes_v1.json \
  --metrics flagsmith/metrics.json \
  --hypothesis-file prereg/experiment-1.md --start
```

Python ([`kit/forkbill/lanes.py`](kit/forkbill/lanes.py)):

```python
import os
from flagsmith import Flagsmith
from forkbill import RoutedLanes, TablePricing, Usage

flagsmith = Flagsmith(environment_key=os.environ["FLAGSMITH_ENVIRONMENT_KEY"], enable_events=True)
pricing = TablePricing.from_json("harness/pricing.json")
lanes = RoutedLanes(flagsmith=flagsmith, identity=f"swelive:{instance_id}", pricing=pricing)

turns = 0
while not done and not lanes.over_budget and turns < lanes.policy.caps.turns:
    turns += 1
    reply = client.messages.create(model=lanes.main_model, max_tokens=lanes.policy.main.max_tokens, ...)
    lanes.record_call("main", Usage.from_anthropic(reply.usage))
    if needs_grunt_work:
        sub = client.messages.create(model=lanes.delegate_model, max_tokens=lanes.policy.delegate.max_tokens, ...)
        lanes.record_call("delegate", Usage.from_anthropic(sub.usage))

result = lanes.finish(solved=solved, turns=turns)  # task_cost, task_solved, task_turns, task_seconds
flagsmith.close()
```

TypeScript ([`kit/ts`](kit/ts/README.md), the npm package `forkbill`; needs `@flagsmith/nodejs` 9.5 or later):

```ts
import { readFileSync } from "node:fs";
import { Flagsmith } from "@flagsmith/nodejs";
import { RoutedLanes, TablePricing, usageFromAnthropic } from "forkbill";

const flagsmith = new Flagsmith({ environmentKey: process.env.FLAGSMITH_SERVER_KEY!, enableEvents: true });
const pricing = new TablePricing(JSON.parse(readFileSync("harness/pricing.json", "utf8")));
const lanes = await RoutedLanes.create({ flagsmith, identity: `swelive:${instanceId}`, pricing });

let turns = 0;
while (!done && !lanes.overBudget && turns < lanes.policy.caps.turns) {
  turns += 1;
  const reply = await callModel(lanes.mainModel, lanes.policy.main.max_tokens);
  lanes.recordCall("main", usageFromAnthropic(reply.usage));
  if (needsGruntWork) {
    const sub = await callModel(lanes.delegateModel, lanes.policy.delegate.max_tokens);
    lanes.recordCall("delegate", usageFromAnthropic(sub.usage));
  }
}
await lanes.finish(solved, turns);
await flagsmith.close();
```

OpenFeature ([`kit/forkbill/openfeature.py`](kit/forkbill/openfeature.py), install with the `openfeature` extra):

```python
import os
from flagsmith import Flagsmith
from forkbill import RoutedLanes, TablePricing
from forkbill.openfeature import OpenFeatureFlagsmith

flagsmith = Flagsmith(environment_key=os.environ["FLAGSMITH_ENVIRONMENT_KEY"], enable_events=True)
pricing = TablePricing.from_json("harness/pricing.json")
lanes = RoutedLanes(flagsmith=OpenFeatureFlagsmith.from_flagsmith(flagsmith), identity=identity, pricing=pricing)
```

Through OpenFeature the exposure is sent with `track("feature_flag.exposure", ...)` when the flag resolves to a variant. That is right for a 100% rollout, as here, and over-counts control for a partial one; the module docstring explains why. For local evaluation or an Edge Proxy, build the client with `forkbill.client.make_client(mode, ...)` or `flagsmithConfig(mode, ...)` in TypeScript.

### MCP server

An agent that speaks MCP can run the same loop through tools, with no SDK in its own code. [`kit/mcp`](kit/mcp/README.md) (the npm package `forkbill-mcp`) is a stdio server built on the TypeScript kit. Add it to any MCP client:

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

For self-hosted Flagsmith add `FLAGSMITH_SDK_API_URL` and `FLAGSMITH_EVENTS_API_URL`, the two URLs `selfhost/bootstrap.sh` writes. `FORKBILL_MODE` picks `remote`, `local`, `edge` or `edge-local`.

| Tool | What it does |
|---|---|
| `get_routing_policy` | Asks Flagsmith for one task's policy (model per lane, caps, prompt variant), returns the variant key and records the exposure |
| `report_outcome` | Sends `task_cost`, `task_solved`, `task_turns` and `task_seconds` for the task, and says which ones Flagsmith accepted |
| `get_kill_switch` | Reads `routing_kill` |
| `explain_assignment` | Re-derives an identity's arm offline from a saved environment document and shows the md5 working, checked against Flagsmith's engine |
| `price_usage` | Turns tokens per lane into dollars with the pricing table |

The server never picks an arm. When Flagsmith cannot serve a valid policy, `get_routing_policy` returns Flagsmith's error and no models, unless the caller passed its own `fallback_policy`. It also exposes the pricing table, its configuration (without the key) and the policy format as resources, and a `route_behind_experiment` prompt that gives an agent the whole loop. The bucketing code is shared: the kit's [`bucket.ts`](kit/ts/src/bucket.ts) is what the site's "move the split" lab runs, and the tests compare it with [`integrity/verify_assignment.py`](integrity/verify_assignment.py) and with every arm recorded in `runs/exp1`.

## Examples

[`examples/`](examples/README.md) has ten runnable examples of the kit. Each was run against a real self-hosted Flagsmith, and what it printed is committed next to it. None needs a Flagsmith Cloud account or a model key: where an agent would work, a simulated task stands in, and every output says so.

| Example | What it shows | Real output |
|---|---|---|
| [Python quickstart](examples/01-python-quickstart/README.md) | Ask Flagsmith for a task's routing policy, run the task, report the outcome | [run.txt](examples/01-python-quickstart/output/run.txt) |
| [TypeScript quickstart](examples/02-typescript-quickstart/README.md) | The same loop with `forkbill` from the npm registry | [run.txt](examples/02-typescript-quickstart/output/run.txt) |
| [Full experiment, self-hosted](examples/03-full-experiment-selfhosted/README.md) | Create, start, run 200 identities, read Flagsmith's results, end with a rollout | [run.txt](examples/03-full-experiment-selfhosted/output/run.txt), [screenshot](examples/03-full-experiment-selfhosted/output/flagsmith-experiment-results.png) |
| [MCP agent session](examples/04-mcp-agent-session/README.md) | `npx -y forkbill-mcp` driven over stdio | [transcript](examples/04-mcp-agent-session/output/transcript.jsonl) |
| [OpenFeature](examples/05-openfeature/README.md) | The same decision through the OpenFeature API | [run.txt](examples/05-openfeature/output/run.txt) |
| [Kill switch](examples/06-kill-switch/README.md) | `routing_kill` flipped while a worker runs | [run.txt](examples/06-kill-switch/output/run.txt) |
| [Verify offline](examples/07-verify-offline/README.md) | Every arm re-derived from the environment document, and a wrong key caught | [run.txt](examples/07-verify-offline/output/run.txt) |
| [Verify a run in CI](examples/08-ci-verify-run/README.md) | The `verify-run` action on `runs/exp1`, passing and failing | [run.txt](examples/08-ci-verify-run/output/run.txt) |
| [Compare evaluation modes](examples/09-compare-modes/README.md) | The same identities get the same arm from the API, local evaluation and an Edge Proxy | [run.txt](examples/09-compare-modes/output/run.txt) |
| [Approval-gated rollout](examples/10-approval-rollout/README.md) | An agent proposes the winner through `forkbill-mcp`; the rollout waits for a person's approval | [run.txt](examples/10-approval-rollout/output/run.txt) |
| [Real task transcripts](examples/transcripts/README.md) | What the agent did on four experiment 1 tasks: planner steps, worker answers, the graded patch | four rendered transcripts |

The experiment itself ran on [`harness/`](harness/) and [`runner/`](runner/); the kit packages the same loop for other agents, and these examples are where it has been run.

## Background and references

The routing question comes from work on LLM cascades and routers, which send a query to a cheaper model when that model is likely to be good enough ([FrugalGPT](https://arxiv.org/abs/2305.05176), [RouteLLM](https://arxiv.org/abs/2406.18665)), and from the case for reporting an agent's cost next to its accuracy ([Kapoor et al., 2024](https://arxiv.org/abs/2407.01502)).
Tasks are drawn from [SWE-bench-Live](https://arxiv.org/abs/2505.23419), a benchmark of real GitHub issues in the [SWE-bench](https://arxiv.org/abs/2310.06770) format that is refreshed to limit contamination.
The design follows the usual practice for online controlled experiments ([Kohavi, Tang and Xu, 2020](https://doi.org/10.1017/9781108653985)): a guardrail metric, a sample-ratio check ([Fabijan et al., 2019](https://doi.org/10.1145/3292500.3330722)), no stopping on a look at the data ([Johari et al., 2017](https://doi.org/10.1145/3097983.3097992)) and CUPED as a secondary analysis ([Deng et al., 2013](https://doi.org/10.1145/2433396.2433413)).
The hypothesis, metrics and decision rule were registered before the first task ran ([Nosek et al., 2018](https://doi.org/10.1073/pnas.1708274114)).
The run ledger's hash chain and Merkle root are the constructions used for tamper-evident logs ([Haber and Stornetta, 1991](https://doi.org/10.1007/BF00196791); [Crosby and Wallach, 2009](https://www.usenix.org/conference/usenixsecurity09/technical-sessions/presentation/efficient-data-structures-tamper-evident)).
The full list of 36 sources, including the market and platform figures used in [Why it matters](#why-it-matters), each checked against its own page and with a note on what it relates to, is in [docs/references.md](docs/references.md).

## Limits

- Task source. Units are SWE-bench-Live MultiLang tasks (C, C++, C#, Go, Java, JavaScript, Rust, TypeScript) in one stratum: gold patches touching at most 3 files and 60 changed lines, problem statements under 12,000 characters ([D10](DECISIONS.md#d10-final-difficulty-stratum-at-most-3-files-and-60-changed-lines-c-included)). The result says nothing about larger changes or Python repositories.
- Pre-cutoff tier. The registration used only tasks created after the models' June 2026 training cutoff. The amendment added 80 tasks from March to June 2026, which the models may have seen in training. Random assignment spreads that evenly across arms, but it can raise absolute solve rates, so the tiers are reported separately, and on the fresh tier alone the solve-rate guardrail would not have cleared its bar (see [By tier](#by-tier-secondary-not-part-of-the-decision)). The pilot, the rollout batch, experiment 2 and experiment 3 are pre-cutoff only ([D1](DECISIONS.md#d1-task-pools-fresh-tier-for-experiment-1-newest-pre-cutoff-tier-for-the-rest)); experiment 3's tasks were created between 2020 and February 2026. So the replication confirms the cost result and the guardrail on older tasks, and does not test whether the solve rate holds on tasks newer than the models' training.
- Model pair. One frontier model (Sonnet 5.5) and one small model (Haiku 5.5), chosen to fit a $100 model budget ([D8](DECISIONS.md#d8-100-total-model-budget-sonnet-55-as-the-frontier-model-smaller-and-easier-pools)). Other pairs or an Opus planner may behave differently.
- N and power. The cost question is reasonably powered. The solve-rate guardrail only rules out large drops (see [Power](#power-and-what-was-chosen-after-seeing-data)).
- Single provider. All calls go to the Anthropic API at list prices on one date; cached-token pricing and price changes move the dollar figures.
- Harness design. The planner has no shell by design (D18). An agent that does its own grunt work would see a different split of cost between lanes.
- Flagsmith Experimentation is in beta. Its results response shape is undocumented, so [`analysis/pull_results.py`](analysis/pull_results.py) parses the shape seen on Cloud and saves every raw response for re-checking.
- Public client key. The environment's client-side key is in the committed snapshots because the offline re-derivation needs it. Anyone could send identities and events to it; only identities in our ledger enter our analysis, and Flagsmith's per-arm counts and means are compared with the ledger's in the agreement check, which would show outside traffic.

## Cite

Citation metadata is in [`CITATION.cff`](CITATION.cff); GitHub's "Cite this repository" button reads it. Changes between releases are in [`CHANGELOG.md`](CHANGELOG.md).

## Repo map

<details>
<summary>Every top-level directory and what it holds</summary>

| Path | Contents |
|---|---|
| [`prereg/`](prereg/experiment-1.md) | Registrations, amendment, pilot report, hashes |
| [`DECISIONS.md`](DECISIONS.md) | Every design choice and why (D1 to D33) |
| [`PROGRESS.md`](PROGRESS.md) | Phase gates with evidence |
| [`docs/interfaces.md`](docs/interfaces.md) | File formats, ledger rule, numbers.json keys, board and webhook wire formats |
| [`flagsmith/`](flagsmith/setup.sh) | CLI setup scripts, policies, metrics, experiment bodies, ids |
| [`harness/`](harness/agent.py) | Agent loop, lanes, tools, prompts, cost, budget, policy, events |
| [`runner/`](runner/worker.py) | Queue, worker, containers, grading, health, reaper |
| [`tasks/`](tasks/select_tasks.py) | Pool selection, validation, pools and manifest |
| [`runs/`](runs/pilot-control/meta.json) | Committed run logs and ledgers |
| [`analysis/`](analysis/analyse.py) | Parquet, statistics, power, Flagsmith results, charts, doc rendering, consistency gate |
| [`integrity/`](integrity/verify_ledger.py) | Ledger, Merkle root, env snapshots, assignment re-derivation |
| [`kit/`](kit/forkbill/__init__.py) | Python and TypeScript kit, OpenFeature adapter, `forkbill` CLI, MCP server ([`kit/mcp`](kit/mcp/README.md)) |
| [`selfhost/`](selfhost/README.md) | Self-hosted Flagsmith with Experimentation and the kit demo |
| [`board/`](board/worker/wrangler.toml) | Live board and site: Cloudflare Worker, D1, React front end |
| [`otel/`](otel/docker-compose.yml), [`otel_setup/`](otel_setup/tracing.py) | Telemetry stack and tracing |
| [`infra/`](infra/README.md) | Terraform for the EC2 runner and for the Flagsmith flags |
| [`tests/`](tests/unit/test_ledger.py) | Unit and integration tests |
| [`.github/workflows/`](.github/workflows/ci.yml) | CI, the release workflow and the manual kit demo; [`.github/actions/verify-run/`](.github/actions/verify-run/README.md) is the reusable ledger and assignment check |

</details>

## Licence

[MIT](LICENSE).
