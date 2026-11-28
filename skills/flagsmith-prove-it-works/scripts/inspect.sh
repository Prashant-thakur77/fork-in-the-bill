#!/bin/sh
# inspect.sh <dir> <flag> [--events EVENT,EVENT...]
# Where the CLI points (and whether that environment counts as production), the warehouse
# connection, the flag as the environment serves it, experiments already on the flag, and, in a
# git work tree, how many tracked files mention the flag and each event (`git grep`), so a flag the
# code never reads or an event it never sends shows up before anything is created. Read-only.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
FLAG=${2:-}
check_name "$FLAG" flag
EVENTS=
[ "${3:-}" != --events ] || EVENTS=${4:-}
load_env
env_info
AUTH=$(fsx auth status --jq '.kind')
WH=$(api GET warehouse-connections/ --jq '[(if type == "array" then . else .results end)[] | .status]')

if FLAG_JSON=$(fsx_maybe flag get "$FLAG" --jq '{type, enabled, value: (.value | tostring | .[0:60]),
    segment_overrides, variants: [.variants[]? | {key, id, weight}]}'); then
  :
else
  rc=$?
  [ "$rc" -eq 3 ] || exit "$rc"
  FLAG_JSON=null
fi

EXPS=$(api GET "experiments/?page_size=100" --jq "[(if type == \"array\" then . else .results end)[]
  | select((.feature | if type == \"object\" then .name else null end) == \"$FLAG\")
  | {id, status, name}]")

CODE=null
if command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  CODE='{}'
  for W in $FLAG $(printf '%s' "$EVENTS" | tr ',' ' '); do
    check_name "$W" "event"
    C=$(git grep -l -F -e "$W" -- . ":(exclude)$DIR" ":(exclude).agents" ":(exclude).claude" 2>/dev/null | wc -l | tr -d ' ')
    CODE=$(printf '%s' "$CODE" | jq -c --arg w "$W" --argjson c "$C" '. + {($w): $c}')
  done
fi

st_put --arg f "$FLAG" '.flag = $f'
out "$(jq -n --arg api "$API_URL" --arg p "$PROJECT" --arg e "$ENV_NAME" --arg prod "$PROD" --arg auth "$AUTH" \
  --argjson wh "$WH" --argjson flag "$FLAG_JSON" --argjson exps "$EXPS" --argjson code "$CODE" '
  {api: $api, project: $p, environment: $e, production: (if $prod == "" then false else $prod end),
   auth: $auth, warehouse: $wh, flag: $flag, experiments: $exps}
  + (if $code == null then {} else {files_mentioning: $code} end)')"
