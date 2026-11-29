# Flag hygiene receipt

Inventory: 2026-11-29T14:11:36Z, repository path `.`, flags changed less than 0 day(s) ago left alone.

| Flag | Verdict | Why | Files that mention it | Days since change |
|---|---|---|---|---|
| `checkout_v2` | archive | no tracked file mentions it; serves variant v2 at 100% | 0 | 0 |
| `legacy_export` | archive | no tracked file mentions it; serves single value for everyone | 0 | 0 |
| `old_banner` | archive | no tracked file mentions it; serves single value for everyone | 0 | 0 |
| `promo_2025` | archive | no tracked file mentions it; serves single value for everyone | 0 | 0 |
| `dark_mode` | keep | read in 1 tracked file(s) | 1 | 0 |
| `kill_payments` | keep | marked permanent | 0 | 0 |
| `maintenance_mode` | keep | marked permanent | 0 | 0 |
| `new_pricing` | keep | read in 1 tracked file(s); fully rolled out (variant new at 100%): remove the other branch in code first | 1 | 0 |

## Changes

Archived at 2026-11-29T14:11:41Z: `checkout_v2`, `legacy_export`, `old_banner`, `promo_2025`.

Approved: archive plan `c85698c23ae0` by demo operator at 2026-11-29T14:11:38Z (production name typed)

Verify: `{"expect":"archived","flags":[{"flag":"checkout_v2","in_list":false,"exists":true,"code_refs":0},{"flag":"legacy_export","in_list":false,"exists":true,"code_refs":0},{"flag":"old_banner","in_list":false,"exists":true,"code_refs":0},{"flag":"promo_2025","in_list":false,"exists":true,"code_refs":0}],"ok":true}`

Undo, in one command (gated): `rollback.sh flag-hygiene/demo`. Archived flags are still served as before until someone deletes them.

## Flagsmith CLI calls

- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith api api/v1/projects/1/features/?page_size=999 --jq [(if type == "array" then . else .results end)[]
  | select((.is_archived // false) | not)
  | {id, name, description: (.description // ""), tags: (.tags // []), created: .created_date, type,
     options: [(.multivariate_options // [])[] | {id, key: (.key // (.id | tostring))}]}]` (exit 0)
- `flagsmith api api/v1/projects/1/tags/ --jq [(if type == "array" then . else .results end)[] | {key: (.id | tostring), value: .label}] | from_entries` (exit 0)
- `flagsmith api api/v1/environments/<env>/featurestates/?page_size=999 -X GET --jq [(if type == "array" then . else .results end)[]
  | select(.identity == null and .feature_segment == null)
  | {key: (.feature | if type == "object" then .id else . end | tostring),
     value: {enabled, value: .feature_state_value, changed: (.updated_at // .created_at // null),
             weights: [(.multivariate_feature_state_values // [])[] | {key: (.multivariate_feature_option | tostring), value: .percentage_allocation}]}}]
  | from_entries` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith api api/v1/projects/1/features/?page_size=999 --jq [(if type == "array" then . else .results end)[]
  | select((.is_archived // false) | not)
  | {id, name, description: (.description // ""), tags: (.tags // []), created: .created_date, type,
     options: [(.multivariate_options // [])[] | {id, key: (.key // (.id | tostring))}]}]` (exit 0)
- `flagsmith api api/v1/projects/1/tags/ --jq [(if type == "array" then . else .results end)[] | {key: (.id | tostring), value: .label}] | from_entries` (exit 0)
- `flagsmith api api/v1/environments/<env>/featurestates/?page_size=999 -X GET --jq [(if type == "array" then . else .results end)[]
  | select(.identity == null and .feature_segment == null)
  | {key: (.feature | if type == "object" then .id else . end | tostring),
     value: {enabled, value: .feature_state_value, changed: (.updated_at // .created_at // null),
             weights: [(.multivariate_feature_state_values // [])[] | {key: (.multivariate_feature_option | tostring), value: .percentage_allocation}]}}]
  | from_entries` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith flag get checkout_v2 --jq {value: (.value | tostring), enabled}` (exit 0)
- `flagsmith feature update checkout_v2 --archive` (exit 0)
- `flagsmith flag get legacy_export --jq {value: (.value | tostring), enabled}` (exit 0)
- `flagsmith feature update legacy_export --archive` (exit 0)
- `flagsmith flag get old_banner --jq {value: (.value | tostring), enabled}` (exit 0)
- `flagsmith feature update old_banner --archive` (exit 0)
- `flagsmith flag get promo_2025 --jq {value: (.value | tostring), enabled}` (exit 0)
- `flagsmith feature update promo_2025 --archive` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith feature list --jq [.[].name]` (exit 0)
- `flagsmith feature list --include-archived --jq [.[].name]` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith feature list --jq [.[].name]` (exit 0)
- `flagsmith feature list --include-archived --jq [.[].name]` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith feature list --jq [.[].name]` (exit 0)
- `flagsmith feature list --include-archived --jq [.[].name]` (exit 0)
