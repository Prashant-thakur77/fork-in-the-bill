# The Flagsmith CLI calls behind each step

For review, or for running a step by hand when the scripts can't run. `E` is
`api/v1/environments/<env>` (the key from `flagsmith config --jq .environment.value`); `X` is
`$E/experiments/<id>`. Every call uses `--jq` so only the fields the next step needs come back.

| Step | Calls |
|---|---|
| every gated step | `flagsmith environment get <env> --jq '{name, banner: .banner_text, approvals: .minimum_change_request_approvals}'` (production check); `flagsmith flag get <flag> --jq '{value, enabled, weights: ...}'` saved as the rollback state before start, end and rollback |
| inspect | `flagsmith config --jq '"\(.apiUrl.value) \(.project.value)"'`; `flagsmith auth status --jq .kind`; `git grep -l -F -e <flag-or-event> -- . ':(exclude)<dir>' \| wc -l`; `flagsmith api $E/warehouse-connections/ --jq '[.[].status]'`; `flagsmith flag get <flag> --jq '{type, enabled, value, variants: [.variants[] \| {key, id, weight}]}'`; `flagsmith api "$E/experiments/?page_size=100" --jq '[.results[] \| {id, status, name}]'` |
| setup | `flagsmith feature create <flag> --value <control> --enabled`; `flagsmith feature variant add <flag> --key <k> --value <v> --weight 0`; `flagsmith feature variant list <flag> --jq '[.[] \| {key, id}]'`; `flagsmith api $E/experiment-metrics/ -X POST --input - --jq .id` with `{name, aggregation, direction, definition: {version: 1, event}}` |
| prereg | no Flagsmith call: `sha256sum prereg.md`; `git commit -- prereg.md`; `git tag prereg-<flag>-<sha8>` |
| start | `flagsmith api $E/experiments/ -X POST --input - --jq .id` with `{feature, name, hypothesis, metrics: [{metric, expected_direction}], experiment_rollout: {enabled: true, rollout_percentage: 100, feature_state_value: {type: "string", value: <control>}, multivariate_feature_state_values: [{multivariate_feature_option, percentage_allocation}]}}`; `flagsmith api $X/start/ -X POST --jq '{id, status, started_at}'` |
| status | `flagsmith api $X/exposures/refresh/ -X POST`; `flagsmith api $X/results/refresh/ -X POST`; `flagsmith api $X/results/ --jq '.results \| {as_of, srm_p: .payload.srm_p_value, metrics: [.payload.metrics[] \| {metric_id, n: (.variants \| map_values(.n)), inference}]}'` |
| decide | `flagsmith api $X/ --jq '.hypothesis \| contains("<sha256>")'`; `git show <tag>:<dir>/prereg.md \| sha256sum`; `git log -1 --format=%ct <tag>` (before `started_at`); then the rule in jq over the snapshot |
| end | `flagsmith api $X/complete/ -X POST -F rollout_decision=variant -F rollout_variant=<option id> --jq '{status, rollout_decision, rollout_variant, ended_at}'` (or `-F rollout_decision=control`) |
| verify | `flagsmith flag get <flag> --jq '[.variants[] \| {key, weight}]'`; `flagsmith evaluate <flag> --identity verify-<time> --jq '{variant, value, reason}'` |
| rollback | running: `flagsmith api $X/complete/ -X POST -F rollout_decision=control`; after a rollout: `flagsmith flag update <flag> --weight <key>=<saved>,... --enable --yes` |
| receipt | `git grep -n -F -e <flag>` for the cleanup plan; `gh pr comment <n> --body-file <dir>/receipt.md` with `--pr <n>` |
| cleanup | `git grep -n -F -e <flag> <ref> -- . ':(exclude)<dir>'` (must be empty); `flagsmith feature update <flag> --archive`; `flagsmith feature list --jq` with and without `--include-archived` to confirm |

`flagsmith flag update` asks for confirmation; without a terminal it needs `--yes`, which
`rollback.sh` passes only after the gate. Restoring weight 0 serves the control value again
(checked on self-hosted Flagsmith 2.295.2).
