#!/bin/sh
# setup.sh <dir> <flag> --control VALUE --variant KEY=VALUE... --metric EVENT:AGG:DIR:EXPECTED...
#          [--approve PLAN_ID --by NAME [--confirm-env NAME]]
# The multivariate flag (value = control, enabled), its keyed variants (weight 0) and the
# experiment metrics. Reads first; anything that exists with a different definition is left
# alone and reported. If something has to be created, the first run is a dry run that prints the
# plan (exit 10); --approve with its id creates it. VALUE may be @file. Ids go to <dir>/state.json.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
FLAG=${2:-}
check_name "$FLAG" flag
shift 2
CONTROL_SPEC=
VARIANTS='[]'
METRICS='[]'
DESC="Experiment flag; control is the flag's own value"
APPROVE=
BY=
CONFIRM_ENV=
while [ $# -gt 0 ]; do
  case $1 in
    --control) CONTROL_SPEC=$2 ;;
    --variant) VARIANTS=$(printf '%s' "$VARIANTS" | jq -c --arg s "$2" '. + [$s]') ;;
    --metric) METRICS=$(printf '%s' "$METRICS" | jq -c --arg s "$2" '. + [$s]') ;;
    --description) DESC=$2 ;;
    --approve) APPROVE=$2 ;;
    --by) BY=$2 ;;
    --confirm-env) CONFIRM_ENV=$2 ;;
    *) die "unknown option: $1" ;;
  esac
  shift 2
done
[ -n "$CONTROL_SPEC" ] || die "--control is required"
[ "$(printf '%s' "$VARIANTS" | jq length)" -gt 0 ] || die "at least one --variant KEY=VALUE is required"
[ "$(printf '%s' "$METRICS" | jq length)" -gt 0 ] || die "at least one --metric is required"
load_env

string_only() {
  if printf '%s' "$1" | jq -e 'type == "number" or type == "boolean"' >/dev/null 2>&1; then
    die "$2 looks like a number or boolean; this skill handles string values (JSON config is fine)"
  fi
}
CONTROL=$(read_value "$CONTROL_SPEC")
string_only "$CONTROL" "--control"

# 1. Read what exists.
if CUR=$(fsx_maybe flag get "$FLAG" --jq '.value | tostring'); then
  [ "$CUR" = "$CONTROL" ] \
    || die "flag $FLAG exists and its value in this environment is not the --control value; not changing it"
  CREATE_FLAG=false
  HAVE=$(fsx feature variant list "$FLAG" --jq '[.[] | {key, id, value: (.value | tostring)}]')
else
  rc=$?
  [ "$rc" -eq 3 ] || exit "$rc"
  CREATE_FLAG=true
  HAVE='[]'
fi
EXISTING=$(api GET "experiment-metrics/?page_size=999" \
  --jq '[(if type == "array" then . else .results end)[] | {name, id, aggregation, direction, event: .definition.event}]')

# 2. Work out what to create; refuse on any conflict before changing anything.
ADD_V='[]'
i=0
n=$(printf '%s' "$VARIANTS" | jq length)
while [ "$i" -lt "$n" ]; do
  SPEC=$(printf '%s' "$VARIANTS" | jq -r ".[$i]")
  KEY=${SPEC%%=*}
  check_name "$KEY" "variant key"
  [ "$KEY" != control ] || die "\"control\" is the flag's own value, not a variant key"
  VALUE=$(read_value "${SPEC#*=}")
  string_only "$VALUE" "variant $KEY"
  OLD=$(printf '%s' "$HAVE" | jq -c --arg k "$KEY" '[.[] | select(.key == $k)][0] // empty')
  if [ -z "$OLD" ]; then
    ADD_V=$(printf '%s' "$ADD_V" | jq -c --arg k "$KEY" --arg v "$VALUE" --arg s "${SPEC#*=}" '. + [{key: $k, value: $v, spec: $s}]')
  else
    [ "$(printf '%s' "$OLD" | jq -r .value)" = "$VALUE" ] \
      || die "variant $KEY of $FLAG exists with a different value; not changing it"
  fi
  i=$((i + 1))
done
ADD_M='[]'
EXPECTS='{}'
i=0
n=$(printf '%s' "$METRICS" | jq length)
while [ "$i" -lt "$n" ]; do
  SPEC=$(printf '%s' "$METRICS" | jq -r ".[$i]")
  NAME=$(printf '%s' "$SPEC" | cut -d: -f1)
  AGG=$(printf '%s' "$SPEC" | cut -d: -f2)
  DIRN=$(printf '%s' "$SPEC" | cut -d: -f3)
  EXPECT=$(printf '%s' "$SPEC" | cut -d: -f4)
  [ -n "$NAME" ] && [ -n "$AGG" ] && [ -n "$DIRN" ] && [ -n "$EXPECT" ] \
    || die "--metric is EVENT:AGGREGATION:DIRECTION:EXPECTED_DIRECTION (got: $SPEC)"
  check_name "$NAME" "metric event"
  OLD=$(printf '%s' "$EXISTING" | jq -c --arg n "$NAME" '[.[] | select(.name == $n)][0] // empty')
  if [ -z "$OLD" ]; then
    ADD_M=$(printf '%s' "$ADD_M" | jq -c --arg n "$NAME" --arg a "$AGG" --arg d "$DIRN" \
      '. + [{name: $n, description: "", aggregation: $a, direction: $d, definition: {version: 1, event: $n}}]')
  else
    [ "$(printf '%s' "$OLD" | jq -r '"\(.aggregation):\(.direction):\(.event)"')" = "$AGG:$DIRN:$NAME" ] \
      || die "metric $NAME exists as $(printf '%s' "$OLD" | jq -r '"\(.aggregation):\(.direction) on event \(.event)"'); not changing it"
  fi
  EXPECTS=$(printf '%s' "$EXPECTS" | jq -c --arg n "$NAME" --arg e "$EXPECT" '. + {($n): $e}')
  i=$((i + 1))
done

# 3. The gate, when anything is to be created.
if [ "$CREATE_FLAG" = true ] || [ "$ADD_V" != '[]' ] || [ "$ADD_M" != '[]' ]; then
  env_info
  PLAN=$(jq -cn --arg f "$FLAG" --argjson cf "$CREATE_FLAG" --arg c "$CONTROL" --arg cs "$CONTROL_SPEC" \
    --argjson v "$ADD_V" --argjson m "$ADD_M" '
    {flag: $f, create_flag: $cf, control: $c, variants: $v, metrics: $m,
     sends: ((if $cf then ["flagsmith feature create \($f) --value \($cs) --enabled"] else [] end)
       + [$v[] | "flagsmith feature variant add \($f) --key \(.key) --value \(.spec) --weight 0"]
       + [$m[] | "flagsmith api <env>/experiment-metrics/ -X POST \(. | {name, aggregation, direction} | tojson)"])}')
  WILL="In environment $ENV_NAME (project $PROJECT, $API_URL): $(printf '%s' "$PLAN" | jq -r --arg c "$(short "$CONTROL")" '
    [ (if .create_flag then "create flag \(.flag), enabled, serving its control value \($c) to everyone" else empty end),
      (.variants[] | "add keyed variant \(.key) at weight 0 (nobody gets it yet)"),
      (.metrics[] | "create metric \(.name) (\(.aggregation) of event \(.name), \(.direction) is better)") ] | join("; ")')."
  gate setup "$PLAN" "$WILL"
  [ "$CREATE_FLAG" = false ] || fsx feature create "$FLAG" --value "$CONTROL" --enabled --description "$DESC" --jq .id >/dev/null
  i=0
  n=$(printf '%s' "$ADD_V" | jq length)
  while [ "$i" -lt "$n" ]; do
    fsx feature variant add "$FLAG" --key "$(printf '%s' "$ADD_V" | jq -r ".[$i].key")" \
      --value "$(printf '%s' "$ADD_V" | jq -r ".[$i].value")" --weight 0 >/dev/null
    i=$((i + 1))
  done
  i=0
  n=$(printf '%s' "$ADD_M" | jq length)
  while [ "$i" -lt "$n" ]; do
    api_body POST experiment-metrics/ "$(printf '%s' "$ADD_M" | jq -c ".[$i]")" --jq .id >/dev/null
    i=$((i + 1))
  done
fi

# 4. Record the ids.
FEATURE_ID=$(fsx feature get "$FLAG" --jq .id)
HAVE=$(fsx feature variant list "$FLAG" --jq '[.[] | {key, id, value: (.value | tostring)}]')
EXISTING=$(api GET "experiment-metrics/?page_size=999" \
  --jq '[(if type == "array" then . else .results end)[] | {name, id}]')
st_put --arg f "$FLAG" --argjson fid "$FEATURE_ID" --arg c "$CONTROL" --argjson v "$HAVE" \
  --argjson m "$EXISTING" --argjson x "$EXPECTS" '
  .flag = $f | .feature_id = $fid | .control = $c
  | .variants = ($v | map({(.key // (.id | tostring)): {id, value}}) | add // {})
  | .metrics = ($x | with_entries(.key as $n | .value = {id: ([$m[] | select(.name == $n)][0].id), expected: .value}))'
out "$(jq -n --arg cf "$CREATE_FLAG" --argjson fid "$FEATURE_ID" --argjson av "$ADD_V" --argjson am "$ADD_M" \
  --slurpfile s "$STATE" '
  {flag: "\(if $cf == "true" then "created" else "reused" end) \($fid)",
   variants: ($s[0].variants | with_entries(.key as $k
     | .value = "\(if ([$av[].key] | index($k)) != null then "created" else "reused" end) \(.value.id)")),
   metrics: ($s[0].metrics | with_entries(.key as $k
     | .value = "\(if ([$am[].name] | index($k)) != null then "created" else "reused" end) \(.value.id)"))}')"
