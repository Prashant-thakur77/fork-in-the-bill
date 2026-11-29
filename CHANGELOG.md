# Changelog

Notable changes to this project, newest first. Versions are git tags. Result figures are deliberately left out of this file: they live in `analysis/out/numbers.json` and the documents filled from it.

## [1.2.0] - 2026-11-30

### Added

- Experiment 4: experiment 1's question on 200 bigger fixes (4 to 6 files, or 61 to 250 changed lines). The registered rule shipped `lanes_v1` again; applied in Flagsmith by `analysis/decide.py`, and the `lanes_v1` policy restored as the flag's own value. The run survived a spot termination and was resumed from a backup (D36); the worker now skips tasks already finished in a run. Run data, transcripts, analysis, README and paper sections.

## [1.1.0] - 2026-11-30

### Added

- Experiment 5: is the frontier planner needed? `lanes_v3` (Haiku on both lanes) against the rolled-out `lanes_v1`, on experiment 3's tasks reused under the identity prefix `exp5:`, on its own flag `agent_routing_exp5` beside experiment 4 (amendment 1). The registered rule shipped `lanes_v3`, its solve-rate condition cleared narrowly; applied in Flagsmith by `analysis/decide.py`. Run data, transcripts, analysis, README and paper sections.
- Per-run `--routing-flag` and `--identity-prefix` worker settings, recorded in `meta.json` and read by the assignment check, the routing digest and `decide.py`; an optional second runner in Terraform.
- Site experiment 1: a live A/B test on the site's real visitors. The home page's main button is the flag `site_home_cta` (`control` "Open the board", `use_it` "Use it on your agent"); the Worker assigns each browser an anonymous identity, serves the prerendered page for its arm and sends the exposure and the first click (`site_hero_click`) to Flagsmith experiment 3094. Registered before it started (`prereg/experiment-site-1.md`, tag `prereg-site1`), decided by `flagsmith/site_decide.sh` (D38).
- The flag hygiene skill's pull request path: `sites.sh` lists the code sites of a fully rolled-out flag, the agent removes the dead branch, `pr.sh` opens the pull request with `gh` behind the same approval gate, and the flag is archived once the pull request is merged. Demo, e2e workflow and a real agent run re-recorded.
- Experiments 4 (bigger fixes) and 5 (Haiku on both lanes, `lanes_v3`) registered before their first task (tags `prereg-exp4`, `prereg-exp5`).
- A second Agent Skill, `flagsmith-flag-hygiene` (`skills/flagsmith-flag-hygiene/`): inventory every flag with `git grep` evidence, archive the stale ones after an approved plan, verify, receipt, one-command unarchive. Same gate as the rollout skill (plan id, typed production name, change requests respected). A demo on self-hosted Flagsmith with eight flags and token counts, a real agent run (Claude Haiku 5.5), unit tests in `tests/unit/test_flag_hygiene.py`, and the `e2e-skill-hygiene` workflow. The Claude Code plugin carries it, with the copy-drift test covering both skills.
- `forkbill-mcp` 0.3.0: approval-gated flag changes and a watch. `propose_flag_change` writes a proposal to turn a feature on or off, set its value or its variant weights, with the state read from Flagsmith, the exact Admin API request and what is served afterwards; `apply_flag_change` sends it only after a person approves that exact proposal with `forkbill-mcp approve <id>`, refuses if the flag changed after the proposal, reads it back and returns a receipt. An environment listed in `FORKBILL_PROTECTED_ENVIRONMENTS` also needs its name typed at approval. `watch_experiment` polls an experiment's results (every 6 minutes by default, at least 5 with refresh) and writes the rollout proposal the first time the registered rule holds; it never applies. Example 12 runs both against self-hosted Flagsmith, and the `e2e-flag-change` workflow runs it on a clean runner. The Claude Code plugin pins 0.3.0.
- The self-hosted starter on Kubernetes: `selfhost/k8s/up.sh` creates a kind cluster, installs Flagsmith 2.295.2 from Flagsmith's official Helm chart (`flagsmith/flagsmith` 0.85.0, `selfhost/k8s/values.yaml`) with the task processor, Postgres and Experimentation, and runs the starter's pre-registered experiment to an outcome; `--decide` applies it and `down.sh` removes everything. `selfhost/bootstrap.sh` takes `SELFHOST_RUNTIME=k8s`. The `e2e-k8s` workflow runs it on a clean runner with the flagsmith-decision Action.
- Example 11: Flagsmith's official MCP server and forkbill-mcp in one client. Read-only on the study's Flagsmith Cloud project, and the whole flow on self-hosted Flagsmith (Flagsmith's server inspects and reads back, forkbill-mcp registers, proposes and applies after approval), run by the `e2e-two-servers` workflow. The Claude Code plugin now also starts Flagsmith's MCP server (`https://mcp.flagsmith.com`, or `FLAGSMITH_MCP_URL`).
- `forkbill-mcp` 0.2.1: `approve` no longer takes a typed name. The approver is read from the GitHub CLI's signed-in login (`github:<login>`) or else the OS account (`os:<user>@<host>`); `--identity github` requires the first, and `FORKBILL_APPROVERS` limits terminal approvals to those logins. `--as` is refused. Example 10's README compares the by-hand step of experiment 1 with the server, from the study's records.
- A Claude Code plugin, `flagsmith-experiments` 0.1.0 (`plugins/flagsmith-experiments/`), and a marketplace at `.claude-plugin/marketplace.json`: `/plugin marketplace add Prashant-thakur77/fork-in-the-bill`, then `/plugin install flagsmith-experiments@fork-in-the-bill`, installs `forkbill-mcp` 0.2.1 (through `npx`, with its variables passed through from the environment and no values in the file) and the `flagsmith-preregistered-rollout` skill. `tests/unit/test_claude_plugin.py` fails if the plugin's copy of the skill drifts from `skills/flagsmith-preregistered-rollout/`.
- A real agent run of the Track 04 skill (`skills/flagsmith-preregistered-rollout/agent-run/`): Claude Sonnet 5.5 with SKILL.md and an allowlisted `bash` tool did the whole job on self-hosted Flagsmith, with the API's own token counts per call (`skill_agent_run` in `numbers.json`, D34). The failed first attempt is kept.
- `analysis/flag_latency.py`: times how long Flagsmith takes to give a task its arm (environment flags, one identity with traits through the SDK, local evaluation with the flag-engine) and checks that local and remote evaluation agree; `flagsmith_overhead` in `numbers.json` sets it against the committed tasks' duration and cost (D33).
- `integrity.assignment_total` in `numbers.json`: the offline re-derivation summed over every committed run.
- Market and platform sources in `docs/references.md` (section 11), each with the exact line used.

### Changed

- The README leads with the figures at a glance, why the question matters (with cited market and adoption figures), what makes the project different, and a criterion-by-criterion case for each of the four tracks. A new "Flagsmith at the core" table lists every Flagsmith feature used, where it is in the code and its evidence, and a diagram shows how Flagsmith connects to the rest of the stack.
- The submission text opens with why it matters and leads each track with its strongest evidence.

## [1.0.0] - 2026-11-29

### Added

- Experiment 3's run records, transcripts, environment snapshots, raw Flagsmith results and analysis: the registered replication of experiment 1 on unused tasks. The registered rule shipped `lanes_v1` again, and `analysis/decide.py` ended the Flagsmith experiment with that rollout (D31).
- Pooled estimates across experiments 1 and 3, labelled secondary as the registration said (`replication` in `numbers.json`), and the chart `analysis/charts/replication.png`.
- Experiment 3 in the README, the paper (a new section 8), the deck, the submission text, the site and the film.
- Example 10 recorded a second time with a person approving: `APPROVER=<name> run.sh` stops at the approval step, and `approve.sh` shows the proposal at the person's own terminal and records the session (`examples/10-approval-rollout/output-person/`).
- A routing-only hash of every environment snapshot (`routing_config_distinct_hashes`), so a change to an unrelated flag no longer reads as a change to the experiment (D32).
- The kit's decision code checked on Flagsmith's saved experiment 3 results, against the decision that was applied.
- `make exp3` and `make site-deploy`; experiment 3 and the pooled block in the release notes.

### Changed

- The `lanes_v1` policy is again the flag's own value, with the variant weights at 0, so the environment-level reading and the routing badge match what every identity receives (D31).
- The README's command list no longer folds the rest of the page on GitHub; the replication's scope (older tasks only), the ledger hash rule, the self-hosted cold start and the Track 02 approval record are stated more exactly.
- The site reads its Flagsmith flags again after a build had dropped the API address, and the waitlist offers the write-up of all three experiments.

## [0.4.0] - 2026-11-28

### Added

- Track 03: `selfhost/quickstart.sh`, a one-command experimentation starter for self-hosted Flagsmith (a sample app on a flag, a pre-registered experiment on simulated visitors, a local results dashboard fed by Flagsmith's results and webhook, `--decide`, `--down`, an export script and a smoke test), documented with a verified cold start in `docs/self-hosted-starter.md`.
- Track 04: `skills/flagsmith-preregistered-rollout/`, an Agent Skill that takes an agent through a whole Flagsmith job with the CLI, from a pre-registered experiment to the winner rolled out and the flag cleaned up, with dry-run plans, production confirmation, change-request refusal and a one-command rollback, plus a recorded demo and token counts (`skill` in `numbers.json`).
- Experiment 3's registration (`prereg/experiment-3.md`, tag `prereg-exp3`): a replication of experiment 1 on 183 unused tasks, and the `exp3` pool.
- The site reads two Flagsmith flags live (`site_notice`, `agent_routing`) through cached Worker routes, pushes changes from the webhook, serves a routing badge, and adds a savings calculator, a figure-provenance switch and a four-track overview.
- `forkbill-mcp` 0.2.0: five tools that end an experiment with a person in the middle. `register_decision_rule` records a rule file's SHA-256 while the experiment is still `created`; `get_experiment_results` summarises Flagsmith's results per metric; `evaluate_decision_rule` applies the registered rule (and refuses any other file); `propose_rollout` writes the exact End Experiment request and sends nothing; `apply_rollout` sends it only with a valid approval for that exact proposal, then reads the experiment and the flag back. A person approves with `forkbill-mcp approve <proposal-id>` at a terminal (HMAC-signed, expiring, single use; refused when stdin is not a TTY) or, optionally, with a `/approve <proposal-id>` comment by an allowed GitHub login. Every step goes into a hash-chained audit log; `forkbill-mcp verify-log` checks it. The README states what the approval step prevents and what it does not.
- `forkbill` 0.2.0: `Ledger`, `verifyLedger` and `canonicalJson`, the repository's ledger format in TypeScript, byte for byte compatible with `integrity/ledger.py` and tested in both directions; `parseDecisionRule`, `summarizeResults` and `evaluateDecisionRule` for a written decision rule on Flagsmith's results.
- `examples/10-approval-rollout`: the whole flow against a self-hosted Flagsmith with simulated traffic, driven over stdio by a scripted client, with the terminal approval recorded.

- Experiment 2's run records, transcripts, analysis and result: the draft-review worker role (`lanes_v2`) lost to the rolled-out `lanes_v1` by the registered rule, a negative result published in full.
- `analysis/decide.py`: applies the registered decision rule in Flagsmith (End Experiment with the rule's rollout decision) after checking the registration hash and the experiment's status, and records the call in the run ledger.
- Four secondary analyses, added after experiment 1 had ended and been decided (D29). None was registered and none changes a decision; each runs for experiment 2 as soon as `runs/exp2` is committed.
  - Always-valid p-values (`analysis/always_valid.py`): a mixture sequential probability ratio test replayed in the order tasks finished, for mean cost and for solve rate, with its mixing scale fixed from the pilot runs alone. Chart `analysis/charts/<exp>-always-valid.png`.
  - Every arm on one cost-accuracy plane (`analysis/frontier.py`): the pilot arms, both arms of each experiment and the rollout batch, with bootstrap intervals on both axes and the Pareto frontier marked. Chart `analysis/charts/frontier.png`.
  - Merkle inclusion proofs (`inclusion_proof` and `verify_inclusion` in `integrity/merkle.py`), a command that prints and checks one record's proof (`python -m integrity.prove`), and every record's proof as JSON in `analysis/out/proofs/` for the site.
  - A specification curve (`analysis/multiverse.py`) over task set, repeated attempt, cost statistic, solve-rate prior and cost outliers. Chart `analysis/charts/<exp>-specification-curve.png`.
- `numbers.json` keys for those analyses (`<exp>.secondary`, `frontier`, `integrity.proofs`), plus per-arm worker and planner cost (`delegate_cost_mean`, `main_cost_mean`), list prices for the two models (`pricing`), cost per 1,000 solved tasks (`projection`) and counts of the work done (`scale`), all documented in `docs/interfaces.md`.
- A results section for each new analysis in `analysis/results.md`, a robustness subsection in the paper, and a README section that maps each source in `docs/references.md` to the code that implements it.
- The `p3` number format for p-values, in `analysis/render_docs.py` and the board's formatter.

## [0.3.0] - 2026-11-27

### Added

- npm packages published: `forkbill` 0.1.0 (the TypeScript kit) and `forkbill-mcp` 0.1.0 (the MCP server).
- `examples/`: nine runnable examples, each run against a self-hosted Flagsmith with its real output committed (quickstarts in Python and TypeScript, a full experiment, an MCP session, OpenFeature, the kill switch, offline verification, the CI check and a comparison of evaluation modes).
- The planner transcript and graded patch of every task attempt in experiment 1 and the rollout (`runs/<exp>/transcripts/`), four of them rendered in `examples/transcripts/` by `tools/render_transcript.py`.
- `docs/references.md`, a checked list of the sources for the methods used, linked from the README and the paper.
- Site: the decided result on the home page with the fresh-tier caveat, a live board for the running experiment with a batch switcher, pages for experiment 2, the rollout, the paper, questions, a use-it guide and an in-browser ledger check, a full-screen menu, an updates sign-up, and Flagsmith dashboard screenshots.
- README: the result, Flagsmith's role and the verification commands on the first screen, a table for judges, and a section on what the experiment showed about running Flagsmith experiments.
- TypeScript kit: the bucketing code, offline re-derivation of assignments, a strict failure mode and a shared event sender.
- `forkbill-mcp`, an MCP server with tests. The TypeScript kit package is renamed `forkbill`, and both build in one npm workspace under `kit/`.
- Release workflow (`.github/workflows/release.yml`). On a `v*` tag it re-runs the consistency gate, the registration hash check and the ledger and assignment verification, re-derives `numbers.json` from the run logs and compares it with the committed file, builds the PDFs and the Parquet export, writes `SHA256SUMS`, attests build provenance for every asset and publishes the release. A manual dry run builds everything and publishes nothing.
- Release notes generated from `numbers.json` by `tools/release_notes.py`, using the formatter that fills the README and the paper.
- `tools/compare_numbers.py`, which compares a re-derived `numbers.json` with the committed one, value by value.
- A composite action, `.github/actions/verify-run`, that verifies the ledger and the assignments of a run directory and writes the Merkle root to the job summary. CI and the release workflow use it, and another repository can call it on its own run directory.
- A devcontainer with Python, uv and Node 22, so the verification and the analysis run in a codespace without keys.
- `docs/reproduce.md`, a walk from clone to verified ledgers and re-derived numbers, with the output to expect.
- `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `CITATION.cff`, issue forms for bugs and replication reports, and a pull request template.
- `.editorconfig` and `.gitattributes`. Run logs and lockfiles are marked as generated, and text files check out with LF so the registration hashes hold on every platform.
- CI checks that relative links in the Markdown files resolve (`tools/check_links.py`) and that `prereg/HASHES.txt` verifies.

### Fixed

- `make setup` now installs the optional extras, so `make check` passes straight after it. Without them the type checker could not resolve the OpenFeature imports.
- `docs/interfaces.md` lists the run directory as the runner writes it: snapshots are in `env/`, and `meta.json` has `force_policy`.
- The secret scan allows the public client-side key inside committed environment snapshots, and nothing else there (`.gitleaks.toml`, D28).
- The self-hosted bootstrap generates any missing secret when its settings file already exists, and the demo counts stored events from the events table.
- The analysis finds the power tables when it writes to another directory.
- The README's End Experiment command uses the form the API accepts.

### Removed

- The manual kit demo workflow, which the examples replace.

## [0.2.0] - 2026-11-27

### Added

- The rollout batch: after End Experiment, the experiment 1 winner became the value of `agent_routing`, and a fresh batch ran on the same flag with no code change. Its records and ledger are in `runs/rollout/`.
- Results by tier (fresh and pre-cutoff tasks) as a secondary analysis, with the fresh-tier solve-rate caveat stated in the README, the paper and the deck.
- Pre-registration of experiment 2 (tag `prereg-exp2`), the `lanes_v2` variant and its dry run records.
- Decision and progress records for the experiment 1 decision, the rollout and the experiment 2 setup.
- Flagsmith dashboard screenshots in the README.
- Site: a split lab, a guess on the worker share, pilot stakes in the rollout preview, roadside props on the section signs, and a replay link when the live numbers cannot be reached.

### Changed

- Power is read at the registered sample size.
- `flagsmith/create_experiment.sh` checks the experiment's control against the environment's value of the flag instead of the project default, because after a rollout the winner is the environment value.
- Site: experiment 1 is read by name, hashes are shown in full, both lanes stay on the road, and the junction vehicles were redrawn.

### Fixed

- Secret scanning allows exactly the client-side environment key inside committed environment snapshots, and decision D28 records why that key is published.
- Site: contrast of the hash step on the why-Flagsmith page, split counts that disappeared, and the phone headline and method stamp layout.

## [0.1.0] - 2026-11-27

### Added

- Agent harness with two lanes: a planner that has no shell and a worker that runs every command, each lane on its own model, with cost accounting and hard spend caps.
- Queue worker that runs, grades and records tasks, with periodic reaping of expired leases.
- Task selection, validation and grading against published task images, with seeded, disjoint pools.
- Flagsmith setup through the CLI: flags, the keyed variant, metrics and the experiment; an exposure event per task; a kill switch; feature health reporting; flags described as Terraform with a drift check.
- Hash-chained run ledger with a Merkle root over completed tasks, environment snapshots during a run, and an offline check that recomputes every assignment with Flagsmith's flag engine.
- Analysis pipeline: Parquet conversion, bootstrap and posterior statistics, power simulation, charts, document rendering from `numbers.json`, and a consistency gate that fails on any stale or bare figure.
- Pilot runs, the pilot report and the power analysis; pre-registration of experiment 1 (tag `prereg-exp1`) and amendment 1 (tag `prereg-exp1-amend1`).
- Experiment 1: run records, environment snapshots, Flagsmith results, analysis and charts. An `exp2b` pool so experiment 2 can reach its planned size.
- The `forkbill` kit for Python and TypeScript, with remote evaluation, local evaluation, Edge Proxy and OpenFeature modes, and a self-hosted Flagsmith demo.
- Live board and site on one domain: a worker with signed ingest, a database and server-sent events, signed Flagsmith webhooks for flag changes, and the prerendered pages.
- README, the experiment 1 paper, the deck, and a PDF builder behind `make docs`.
- Terraform for the runner VM, tracing, CI (lint, types, tests, consistency gate, ledger and assignment verification, secret scanning, board and kit builds) and a manual kit demo workflow.
- MIT licence.

### Fixed

- Flagsmith events are flushed one at a time, so an exposure cannot be dropped.
- JSONL is split on newlines only, so U+0085 in a test name cannot break a record.
- Malformed tool arguments are returned to the model as tool errors.
- The graded patch includes files the agent creates and is measured from the container's starting state.
- Flagsmith results are parsed in the shape the API returns.

[1.2.0]: https://github.com/Prashant-thakur77/fork-in-the-bill/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Prashant-thakur77/fork-in-the-bill/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Prashant-thakur77/fork-in-the-bill/compare/v0.4.0...v1.0.0
[0.4.0]: https://github.com/Prashant-thakur77/fork-in-the-bill/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/Prashant-thakur77/fork-in-the-bill/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/Prashant-thakur77/fork-in-the-bill/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/Prashant-thakur77/fork-in-the-bill/releases/tag/v0.1.0
