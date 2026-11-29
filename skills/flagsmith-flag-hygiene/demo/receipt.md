# Flag hygiene receipt

Inventory: 2026-11-29T18:24:27Z, repository path `.`, flags changed less than 0 day(s) ago left alone.

| Flag | Verdict | Why | Files that mention it | Days since change |
|---|---|---|---|---|
| `checkout_v2` | archive | no tracked file mentions it; serves variant v2 at 100% | 0 | 0 |
| `legacy_export` | archive | no tracked file mentions it; serves single value for everyone | 0 | 0 |
| `old_banner` | archive | no tracked file mentions it; serves single value for everyone | 0 | 0 |
| `promo_2025` | archive | no tracked file mentions it; serves single value for everyone | 0 | 0 |
| `dark_mode` | keep | read in 1 tracked file(s) | 1 | 0 |
| `kill_payments` | keep | marked permanent | 0 | 0 |
| `maintenance_mode` | keep | marked permanent | 0 | 0 |
| `new_pricing` | keep | read in 1 tracked file(s); fully rolled out (variant new at 100%): sites.sh lists the code to remove | 1 | 0 |

## Changes

Dead code removed in https://git.example/demo/app/pull/1 (merged 2026-11-29T18:24:36Z): `new_pricing` no longer read in `src/pricing.py`. The PR body holds the evidence.

Archived: `checkout_v2` at 2026-11-29T18:24:30Z, `legacy_export` at 2026-11-29T18:24:30Z, `old_banner` at 2026-11-29T18:24:31Z, `promo_2025` at 2026-11-29T18:24:32Z, `new_pricing` at 2026-11-29T18:24:38Z.

Approved: archive plan `a47067c20cff` by demo operator at 2026-11-29T18:24:29Z (production name typed); pr plan `4fd07e791758` by demo operator at 2026-11-29T18:24:36Z; archive-2 plan `f77fc4cb9be4` by demo operator at 2026-11-29T18:24:37Z (production name typed)

Verify: `{"expect":"archived","flags":[{"flag":"checkout_v2","in_list":false,"exists":true,"code_refs":0},{"flag":"legacy_export","in_list":false,"exists":true,"code_refs":0},{"flag":"old_banner","in_list":false,"exists":true,"code_refs":0},{"flag":"promo_2025","in_list":false,"exists":true,"code_refs":0},{"flag":"new_pricing","in_list":false,"exists":true,"code_refs":0}],"ok":true}`

Undo, in one command (gated): `rollback.sh flag-hygiene/demo`. Archived flags are still served as before until someone deletes them.

## Flagsmith CLI calls

- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith api api/v1/projects/1/features/?page_size=999&environment=1 --jq [(if type == "array" then . else .results end)[]
  | select((.is_archived // false) | not)
  | {id, name, description: (.description // ""), tags: (.tags // []), created: .created_date, type,
     overrides: ((.num_segment_overrides // 0) + (.num_identity_overrides // 0)),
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
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith api api/v1/projects/1/features/?page_size=999&environment=1 --jq [(if type == "array" then . else .results end)[]
  | select((.is_archived // false) | not)
  | {id, name, description: (.description // ""), tags: (.tags // []), created: .created_date, type,
     overrides: ((.num_segment_overrides // 0) + (.num_identity_overrides // 0)),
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
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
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
- `flagsmith flag get new_pricing --jq ([.variants[]? | select(.weight >= 100)] | first) as $v
    | {enabled, value: (if $v then $v.value else .value end),
       rolled_out: (if $v then "variant \($v.key) at 100%" elif ((.variants // []) | length) > 0 then null
                    else "single value for everyone" end),
       overrides: ((.segment_overrides // 0) + (.identity_overrides // 0))}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith flag get new_pricing --jq ([.variants[]? | select(.weight >= 100)] | first) as $v
    | {enabled, value: (if $v then $v.value else .value end),
       rolled_out: (if $v then "variant \($v.key) at 100%" elif ((.variants // []) | length) > 0 then null
                    else "single value for everyone" end),
       overrides: ((.segment_overrides // 0) + (.identity_overrides // 0))}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith flag get new_pricing --jq ([.variants[]? | select(.weight >= 100)] | first) as $v
    | {enabled, value: (if $v then $v.value else .value end),
       rolled_out: (if $v then "variant \($v.key) at 100%" elif ((.variants // []) | length) > 0 then null
                    else "single value for everyone" end),
       overrides: ((.segment_overrides // 0) + (.identity_overrides // 0))}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith config --jq "\(.apiUrl.value) \(.project.value)"` (exit 0)
- `flagsmith environment get <env> --jq {id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}` (exit 0)
- `flagsmith flag get new_pricing --jq {value: (.value | tostring), enabled}` (exit 0)
- `flagsmith feature update new_pricing --archive` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith feature list --jq [.[].name]` (exit 0)
- `flagsmith feature list --include-archived --jq [.[].name]` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith feature list --jq [.[].name]` (exit 0)
- `flagsmith feature list --include-archived --jq [.[].name]` (exit 0)
- `flagsmith config --jq .environment.value // empty` (exit 0)
- `flagsmith feature list --jq [.[].name]` (exit 0)
- `flagsmith feature list --include-archived --jq [.[].name]` (exit 0)
