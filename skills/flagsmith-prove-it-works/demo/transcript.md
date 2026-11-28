# Demo run: flagsmith-prove-it-works

Self-hosted Flagsmith with Experimentation (flagsmith version v2.0.0), started 2026-11-28T20:16:25Z.
Every command below is one the agent runs from the app repository, with its full output.
The environment key is shown as `<env>`. The operator set
`FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo`, so this run treats the environment as production:
every change needs the plan id the human approved and the environment's name typed by them.

### 1. Inspect

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/inspect.sh experiments/agent-routing agent_routing --events task_cost,task_solved
{"api":"http://localhost:8047","project":"1","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","auth":"master","warehouse":["connected"],"flag":null,"experiments":[],"files_mentioning":{"agent_routing":2,"task_cost":1,"task_solved":1}}
```

exit 0

### 2a. Flag, keyed variant, metrics: the plan (dry run)

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/setup.sh experiments/agent-routing agent_routing --control @config/control.json --variant lanes_v1=@config/lanes_v1.json --metric task_cost:mean:down:decrease --metric task_solved:occurrence:up:not_decrease
{"approval_needed":true,"step":"setup","plan_id":"7862f8b124ce","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): create flag agent_routing, enabled, serving its control value {\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonne... to everyone; add keyed variant lanes_v1 at weight 0 (nobody gets it yet); create metric task_cost (mean of event task_cost, down is better); create metric task_solved (occurrence of event task_solved, up is better).","sends":["flagsmith feature create agent_routing --value @config/control.json --enabled","flagsmith feature variant add agent_routing --key lanes_v1 --value @config/lanes_v1.json --weight 0","flagsmith api <env>/experiment-metrics/ -X POST {\"name\":\"task_cost\",\"aggregation\":\"mean\",\"direction\":\"down\"}","flagsmith api <env>/experiment-metrics/ -X POST {\"name\":\"task_solved\",\"aggregation\":\"occurrence\",\"direction\":\"up\"}"],"approve_with":"setup.sh experiments/agent-routing --approve 7862f8b124ce --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**The agent shows `will` and `sends` to the human and asks. The human (the demo operator) answers yes to plan `7862f8b124ce` and types the environment's name, `Demo`.**

### 2b. Flag, keyed variant, metrics: approved

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/setup.sh experiments/agent-routing agent_routing --control @config/control.json --variant lanes_v1=@config/lanes_v1.json --metric task_cost:mean:down:decrease --metric task_solved:occurrence:up:not_decrease --approve 7862f8b124ce --by 'demo operator' --confirm-env Demo
{"flag":"created 1","variants":{"lanes_v1":"created 1"},"metrics":{"task_cost":"created 1","task_solved":"created 2"}}
```

exit 0

### 3. Pre-register (hash + git commit and tag)

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/prereg.sh experiments/agent-routing --name 'lanes_v1 delegate routing vs control (simulated traffic)' --hypothesis 'Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).' --ship lanes_v1 --primary task_cost:0.95 --guardrail task_solved:0.05 --min-n 50 --git
{"prereg":"experiments/agent-routing/prereg.md","sha256":"0f2375d74705a991ee725ceb3c56b8a155d17706e689e40f06f3b3f17d413d97","git":{"commit":"f92ea54","tag":"prereg-agent_routing-0f2375d7"}}
```

exit 0

### 4a. Create and start: the plan (dry run)

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/start.sh experiments/agent-routing
{"approval_needed":true,"step":"start","plan_id":"72390b1073c3","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): start experiment \"lanes_v1 delegate routing vs control (simulated traffic)\" on flag agent_routing. 50% of identities get variant lanes_v1 ({\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonn...), the rest keep control; metrics task_cost (decrease), task_solved (not_decrease). The flag is locked while it runs. To stop it early: rollback.sh experiments/agent-routing (ends it with control).","sends":["flagsmith api <env>/experiments/ -X POST --input <body in plan-start.json>","flagsmith api <env>/experiments/<new id>/start/ -X POST"],"approve_with":"start.sh experiments/agent-routing --approve 72390b1073c3 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**The agent shows `will` and `sends` to the human and asks. The human (the demo operator) answers yes to plan `72390b1073c3` and types the environment's name, `Demo`.**

### 4b. Create and start: approved

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/start.sh experiments/agent-routing --approve 72390b1073c3 --by 'demo operator' --confirm-env Demo
{"id":1,"prereg_in_hypothesis":true,"started_at":"2026-11-28T20:16:37.860783Z","status":"running","split":{"control":50,"lanes_v1":50}}
```

exit 0

### 5a. Progress before any traffic

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/status.sh experiments/agent-routing
{"status":"running","as_of":null,"n":null,"srm_p":null,"metrics":{}}
```

exit 0

### 6a. Apply the rule (too early)

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/decide.sh experiments/agent-routing
{"verdict":"wait","ship":null,"checks":["n control 0 (need >= 50): no","n lanes_v1 0 (need >= 50): no","task_cost chance null (need >= 0.95): no","task_solved chance null (need >= 0.05): no","srm_p null (need null or >= 0.01): ok"],"prereg_git":"tag prereg-agent_routing-0f2375d7 (commit f92ea54) holds this file and predates the start: ok"}
```

exit 0

**Simulated traffic (not part of the skill, not counted):** `forkbill demo --n 200 --prefix skill --flag agent_routing` plays 200 identities through the Flagsmith Python SDK. No model is called.

Simulator summary (its own arithmetic): `{"control":{"n":99,"cost_mean":0.4881,"solve_rate":0.3636},"lanes_v1":{"n":101,"cost_mean":0.3299,"solve_rate":0.4851}}`

### 5b. Progress after traffic

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/status.sh experiments/agent-routing --refresh
{"status":"running","as_of":"2026-11-28T20:16:53.091670Z","refresh":{"exposures":"accepted","results":"accepted"},"n":{"control":99,"lanes_v1":101},"srm_p":null,"metrics":{"task_cost":{"lanes_v1":{"ctw":1,"lift":-0.324}},"task_solved":{"lanes_v1":{"ctw":0.931,"lift":0.334}}}}
```

exit 0

### 6b. Apply the rule

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/decide.sh experiments/agent-routing
{"verdict":"ship","ship":"lanes_v1","checks":["n control 99 (need >= 50): ok","n lanes_v1 101 (need >= 50): ok","task_cost chance 1 (need >= 0.95): ok","task_solved chance 0.931 (need >= 0.05): ok","srm_p null (need null or >= 0.01): ok"],"prereg_git":"tag prereg-agent_routing-0f2375d7 (commit f92ea54) holds this file and predates the start: ok"}
```

exit 0

### 7a. End with the rollout decision: the plan (dry run)

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/end.sh experiments/agent-routing
{"approval_needed":true,"step":"end","plan_id":"e5ec3519a0ea","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): end experiment 1 \"lanes_v1 delegate routing vs control (simulated traffic)\" and serve variant lanes_v1 of flag agent_routing ({\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonn...) for every identity: its weight becomes 100% (the flag's own value stays control). The experiment's targeting is removed. Undo afterwards: rollback.sh experiments/agent-routing.","sends":["flagsmith api <env>/experiments/1/complete/ -X POST -F rollout_decision=variant -F rollout_variant=1"],"approve_with":"end.sh experiments/agent-routing --approve e5ec3519a0ea --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**The agent shows `will` and `sends` to the human and asks. The human answers yes to plan `e5ec3519a0ea`. The agent first passes the approval without the typed environment name:**

### 7b. Approval without the typed name is refused

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/end.sh experiments/agent-routing --approve e5ec3519a0ea --by 'demo operator'
refused: environment "Demo" counts as production (FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it); --confirm-env must be its name, typed by the person approving
```

exit 13

**The human types the environment's name, `Demo`.**

### 7c. End with the rollout decision and verify: approved

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/end.sh experiments/agent-routing --approve e5ec3519a0ea --by 'demo operator' --confirm-env Demo
{"ended":{"ended_at":"2026-11-28T20:17:01.631092Z","rollout_decision":"variant","rollout_variant":1,"status":"completed"},"verify":{"ok":true,"serves":"lanes_v1","enabled":true,"weights":{"lanes_v1":100},"fresh_identity":{"id":"verify-20261128201702-311251","variant":"lanes_v1","reason":"SPLIT; weight=100.0","value_matches":true}},"undo":"rollback.sh experiments/agent-routing"}
```

exit 0

### 8. Receipt

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/receipt.sh experiments/agent-routing && git add experiments/agent-routing && git commit -q -m 'Experiment receipt: agent_routing' && git log --oneline -3
{"receipt":"experiments/agent-routing/receipt.md","calls":73}
d75d6dc Experiment receipt: agent_routing
f92ea54 Pre-register experiment: lanes_v1 delegate routing vs control (simulated traffic)
d187773 App with the skill installed
```

exit 0

### 9. The one-command rollback is ready (dry run only; not approved, nothing changes)

```console
$ .agents/skills/flagsmith-prove-it-works/scripts/rollback.sh experiments/agent-routing
{"approval_needed":true,"step":"rollback","plan_id":"1c312b7796c9","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): put flag agent_routing back as it was before the rollout (saved 2026-11-28T20:17:01Z): weights lanes_v1=0, enabled. Every identity gets the control value again.","sends":["flagsmith flag update agent_routing --weight lanes_v1=0 --enable --yes"],"approve_with":"rollback.sh experiments/agent-routing --approve 1c312b7796c9 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

