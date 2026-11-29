# Submission text

Paste-ready answers for the Toggle Wars submission form. Every figure is a marker filled from `analysis/out/numbers.json` by `analysis/render_docs.py` and checked by `analysis/check_consistency.py`.

## Project name

Fork in the Bill

## Tracks

All four. One project, judged in each track it enters.

- Track 01: Test Something Real (the main entry)
- Track 02: AI Agents and Feature Flags
- Track 03: Build on Open Source Flagsmith
- Track 04: Flagsmith Agent Skills

## One-line pitch

A pre-registered Flagsmith A/B test on a coding agent's model routing: does a small model on the grunt-work lane cut the dollars spent per solved bug?

## Why it matters

Coding is the largest category of enterprise AI application spend, $34.0B of $77.3B by Menlo Ventures' November 2026 estimate (annualized run rates; Menlo is an investor in Anthropic), agents use "about 4× more tokens than chat interactions" (Anthropic Engineering, June 2025), and 84% of developers use or plan to use AI tools (Stack Overflow Developer Survey 2025). This project measured, on real bug fixes and twice, that moving an agent's grunt work to a small model roughly halves the cost per solved bug, with Flagsmith deciding every task's version in <!--n:flagsmith_overhead.per_task.remote_share_of_median_task_pct:f3-->0.064<!--/n-->% of its time.

## Short description

A coding agent spends most of its tokens on grunt work: searching the repository, reading long files, running tests and reading the logs. We put that choice behind one Flagsmith flag. In `control` a frontier model (Claude Sonnet 5.5) does everything; in `lanes_v1` the grunt-work lane goes to a small model (Claude Haiku 5.5) and the frontier model still plans and writes every edit. Each real SWE-bench-Live bug fix is one Flagsmith identity, and Flagsmith's experiment picks its lane.

The hypothesis, the metrics and the shipping rule were hashed and tagged before the first task ran. On <!--n:exp1.arms.control.n_analysed:int-->76<!--/n--> control and <!--n:exp1.arms.lanes_v1.n_analysed:int-->69<!--/n--> lanes_v1 tasks, cost per solved task went from <!--n:exp1.arms.control.cost_per_solve:usd4-->$0.1753<!--/n--> to <!--n:exp1.arms.lanes_v1.cost_per_solve:usd4-->$0.0837<!--/n--> (<!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->). The solve rate was <!--n:exp1.arms.lanes_v1.solve_rate:prob1-->40.6%<!--/n--> against <!--n:exp1.arms.control.solve_rate:prob1-->44.7%<!--/n-->, a difference of <!--n:exp1.delta.solve_rate_pp:pp1-->−4.2 pp<!--/n--> with an interval from <!--n:exp1.delta.solve_rate_ci.0:pp1-->−19.8 pp<!--/n--> to <!--n:exp1.delta.solve_rate_ci.1:pp1-->+11.8 pp<!--/n-->. So a large drop is ruled out and a small one is not, and on the newest tasks alone (created after the models' training cutoff) the solve-rate check would not have cleared its bar. We say that next to the result everywhere.

The registered rule said ship <!--n:exp1.decision.ship:str-->lanes_v1<!--/n-->. We ended the experiment in Flagsmith with that variant as the rollout decision, and a fresh batch of <!--n:rollout.n:int-->13<!--/n--> tasks ran on the same flag with no code change. A second experiment on the same flag tested letting the small model draft the patch while the frontier model reviews it. It was registered before its first task and lost: cost per task fell, but the solve rate dropped from <!--n:exp2.arms.control.solve_rate:prob1-->62.7%<!--/n--> to <!--n:exp2.arms.lanes_v2.solve_rate:prob1-->50.6%<!--/n-->, so each solved bug cost <!--n:exp2.delta.cost_per_solve_pct:pct1-->+4.8%<!--/n--> more. The registered rule kept the winner of the first experiment, and a small script applied that decision in Flagsmith from the rule's output, so no one picked the result by hand. We publish the loss in full next to the win. A third experiment, registered as a replication, asked the first question again on <!--n:exp3.arms.control.n_analysed:int-->61<!--/n--> control and <!--n:exp3.arms.lanes_v1.n_analysed:int-->60<!--/n--> lanes_v1 tasks no earlier run had used: cost per solved task <!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n-->, solve rate <!--n:exp3.delta.solve_rate_pp:pp1-->−2.4 pp<!--/n-->, Flagsmith's chance to beat control <!--n:exp3.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n-->. The same rule shipped <!--n:exp3.decision.ship:str-->lanes_v1<!--/n--> again and the script rolled it out in Flagsmith.

## How Flagsmith is used

Flagsmith does the work the result depends on. The multivariate flag `agent_routing` carries the whole routing policy as its JSON value, so the two arms differ in one field. Each task is an identity with traits, and the experiment's bucketing assigns its arm; the runner never chooses. The exposure is recorded at the moment the policy is read (`harness/policy.py`), and `task_cost`, `task_solved`, `task_turns` and `task_seconds` go back as events. Flagsmith's results page computes the lift and the chance to beat control, and the registered decision rule reads that verdict: <!--n:exp1.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n--> on `task_cost`. End Experiment then rolled the winner out on the same flag.

Around that core: setup and every experiment call go through the Flagsmith CLI v2; a kill switch flag (`routing_kill`); environment-document snapshots every 15 minutes to show the flag was not touched mid-run; every recorded arm re-derived offline with Flagsmith's own flag-engine (<!--n:integrity.assignment.matched:int-->146<!--/n--> of <!--n:integrity.assignment.checked:int-->146<!--/n--> match); flags described in Terraform with a read-only drift check; a self-hosted Flagsmith path; and a kit, published on npm as `forkbill` and `forkbill-mcp`, so another team can put its own agent's routing behind an experiment the same way.

## Per track: what to look at

**Track 01, Test Something Real.** Cost per solved bug fell by <!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n--> in experiment 1 and by <!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n--> in its registered replication, with Flagsmith's chance to beat control at <!--n:exp1.flagsmith.chance_to_beat_control_cost:prob1-->100.0%<!--/n--> both times and all <!--n:integrity.assignment_total.checked:int-->430<!--/n--> recorded arms re-derived offline with Flagsmith's own engine. Experiment 1 is the one experiment done well: a hypothesis registered and tagged before the first task, two versions of the agent's routing policy behind one multivariate flag, `task_cost` and `task_solved` sent as events from real graded bug fixes, and a result explained with its caveat. Experiment 2 (a follow-up that lost) used the same rule, and experiment 3, a registered replication on unused tasks, gave the same answer as experiment 1 (cost per solved task <!--n:exp3.delta.cost_per_solve_pct:pct1-->−51.7%<!--/n--> against <!--n:exp1.delta.cost_per_solve_pct:pct1-->−52.2%<!--/n-->). README sections "Hypothesis and pre-registration", "Results" (with the replication and the pooled table), "Integrity and how to verify".

**Track 02, AI Agents and Feature Flags.** A person approved a rollout at their own terminal and the agent applied it 1.6 s later, checked from outside; before the approval the apply was refused, and a second apply with the same approval was refused (`examples/10-approval-rollout/output-person/`). `forkbill-mcp` 0.2.1 (npm) is the MCP server over Flagsmith's Admin API behind it; since 0.2.1 the approver is read from the GitHub CLI's login or the OS account, not typed (the recorded run used 0.2.0's text name). By hand, experiment 1's same step took about 2.3 minutes of commands and lookups; through the server the machine's part is about 3 s. An agent reads an experiment's results, applies a decision rule whose hash was registered before the experiment started, proposes the exact End Experiment request, and stops: `apply_rollout` refuses until a person approves that proposal at a terminal (`forkbill-mcp approve <id>`, which refuses piped input) or with a `/approve` comment from an allowed GitHub login. Every step goes into a hash-chained audit log. Recorded against self-hosted Flagsmith with simulated traffic in `examples/10-approval-rollout/`. On experiment 2's and experiment 3's real saved results, the same rule code returns the decisions the study applied. The whole flow is re-run end to end on a clean GitHub runner on every change: https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-approval.yml.

**Track 03, Build on Open Source Flagsmith.** One command, `selfhost/quickstart.sh`, turns a machine with Docker into a working experimentation setup on open-source Flagsmith 2.295.2: Flagsmith with Experimentation, a sample app whose sign-up button is a flag, a pre-registered A/B experiment on simulated visitors, and a local results dashboard that reads Flagsmith's results, applies the registered rule and shows flag changes as the webhook delivers them. From a fresh clone, with the Flagsmith and Postgres images already pulled, it was ready in about three minutes and decided in about five. `--decide` rolls the winner out, `--down` removes everything, and the starter is published on its own as a GitHub template repository with its own CI: https://github.com/Prashant-thakur77/flagsmith-experiment-starter. The Python kit, OpenFeature and the Edge Proxy were re-run against the starter's instance (examples 01, 05 and 09); the TypeScript kit and the MCP server (examples 02, 04 and 10) ran against the same self-hosted Flagsmith stack in their own recorded runs; one finding about the Edge Proxy was reported to Flagsmith (https://github.com/Flagsmith/edge-proxy/issues/207). Walkthrough and evidence: `docs/self-hosted-starter.md`. Every push to the template boots the whole starter on a clean GitHub runner, runs the pre-registered experiment, applies the decision and checks that a new visitor gets the winner (about 4 minutes, green: https://github.com/Prashant-thakur77/flagsmith-experiment-starter/actions/workflows/e2e.yml).

**Track 04, Flagsmith Agent Skills.** The whole Flagsmith job, from an empty instance to the winner rolled out and the flag archived, took <!--n:skill.whole_job:int-->4,675<!--/n--> tokens against <!--n:skill.naive_whole_job:int-->8,178<!--/n--> with plain CLI calls (<!--n:skill.saving_pct:pct1-->−42.8%<!--/n-->). `skills/flagsmith-preregistered-rollout/` takes an agent through a whole Flagsmith job with the CLI: set up the flag, variant and metrics; pre-register the hypothesis and rule (hash, git tag); create and start the experiment; read results with `--jq`; apply the rule; end the experiment and roll the winner out once a person approves the exact plan; verify a fresh identity gets the winner; write a receipt with a cleanup plan, and archive the flag once the code change has merged. Every change is a dry-run plan first, a production environment needs its name typed, and the flag's state is saved for a one-command rollback. The recorded demo on self-hosted Flagsmith took <!--n:skill.whole_job:int-->4,675<!--/n--> tokens for the whole job against <!--n:skill.naive_whole_job:int-->8,178<!--/n--> with plain CLI calls and full JSON. The demo is a script that runs the skill's commands in order with an operator answering each gate. The skill's whole job is re-run end to end on a clean GitHub runner on every change, every step checked against the recorded demo: https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-skill.yml.

## Links

- Repository: https://github.com/Prashant-thakur77/fork-in-the-bill
- Live site and board: https://forkbill.prashantthakur.dev
- Demo video: https://youtu.be/_nuckVRoLUo
- npm: https://www.npmjs.com/package/forkbill-mcp and https://www.npmjs.com/package/forkbill
- Agent skill: https://github.com/Prashant-thakur77/fork-in-the-bill/tree/main/skills/flagsmith-preregistered-rollout
- Paper (PDF): https://github.com/Prashant-thakur77/fork-in-the-bill/blob/main/docs/paper.pdf
- Releases: https://github.com/Prashant-thakur77/fork-in-the-bill/releases

## Team

CoffeeAndToggle
