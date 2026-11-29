#!/bin/sh
# inventory.sh <dir> [--repo PATH] [--min-age-days N]
# Read-only. Every flag in the project with how this environment serves it, its tags and
# description, when it was created and last changed here, its segment and identity overrides here,
# and how many tracked files in PATH
# (default: the repository root) mention it (`git grep -w`). Classifies each flag with
# classify.jq (permanent / recent / in code / archive) and writes <dir>/inventory.json.
# Four Admin API calls in all, whatever the number of flags, each trimmed with --jq.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
shift
REPO=.
MIN_AGE=14
while [ $# -gt 0 ]; do
  case $1 in
    --repo) REPO=$2 ;;
    --min-age-days) MIN_AGE=$2 ;;
    *) die "unknown option: $1" ;;
  esac
  shift 2
done
case $MIN_AGE in '' | *[!0-9]*) die "--min-age-days must be a whole number" ;; esac
[ -d "$REPO" ] || die "not a folder: $REPO"
load_env
env_info

PAGE="page_size=999"
FEATURES=$(fsx api "api/v1/projects/$PROJECT/features/?$PAGE&environment=$ENV_ID" --jq '[(if type == "array" then . else .results end)[]
  | select((.is_archived // false) | not)
  | {id, name, description: (.description // ""), tags: (.tags // []), created: .created_date, type,
     overrides: ((.num_segment_overrides // 0) + (.num_identity_overrides // 0)),
     options: [(.multivariate_options // [])[] | {id, key: (.key // (.id | tostring))}]}]')
TAGS=$(fsx api "api/v1/projects/$PROJECT/tags/" --jq '[(if type == "array" then . else .results end)[] | {key: (.id | tostring), value: .label}] | from_entries')
STATES=$(api GET "featurestates/?$PAGE" --jq '[(if type == "array" then . else .results end)[]
  | select(.identity == null and .feature_segment == null)
  | {key: (.feature | if type == "object" then .id else . end | tostring),
     value: {enabled, value: .feature_state_value, changed: (.updated_at // .created_at // null),
             weights: [(.multivariate_feature_state_values // [])[] | {key: (.multivariate_feature_option | tostring), value: .percentage_allocation}]}}]
  | from_entries')

# Tracked files under REPO that mention each flag as a whole word, leaving out <dir> and .agents.
REFS='{}'
if command -v git >/dev/null 2>&1 && git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  for NAME in $(printf '%s' "$FEATURES" | jq -r '.[].name'); do
    C=$(git -C "$REPO" grep -l -w -F -e "$NAME" -- . ":(exclude)$DIR" ":(exclude).agents" 2>/dev/null | wc -l | tr -d ' ')
    REFS=$(printf '%s' "$REFS" | jq -c --arg n "$NAME" --argjson c "$C" '. + {($n): $c}')
  done
fi

NOW=$(date -u +%s)
jq -n --argjson now "$NOW" --argjson min "$MIN_AGE" --argjson f "$FEATURES" --argjson tags "$TAGS" \
  --argjson st "$STATES" --argjson refs "$REFS" '
  def epoch: if . == null then null else (sub("\\.[0-9]+"; "") | sub("\\+00:00$"; "Z") | fromdateiso8601) end;
  {now: $now, min_age_days: $min,
   flags: [$f[] | . as $x | ($st[($x.id | tostring)] // {}) as $s
     | ($x.options | map({key: (.id | tostring), value: .key}) | from_entries) as $optkey
     | {name: $x.name, description: $x.description, type: $x.type,
        tags: [$x.tags[] | ($tags[(. | tostring)] // (. | tostring))],
        created: ($x.created | epoch), changed: ($s.changed | epoch),
        enabled: $s.enabled, value: $s.value,
        weights: ([($s.weights // [])[] | {key: ($optkey[.key] // .key), value}] | from_entries),
        overrides: $x.overrides, refs: ($refs[$x.name] // 0)}]}' >"$DIR/inventory-input.json"
jq -f "$HERE/classify.jq" "$DIR/inventory-input.json" >"$DIR/inventory.json"
st_put --arg at "$(now)" --arg repo "$REPO" --argjson min "$MIN_AGE" '.inventory = {at: $at, repo: $repo, min_age_days: $min}'

out "$(jq -n --arg api "$API_URL" --arg p "$PROJECT" --arg e "$ENV_NAME" --arg prod "$PROD" \
  --slurpfile inv "$DIR/inventory.json" '
  $inv[0] as $i
  | {api: $api, project: $p, environment: $e, production: (if $prod == "" then false else $prod end),
     flags: ($i | length), to_archive: [$i[] | select(.verdict == "archive") | .flag],
     keep: [$i[] | select(.verdict == "keep") | "\(.flag): \(.reasons | join("; "))"],
     next: ("archive.sh <dir> shows the archive plan (dry run)"
       + (if any($i[]; .reasons[1]? // "" | test("sites.sh")) then "; sites.sh <dir> lists the code to remove" else "" end))}')"
