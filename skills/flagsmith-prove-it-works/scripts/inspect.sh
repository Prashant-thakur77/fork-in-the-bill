#!/bin/sh
# inspect.sh <dir> <flag>
# Where the CLI points, the warehouse connection, the flag as the environment serves it, and
# experiments already on the flag. Read-only.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
FLAG=${2:-}
check_name "$FLAG" flag
load_env

CTX=$(fsx config --jq '{api: .apiUrl.value, project: .project.value, environment: .environment.name}')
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

st_put --arg f "$FLAG" '.flag = $f'
out "$(jq -n --argjson c "$CTX" --arg auth "$AUTH" --argjson wh "$WH" --argjson flag "$FLAG_JSON" \
  --argjson exps "$EXPS" '$c + {auth: $auth, warehouse: $wh, flag: $flag, experiments: $exps}')"
