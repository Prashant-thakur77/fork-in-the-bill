# Experiment receipt: lanes_v1 delegate routing vs control (simulated traffic)

| | |
|---|---|
| Flag | `agent_routing` (feature 1) |
| Where | Demo environment, project 1, http://localhost:8047 |
| Pre-registration | `prereg.md` sha256 `0f2375d74705a991ee725ceb3c56b8a155d17706e689e40f06f3b3f17d413d97`, written 2026-11-28T20:16:32Z, git commit `f92ea54`, tag `prereg-agent_routing-0f2375d7` |
| Experiment | 1, started 2026-11-28T20:16:37.860783Z, ended 2026-11-28T20:17:01.631092Z |
| Decision | ship (ship `lanes_v1`), decided 2026-11-28T20:16:56Z from results as of 2026-11-28T20:16:53.091670Z |
| Approvals | setup: plan `7862f8b124ce` by demo operator at 2026-11-28T20:16:30Z (production, name typed); start: plan `72390b1073c3` by demo operator at 2026-11-28T20:16:36Z (production, name typed); end: plan `e5ec3519a0ea` by demo operator at 2026-11-28T20:17:00Z (production, name typed) |
| Ended with | rollout_decision=variant, rollout_variant=1, status completed |
| Verified | yes: fresh identity `verify-20261128201702-311251` got `lanes_v1` (SPLIT; weight=100.0), weights {"lanes_v1":100} at 2026-11-28T20:17:02Z |
| Rollback | saved before end (2026-11-28T20:17:01Z): value {"policy":"control","schema":1,"main":{"..., enabled, weights {"lanes_v1":0}; revert with `rollback.sh experiments/agent-routing` |

## Results the rule read (Flagsmith, as of 2026-11-28T20:16:53.091670Z)

| metric | arm | n | mean | chance to beat control | lift | 95% interval |
|---|---|---|---|---|---|---|
| task_cost | control | 99 | 0.488 | - | - | - |
| task_cost | lanes_v1 | 101 | 0.33 | 1 | -0.324 | [-0.392, -0.256] |
| task_solved | control | 99 | 0.364 | - | - | - |
| task_solved | lanes_v1 | 101 | 0.485 | 0.931 | 0.334 | [-0.107, 0.775] |

Sample ratio p-value: -

## Rule checks

- n control 99 (need >= 50): ok
- n lanes_v1 101 (need >= 50): ok
- task_cost chance 1 (need >= 0.95): ok
- task_solved chance 0.931 (need >= 0.05): ok
- srm_p null (need null or >= 0.01): ok

## Flagsmith CLI calls (73)

```text
2026-11-28T20:16:25Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:25Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:16:26Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:16:26Z  flagsmith auth status --jq .kind
2026-11-28T20:16:26Z  flagsmith api api/v1/environments/<env>/warehouse-connections/ -X GET --jq "[(if type == \"array\" then . else .results end)[] | .status]"
2026-11-28T20:16:27Z  flagsmith flag get agent_routing --jq "{type, enabled, value: (.value | tostring | .[0:60]), segment_overrides, variants: [.va..."  [exit 1]
2026-11-28T20:16:27Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-28T20:16:27Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:28Z  flagsmith flag get agent_routing --jq ".value | tostring"  [exit 1]
2026-11-28T20:16:28Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id, aggregation, direction, e..."
2026-11-28T20:16:28Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:16:28Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:16:28Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:29Z  flagsmith flag get agent_routing --jq ".value | tostring"  [exit 1]
2026-11-28T20:16:29Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id, aggregation, direction, e..."
2026-11-28T20:16:29Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:16:30Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:16:30Z  flagsmith feature create agent_routing --value "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"c..." --enabled --description "Experiment flag; control is the flag's own value" --jq .id
2026-11-28T20:16:30Z  flagsmith feature variant add agent_routing --key lanes_v1 --value "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"..." --weight 0
2026-11-28T20:16:31Z  flagsmith api api/v1/environments/<env>/experiment-metrics/ -X POST --input - --jq .id  (x2)
2026-11-28T20:16:31Z  flagsmith feature get agent_routing --jq .id
2026-11-28T20:16:32Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id, value: (.value | tostring)}]"
2026-11-28T20:16:32Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id}]"
2026-11-28T20:16:32Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:32Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-28T20:16:33Z  flagsmith flag get agent_routing --jq ".value | tostring"
2026-11-28T20:16:34Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id}]"
2026-11-28T20:16:34Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:16:34Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:16:34Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:34Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-28T20:16:35Z  flagsmith flag get agent_routing --jq ".value | tostring"
2026-11-28T20:16:36Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id}]"
2026-11-28T20:16:36Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:16:36Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:16:37Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-28T20:16:37Z  flagsmith api api/v1/environments/<env>/experiments/ -X POST --input - --jq .id
2026-11-28T20:16:37Z  flagsmith api api/v1/environments/<env>/experiments/1/start/ -X POST --jq "{id, status, started_at, prereg_in_hypothesis: (.hypothesis | contains(\"0f2375d74705a99..."
2026-11-28T20:16:37Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:38Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, started_at, ended_at}"
2026-11-28T20:16:38Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq "{\"1\":\"task_cost\",\"2\":\"task_solved\"} as $names | .results as $r | if $r == null then {as..."
2026-11-28T20:16:38Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:38Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, prereg_in_hypothesis: (.hypothesis | contains(\"0f2375d74705a991ee725ceb3c56b8a..."
2026-11-28T20:16:52Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:52Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, started_at, ended_at}"
2026-11-28T20:16:52Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq ".results.as_of // \"\""
2026-11-28T20:16:52Z  flagsmith api api/v1/environments/<env>/experiments/1/exposures/refresh/ -X POST
2026-11-28T20:16:53Z  flagsmith api api/v1/environments/<env>/experiments/1/results/refresh/ -X POST
2026-11-28T20:16:56Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq ".results.as_of // \"\""
2026-11-28T20:16:56Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq "{\"1\":\"task_cost\",\"2\":\"task_solved\"} as $names | .results as $r | if $r == null then {as..."
2026-11-28T20:16:56Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:56Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, prereg_in_hypothesis: (.hypothesis | contains(\"0f2375d74705a991ee725ceb3c56b8a..."
2026-11-28T20:16:57Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:57Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-28T20:16:57Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:16:57Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:16:58Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-28T20:16:58Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:58Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-28T20:16:58Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:16:59Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:16:59Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-28T20:16:59Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:16:59Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-28T20:16:59Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T20:17:00Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T20:17:00Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-28T20:17:01Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-28T20:17:01Z  flagsmith api api/v1/environments/<env>/experiments/1/complete/ -X POST -F rollout_decision=variant -F rollout_variant=1 --jq "{status, rollout_decision, rollout_variant, ended_at}"
2026-11-28T20:17:01Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T20:17:02Z  flagsmith flag get agent_routing --jq "{enabled, segment_overrides, weights: ([.variants[]? | {key: (.key // (.id | tostring))..."
2026-11-28T20:17:02Z  flagsmith evaluate agent_routing --identity verify-20261128201702-311251 --jq "{variant, value: (.value | tostring), reason, enabled}"
```

Written 2026-11-28T20:17:02Z by receipt.sh. The environment key is shown as <env>.
