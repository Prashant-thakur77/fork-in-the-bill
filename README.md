# Fork in the Bill

[![routing (Flagsmith)](https://img.shields.io/endpoint?url=https%3A%2F%2Fforkbill.prashantthakur.dev%2Fbadge%2Frouting.json)](https://forkbill.prashantthakur.dev/live)
[![ci](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/ci.yml/badge.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/ci.yml)
[![reproduce](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/reproduce.yml/badge.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/reproduce.yml)
[![release](https://img.shields.io/github/v/release/Prashant-thakur77/fork-in-the-bill.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/releases)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/Prashant-thakur77/fork-in-the-bill)

**A pre-registered A/B test of a coding agent's model routing, run on Flagsmith Experimentation, challenged and then repeated on new tasks.** Does handing the agent's grunt work to a small model cut the dollars spent per solved bug? Toggle Wars entry, entered in all four tracks ([the case for each](#entered-in-four-tracks)).

[**Watch the demo (4:19)**](https://youtu.be/_nuckVRoLUo) · [Live site](https://forkbill.prashantthakur.dev) · [Paper (PDF)](docs/paper.pdf)

**Try it:** `selfhost/quickstart.sh` (self-hosted Flagsmith with a running, pre-registered experiment, Track 03) · `npx -y forkbill-mcp@0.3.0` (the approval-gated MCP server, Track 02) · `/plugin marketplace add Prashant-thakur77/fork-in-the-bill` then `/plugin install flagsmith-experiments@fork-in-the-bill` in Claude Code (both MCP servers and both skills, Tracks 02 and 04)

**Result.** Sonnet keeps planning and a small model (Haiku) does the grunt work (`lanes_v1`): the agent spent <!--n:exp1.arms.lanes_v1.cost_per_solve:usd4-->$0.0837<!--/n--> per solved task against <!--n:exp1.arms.control.cost_per_solve:usd4-->$0.1753<!--/n--> for all-Sonnet `control` (<!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->), on <!--n:exp1.arms.control.n_analysed:int-->76<!--/n--> control and <!--n:exp1.arms.lanes_v1.n_analysed:int-->69<!--/n--> lanes_v1 real SWE-bench-Live bug fixes. Mean cost per task, the registered primary metric, fell by <!--n:exp1.delta.cost_mean_pct:pct1-->−56.7%<!--/n-->. It solved <!--n:exp1.arms.lanes_v1.solve_rate:prob1-->40.6%<!--/n--> of its tasks against <!--n:exp1.arms.control.solve_rate:prob1-->44.7%<!--/n-->: a difference of <!--n:exp1.delta.solve_rate_pp:pp1-->−4.2 pp<!--/n--> with an interval from <!--n:exp1.delta.solve_rate_ci.0:pp1-->−19.8 pp<!--/n--> to <!--n:exp1.delta.solve_rate_ci.1:pp1-->+11.8 pp<!--/n-->, so a large drop is ruled out; the newest tasks are reported on their own [by tier](#by-tier-secondary-not-part-of-the-decision). The rule registered before the run said ship <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->, and Flagsmith's End Experiment rolled it out on the same flag.

**Replicated.** Experiment 3 asked the same question again, [registered](prereg/experiment-3.md) as a direct replication, on <!--n:exp3.arms.control.n_analysed:int-->61<!--/n--> control and <!--n:exp3.arms.lanes_v1.n_analysed:int-->60<!--/n--> lanes_v1 tasks no earlier run had touched. Cost per solved task went from <!--n:exp3.arms.control.cost_per_solve:usd4-->$0.1253<!--/n--> to <!--n:exp3.arms.lanes_v1.cost_per_solve:usd4-->$0.0605<!--/n--> (<!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n-->), the solve rate was <!--n:exp3.arms.lanes_v1.solve_rate:prob1-->51.7%<!--/n--> against <!--n:exp3.arms.control.solve_rate:prob1-->54.1%<!--/n--> (<!--n:exp3.delta.solve_rate_pp:pp1-->−2.4 pp<!--/n-->), Flagsmith's chance to beat control was <!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->, and the same rule shipped <!--n:exp3.decision.ship:str-->lanes_v1<!--/n--> again. [`analysis/decide.py`](analysis/decide.py) ended the Flagsmith experiment with that rollout, straight from the rule's output. Pooled across both experiments (secondary, as registered): <!--n:replication.pooled.n:int-->266<!--/n--> tasks, cost per solved task <!--n:replication.pooled.cost_per_solve_pct:pct1-->−52.5%<!--/n-->, solve rate <!--n:replication.pooled.solve_rate_pp:pp1-->−3.2 pp<!--/n-->.

**On bigger fixes, and one step further.** Experiment 4 asked the same question on bigger fixes (4 to 6 files, or 61 to 250 changed lines): cost per solved task <!--n:exp4.delta.cost_per_solve_pct:pct1-->−42.4%<!--/n-->, solve rate <!--n:exp4.delta.solve_rate_pp:pp1-->+0.5 pp<!--/n-->, and the rule shipped <!--n:exp4.decision.ship:str-->lanes_v1<!--/n--> again ([results](#experiment-exp4-the-first-question-on-bigger-fixes)). Experiment 5 put Haiku on both lanes (`lanes_v3`) against the rolled-out `lanes_v1`: cost per solved task <!--n:exp5.delta.cost_per_solve_pct:pct1-->−60.4%<!--/n--> against `lanes_v1`, solve rate <!--n:exp5.delta.solve_rate_pp:pp1-->−8.9 pp<!--/n-->; the rule shipped <!--n:exp5.decision.ship:str-->lanes_v3<!--/n-->, with the solve-rate guardrail at <!--n:exp5.delta.p_solve_drop_within_m:prob1-->90.3%<!--/n--> against a 90% bar, a narrow pass, on reused tasks ([results](#experiment-exp5-is-the-frontier-planner-needed)).

**At a glance**

| The result | The work behind it | How you can check it |
|---|---|---|
| **<!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->** cost per solved bug in experiment 1 | **<!--n:scale.tasks_run:int-->726<!--/n-->** task records on real SWE-bench-Live bug fixes in **<!--n:scale.languages:int-->8<!--/n-->** languages | **<!--n:integrity.assignment_total.matched:int-->688<!--/n--> of <!--n:integrity.assignment_total.checked:int-->688<!--/n-->** recorded arms re-derived offline with Flagsmith's own engine |
| **<!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n-->** in the registered replication on new tasks | **<!--n:scale.model_calls:int-->10,495<!--/n-->** model calls and **<!--n:scale.tokens:int-->76,260,635<!--/n-->** tokens, each priced | **<!--n:scale.ledger_records:int-->1,998<!--/n-->** hash-chained ledger records, a Merkle root per run |
| **<!--n:replication.pooled.cost_per_solve_pct:pct1-->−52.5%<!--/n-->** pooled over **<!--n:replication.pooled.n:int-->266<!--/n-->** tasks (secondary) | **<!--n:scale.tests_executed:int-->2,548,773<!--/n-->** test results read by the grader | **<!--n:scale.env_snapshots:int-->181<!--/n-->** Flagsmith environment snapshots; the routing flag unchanged within every run |
| **<!--n:exp1.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->** and **<!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->**: Flagsmith's chance to beat control, experiments 1 and 3 | **<!--n:scale.events_sent:int-->2,366<!--/n-->** events sent to Flagsmith | **<!--n:scale.unit_tests:int-->573<!--/n-->** unit tests and a figure-consistency gate on every commit |
| Five experiments decided in Flagsmith by rules registered before their first task: <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->, <!--n:exp2.decision.ship:str-->control<!--/n-->, <!--n:exp3.decision.ship:str-->lanes_v1<!--/n-->, <!--n:exp4.decision.ship:str-->lanes_v1<!--/n-->, <!--n:exp5.decision.ship:str-->lanes_v3<!--/n--> | **<!--n:spend.total_usd:usd2-->$35.93<!--/n-->** total model spend | **<!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.060<!--/n-->%** of a task's time spent reading its arm from Flagsmith ([measured](docs/flagsmith-in-depth.md#what-flagsmith-costs-per-task-measured)) |

Every experiment figure in this README is filled from [`numbers.json`](analysis/out/numbers.json) by `make analyse`, and CI fails if one goes stale.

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

[Demo video (4:19)](https://youtu.be/_nuckVRoLUo) · [Paper (PDF)](docs/paper.pdf) · [slide deck (PDF)](docs/deck.pdf) · [live site and board](https://forkbill.prashantthakur.dev) · [full results](analysis/results.md) · [releases](https://github.com/Prashant-thakur77/fork-in-the-bill/releases) · [references](docs/references.md)

> Status: all five experiments are decided. Experiment 1 shipped `lanes_v1` and Flagsmith rolled it out on the same flag; experiment 2, a challenger on that flag, kept it (a negative result, reported in full below); experiment 3, a [registered](prereg/experiment-3.md) replication on tasks no earlier run touched, shipped `lanes_v1` again, rolled out by the decision script. Experiment 4 asked experiment 1's question on bigger fixes (4 to 6 files, or 61 to 250 changed lines), [registered](prereg/experiment-4.md) and tagged `prereg-exp4` before its first task: the rule shipped `lanes_v1` again, and the decision script rolled it out; the `lanes_v1` policy is again the flag's own value ([results](#experiment-exp4-the-first-question-on-bigger-fixes)). Experiment 5 ([registered](prereg/experiment-5.md), tag `prereg-exp5`) asked whether the frontier planner is needed at all, Haiku on both lanes (`lanes_v3`) against the rolled-out `lanes_v1`, on experiment 3's tasks reused under fresh identities: the rule shipped `lanes_v3`, clearing its solve-rate bar narrowly ([results](#experiment-exp5-is-the-frontier-planner-needed)). Site experiment 1 runs on this project's own site visitors ([below](#a-live-experiment-on-this-site-and-you-are-in-it)).

## Why it matters

- **Coding is where AI money goes.** Menlo Ventures puts coding at $34.0B of a $77.3B enterprise AI application market: "Coding ($34.0B) and chatbots ($25.0B) make up 76% of the $77.3B app market" ([2026: The State of Enterprise AI](https://menlovc.com/wp-content/uploads/2026/11/menlo_ventures_enterprise_ai_report-2026-110326.pdf), November 2026; annualized run rates; Menlo Ventures is an investor in Anthropic, whose models this study uses).
- **Agents multiply the tokens.** "agents typically use about 4× more tokens than chat interactions" ([Anthropic Engineering](https://www.anthropic.com/engineering/multi-agent-research-system), June 2025).
- **Almost every developer is in.** "84% of respondents are using or planning to use AI tools in their development process", and "51% of professional developers use AI tools daily" ([Stack Overflow Developer Survey 2025](https://survey.stackoverflow.co/2025/ai)).
- **Routing is known to save money on benchmarks** ([FrugalGPT](https://arxiv.org/abs/2305.05176), [RouteLLM](https://arxiv.org/abs/2406.18665)). What a team cannot take from a paper is whether it holds for its own agent on its own work without losing fixes. That takes a controlled experiment, and a feature-flag platform is where a team already decides who gets which version.
- **What this project measured.** On real bug fixes, the cost per solved bug fell by about half, twice, with the solve-rate guardrail passing on each experiment's full registered pool. On experiment 1's newest tasks alone it would not have cleared its bar (<!--n:exp1.by_tier.fresh.delta.p_solve_drop_within_m:prob1-->78.9%<!--/n--> against 90%), and Flagsmith reports the solve rate as <!--n:exp1.flagsmith.solve_rate_status:str-->inconclusive<!--/n--> rather than a loss. As arithmetic on the measured figures, a thousand solved bugs cost <!--n:projection.per_1000_solved.control:usd2-->$175.28<!--/n--> with the frontier model on every lane and <!--n:projection.per_1000_solved.lanes_v1:usd2-->$83.75<!--/n--> with the small worker ([projection](#by-the-numbers)). Reading the arm from Flagsmith took <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.060<!--/n-->% of a task's time, measured from one laptop after the study, not on the runner ([measured](docs/flagsmith-in-depth.md#what-flagsmith-costs-per-task-measured)).
- **Why Sonnet and Haiku, and what a bigger planner changes.** We ran Sonnet 5.5 as the frontier model to fit the study's $100 model budget ([D8](DECISIONS.md#d8-100-total-model-budget-sonnet-55-as-the-frontier-model-smaller-and-easier-pools)). Many teams plan with a larger model such as Opus 5.5, listed at $4 in and $20 out per million tokens against Sonnet's $2 and $10 ([pricing table](harness/pricing.json)). Next to Haiku 5.5 that is a 40x price gap instead of 20x, so each token of grunt work the worker lane moves saves about twice as much. That pair was not run here; trying it is one new variant on the same flag, decided by the same rule.

## What makes this different

- **The flag's value is the whole agent policy.** `agent_routing` serves a JSON policy (a model per lane, caps, prompt role), so an experiment on model routing is a Flagsmith experiment, not a script with a flag check in it. Champion and challenger ran on the same flag, with no deploy between them.
- **The rule decides, and code applies it in Flagsmith.** The hypothesis and decision rule were hashed and tagged before the first task, and [`analysis/decide.py`](analysis/decide.py) ended experiments 2 to 5 in Flagsmith straight from the rule's output, writing the call into the run's ledger.
- **You can check it without trusting us.** Every recorded arm is re-derived offline with Flagsmith's own engine (<!--n:integrity.assignment_total.matched:int-->688<!--/n--> of <!--n:integrity.assignment_total.checked:int-->688<!--/n-->), the routing flag's configuration is hashed in every environment snapshot, and any single task can be proven against the published Merkle root [in a browser](https://forkbill.prashantthakur.dev/verify#proof).
- **A loss and a replication are published like the win.** Experiment 2's challenger lost under the same rule and is reported in full; experiment 3 asked experiment 1's question again on tasks no run had touched and got the same answer. Its tasks are all older than the models' training cutoff, so the newest-task caveat stays open ([scope](#scope-and-how-each-limit-is-handled)).
- **A person approves the rollout, and anyone can reuse it.** The project's MCP server proposes the exact End Experiment request and waits; a person approved one at their own terminal ([recording](examples/10-approval-rollout/output-person/approve-tty.typescript)). The same loop ships as `npm i forkbill`, `npx -y forkbill-mcp`, a Python kit, a self-hosted starter, two Flagsmith CLI skills and twelve runnable examples.

## For judges

The project is entered in all four tracks; each track's case, criterion by criterion, is in [Entered in four tracks](#entered-in-four-tracks).

| Track or criterion | Start here |
|---|---|
| Track 01, Test Something Real | [Track 01](#track-01-one-experiment-done-well-then-repeated): one experiment, a hashed hypothesis, two versions behind one flag, metrics from real graded events, results with their caveat, then a challenger and a replication; plus a live A/B test on the site's real visitors with a first-click metric |
| Track 02, AI Agents and Feature Flags | [Track 02](#track-02-an-agent-that-proposes-the-winner-and-waits-for-a-person): an MCP server that reads Flagsmith, proposes the rollout and stops for a person ([what it does on its own, and where it stops](#what-the-agent-does-on-its-own-and-where-it-stops-to-ask-a-person)); used next to Flagsmith's official MCP server |
| Track 03, Build on Open Source Flagsmith | [Track 03](#track-03-a-one-command-experimentation-starter-for-self-hosted-flagsmith): one command to self-hosted Flagsmith with Experimentation, a sample app, a pre-registered experiment and a results dashboard, packaged as a template repository so others can use it without asking how |
| Track 04, Flagsmith Agent Skills | [Track 04](#track-04-the-flagsmith-skill): two CLI skills, one for each of two ideas in the brief: *Prove it works* (experiment to winner rolled out) and *Get rid of flag debt* (stale flags, dead code removed in a pull request, flags archived), each with its token count and a real agent run |
| Use of Flagsmith | [Flagsmith at the core](#flagsmith-at-the-core): every Flagsmith feature used, where in the code, and the evidence |
| Impact | [Why it matters](#why-it-matters), [use the kit on your own agent](#use-the-kit-on-your-own-agent), [real task transcripts](examples/transcripts/README.md) |
| Creativity | [What makes this different](#what-makes-this-different) |
| Demo video | [Fork in the Bill on YouTube (4:19)](https://youtu.be/_nuckVRoLUo): story, the three experiments in Flagsmith, the four track entries, with subtitles |

## Contents

- [Why it matters](#why-it-matters)
- [What makes this different](#what-makes-this-different)
- [For judges](#for-judges)
- [The problem](#the-problem)
- [Hypothesis and pre-registration](#hypothesis-and-pre-registration)
- [Entered in four tracks](#entered-in-four-tracks)
- [How Flagsmith is used](#how-flagsmith-is-used): [at the core](#flagsmith-at-the-core), [with the rest of the stack](#how-flagsmith-combines-with-the-rest)
- [What we found in Flagsmith along the way](#what-we-found-in-flagsmith-along-the-way)
- [By the numbers](#by-the-numbers)
- [Results](#results)
- [Integrity and how to verify](#integrity-and-how-to-verify)
- [Setup](#setup)
- [Use the kit on your own agent](#use-the-kit-on-your-own-agent)
- [Examples](#examples)
- [Background and references](#background-and-references)
- [Scope](#scope-and-how-each-limit-is-handled)
- [Cite](#cite)
- [Repo map](#repo-map)
- [Licence](#licence)
- In `docs/`: [Flagsmith in depth](docs/flagsmith-in-depth.md), [architecture](docs/architecture.md), [method details](docs/method-details.md), [from the research to the code](docs/research-to-code.md), [setup in detail](docs/setup.md), [interfaces](docs/interfaces.md), [the paper](docs/paper.md)

## The problem

A coding agent spends most of its tokens on work that needs little judgement: searching a repository, reading long files, running a test suite and reading the log. If that work runs on the same frontier model that plans the fix, the bill for the cheap work is paid at the frontier price.

The price gap is large. In [`harness/pricing.json`](harness/pricing.json) (copied from the [provider's pricing page](https://platform.claude.com/docs/en/about-claude/pricing) on 2026-11-27), Claude Sonnet 5.5 costs $2 per million input tokens and $10 per million output tokens, and Claude Haiku 5.5 costs $0.10 and $0.50, a 20x difference. In this project's own pilot ([`prereg/pilot-report.md`](prereg/pilot-report.md)), the delegate lane accounted for 61% of the all-Sonnet arm's cost, and in experiment 1 for <!--n:exp1.arms.control.delegate_share_cost:prob1-->62.5%<!--/n-->.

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

The CI run shows the registration was on GitHub about five minutes before the experiment started, and no task can run before the experiment starts.

### Amendment 1

Written after three tasks had finished, on counts only: it added the next 80 pre-cutoff tasks (created March to June 2026, same stratum, same seeded order) so each arm could reach Flagsmith's 50-identity floor. [`prereg/experiment-1-amendment-1.md`](prereg/experiment-1-amendment-1.md), tag `prereg-exp1-amend1`; its hash, commit and CI run are in [docs/method-details.md](docs/method-details.md#amendment-1).

## Entered in four tracks

This is one project, entered in all four Toggle Wars tracks. Experiment 1 and its follow-ups are the Track 01 entry; the other three tracks build on the same flag, the same kit and the same evidence. Each subsection takes the track's judging criteria in its own words.

| Track | The entry | The case |
|---|---|---|
| 01 Test Something Real | Five pre-registered experiments, each decided by its rule in Flagsmith: the main one (ship `lanes_v1`), a challenger that lost, a replication that agreed, the same question on bigger fixes (`lanes_v1` again), and Haiku on both lanes (`lanes_v3`); plus a live test on the site's real visitors, measured by the first click | [Track 01](#track-01-one-experiment-done-well-then-repeated) |
| 02 AI Agents and Feature Flags | `forkbill-mcp` 0.3.0: an agent reads Flagsmith's results, applies the written rule, proposes the rollout and stops until a person approves; the same approval gates any flag change | [Track 02](#track-02-an-agent-that-proposes-the-winner-and-waits-for-a-person) |
| 03 Build on Open Source Flagsmith | One command brings up self-hosted Flagsmith with Experimentation, a sample app on a flag, a pre-registered experiment and a live results dashboard | [Track 03](#track-03-a-one-command-experimentation-starter-for-self-hosted-flagsmith) |
| 04 Flagsmith Agent Skills | Two Flagsmith CLI skills: *Prove it works* (pre-registered experiment to the winner rolled out and the flag cleaned up) and *Get rid of flag debt* (stale flags found, dead code removed in a pull request, flags archived), each with its token count and a real agent run | [Track 04](#track-04-the-flagsmith-skill) |

### Track 01: one experiment done well, then repeated

Experiment 1 is the entry. Experiments 2 to 5 use the same metrics and rule: experiment 2 challenges the winner, experiment 3 asks the same question again on tasks no run had touched, experiment 4 asks it on bigger fixes, and experiment 5 tests whether the frontier planner is needed at all.

| Criterion | What this entry does | Evidence | Figure |
|---|---|---|---|
| One experiment done well beats many features | One question (does a small worker model cut the cost per solved bug?), one flag, one registered rule, run to the end of its pool with no early stop | [Results](#results), [`prereg/experiment-1.md`](prereg/experiment-1.md) | <!--n:exp1.arms.control.n_analysed:int-->76<!--/n--> + <!--n:exp1.arms.lanes_v1.n_analysed:int-->69<!--/n--> tasks analysed |
| A clear hypothesis to test | Hypothesis, metrics, margin and decision rule hashed and tagged before the first task, and copied word for word into the Flagsmith experiment | [Hypothesis and pre-registration](#hypothesis-and-pre-registration), [`prereg/HASHES.txt`](prereg/HASHES.txt) | sha256 <!--n:exp1.prereg.sha256:hash12-->44d715bd6bd7<!--/n--> |
| Versions behind a flag | Two routing policies as the JSON values of `agent_routing`, differing in one field; Flagsmith's experiment picks each task's version | [Flags, variants and keys](docs/flagsmith-in-depth.md#flags-variants-and-keys), [`harness/policy.py`](harness/policy.py) | sample-ratio p = <!--n:exp1.srm.p:f3-->0.561<!--/n--> |
| A metric from real events | `task_cost` and `task_solved` sent to Flagsmith as events from real bug fixes, graded by each repository's own tests in a fresh container | [Metrics and events](docs/flagsmith-in-depth.md#metrics-and-events), [`harness/events.py`](harness/events.py) | <!--n:scale.events_sent:int-->2,366<!--/n--> events across the study |
| Results you can explain | Cost per solved task with intervals, the solve-rate guardrail and its caveat on the newest tasks, a challenger that lost, and a replication that agreed; every figure re-derived from the raw logs on a clean runner on every push ([reproduce](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/reproduce.yml)) | [Results](#results), [Scope](#scope-and-how-each-limit-is-handled) | <!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->, then <!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n--> |
| Use of Flagsmith (scorecard) | Flagsmith assigns, carries the treatment, records exposures, receives events, gives the verdict, rolls out the winner, and drives the site | [Flagsmith at the core](#flagsmith-at-the-core) | <!--n:integrity.assignment_total.checked:int-->688<!--/n--> identities assigned |
| Impact (scorecard) | A measured answer to a cost question every agent team has, and a kit to ask it of their own agent | [Why it matters](#why-it-matters), [use the kit](#use-the-kit-on-your-own-agent) | <!--n:projection.per_1000_solved.saved:usd2-->$91.53<!--/n--> saved per thousand solved bugs (projection) |
| Creativity (scorecard) | The agent's policy as a flag value, a registered rule applied by code, every arm re-derivable with Flagsmith's own engine | [What makes this different](#what-makes-this-different) | |
| Demo video (scorecard) | A 4:19 film: the problem and its cost, Flagsmith deciding every task, three experiments with real dashboard captures, each track's evidence, the team on camera | [Watch on YouTube](https://youtu.be/_nuckVRoLUo) | |

In short: one question decided, challenged, repeated on new tasks and on bigger fixes, then pushed one step further, with every arm, event and decision in the repository.

#### A live experiment on this site, and you are in it

The experiments above run on coding-agent tasks the project sends itself. This one runs on the people who open [the site](https://forkbill.prashantthakur.dev). The main button of the home page hero is the flag `site_home_cta`: `control` reads "Open the board" and opens the live board, `use_it` reads "Use it on your agent" and opens the Use it page. The site's Worker gives each browser a random id in a first-party cookie (no personal data), asks Flagsmith for that identity's arm and serves the home page prerendered for it, so the button is right in the HTML, with no flash, and it works without JavaScript. If Flagsmith is slow or down, the visitor gets control. The page reports that it was seen and the first click on that button; the Worker sends them to Flagsmith as the exposure and the `site_hero_click` metric, which Flagsmith experiment 3094 measures. It was registered before it started ([`prereg/experiment-site-1.md`](prereg/experiment-site-1.md), tag `prereg-site1`) and started at 18:33 UTC on 29 November. The [`/flagsmith`](https://forkbill.prashantthakur.dev/flagsmith#on-this-site) page shows which arm you got and the Worker's counts per arm, read live. Crawlers, scripts, headless browsers and the project's own checks are served an arm but never counted. The rule is read once, on 6 December 2026 at 18:00 UTC, by [`flagsmith/site_decide.sh`](flagsmith/site_decide.sh): fewer than 100 exposed visitors in either arm means "not enough data" and the current button stays; otherwise `use_it` ships only if Flagsmith's chance to beat control is at least 95%. Whatever the outcome, it will be reported as it comes out.

### Track 02: an agent that proposes the winner and waits for a person

`forkbill-mcp` 0.3.0 ([npm](https://www.npmjs.com/package/forkbill-mcp)) gives any MCP client tools that end a Flagsmith experiment, or change any flag, with a person in the middle. The agent does the reading and the arithmetic. A person makes the change: in the recorded run the signed approval says `github:Prashant-thakur77`, read from the GitHub login, not typed ([recording](examples/10-approval-rollout/output-person-v021/approve-tty.typescript)).

| Criterion | What this entry does | Evidence |
|---|---|---|
| Flagsmith CLI, API or MCP server | All three. Our MCP server over Flagsmith's Admin API (experiments, results and their refresh, End Experiment, feature states) and the Node SDK; example 10 also uses the Flagsmith CLI to set up and to check the flag from outside the server. [Example 11](examples/11-flagsmith-mcp-and-forkbill/README.md) adds **Flagsmith's official MCP server** next to ours: on the study's Flagsmith Cloud project it reads the flag, its variants and the study's experiments, smoke test included (read-only); on self-hosted Flagsmith it inspects the experiment before, during and after, while forkbill-mcp registers the rule, proposes and applies after approval, re-run on a clean GitHub runner ([e2e-two-servers](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-two-servers.yml)). The Claude Code plugin starts both servers | [`kit/mcp/README.md`](kit/mcp/README.md), [example 10](examples/10-approval-rollout/README.md), [example 11](examples/11-flagsmith-mcp-and-forkbill/README.md) |
| Saves real time | In the run a person approved, the agent went from Flagsmith's results to a proposal in 1.5 s and from the approval to a checked rollout in 1.6 s (1.7 s in the 0.2.1 re-recording); the person's part was reading one proposal and typing one word. By hand, experiment 1's same step took about 2.3 minutes of commands and lookups (the make step, reading the decision, looking up the variant's numeric id, the CLI call); through the server the machine's part is about 3 s. It does not save the reading. Since 0.3.0 `watch_experiment` also saves the checking back: it polls the results every 6 minutes (Flagsmith refreshes them at most once per 5) and has the rollout proposal waiting the first time the rule holds; it never applies | [example 10, time](examples/10-approval-rollout/README.md#time), [example 12](examples/12-flag-change-approval/README.md) |
| A human approves changes | `apply_rollout` refuses until a person approves that exact proposal at a terminal: HMAC-signed, expiring, single use, piped answers refused. A person approved at their own terminal; the approval is signed `via: tty`, the audit log names them, and a second apply with the same approval was refused. Since 0.2.1 the approver is not typed: it is read from the GitHub CLI's signed-in login or the OS account, and `FORKBILL_APPROVERS` limits who can approve (re-recorded with 0.2.1: the approval reads `github:Prashant-thakur77`, typed by nobody) | [`approve-tty.typescript`](examples/10-approval-rollout/output-person-v021/approve-tty.typescript), [`approval.json`](examples/10-approval-rollout/output-person-v021/approval.json), [`audit.jsonl`](examples/10-approval-rollout/output-person-v021/audit.jsonl) [![e2e-approval](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-approval.yml/badge.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-approval.yml) Re-run end to end on a clean GitHub runner on every change to the files it covers, and weekly ([e2e-approval](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-approval.yml)): self-hosted Flagsmith from scratch, apply refused before approval, piped approval refused, terminal approval, rollout read back from Flagsmith, second apply refused, audit chain verified. Since 0.3.0 the approval covers any flag change: `propose_flag_change` writes the exact Admin API request with the state read now, `apply_flag_change` refuses until a person approves it, refuses if the flag changed since, and reads it back; an environment in `FORKBILL_PROTECTED_ENVIRONMENTS` also needs its name typed. [Example 12](examples/12-flag-change-approval/README.md) watches an experiment until it proposes, then turns the kill switch on and off, each after approval, on a clean runner ([e2e-flag-change](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-flag-change.yml)). |
| Clear output | The proposal and the receipt say what changes, why (each of the rule's three conditions with its figure and its bar) and what Flagsmith serves afterwards, in a few lines | [the proposal](examples/10-approval-rollout/README.md#the-proposal) |

#### What the agent does on its own, and where it stops to ask a person

| On its own (no person needed) | Stops for a person | Refused outright, even with approval |
|---|---|---|
| Reads the experiment and Flagsmith's results, refreshing them at most once per 5 minutes (`get_experiment_results`) | Ending an experiment and rolling a variant out (`apply_rollout`): a signed, single-use approval typed at a terminal, or `/approve <id>` from a login in `FORKBILL_APPROVERS` | A rule file whose hash differs from the one registered before the start |
| Applies the registered rule and says ship or keep, figure against bar for each condition (`evaluate_decision_rule`) | Any other flag change: on or off, value, variant weights (`apply_flag_change`) | Registering a rule once the experiment has started |
| Watches a running experiment and drafts the rollout the first time the rule holds (`watch_experiment`) | A change to an environment in `FORKBILL_PROTECTED_ENVIRONMENTS`: the approver also types its name | A proposal edited after it was written, or a flag change whose flag changed in Flagsmith since the proposal: it must be proposed again |
| Writes the exact request and what Flagsmith will serve afterwards (`propose_rollout`, `propose_flag_change`); nothing is sent | | A piped or scripted answer at the approval prompt, an expired approval, or one already used |
| Serves routing policies, reports outcomes, re-derives an identity's arm offline (`get_routing_policy`, `report_outcome`, `explain_assignment`) | | |

The line is drawn at the first write to a flag. Everything before it is reading and arithmetic, which a person can check in the proposal. Everything after it changes what users get, so a named person decides, and the audit log records who it was.

In short: the MCP tools do everything except the change, and the record shows who made it and when. In the recorded runs a scripted MCP client ([`client.mjs`](examples/10-approval-rollout/client.mjs), no model) stands in for the agent; any MCP client, such as Claude Code with the plugin below, calls the same tools. On experiment 2's and experiment 3's real saved results, the same rule code returns the decisions the study applied ([`kit/ts/test/decision.test.ts`](kit/ts/test/decision.test.ts)).

#### Install as a Claude Code plugin

The server and the [Track 04 skill](#track-04-the-flagsmith-skill) install together as one Claude Code plugin, [`plugins/flagsmith-experiments`](plugins/flagsmith-experiments/README.md). In a Claude Code session:

```text
/plugin marketplace add Prashant-thakur77/fork-in-the-bill
/plugin install flagsmith-experiments@fork-in-the-bill
```

The marketplace add clones the whole repository, about 570 MB because the run logs are committed. To fetch only the plugin (about 2 MB), add it from a shell instead: `claude plugin marketplace add Prashant-thakur77/fork-in-the-bill --sparse .claude-plugin plugins`.

The plugin starts `npx -y forkbill-mcp@0.3.0` and holds no keys: it passes the server's variables through from the environment Claude Code starts in. Export `FLAGSMITH_SERVER_KEY` for the routing tools (plus `FLAGSMITH_SDK_API_URL` and `FLAGSMITH_EVENTS_API_URL` for self-hosted Flagsmith), and `FLAGSMITH_ENVIRONMENT`, `FLAGSMITH_ADMIN_API_URL`, `FLAGSMITH_ADMIN_API_KEY` and `FORKBILL_APPROVAL_SECRET_FILE` for the rollout tools. The full list is in the [plugin's README](plugins/flagsmith-experiments/README.md#configuration).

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
   once; the command refuses a piped answer, and the approver is read from the GitHub CLI's
   login or the OS account rather than typed. A `/approve <id>` comment from an allowed GitHub
   login also counts. After approval the tool sends the request, reads the experiment and the
   flag back, and returns a receipt.

Every step goes into a hash-chained audit log in this repository's ledger format, which `integrity/verify_ledger.py` verifies. [Example 10](examples/10-approval-rollout/README.md) runs the whole flow against a self-hosted Flagsmith with simulated traffic: the rule registered before the start, an edited copy of it refused, the apply refused before anyone approved, a person reading the proposal at a terminal of their own and typing `approve`, the rollout applied and checked from outside the server, and a second apply with the same approval refused. The study's own five experiments were ended without this server, by hand for experiment 1 and by `analysis/decide.py` for experiments 2 to 5, so the approval step has run in example 10's two recordings (one approved by a person, one by the demo script) and in the tests. What the approval step does and does not prevent is written down in [kit/mcp/README.md](kit/mcp/README.md#what-the-approval-step-prevents-and-what-it-does-not).

</details>

### Track 03: a one-command experimentation starter for self-hosted Flagsmith

[`selfhost/quickstart.sh`](selfhost/quickstart.sh) turns a machine with Docker into a working experimentation setup on open-source Flagsmith 2.295.2. It is also published on its own as a GitHub template repository, [flagsmith-experiment-starter](https://github.com/Prashant-thakur77/flagsmith-experiment-starter), with its own CI, so a team can start from it without this study's code.

```sh
git clone https://github.com/Prashant-thakur77/fork-in-the-bill.git && cd fork-in-the-bill
selfhost/quickstart.sh        # then open http://localhost:8080/results
```

| Criterion | What this entry does | Evidence |
|---|---|---|
| Self-hosted Flagsmith | Open-source Flagsmith 2.295.2 and Postgres with Experimentation on, in Docker Compose or on Kubernetes from Flagsmith's official Helm chart ([`selfhost/k8s/up.sh`](selfhost/k8s/README.md), [run on a clean runner](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-k8s.yml)), then a sample app whose sign-up button is a flag, a pre-registered A/B experiment on 4,000 simulated visitors and a results dashboard | [`selfhost/quickstart.sh`](selfhost/quickstart.sh), [`docs/self-hosted-starter.md`](docs/self-hosted-starter.md) |
| Integrations and plugins | Flagsmith's webhook feeds the dashboard's flag-change view; the Python kit, the OpenFeature provider and the Edge Proxy re-ran against the starter's instance (examples 01, 05 and 09); the TypeScript kit and the MCP server ran against the same self-hosted stack (examples 02, 04 and 10) A new integration: [`flagsmith-decision`](.github/actions/flagsmith-decision/README.md), a read-only GitHub Action that reads a Flagsmith experiment's results, applies a registered rule and writes the outcome to the job summary; the starter's e2e run calls it on self-hosted Flagsmith and checks it agrees with the starter's own decision ([run](https://github.com/Prashant-thakur77/flagsmith-experiment-starter/actions/runs/46253765108)). | [`docs/self-hosted-starter.md`](docs/self-hosted-starter.md), [Examples](#examples) |
| Developer tools | `--decide` ends the experiment with the registered rule's outcome, `--down` removes everything, `selfhost/starter/export.sh` copies the starter into a folder of its own, and Make targets wrap each step | [`selfhost/starter/`](selfhost/starter/export.sh), [`Makefile`](Makefile) |
| Easy for others to reuse | One command from a fresh clone: ready in 3 min 11 s and decided in 5 min 12 s with the Flagsmith and Postgres images already pulled (a first run also downloads them), with a walkthrough, screenshots, troubleshooting and how to swap in your own app; published on its own as a template repository ("Use this template") | [log](docs/self-hosted-starter/quickstart-cold.txt), [`docs/self-hosted-starter.md`](docs/self-hosted-starter.md), [template repository](https://github.com/Prashant-thakur77/flagsmith-experiment-starter) Every push to the template boots the whole starter on a clean GitHub runner, runs the pre-registered experiment, applies the decision and checks that a new visitor gets the winner ([end-to-end runs](https://github.com/Prashant-thakur77/flagsmith-experiment-starter/actions/workflows/e2e.yml), about 4 minutes each). |

#### What we wished existed while setting it up, and what we built

| Setting up self-hosted Flagsmith for an experiment, we hit... | So the starter... |
|---|---|
| Experimentation needs a warehouse connection, an admin, an organisation, a project, an environment and two kinds of key before the first flag | Does all of it in [`selfhost/bootstrap.sh`](selfhost/bootstrap.sh) with Flagsmith's documented first-run steps, keeps secrets in mode-600 files and never prints them |
| Port and Docker subnet clashes with other stacks on the same machine | Picks the next free port and a free `10.2xx.0.0/24` subnet and saves both |
| Flags, variants, metrics, the experiment and the webhook made by hand, with API quirks (the `mv-options` body needs the feature id; the webhook URL needs a dotted host) | Creates them all from one [`experiment.json`](selfhost/starter/experiment.json), checks each metric against the instance's `OPTIONS` first, and creates nothing twice on a rerun |
| No verdict until there is traffic, and only one results refresh per 5 minutes | Ships 4,000 simulated visitors and a dashboard that waits out the refresh limit by itself |
| Nothing to stop the rule being chosen after the results are seen | Hashes the registration before anything exists in Flagsmith and refuses to go on if it changes |
| Ending the experiment and checking what new visitors get | `--decide` applies the registered rule through End Experiment, the [`flagsmith-decision`](.github/actions/flagsmith-decision/README.md) Action does the same in CI, and e2e checks a new visitor gets the winner |
| Something to start a new repository from | The [template repository](https://github.com/Prashant-thakur77/flagsmith-experiment-starter), plus a troubleshooting table of every error we hit ([`docs/self-hosted-starter.md`](docs/self-hosted-starter.md#troubleshooting)) |

In short: it turns open-source Flagsmith into a running, decided A/B experiment on one machine, with the same rule, kit and checks the study used on Flagsmith Cloud.

![The starter's results dashboard: Flagsmith's results, the registered rule's outcome, the flag's split and the webhook feed](docs/self-hosted-starter/results-dashboard.png)

### Track 04: the Flagsmith skill

[`skills/flagsmith-preregistered-rollout/`](skills/flagsmith-preregistered-rollout/) is an Agent Skill that takes a coding agent through a whole Flagsmith job with the Flagsmith CLI: test a change with a pre-registered A/B experiment, roll the winner out to everyone, and clean up. In Claude Code it installs with the MCP server as one plugin, in two commands: [Install as a Claude Code plugin](#install-as-a-claude-code-plugin).

A second skill, [`skills/flagsmith-flag-hygiene/`](skills/flagsmith-flag-hygiene/), does the job teams put off: clean up stale flags. It lists every flag with one Admin API call per kind (flags, tags, environment states), checks each against the repository with `git grep`, keeps the ones marked permanent, archives the unused ones once a person approves the exact plan, verifies, and writes a receipt. For a flag code still reads but that is fully rolled out (one value for everyone, no override), `sites.sh` lists the code sites and the served branch, the agent removes the dead branch, and `pr.sh` opens the pull request with the evidence (refused if any other file changed or the flag is still in the code); once it is merged, the same archive step archives that flag too, and the receipt links the PR. It never deletes; `rollback.sh` unarchives. It ships in the same plugin.

| Criterion | What this entry does | Evidence |
|---|---|---|
| Completes the whole job | From an empty instance: inspect, flag with a keyed variant and metrics, pre-registration (SHA-256, git commit and tag), experiment created and started, results, the registered rule, End Experiment with the winner once a person approves the plan, a fresh identity checked, a receipt with a cleanup plan, and the flag archived after the code change. A real agent (Claude Sonnet 5.5, SKILL.md as its only instructions) then did the same job end to end: <!--n:skill_agent_run.steps_done:int-->9<!--/n--> of <!--n:skill_agent_run.steps_total:int-->9<!--/n--> steps in <!--n:skill_agent_run.turns:int-->24<!--/n--> model calls and <!--n:skill_agent_run.commands:int-->19<!--/n--> commands. The flag-hygiene skill does its whole job too: inventory of eight flags, four archived (unused, or a variant at 100% that no code reads), `new_pricing` (a variant at 100% still read in code) cleaned up through a pull request and archived after the merge (local bare remote and a `gh` stand-in in the demo), three kept (one read in code with a segment override, two marked permanent), verified and a committed receipt; a real agent (Claude Haiku 5.5) then did that whole job, pull request included, in 17 model calls and 14 commands, archiving the same five (an earlier run, before the pull request path, archived the four) | [demo transcript](skills/flagsmith-preregistered-rollout/demo/transcript.md), [receipt](skills/flagsmith-preregistered-rollout/demo/receipt.md); [the agent's run](skills/flagsmith-preregistered-rollout/agent-run/run.txt) and [its receipt](skills/flagsmith-preregistered-rollout/agent-run/receipt.md) [![e2e-skill](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-skill.yml/badge.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-skill.yml) Re-run end to end on a clean GitHub runner on every change to the files it covers, and weekly ([e2e-skill](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-skill.yml)): from an empty self-hosted instance to an archived flag, each of the 19 steps must exit exactly as in the recorded demo, including the refused approval without the typed name. Flag hygiene: [demo transcript](skills/flagsmith-flag-hygiene/demo/transcript.md), [the agent's run](skills/flagsmith-flag-hygiene/agent-run-pr/run.txt), [![e2e-skill-hygiene](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-skill-hygiene.yml/badge.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-skill-hygiene.yml) every step checked against the recorded demo. |
| Token efficiency | The whole job took <!--n:skill.whole_job:int-->4,675<!--/n--> tokens (tiktoken `cl100k_base`, including `SKILL.md`) against <!--n:skill.naive_whole_job:int-->8,178<!--/n--> for the same job with plain CLI calls and full JSON, a change of <!--n:skill.saving_pct:pct1-->−42.8%<!--/n-->. The real agent's own API counts for the whole job: <!--n:skill_agent_run.output_tokens:int-->4,355<!--/n--> tokens written, <!--n:skill_agent_run.final_context_tokens:int-->16,635<!--/n--> tokens of context at the end, 243,785 prompt tokens across the calls (231,723 of them cache reads), and <!--n:skill_agent_run.usd:usd4-->$0.0968<!--/n--> for all <!--n:skill_agent_run.turns:int-->24<!--/n--> calls with prompt caching (<!--n:skill_agent_run.usd_if_uncached:usd4-->$0.5311<!--/n--> at the uncached price). Flag hygiene: 4,061 tokens for the whole job, pull request included, against 4,516 with plain CLI calls (−10.1%), even counting four refused attempts the plain run never makes (before the pull request path: 2,822 against 3,444, −18.1%); its inventory is four calls however many flags there are. The real agent's run with the pull request cost $0.0046 (4,570 tokens written) | [`skills/README.md`](skills/README.md#a-real-agent-run), [`usage.json`](skills/flagsmith-preregistered-rollout/agent-run/usage.json); [flag hygiene](skills/README.md#flagsmith-flag-hygiene), [its `usage.json`](skills/flagsmith-flag-hygiene/agent-run-pr/usage.json) |
| Creative use of the CLI | `--jq` on every call, `flagsmith api` for the Experimentation endpoints, typed `-F` fields to end with the winner, `flagsmith evaluate` on a fresh identity, and `git grep` and git tags for the registration and the cleanup | [CLI techniques](skills/README.md#cli-techniques) |
| Safety around production changes | Every change is a dry-run plan approved by its id; a production environment also needs its name typed; one that requires change requests is never changed directly; the flag's state is saved before each change and `rollback.sh` reverts in one command; what the gate does not prevent is written down. Flag hygiene uses the same gate, never deletes a flag, never archives one that is marked permanent or that a tracked file mentions, and checks the code again just before it archives (in the demo a commit made after the inventory stopped the plan); its pull request step is gated the same way, commits only the listed code-site files, and the flag is archived only after `gh pr view` says merged | [Safety](skills/README.md#safety); [flag hygiene's gates](skills/README.md#flagsmith-flag-hygiene) |

In short: it covers the job from an empty instance to an archived flag, gates every write, and counts what it costs in tokens, both as content (tiktoken, the scripted demo) and as a real agent's API usage. In the agent run the model chose and wrote every command; the harness ([`agent.py`](skills/flagsmith-preregistered-rollout/agent-run/agent.py)) answered as the operator: yes to the <!--n:skill_agent_run.plan_approvals:int-->4<!--/n--> plan ids the skill printed, with the environment's name typed, the simulated traffic after the start, and the code change the cleanup plan asks for. The agent made two mistakes (approving setup without its arguments, and pre-registering before setup had finished); the scripts refused both before anything was sent, and the agent corrected them. An earlier attempt stopped on a harness bug and is kept in [`failed-1/`](skills/flagsmith-preregistered-rollout/agent-run/failed-1/usage.json). The scripted demo is [`run-demo.sh`](skills/flagsmith-preregistered-rollout/demo/run-demo.sh). The gate is plan hashing plus instructions, not a lock: an agent with a shell could approve its own plan, so the skill's README recommends a credential that cannot write production.

## How Flagsmith is used

Flagsmith decides which arm every task runs, records the exposure, receives the outcome events and computes the verdict the decision rule reads. The runner never picks an arm.

### Flagsmith at the core

Every Flagsmith feature the project uses, what it does here, and where to see it.

| Flagsmith feature | What it does in this project | Where | Evidence |
|---|---|---|---|
| Multivariate flag with a JSON value and keyed variants | `agent_routing` serves the whole routing policy; `lanes_v1` and `lanes_v2` are keyed variants | [`flagsmith/setup.sh`](flagsmith/setup.sh), [`flagsmith/policies/`](flagsmith/policies/control.json) | the arms differ in one field |
| Identities and traits | One identity per task, with repository, language, creation month and gold-patch size as traits | [`runner/worker.py`](runner/worker.py) | <!--n:integrity.assignment_total.checked:int-->688<!--/n--> identities assigned by experiments |
| Experimentation: exposures, metrics and the Bayesian verdict | `get_experiment_flag` records the exposure; four metrics; the chance to beat control is read by the registered rule | [`harness/policy.py`](harness/policy.py), [`harness/events.py`](harness/events.py), [`analysis/pull_results.py`](analysis/pull_results.py) | <!--n:scale.events_sent:int-->2,366<!--/n--> events; chance to beat control <!--n:exp1.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->, <!--n:exp2.flagsmith.chance_to_beat_control_cost:prob1-->72.6%<!--/n-->, <!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n--> |
| Experiment segment override | The 50/50 split runs as a system segment override on the flag, locked while the experiment runs | [`flagsmith/experiment-1.json`](flagsmith/experiment-1.json) | sample-ratio p = <!--n:exp1.srm.p:f3-->0.561<!--/n--> |
| End Experiment with a rollout decision | The winner rolled out on the same flag with no deploy (experiments 1 and 3) or the flag kept (experiment 2), applied from the rule's output | [`analysis/decide.py`](analysis/decide.py) | <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->, <!--n:exp2.decision.ship:str-->control<!--/n-->, <!--n:exp3.decision.ship:str-->lanes_v1<!--/n--> |
| Kill switch flag | `routing_kill` forces the control policy with no exposure, logged to the ledger | [`harness/policy.py`](harness/policy.py), [example 06](examples/06-kill-switch/README.md) | not needed in any run |
| Local evaluation with Flagsmith's flag-engine | Every recorded arm re-derived offline from the saved environment document, in CI | [`integrity/verify_assignment.py`](integrity/verify_assignment.py) | <!--n:integrity.assignment_total.matched:int-->688<!--/n--> of <!--n:integrity.assignment_total.checked:int-->688<!--/n--> match |
| Edge API | The flag reads each task makes, timed | [`analysis/flag_latency.py`](analysis/flag_latency.py) | <!--n:flagsmith_overhead.remote_identity_ms.p50:f3-->84.102<!--/n--> ms per identity read (p50) |
| Environment document | Snapshotted at the start, every 15 minutes and at the end of each run, and hashed into the ledger | [`integrity/snapshot_env.py`](integrity/snapshot_env.py) | <!--n:scale.env_snapshots:int-->181<!--/n--> snapshots |
| CLI v2 and the Admin API | Setup, experiment creation and start, results refresh, End Experiment, flag descriptions | [`flagsmith/`](flagsmith/setup.sh), [the commands](docs/flagsmith-in-depth.md#exact-cli-v2-commands) | every experiment call scripted |
| Flag descriptions | `agent_routing`'s description records each registration hash and decision, so the flag points back to this repository | [D31](DECISIONS.md#d31-experiment-3-decided-and-rolled-out-by-the-same-script-the-winner-made-the-flags-value-again) | three decisions recorded |
| Environment webhooks | HMAC-signed flag changes into the site's Worker; `site_notice` and `agent_routing` drive the site live | [`board/worker/src/flags.ts`](board/worker/src/flags.ts) | [flag history](https://forkbill.prashantthakur.dev/flags/history) |
| Python and Node SDKs, OpenFeature, Edge Proxy | The kit runs the same loop in remote, local, Edge Proxy and OpenFeature modes | [`kit/forkbill/`](kit/forkbill/__init__.py), [`kit/ts/`](kit/ts/README.md) | examples 01, 02, 05 and 09 |
| Self-hosted Flagsmith with Experimentation | Flagsmith 2.295.2 in Docker Compose, the Track 03 starter | [`selfhost/`](selfhost/README.md) | cold start in [the log](docs/self-hosted-starter/quickstart-cold.txt) |
| Terraform provider | Flags as code with a read-only drift check | [`infra/flagsmith/`](infra/flagsmith/README.md) | checked with `terraform plan`, never applied mid-run |
| Feature health | A reporter for the infra-error rate and spend, built and tested, not connected during the runs | [`runner/health.py`](runner/health.py) | |
| The Admin API from an agent | `forkbill-mcp`: results, the rule, a proposal and an approval-gated End Experiment | [`kit/mcp/`](kit/mcp/README.md) | a person-approved run |
| The CLI from an agent | The Flagsmith skill, from setup to an archived flag | [`skills/`](skills/README.md) | <!--n:skill.whole_job:int-->4,675<!--/n--> tokens for the whole job |

Why Flagsmith fits this job:

- It is open source ([BSD-3-Clause](https://github.com/Flagsmith/flagsmith), 10,540 GitHub stars when checked on 29 November 2026) and runs as SaaS, private cloud or [self-hosted](https://flagsmith.com/on-premises-and-private-cloud-hosting), so the same experiment runs on Flagsmith Cloud and on the Track 03 starter.
- Its [Edge API](https://docs.flagsmith.com/performance/edge-api) is "replicated across 8 AWS regions, with latency-based routing and global failover"; reading a task's arm took <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.060<!--/n-->% of the task's time.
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


### In depth

Each Flagsmith piece in detail, in [docs/flagsmith-in-depth.md](docs/flagsmith-in-depth.md): [flags, variants and keys](docs/flagsmith-in-depth.md#flags-variants-and-keys), [identities and traits](docs/flagsmith-in-depth.md#identities-and-traits), [the exposure point](docs/flagsmith-in-depth.md#the-exposure-point), [metrics and events](docs/flagsmith-in-depth.md#metrics-and-events), [the experiment](docs/flagsmith-in-depth.md#the-experiment), [the kill switch](docs/flagsmith-in-depth.md#kill-switch), [End Experiment and the same-flag rollout](docs/flagsmith-in-depth.md#end-experiment-and-same-flag-rollout), [every CLI v2 command](docs/flagsmith-in-depth.md#exact-cli-v2-commands), [the offline re-derivation](docs/flagsmith-in-depth.md#offline-assignment-re-derivation) and [what else a team would want](docs/flagsmith-in-depth.md#beyond-the-experiment). Reading a task's arm from Flagsmith cost <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.060<!--/n-->% of a median task's time and <!--n:flagsmith_overhead.model_cost_usd:usd2-->$0.00<!--/n--> of model spend ([measured](docs/flagsmith-in-depth.md#what-flagsmith-costs-per-task-measured)). How a task moves through the system, how each experiment was run and decided, and the study's timeline: [docs/architecture.md](docs/architecture.md).

## What we found in Flagsmith along the way

Running a real experiment end to end turned up behaviour worth knowing before you plan one. Each point, with the file where it is recorded or reproduced, is in [docs/flagsmith-in-depth.md](docs/flagsmith-in-depth.md#what-we-found-in-flagsmith-along-the-way).

- No verdict below 50 identities per variant.
- A one-item event buffer can drop the exposure.
- The Edge Proxy's identity endpoint drops the experiment. Filed as [edge-proxy#207](https://github.com/Flagsmith/edge-proxy/issues/207).
- The verdict is a normal approximation on relative lift.
- Experiments are driven through `flagsmith api`.
- End Experiment rolls a variant out by weight.
- Every publish gives feature states new ids.
- The OpenFeature exposure hook covers split traffic only.

## By the numbers

Every figure here is counted from the committed runs and the repository by `make analyse` (key `scale` in [`numbers.json`](analysis/out/numbers.json)); the site's [by-the-numbers page](https://forkbill.prashantthakur.dev/scale) reads the same keys.

<details>
<summary>Every count, and what it counts</summary>

| | |
|---|---|
| Task records across every committed run (pilot, dry runs, experiments, rollout) | <!--n:scale.tasks_run:int-->726<!--/n--> |
| Task attempts, including infra retries | <!--n:scale.task_attempts:int-->730<!--/n--> |
| Test results read by the grader | <!--n:scale.tests_executed:int-->2,548,773<!--/n--> |
| Model calls, each priced | <!--n:scale.model_calls:int-->10,495<!--/n--> |
| Tokens through the models | <!--n:scale.tokens:int-->76,260,635<!--/n--> |
| Model spend | <!--n:spend.total_usd:usd2-->$35.93<!--/n--> |
| Ledger records, hash-chained | <!--n:scale.ledger_records:int-->1,998<!--/n--> |
| Events sent to Flagsmith | <!--n:scale.events_sent:int-->2,366<!--/n--> |
| Flagsmith environment snapshots | <!--n:scale.env_snapshots:int-->181<!--/n--> |
| Planner transcripts and graded patches published | <!--n:scale.transcripts:int-->671<!--/n--> |
| Repositories and languages in experiment 1 | <!--n:scale.repos:int-->67<!--/n--> repositories, <!--n:scale.languages:int-->8<!--/n--> languages |
| Unit tests in the repository (Python and TypeScript) | <!--n:scale.unit_tests:int-->573<!--/n--> |
| Runnable examples, npm packages, tagged registrations | <!--n:scale.examples:int-->12<!--/n--> examples, <!--n:scale.npm_packages:int-->2<!--/n--> packages, <!--n:scale.prereg_tags:int-->8<!--/n--> registrations |

</details>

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

### Experiment `exp4`: the first question on bigger fixes

The same arms, metrics, margin and rule as `exp1`, on bigger fixes the registered stratum had left out: a gold patch of <!--lit-->4 to 6<!--/lit--> files, or <!--lit-->61 to 250<!--/lit--> changed lines, from a pool disjoint from every earlier one. Registered as <!--n:exp4.prereg.tag:str-->prereg-exp4<!--/n--> (sha256 <!--n:exp4.prereg.sha256:hash12-->2f964f357e3c<!--/n-->) before its first task. Its spot runner was reclaimed by AWS during the run; the run was resumed from the laptop's backup, tasks lost in a seven-minute window were retried under the registration's infrastructure rule, and the routing configuration was unchanged across the interruption ([decision log](DECISIONS.md#d36-experiment-4s-runner-was-reclaimed-by-aws-the-run-was-resumed-from-the-laptops-backup)).

| | `control` (all Sonnet) | `lanes_v1` (Haiku on the worker lane) |
|---|---|---|
| Analysed | <!--n:exp4.arms.control.n_analysed:int-->63<!--/n--> | <!--n:exp4.arms.lanes_v1.n_analysed:int-->65<!--/n--> |
| Mean cost per task | <!--n:exp4.arms.control.cost_mean:usd4-->$0.0931<!--/n--> | <!--n:exp4.arms.lanes_v1.cost_mean:usd4-->$0.0544<!--/n--> |
| Solve rate | <!--n:exp4.arms.control.solve_rate:prob1-->34.9%<!--/n--> | <!--n:exp4.arms.lanes_v1.solve_rate:prob1-->35.4%<!--/n--> |
| Cost per solved task | <!--n:exp4.arms.control.cost_per_solve:usd4-->$0.2667<!--/n--> | <!--n:exp4.arms.lanes_v1.cost_per_solve:usd4-->$0.1537<!--/n--> |

- Mean cost per task: <!--n:exp4.delta.cost_mean_pct:pct1-->−41.6%<!--/n-->, bootstrap interval <!--n:exp4.delta.cost_mean_pct_ci.0:pct1-->−56.2%<!--/n--> to <!--n:exp4.delta.cost_mean_pct_ci.1:pct1-->−22.6%<!--/n-->.
- Cost per solved task: <!--n:exp4.delta.cost_per_solve_pct:pct1-->−42.4%<!--/n-->.
- Solve rate: <!--n:exp4.delta.solve_rate_pp:pp1-->+0.5 pp<!--/n-->, posterior interval <!--n:exp4.delta.solve_rate_ci.0:pp1-->−15.8 pp<!--/n--> to <!--n:exp4.delta.solve_rate_ci.1:pp1-->+16.7 pp<!--/n-->. Posterior probability that the drop is within m: <!--n:exp4.delta.p_solve_drop_within_m:prob1-->99.3%<!--/n-->.
- Flagsmith's chance that `lanes_v1` beats control on `task_cost`: <!--n:exp4.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->; `task_solved` reported as losing: <!--n:exp4.flagsmith.guardrail_loss:str-->False<!--/n-->. Sample ratio: p = <!--n:exp4.srm.p:f3-->0.861<!--/n-->, flagged: <!--n:exp4.srm.flag:str-->False<!--/n-->.

Decision by the registered rule: ship <!--n:exp4.decision.ship:str-->lanes_v1<!--/n-->. `analysis/decide.py` ended the Flagsmith experiment with `lanes_v1` as the rollout and wrote the `decision_applied` record into the run's ledger. Bigger fixes cost more in both arms and are solved less often, but the small worker still cut the cost per solved bug substantially, and the solve-rate estimate did not move. The interval is wide, so a small loss on bigger fixes is not ruled out.

### Experiment `exp5`: is the frontier planner needed?

`lanes_v3` puts the small model on the planner lane too, against the rolled-out `lanes_v1` (Sonnet plans, Haiku does the grunt work); the two differ only in `main.model`. Registered as <!--n:exp5.prereg.tag:str-->prereg-exp5<!--/n--> (sha256 <!--n:exp5.prereg.sha256:hash12-->42d3f871c2fa<!--/n-->) before its first task, with an amendment that moved it to its own flag, `agent_routing_exp5`, so it could run alongside the bigger-fix experiment ([decision log](DECISIONS.md#d37-experiment-5-runs-on-its-own-flag-on-a-second-runner-alongside-experiment-4)). Its tasks are the ones the replication ran, reused under the identity prefix `exp5:` so Flagsmith assigned them afresh: the comparison inside the experiment is fair, but it is not a fresh sample, and it is not pooled with the replication.

| | `control` (`lanes_v1`) | `lanes_v3` (Haiku on both lanes) |
|---|---|---|
| Analysed | <!--n:exp5.arms.control.n_analysed:int-->53<!--/n--> | <!--n:exp5.arms.lanes_v3.n_analysed:int-->68<!--/n--> |
| Mean cost per task | <!--n:exp5.arms.control.cost_mean:usd4-->$0.0391<!--/n--> | <!--n:exp5.arms.lanes_v3.cost_mean:usd4-->$0.0132<!--/n--> |
| Solve rate | <!--n:exp5.arms.control.solve_rate:prob1-->60.4%<!--/n--> | <!--n:exp5.arms.lanes_v3.solve_rate:prob1-->51.5%<!--/n--> |
| Cost per solved task | <!--n:exp5.arms.control.cost_per_solve:usd4-->$0.0648<!--/n--> | <!--n:exp5.arms.lanes_v3.cost_per_solve:usd4-->$0.0256<!--/n--> |

- Mean cost per task: <!--n:exp5.delta.cost_mean_pct:pct1-->−66.3%<!--/n-->, bootstrap interval <!--n:exp5.delta.cost_mean_pct_ci.0:pct1-->−77.4%<!--/n--> to <!--n:exp5.delta.cost_mean_pct_ci.1:pct1-->−50.8%<!--/n-->.
- Cost per solved task: <!--n:exp5.delta.cost_per_solve_pct:pct1-->−60.4%<!--/n-->.
- Solve rate: <!--n:exp5.delta.solve_rate_pp:pp1-->−8.9 pp<!--/n-->, posterior interval <!--n:exp5.delta.solve_rate_ci.0:pp1-->−25.7 pp<!--/n--> to <!--n:exp5.delta.solve_rate_ci.1:pp1-->+8.9 pp<!--/n-->. Posterior probability that the drop is within m: <!--n:exp5.delta.p_solve_drop_within_m:prob1-->90.3%<!--/n-->, against a bar of <!--n:exp5.decision.bars.guardrail_posterior:prob1-->90.0%<!--/n-->.
- Flagsmith's chance that `lanes_v3` beats control on `task_cost`: <!--n:exp5.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->; `task_solved` reported as losing: <!--n:exp5.flagsmith.guardrail_loss:str-->False<!--/n-->. Sample ratio: p = <!--n:exp5.srm.p:f3-->0.125<!--/n-->, flagged: <!--n:exp5.srm.flag:str-->False<!--/n-->.

Decision by the registered rule: ship <!--n:exp5.decision.ship:str-->lanes_v3<!--/n-->. `analysis/decide.py` ended the Flagsmith experiment with `lanes_v3` as the rollout on `agent_routing_exp5` and wrote the `decision_applied` record into the run's ledger. Read it with its margin: the solve-rate condition passed by less than a point of probability, the point estimate is a drop of several points, and the interval reaches well below zero. By the registered standard the frontier planner is not needed on these tasks; a team that values each fix more than the money saved per fix would set a tighter margin before running it.

Total model spend across the study: <!--n:spend.total_usd:usd2-->$35.93<!--/n-->.
<!--results:end-->

### Power and method details

The power figures, the margin chosen after the pilot and the harness changes made before registration are in [docs/method-details.md](docs/method-details.md#power-and-what-was-chosen-after-seeing-data).

## Integrity and how to verify

[![reproduce](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/reproduce.yml/badge.svg)](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/reproduce.yml) Every push to the data, analysis or tests re-derives every figure from the raw run logs on a clean GitHub runner and checks all 4,323 values against the committed `numbers.json`, every ledger and all 430 arms ([reproduce runs](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/reproduce.yml)); it also recomputes the headline figures with a short script that does not use the analysis code ([`tools/recompute_headline.py`](tools/recompute_headline.py)).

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

Four things a careful reader will ask about (one extra ledger record, one snapshot without a record, whether anyone else could send events, and Flagsmith's experiment 3 counts) are answered in [docs/method-details.md](docs/method-details.md#four-things-a-careful-reader-will-ask-about).

`verify_ledger` prints the Merkle root; compare it with the one above. The Merkle rule (raw 32-byte leaves, odd node paired with itself) is in [`docs/interfaces.md`](docs/interfaces.md#ledger) and [`integrity/merkle.py`](integrity/merkle.py).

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

### More setup

The environment variables, the cloud path (Flagsmith Cloud and the EC2 runner) and the self-hosted path are in [docs/setup.md](docs/setup.md).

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

<details>
<summary>TypeScript, OpenFeature and the MCP server</summary>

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

</details>

## Examples

[`examples/`](examples/README.md) has twelve runnable examples of the kit. Each was run against a real self-hosted Flagsmith, and what it printed is committed next to it. None needs a Flagsmith Cloud account or a model key: where an agent would work, a simulated task stands in, and every output says so.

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
| [Flagsmith's MCP server and forkbill-mcp](examples/11-flagsmith-mcp-and-forkbill/README.md) | Flagsmith's official MCP server inspects, forkbill-mcp proposes and applies after approval, in one client | [self-hosted run](examples/11-flagsmith-mcp-and-forkbill/output/selfhost/run.txt) |
| [Flag change after approval](examples/12-flag-change-approval/README.md) | `watch_experiment` drafts the rollout when the rule holds; any flag change waits for a person | [e2e-flag-change](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-flag-change.yml) |
| [Real task transcripts](examples/transcripts/README.md) | What the agent did on four experiment 1 tasks: planner steps, worker answers, the graded patch | four rendered transcripts |

The experiment itself ran on [`harness/`](harness/) and [`runner/`](runner/); the kit packages the same loop for other agents, and these examples are where it has been run.

## Background and references

The routing question comes from work on LLM cascades and routers, which send a query to a cheaper model when that model is likely to be good enough ([FrugalGPT](https://arxiv.org/abs/2305.05176), [RouteLLM](https://arxiv.org/abs/2406.18665)), and from the case for reporting an agent's cost next to its accuracy ([Kapoor et al., 2024](https://arxiv.org/abs/2407.01502)).
Tasks are drawn from [SWE-bench-Live](https://arxiv.org/abs/2505.23419), a benchmark of real GitHub issues in the [SWE-bench](https://arxiv.org/abs/2310.06770) format that is refreshed to limit contamination.
The design follows the usual practice for online controlled experiments ([Kohavi, Tang and Xu, 2020](https://doi.org/10.1017/9781108653985)): a guardrail metric, a sample-ratio check ([Fabijan et al., 2019](https://doi.org/10.1145/3292500.3330722)), no stopping on a look at the data ([Johari et al., 2017](https://doi.org/10.1145/3097983.3097992)) and CUPED as a secondary analysis ([Deng et al., 2013](https://doi.org/10.1145/2433396.2433413)).
The hypothesis, metrics and decision rule were registered before the first task ran ([Nosek et al., 2018](https://doi.org/10.1073/pnas.1708274114)).
The run ledger's hash chain and Merkle root are the constructions used for tamper-evident logs ([Haber and Stornetta, 1991](https://doi.org/10.1007/BF00196791); [Crosby and Wallach, 2009](https://www.usenix.org/conference/usenixsecurity09/technical-sessions/presentation/efficient-data-structures-tamper-evident)).
Where each source's method is implemented in this repository, and what it shows on experiment 1: [docs/research-to-code.md](docs/research-to-code.md).

The full list of 36 sources, including the market and platform figures used in [Why it matters](#why-it-matters), each checked against its own page and with a note on what it relates to, is in [docs/references.md](docs/references.md).

## Scope, and how each limit is handled

- **Task scope.** SWE-bench-Live MultiLang tasks in eight languages (C, C++, C#, Go, Java, JavaScript, Rust, TypeScript), in one registered stratum: gold patches of at most 3 files and 60 changed lines, problem statements under 12,000 characters ([D10](DECISIONS.md#d10-final-difficulty-stratum-at-most-3-files-and-60-changed-lines-c-included)). Experiment 4 then asked the same question on bigger fixes (4 to 6 files, or 61 to 250 changed lines) and got the same answer ([results](#experiment-exp4-the-first-question-on-bigger-fixes)); larger changes and Python repositories are outside what was measured.
- **Training-cutoff tiers.** The registration used tasks created after the models' June 2026 training cutoff; the amendment added 80 tasks from March to June 2026. Random assignment spreads both tiers evenly across arms, and they are reported separately, including that on the fresh tier alone the solve-rate guardrail did not clear its bar ([by tier](#by-tier-secondary-not-part-of-the-decision)). Experiment 3 then repeated the result on 121 unused tasks ([D1](DECISIONS.md#d1-task-pools-fresh-tier-for-experiment-1-newest-pre-cutoff-tier-for-the-rest)).
- **Model pair.** Sonnet 5.5 as the frontier model and Haiku 5.5 as the small one, chosen to fit a $100 model budget ([D8](DECISIONS.md#d8-100-total-model-budget-sonnet-55-as-the-frontier-model-smaller-and-easier-pools)). With Opus 5.5 as the planner the price gap to Haiku doubles to 40x; that pair was not run. The models are fields of the flag's JSON value, so another pair is a new variant in Flagsmith, not a code change.
- **Sample size.** The cost question is well powered. The solve-rate guardrail is built to catch large drops (a 20-point margin, fixed before the run), and pooling experiments 1 and 3 brings it to 266 tasks ([power](docs/method-details.md#power-and-what-was-chosen-after-seeing-data)).
- **Prices.** All calls go to the Anthropic API at list prices on one date, from the committed pricing table; re-pricing every run is a change to that one file.
- **Harness design.** The planner has no shell by design (D18), so the grunt work goes through the worker lane that the flag routes.
- **Flagsmith Experimentation is in beta.** Its results response shape is undocumented, so [`analysis/pull_results.py`](analysis/pull_results.py) parses the shape seen on Cloud and saves every raw response for re-checking.
- **Public client key.** The environment's client-side key is in the committed snapshots because the offline re-derivation needs it. Only identities in our ledger enter the analysis, and Flagsmith's per-arm counts and means are compared with the ledger's in the agreement check, which would show any outside traffic.

## Cite

Citation metadata is in [`CITATION.cff`](CITATION.cff); GitHub's "Cite this repository" button reads it. Changes between releases are in [`CHANGELOG.md`](CHANGELOG.md).

## Repo map

<details>
<summary>Every top-level directory and what it holds</summary>

| Path | Contents |
|---|---|
| [`prereg/`](prereg/experiment-1.md) | Registrations, amendment, pilot report, hashes |
| [`DECISIONS.md`](DECISIONS.md) | Every design choice and why (D1 to D38) |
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
