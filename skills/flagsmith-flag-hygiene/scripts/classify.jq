# classify.jq  Decide, for every flag, whether it is a candidate to archive, and why.
#
# Input (built by inventory.sh):
#   {now: <epoch seconds>, min_age_days: <number>,
#    flags: [{name, description, tags: [tag labels], created: <epoch>, changed: <epoch>,
#             type, enabled, value, weights: {<variant key>: <percent>}, overrides: <segment and identity
#             overrides in this environment>, refs: <tracked files mentioning it>}]}
# Output: [{flag, verdict: "archive" | "keep", reasons: [..], evidence: {..}}], sorted by verdict then name.
#
# The rules, in order (the first that keeps a flag wins):
#   1. permanent  - a tag or the description says "permanent": never archived.
#   2. recent     - created or changed in the environment less than min_age_days ago: left alone.
#   3. in code    - a tracked file still mentions it: kept; if it is also fully rolled out, sites.sh
#                   lists the code to remove (pr.sh opens the PR; archive.sh archives after the merge).
#   4. otherwise  - nothing in the code reads it: archive. "fully rolled out" is recorded as evidence.
# Fully rolled out: one variant at 100%, or a plain flag; either way with no segment or identity
# override, so everyone gets the same value.

def days_since($t): if $t == null then null else ((.now - $t) / 86400 | floor) end;

. as $in
| [ .flags[]
    | . as $f
    | ($in | days_since($f.changed // $f.created)) as $age
    | ([($f.weights // {}) | to_entries[] | select(.value >= 100) | .key] | first) as $full_variant
    | (if ($f.overrides // 0) > 0 then null
       elif $f.type == "MULTIVARIATE" or (($f.weights // {}) | length) > 0
       then (if $full_variant != null then "variant \($full_variant) at 100%" else null end)
       else "single value for everyone" end) as $rolled
    | ((($f.tags // []) | map(ascii_downcase) | index("permanent")) != null
       or (($f.description // "") | test("permanent"; "i"))) as $permanent
    | {flag: $f.name,
       evidence: {refs: $f.refs, days_since_change: $age, enabled: $f.enabled, rolled_out: $rolled,
                  overrides: ($f.overrides // 0),
                  value: (($f.value // "") | tostring | .[0:40])}}
    | if $permanent then . + {verdict: "keep", reasons: ["marked permanent"]}
      elif ($age != null and $age < $in.min_age_days) then . + {verdict: "keep", reasons: ["changed \($age) day(s) ago, under \($in.min_age_days)"]}
      elif ($f.refs // 0) > 0 then
        . + {verdict: "keep",
             reasons: (["read in \($f.refs) tracked file(s)"]
                       + (if $rolled != null then ["fully rolled out (\($rolled)): sites.sh lists the code to remove"] else [] end))}
      else . + {verdict: "archive",
                reasons: (["no tracked file mentions it"] + (if $rolled != null then ["serves \($rolled)"] else [] end))}
      end ]
| sort_by((if .verdict == "archive" then 0 else 1 end), .flag)
