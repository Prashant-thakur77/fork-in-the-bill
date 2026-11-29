# Experiment receipt: lanes_v1 delegate routing vs control (simulated traffic)

| | |
|---|---|
| Flag | `agent_routing` (feature 1) |
| Where | Demo environment, project 1, http://localhost:8000 |
| Pre-registration | `prereg.md` sha256 `52c40fce2d85a51538c687f60001c2c6c4a5d02a09539279370961b1a02d53b4`, written 2026-11-29T07:17:28Z, git commit `2009856`, tag `prereg-agent_routing-52c40fce` |
| Experiment | 1, started 2026-11-29T07:17:36.422830Z, ended 2026-11-29T07:18:01.098726Z |
| Decision | ship (ship `lanes_v1`), decided 2026-11-29T07:17:53Z from results as of 2026-11-29T07:17:48.649511Z |
| Approvals | setup: plan `3b9ff663a493` by demo operator at 2026-11-29T07:17:24Z (production, name typed); start: plan `e1833083c060` by demo operator at 2026-11-29T07:17:35Z (production, name typed); end: plan `7a8062482c54` by demo operator at 2026-11-29T07:18:00Z (production, name typed); cleanup: plan `7fb83d26e4cb` by demo operator at 2026-11-29T07:18:13Z (production, name typed) |
| Ended with | rollout_decision=variant, rollout_variant=1, status completed |
| Verified | yes: fresh identity `verify-20261129071815-2875427` got `lanes_v1` (SPLIT; weight=100.0), weights {"lanes_v1":100} at 2026-11-29T07:18:15Z |
| Rollback | saved before end (2026-11-29T07:18:00Z): value {"policy":"control","schema":1,"main":{"..., enabled, weights {"lanes_v1":0}; revert with `rollback.sh experiments/agent-routing` |

## Results the rule read (Flagsmith, as of 2026-11-29T07:17:48.649511Z)

| metric | arm | n | mean | chance to beat control | lift | 95% interval |
|---|---|---|---|---|---|---|
| task_cost | control | 105 | 0.529 | - | - | - |
| task_cost | lanes_v1 | 95 | 0.329 | 1 | -0.377 | [-0.435, -0.319] |
| task_solved | control | 105 | 0.267 | - | - | - |
| task_solved | lanes_v1 | 95 | 0.642 | 0.999 | 1.408 | [0.559, 2.257] |

Sample ratio p-value: -

## Rule checks

- n control 105 (need >= 50): ok
- n lanes_v1 95 (need >= 50): ok
- task_cost chance 1 (need >= 0.95): ok
- task_solved chance 0.999 (need >= 0.05): ok
- srm_p null (need null or >= 0.01): ok

## Cleanup plan

Planned in the receipt of 2026-11-29T07:18:02Z: `agent_routing` now serves `lanes_v1` to everyone. `git grep` finds it in 2 place(s); in each, keep only the `lanes_v1` branch (or use its value directly) and drop the other:

- `src/demo.py:75`: `flag: str = "agent_routing",`
- `src/lanes.py:145`: `flag: str = "agent_routing",`

Done: flag `agent_routing` archived at 2026-11-29T07:18:14Z after `git grep` found no reads at HEAD (plan `7fb83d26e4cb` approved by demo operator).

## Flagsmith CLI calls (76)

```text
2026-11-29T07:17:12Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:12Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:17:13Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:17:13Z  flagsmith auth status --jq .kind
2026-11-29T07:17:13Z  flagsmith api api/v1/environments/<env>/warehouse-connections/ -X GET --jq "[(if type == \"array\" then . else .results end)[] | .status]"
2026-11-29T07:17:13Z  flagsmith flag get agent_routing --jq "{type, enabled, value: (.value | tostring | .[0:60]), segment_overrides, variants: [.va..."  [exit 1]
2026-11-29T07:17:13Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-29T07:17:15Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:15Z  flagsmith flag get agent_routing --jq ".value | tostring"  [exit 1]
2026-11-29T07:17:15Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id, aggregation, direction, e..."
2026-11-29T07:17:15Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:17:16Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:17:24Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:24Z  flagsmith flag get agent_routing --jq ".value | tostring"  [exit 1]
2026-11-29T07:17:24Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id, aggregation, direction, e..."
2026-11-29T07:17:24Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:17:24Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:17:25Z  flagsmith feature create agent_routing --value "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"c..." --enabled --description "Experiment flag; control is the flag's own value" --jq .id
2026-11-29T07:17:25Z  flagsmith feature variant add agent_routing --key lanes_v1 --value "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"..." --weight 0
2026-11-29T07:17:25Z  flagsmith api api/v1/environments/<env>/experiment-metrics/ -X POST --input - --jq .id  (x2)
2026-11-29T07:17:25Z  flagsmith feature get agent_routing --jq .id
2026-11-29T07:17:26Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id, value: (.value | tostring)}]"
2026-11-29T07:17:26Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id}]"
2026-11-29T07:17:29Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:29Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-29T07:17:29Z  flagsmith flag get agent_routing --jq ".value | tostring"
2026-11-29T07:17:30Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id}]"
2026-11-29T07:17:30Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:17:30Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:17:34Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:34Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-29T07:17:35Z  flagsmith flag get agent_routing --jq ".value | tostring"
2026-11-29T07:17:35Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id}]"
2026-11-29T07:17:35Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:17:35Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:17:36Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-29T07:17:36Z  flagsmith api api/v1/environments/<env>/experiments/ -X POST --input - --jq .id
2026-11-29T07:17:36Z  flagsmith api api/v1/environments/<env>/experiments/1/start/ -X POST --jq "{id, status, started_at, prereg_in_hypothesis: (.hypothesis | contains(\"52c40fce2d85a51..."
2026-11-29T07:17:47Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:48Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, started_at, ended_at}"
2026-11-29T07:17:48Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq ".results.as_of // \"\""
2026-11-29T07:17:48Z  flagsmith api api/v1/environments/<env>/experiments/1/exposures/refresh/ -X POST
2026-11-29T07:17:48Z  flagsmith api api/v1/environments/<env>/experiments/1/results/refresh/ -X POST
2026-11-29T07:17:51Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq ".results.as_of // \"\""
2026-11-29T07:17:51Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq "{\"1\":\"task_cost\",\"2\":\"task_solved\"} as $names | .results as $r | if $r == null then {as..."
2026-11-29T07:17:53Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:53Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, prereg_in_hypothesis: (.hypothesis | contains(\"52c40fce2d85a51538c687f60001c2c..."
2026-11-29T07:17:54Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:17:54Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-29T07:17:54Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:17:55Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:17:55Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-29T07:17:59Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:18:00Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-29T07:18:00Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:18:00Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:18:00Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-29T07:18:00Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-29T07:18:01Z  flagsmith api api/v1/environments/<env>/experiments/1/complete/ -X POST -F rollout_decision=variant -F rollout_variant=1 --jq "{status, rollout_decision, rollout_variant, ended_at}"
2026-11-29T07:18:01Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:18:01Z  flagsmith flag get agent_routing --jq "{enabled, segment_overrides, weights: ([.variants[]? | {key: (.key // (.id | tostring))..."
2026-11-29T07:18:01Z  flagsmith evaluate agent_routing --identity verify-20261129071801-2874190 --jq "{variant, value: (.value | tostring), reason, enabled}"
2026-11-29T07:18:09Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:18:09Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:18:09Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:18:13Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:18:13Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-29T07:18:13Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-29T07:18:13Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-29T07:18:14Z  flagsmith feature update agent_routing --archive
2026-11-29T07:18:14Z  flagsmith feature list --jq "[.[] | select(.name == \"agent_routing\")] | length"
2026-11-29T07:18:14Z  flagsmith feature list --include-archived --jq "[.[] | select(.name == \"agent_routing\")] | length"
2026-11-29T07:18:14Z  flagsmith config --jq ".environment.value // empty"
2026-11-29T07:18:14Z  flagsmith flag get agent_routing --jq "{enabled, segment_overrides, weights: ([.variants[]? | {key: (.key // (.id | tostring))..."
2026-11-29T07:18:15Z  flagsmith evaluate agent_routing --identity verify-20261129071815-2875427 --jq "{variant, value: (.value | tostring), reason, enabled}"
```

Written 2026-11-29T07:18:18Z by receipt.sh. The environment key is shown as <env>.
