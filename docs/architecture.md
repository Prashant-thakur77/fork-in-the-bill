# Architecture

How the parts fit together, one task step by step, how each experiment was run and decided, and the study's timeline. The overview diagram is in the [README](../README.md#how-flagsmith-combines-with-the-rest).

[![The live site's home page](img/site-home.png)](https://forkbill.prashantthakur.dev)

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

## One task, step by step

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

## How the experiment was run and decided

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

## Timeline of the study (UTC, from tags, ledgers and DECISIONS.md)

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

## Technology map

Every layer and its technology is listed under [How Flagsmith combines with the rest](../README.md#how-flagsmith-combines-with-the-rest).
