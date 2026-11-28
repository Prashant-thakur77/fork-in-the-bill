# Demo run: flagsmith-preregistered-rollout

Self-hosted Flagsmith with Experimentation (flagsmith version v2.0.0), started 2026-11-28T21:11:23Z.
This is not an agent session. `run-demo.sh`, a script, ran SKILL.md's commands in order
from the app repository, and the operator answered each gate; every command and its full
output are below. The environment key is shown as `<env>`. The operator set
`FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo`, so this run treats the environment as production:
every change needs the plan id the operator approved and the environment's name typed.

### 1. Inspect

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/inspect.sh experiments/agent-routing agent_routing --events task_cost,task_solved
{"api":"http://localhost:8047","project":"1","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","auth":"master","warehouse":["connected"],"flag":null,"experiments":[],"files_mentioning":{"agent_routing":2,"task_cost":1,"task_solved":1}}
```

exit 0

### 2a. Flag, keyed variant, metrics: the plan (dry run)

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/setup.sh experiments/agent-routing agent_routing --control @config/control.json --variant lanes_v1=@config/lanes_v1.json --metric task_cost:mean:down:decrease --metric task_solved:occurrence:up:not_decrease
{"approval_needed":true,"step":"setup","plan_id":"7862f8b124ce","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): create flag agent_routing, enabled, serving its control value {\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonne... to everyone; add keyed variant lanes_v1 at weight 0 (nobody gets it yet); create metric task_cost (mean of event task_cost, down is better); create metric task_solved (occurrence of event task_solved, up is better).","sends":["flagsmith feature create agent_routing --value @config/control.json --enabled","flagsmith feature variant add agent_routing --key lanes_v1 --value @config/lanes_v1.json --weight 0","flagsmith api <env>/experiment-metrics/ -X POST {\"name\":\"task_cost\",\"aggregation\":\"mean\",\"direction\":\"down\"}","flagsmith api <env>/experiment-metrics/ -X POST {\"name\":\"task_solved\",\"aggregation\":\"occurrence\",\"direction\":\"up\"}"],"approve_with":"setup.sh experiments/agent-routing --approve 7862f8b124ce --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**Gate: the plan above is what SKILL.md says to show the human. The operator, in that role, answers yes to plan `7862f8b124ce` and types the environment's name, `Demo`.**

### 2b. Flag, keyed variant, metrics: approved

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/setup.sh experiments/agent-routing agent_routing --control @config/control.json --variant lanes_v1=@config/lanes_v1.json --metric task_cost:mean:down:decrease --metric task_solved:occurrence:up:not_decrease --approve 7862f8b124ce --by 'demo operator' --confirm-env Demo
{"flag":"created 1","variants":{"lanes_v1":"created 1"},"metrics":{"task_cost":"created 1","task_solved":"created 2"}}
```

exit 0

### 3. Pre-register (hash + git commit and tag)

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/prereg.sh experiments/agent-routing --name 'lanes_v1 delegate routing vs control (simulated traffic)' --hypothesis 'Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).' --ship lanes_v1 --primary task_cost:0.95 --guardrail task_solved:0.05 --min-n 50 --git
{"prereg":"experiments/agent-routing/prereg.md","sha256":"ea872412eb949c140008a115fc7996eaaeb5fe8d9151163e6aae792fc18855a7","git":{"commit":"4b34092","tag":"prereg-agent_routing-ea872412"}}
```

exit 0

### 4a. Create and start: the plan (dry run)

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/start.sh experiments/agent-routing
{"approval_needed":true,"step":"start","plan_id":"20a0cde28233","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): start experiment \"lanes_v1 delegate routing vs control (simulated traffic)\" on flag agent_routing. 50% of identities get variant lanes_v1 ({\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonn...), the rest keep control; metrics task_cost (decrease), task_solved (not_decrease). The flag is locked while it runs. To stop it early: rollback.sh experiments/agent-routing (ends it with control).","sends":["flagsmith api <env>/experiments/ -X POST --input <body in plan-start.json>","flagsmith api <env>/experiments/<new id>/start/ -X POST"],"approve_with":"start.sh experiments/agent-routing --approve 20a0cde28233 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**Gate: the plan above is what SKILL.md says to show the human. The operator, in that role, answers yes to plan `20a0cde28233` and types the environment's name, `Demo`.**

### 4b. Create and start: approved

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/start.sh experiments/agent-routing --approve 20a0cde28233 --by 'demo operator' --confirm-env Demo
{"id":1,"prereg_in_hypothesis":true,"started_at":"2026-11-28T21:11:34.392147Z","status":"running","split":{"control":50,"lanes_v1":50}}
```

exit 0

### 5a. Progress before any traffic

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/status.sh experiments/agent-routing
{"status":"running","as_of":null,"n":null,"srm_p":null,"metrics":{}}
```

exit 0

### 6a. Apply the rule (too early)

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/decide.sh experiments/agent-routing
{"verdict":"wait","ship":null,"checks":["n control 0 (need >= 50): no","n lanes_v1 0 (need >= 50): no","task_cost chance null (need >= 0.95): no","task_solved chance null (need >= 0.05): no","srm_p null (need null or >= 0.01): ok"],"prereg_git":"tag prereg-agent_routing-ea872412 (commit 4b34092) holds this file and predates the start: ok"}
```

exit 0

**Simulated traffic (not part of the skill, not counted):** `forkbill demo --n 200 --prefix skill --flag agent_routing` plays 200 identities through the Flagsmith Python SDK. No model is called.

Simulator summary (its own arithmetic): `{"control":{"n":92,"cost_mean":0.5063,"solve_rate":0.3152},"lanes_v1":{"n":108,"cost_mean":0.3199,"solve_rate":0.5278}}`

### 5b. Progress after traffic

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/status.sh experiments/agent-routing --refresh
{"status":"running","as_of":"2026-11-28T21:11:49.082258Z","refresh":{"exposures":"accepted","results":"accepted"},"n":{"control":92,"lanes_v1":108},"srm_p":null,"metrics":{"task_cost":{"lanes_v1":{"ctw":1,"lift":-0.368}},"task_solved":{"lanes_v1":{"ctw":0.988,"lift":0.674}}}}
```

exit 0

### 6b. Apply the rule

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/decide.sh experiments/agent-routing
{"verdict":"ship","ship":"lanes_v1","checks":["n control 92 (need >= 50): ok","n lanes_v1 108 (need >= 50): ok","task_cost chance 1 (need >= 0.95): ok","task_solved chance 0.988 (need >= 0.05): ok","srm_p null (need null or >= 0.01): ok"],"prereg_git":"tag prereg-agent_routing-ea872412 (commit 4b34092) holds this file and predates the start: ok"}
```

exit 0

### 7a. End with the rollout decision: the plan (dry run)

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/end.sh experiments/agent-routing
{"approval_needed":true,"step":"end","plan_id":"e7ee8cc64595","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): end experiment 1 \"lanes_v1 delegate routing vs control (simulated traffic)\" and serve variant lanes_v1 of flag agent_routing ({\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonn...) for every identity: its weight becomes 100% (the flag's own value stays control). The experiment's targeting is removed. Undo afterwards: rollback.sh experiments/agent-routing.","sends":["flagsmith api <env>/experiments/1/complete/ -X POST -F rollout_decision=variant -F rollout_variant=1"],"approve_with":"end.sh experiments/agent-routing --approve e7ee8cc64595 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**Gate: the operator answers yes to plan `e7ee8cc64595`. To show the production check, the script first passes that approval without the typed environment name:**

### 7b. Approval without the typed name is refused

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/end.sh experiments/agent-routing --approve e7ee8cc64595 --by 'demo operator'
refused: environment "Demo" counts as production (FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it); --confirm-env must be its name, typed by the person approving
```

exit 13

**The operator types the environment's name, `Demo`.**

### 7c. End with the rollout decision and verify: approved

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/end.sh experiments/agent-routing --approve e7ee8cc64595 --by 'demo operator' --confirm-env Demo
{"ended":{"ended_at":"2026-11-28T21:11:57.863985Z","rollout_decision":"variant","rollout_variant":1,"status":"completed"},"verify":{"ok":true,"serves":"lanes_v1","enabled":true,"weights":{"lanes_v1":100},"fresh_identity":{"id":"verify-20261128211158-975494","variant":"lanes_v1","reason":"SPLIT; weight=100.0","value_matches":true}},"undo":"rollback.sh experiments/agent-routing"}
```

exit 0

### 8. Receipt

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/receipt.sh experiments/agent-routing && git add experiments/agent-routing && git commit -q -m 'Experiment receipt: agent_routing' && git log --oneline -3
{"receipt":"experiments/agent-routing/receipt.md","calls":73}
57a649c Experiment receipt: agent_routing
4b34092 Pre-register experiment: lanes_v1 delegate routing vs control (simulated traffic)
ad63ce9 App with the skill installed
```

exit 0

### 9. The one-command rollback is ready (dry run only; not approved, nothing changes)

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/rollback.sh experiments/agent-routing
{"approval_needed":true,"step":"rollback","plan_id":"1c312b7796c9","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"In environment Demo (project 1, http://localhost:8047): put flag agent_routing back as it was before the rollout (saved 2026-11-28T21:11:57Z): weights lanes_v1=0, enabled. Every identity gets the control value again.","sends":["flagsmith flag update agent_routing --weight lanes_v1=0 --enable --yes"],"approve_with":"rollback.sh experiments/agent-routing --approve 1c312b7796c9 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

### 10a. Cleanup while the code still reads the flag is refused

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/cleanup.sh experiments/agent-routing
{"cleanup":"not yet","reads_at":"the work tree","reads":2,"places":["src/demo.py:75: flag: str = \"agent_routing\",","src/lanes.py:145: flag: str = \"agent_routing\","],"do":"Code at the work tree still reads agent_routing. Keep only the lanes_v1 branch in these places (or use its value directly), merge that change, then run cleanup.sh again with --ref <the merged branch>."}
```

exit 1

**The operator stands in for the code change the receipt's cleanup plan asks for: the two files that read `agent_routing` are replaced by a constant naming the rolled-out `lanes_v1` policy, and the change is committed.** `git rm -q src/lanes.py src/demo.py; echo 'POLICY = "config/lanes_v1.json"' > src/policy.py; git add src/policy.py; git commit -m 'Use the lanes_v1 policy directly'`

### 10b. Cleanup: the plan (dry run)

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/cleanup.sh experiments/agent-routing --ref HEAD
{"approval_needed":true,"step":"cleanup","plan_id":"71db828870ff","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"Archive flag agent_routing in project 1 (http://localhost:8047; every environment, not only Demo). No tracked file at HEAD (b14c5e8) mentions it. It leaves the flag list but is still served as now (lanes_v1), in case something outside this repository still reads it. Undo: flagsmith feature update agent_routing --unarchive.","sends":["flagsmith feature update agent_routing --archive"],"approve_with":"cleanup.sh experiments/agent-routing --approve 71db828870ff --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**Gate: the plan above is what SKILL.md says to show the human. The operator, in that role, answers yes to plan `71db828870ff` and types the environment's name, `Demo`.**

### 10c. Cleanup: approved

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/cleanup.sh experiments/agent-routing --ref HEAD --approve 71db828870ff --by 'demo operator' --confirm-env Demo
{"archived":true,"flag":"agent_routing","still_served":{"ok":true,"serves":"lanes_v1","reason":"SPLIT; weight=100.0"},"undo":"flagsmith feature update agent_routing --unarchive"}
```

exit 0

### 11. Final receipt

```console
$ .agents/skills/flagsmith-preregistered-rollout/scripts/receipt.sh experiments/agent-routing && git add experiments/agent-routing && git commit -q -m 'Experiment cleanup: agent_routing' && git log --oneline -2
{"receipt":"experiments/agent-routing/receipt.md","calls":90}
fa6cf07 Experiment cleanup: agent_routing
b14c5e8 Use the lanes_v1 policy directly
```

exit 0

