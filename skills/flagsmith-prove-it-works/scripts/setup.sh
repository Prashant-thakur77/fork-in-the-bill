#!/bin/sh
# setup.sh <dir> <flag> --control VALUE --variant KEY=VALUE... --metric EVENT:AGG:DIR:EXPECTED...
# Create or reuse the multivariate flag (value = control, enabled), its keyed variants (weight 0)
# and the experiment metrics. Anything that exists with a different definition is left alone and
# reported. VALUE may be @file. Ids go to <dir>/state.json.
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
while [ $# -gt 0 ]; do
  case $1 in
    --control) CONTROL_SPEC=$2 ;;
    --variant) VARIANTS=$(printf '%s' "$VARIANTS" | jq -c --arg s "$2" '. + [$s]') ;;
    --metric) METRICS=$(printf '%s' "$METRICS" | jq -c --arg s "$2" '. + [$s]') ;;
    --description) DESC=$2 ;;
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

# The flag: the environment's value must already be the control value when it exists.
if CUR=$(fsx_maybe flag get "$FLAG" --jq '{type, value: (.value | tostring)}'); then
  [ "$(printf '%s' "$CUR" | jq -r .value)" = "$CONTROL" ] \
    || die "flag $FLAG exists and its value in this environment is not the --control value; not changing it"
  FLAG_NOTE=reused
else
  rc=$?
  [ "$rc" -eq 3 ] || exit "$rc"
  fsx feature create "$FLAG" --value "$CONTROL" --enabled --description "$DESC" --jq .id >/dev/null
  FLAG_NOTE=created
fi
FEATURE_ID=$(fsx feature get "$FLAG" --jq .id)

# Keyed variants. A variant without a key records no exposures, so every one here has a key.
HAVE=$(fsx feature variant list "$FLAG" --jq '[.[] | {key, id, value: (.value | tostring)}]')
VNOTE='{}'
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
    fsx feature variant add "$FLAG" --key "$KEY" --value "$VALUE" --weight 0 >/dev/null
    NOTE=created
  else
    [ "$(printf '%s' "$OLD" | jq -r .value)" = "$VALUE" ] \
      || die "variant $KEY of $FLAG exists with a different value; not changing it"
    NOTE=reused
  fi
  VNOTE=$(printf '%s' "$VNOTE" | jq -c --arg k "$KEY" --arg n "$NOTE" '. + {($k): $n}')
  i=$((i + 1))
done
HAVE=$(fsx feature variant list "$FLAG" --jq '[.[] | {key, id, value: (.value | tostring)}]')
VNOTE=$(jq -cn --argjson n "$VNOTE" --argjson h "$HAVE" \
  '$n | with_entries(.key as $k | .value += " \([$h[] | select(.key == $k)][0].id)")')

# Metrics: EVENT:AGGREGATION:DIRECTION:EXPECTED_DIRECTION, named after the event.
EXISTING=$(api GET "experiment-metrics/?page_size=999" \
  --jq '[(if type == "array" then . else .results end)[] | {name, id, aggregation, direction, event: .definition.event}]')
MSTATE='{}'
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
    BODY=$(jq -cn --arg n "$NAME" --arg a "$AGG" --arg d "$DIRN" \
      '{name: $n, description: "", aggregation: $a, direction: $d, definition: {version: 1, event: $n}}')
    ID=$(api_body POST experiment-metrics/ "$BODY" --jq .id)
    NOTE=created
  else
    [ "$(printf '%s' "$OLD" | jq -r '"\(.aggregation):\(.direction):\(.event)"')" = "$AGG:$DIRN:$NAME" ] \
      || die "metric $NAME exists as $(printf '%s' "$OLD" | jq -r '"\(.aggregation):\(.direction) on event \(.event)"'); not changing it"
    ID=$(printf '%s' "$OLD" | jq -r .id)
    NOTE=reused
  fi
  MSTATE=$(printf '%s' "$MSTATE" | jq -c --arg n "$NAME" --argjson id "$ID" --arg e "$EXPECT" --arg note "$NOTE" \
    '. + {($n): {id: $id, expected: $e, note: $note}}')
  i=$((i + 1))
done

st_put --arg f "$FLAG" --argjson fid "$FEATURE_ID" --arg c "$CONTROL" --argjson v "$HAVE" --argjson m "$MSTATE" \
  '.flag = $f | .feature_id = $fid | .control = $c
   | .variants = ($v | map({(.key // (.id | tostring)): {id, value}}) | add // {})
   | .metrics = ($m | map_values({id, expected}))'
out "$(jq -n --arg f "$FLAG_NOTE" --argjson fid "$FEATURE_ID" --argjson v "$VNOTE" --argjson m "$MSTATE" \
  '{flag: "\($f) \($fid)", variants: $v, metrics: ($m | map_values("\(.note) \(.id)"))}')"
