# Experiment receipt: lanes_v1 delegate routing vs control (simulated traffic)

| | |
|---|---|
| Flag | `agent_routing` (feature 1) |
| Where | Demo environment, project 1, http://localhost:8047 |
| Pre-registration | `prereg.md` sha256 `ea872412eb949c140008a115fc7996eaaeb5fe8d9151163e6aae792fc18855a7`, written 2026-11-28T21:11:29Z, git commit `4b34092`, tag `prereg-agent_routing-ea872412` |
| Experiment | 1, started 2026-11-28T21:11:34.392147Z, ended 2026-11-28T21:11:57.863985Z |
| Decision | ship (ship `lanes_v1`), decided 2026-11-28T21:11:52Z from results as of 2026-11-28T21:11:49.082258Z |
| Approvals | setup: plan `7862f8b124ce` by demo operator at 2026-11-28T21:11:26Z (production, name typed); start: plan `20a0cde28233` by demo operator at 2026-11-28T21:11:33Z (production, name typed); end: plan `e7ee8cc64595` by demo operator at 2026-11-28T21:11:56Z (production, name typed); cleanup: plan `71db828870ff` by demo operator at 2026-11-28T21:12:00Z (production, name typed) |
| Ended with | rollout_decision=variant, rollout_variant=1, status completed |
| Verified | yes: fresh identity `verify-20261128211203-976349` got `lanes_v1` (SPLIT; weight=100.0), weights {"lanes_v1":100} at 2026-11-28T21:12:03Z |
| Rollback | saved before end (2026-11-28T21:11:57Z): value {"policy":"control","schema":1,"main":{"..., enabled, weights {"lanes_v1":0}; revert with `rollback.sh experiments/agent-routing` |

## Results the rule read (Flagsmith, as of 2026-11-28T21:11:49.082258Z)

| metric | arm | n | mean | chance to beat control | lift | 95% interval |
|---|---|---|---|---|---|---|
| task_cost | control | 92 | 0.506 | - | - | - |
| task_cost | lanes_v1 | 108 | 0.32 | 1 | -0.368 | [-0.431, -0.305] |
| task_solved | control | 92 | 0.315 | - | - | - |
| task_solved | lanes_v1 | 108 | 0.528 | 0.988 | 0.674 | [0.085, 1.264] |

Sample ratio p-value: -

## Rule checks

- n control 92 (need >= 50): ok
- n lanes_v1 108 (need >= 50): ok
- task_cost chance 1 (need >= 0.95): ok
- task_solved chance 0.988 (need >= 0.05): ok
- srm_p null (need null or >= 0.01): ok

## Cleanup plan

Planned in the receipt of 2026-11-28T21:11:58Z: `agent_routing` now serves `lanes_v1` to everyone. `git grep` finds it in 2 place(s); in each, keep only the `lanes_v1` branch (or use its value directly) and drop the other:

- `src/demo.py:75`: `flag: str = "agent_routing",`
- `src/lanes.py:145`: `flag: str = "agent_routing",`

Done: flag `agent_routing` archived at 2026-11-28T21:12:02Z after `git grep` found no reads at HEAD (plan `71db828870ff` approved by demo operator).

## Flagsmith CLI calls (90)

```text
2026-11-28T21:11:23Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:23Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:23Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:23Z  flagsmith auth status --jq .kind
2026-11-28T21:11:23Z  flagsmith api api/v1/environments/<env>/warehouse-connections/ -X GET --jq "[(if type == \"array\" then . else .results end)[] | .status]"
2026-11-28T21:11:24Z  flagsmith flag get agent_routing --jq "{type, enabled, value: (.value | tostring | .[0:60]), segment_overrides, variants: [.va..."  [exit 1]
2026-11-28T21:11:24Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-28T21:11:24Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:25Z  flagsmith flag get agent_routing --jq ".value | tostring"  [exit 1]
2026-11-28T21:11:25Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id, aggregation, direction, e..."
2026-11-28T21:11:25Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:25Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:25Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:26Z  flagsmith flag get agent_routing --jq ".value | tostring"  [exit 1]
2026-11-28T21:11:26Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id, aggregation, direction, e..."
2026-11-28T21:11:26Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:26Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:27Z  flagsmith feature create agent_routing --value "{\"policy\":\"control\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"c..." --enabled --description "Experiment flag; control is the flag's own value" --jq .id
2026-11-28T21:11:27Z  flagsmith feature variant add agent_routing --key lanes_v1 --value "{\"policy\":\"lanes_v1\",\"schema\":1,\"main\":{\"model\":\"claude-sonnet-5-5\",\"max_tokens\":8000,\"..." --weight 0
2026-11-28T21:11:27Z  flagsmith api api/v1/environments/<env>/experiment-metrics/ -X POST --input - --jq .id  (x2)
2026-11-28T21:11:28Z  flagsmith feature get agent_routing --jq .id
2026-11-28T21:11:29Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id, value: (.value | tostring)}]"
2026-11-28T21:11:29Z  flagsmith api api/v1/environments/<env>/experiment-metrics/?page_size=999 -X GET --jq "[(if type == \"array\" then . else .results end)[] | {name, id}]"
2026-11-28T21:11:29Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:29Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-28T21:11:30Z  flagsmith flag get agent_routing --jq ".value | tostring"
2026-11-28T21:11:30Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id}]"
2026-11-28T21:11:30Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:31Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:31Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:31Z  flagsmith api api/v1/environments/<env>/experiments/?page_size=100 -X GET --jq "[(if type == \"array\" then . else .results end)[] | select((.feature | if type == \"objec..."
2026-11-28T21:11:32Z  flagsmith flag get agent_routing --jq ".value | tostring"
2026-11-28T21:11:32Z  flagsmith feature variant list agent_routing --jq "[.[] | {key, id}]"
2026-11-28T21:11:32Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:32Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:33Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-28T21:11:34Z  flagsmith api api/v1/environments/<env>/experiments/ -X POST --input - --jq .id
2026-11-28T21:11:34Z  flagsmith api api/v1/environments/<env>/experiments/1/start/ -X POST --jq "{id, status, started_at, prereg_in_hypothesis: (.hypothesis | contains(\"ea872412eb949c1..."
2026-11-28T21:11:34Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:34Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, started_at, ended_at}"
2026-11-28T21:11:34Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq "{\"1\":\"task_cost\",\"2\":\"task_solved\"} as $names | .results as $r | if $r == null then {as..."
2026-11-28T21:11:34Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:35Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, prereg_in_hypothesis: (.hypothesis | contains(\"ea872412eb949c140008a115fc7996e..."
2026-11-28T21:11:48Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:48Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, started_at, ended_at}"
2026-11-28T21:11:48Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq ".results.as_of // \"\""
2026-11-28T21:11:48Z  flagsmith api api/v1/environments/<env>/experiments/1/exposures/refresh/ -X POST
2026-11-28T21:11:48Z  flagsmith api api/v1/environments/<env>/experiments/1/results/refresh/ -X POST
2026-11-28T21:11:52Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq ".results.as_of // \"\""
2026-11-28T21:11:52Z  flagsmith api api/v1/environments/<env>/experiments/1/results/ -X GET --jq "{\"1\":\"task_cost\",\"2\":\"task_solved\"} as $names | .results as $r | if $r == null then {as..."
2026-11-28T21:11:52Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:52Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, prereg_in_hypothesis: (.hypothesis | contains(\"ea872412eb949c140008a115fc7996e..."
2026-11-28T21:11:52Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:52Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-28T21:11:52Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:53Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:53Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-28T21:11:53Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:54Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-28T21:11:54Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:54Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:55Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-28T21:11:55Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:56Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq "{status, name}"
2026-11-28T21:11:56Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:56Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:56Z  flagsmith feature variant list agent_routing --jq "[.[] | select(.id == 1)][0].value // empty | tostring"
2026-11-28T21:11:57Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-28T21:11:57Z  flagsmith api api/v1/environments/<env>/experiments/1/complete/ -X POST -F rollout_decision=variant -F rollout_variant=1 --jq "{status, rollout_decision, rollout_variant, ended_at}"
2026-11-28T21:11:58Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:58Z  flagsmith flag get agent_routing --jq "{enabled, segment_overrides, weights: ([.variants[]? | {key: (.key // (.id | tostring))..."
2026-11-28T21:11:58Z  flagsmith evaluate agent_routing --identity verify-20261128211158-975494 --jq "{variant, value: (.value | tostring), reason, enabled}"
2026-11-28T21:11:58Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:58Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:11:59Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:11:59Z  flagsmith api api/v1/environments/<env>/experiments/1/ -X GET --jq .status
2026-11-28T21:11:59Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:11:59Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:12:00Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:12:00Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:12:00Z  flagsmith config --jq "\"\\(.apiUrl.value) \\(.project.value)\""
2026-11-28T21:12:00Z  flagsmith environment get <env> --jq "{name, banner: (.banner_text // \"\"), approvals: (.minimum_change_request_approvals // 0)}"
2026-11-28T21:12:01Z  flagsmith flag get agent_routing --jq "{value: (.value | tostring), enabled, weights: ([.variants[]? | {key: (.key // (.id | t..."
2026-11-28T21:12:01Z  flagsmith feature update agent_routing --archive
2026-11-28T21:12:02Z  flagsmith feature list --jq "[.[] | select(.name == \"agent_routing\")] | length"
2026-11-28T21:12:02Z  flagsmith feature list --include-archived --jq "[.[] | select(.name == \"agent_routing\")] | length"
2026-11-28T21:12:02Z  flagsmith config --jq ".environment.value // empty"
2026-11-28T21:12:03Z  flagsmith flag get agent_routing --jq "{enabled, segment_overrides, weights: ([.variants[]? | {key: (.key // (.id | tostring))..."
2026-11-28T21:12:03Z  flagsmith evaluate agent_routing --identity verify-20261128211203-976349 --jq "{variant, value: (.value | tostring), reason, enabled}"
```

Written 2026-11-28T21:12:03Z by receipt.sh. The environment key is shown as <env>.
