#!/bin/sh
# start.sh <dir> [--approve PLAN_ID --by NAME [--confirm-env NAME]]
# Create the experiment from prereg.md (its hypothesis carries the file's SHA-256) and start it.
# Every variant of the flag is in the rollout; the shipped one gets the registered split, others 0.
# The first run is a dry run: it prints the plan (exit 10). --approve with its id sends it, after
# saving how the flag is served now (rollback.before_start). Safe to run again: an experiment
# already recorded, or already carrying this hash, is reused.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
shift
APPROVE=
BY=
CONFIRM_ENV=
while [ $# -gt 0 ]; do
  case $1 in
    --approve) APPROVE=$2 ;;
    --by) BY=$2 ;;
    --confirm-env) CONFIRM_ENV=$2 ;;
    *) die "unknown option: $1" ;;
  esac
  shift 2
done
check_prereg
load_env
FLAG=$(st .flag)
FID=$(st .feature_id)
RULE=$(prereg_rule)
SHIP=$(printf '%s' "$RULE" | jq -r .ship)
SPLIT=$(printf '%s' "$RULE" | jq -r .split)
SHOW='{id, status, started_at, prereg_in_hypothesis: (.hypothesis | contains("'"$PREREG_SHA"'"))}'

EXP_ID=$(st '.experiment.id // empty')
if [ -z "$EXP_ID" ]; then
  # An experiment on this flag that is not finished: reuse it only if it carries this hash.
  OPEN=$(api GET "experiments/?page_size=100" --jq "[(if type == \"array\" then . else .results end)[]
    | select((.feature | if type == \"object\" then .id else . end) == $FID)
    | select(.status == \"created\" or .status == \"running\")
    | {id, status, mine: (.hypothesis // \"\" | contains(\"$PREREG_SHA\"))}]")
  if [ "$(printf '%s' "$OPEN" | jq '[.[] | select(.mine)] | length')" -gt 0 ]; then
    EXP_ID=$(printf '%s' "$OPEN" | jq -r '[.[] | select(.mine)][0].id')
    st_put --argjson id "$EXP_ID" '.experiment.id = $id'
  elif [ "$(printf '%s' "$OPEN" | jq length)" -gt 0 ]; then
    die "flag $FLAG already has an unfinished experiment: $(printf '%s' "$OPEN" | jq -c 'map({id, status})')"
  fi
fi
STATUS=
[ -z "$EXP_ID" ] || STATUS=$(api GET "experiments/$EXP_ID/" --jq .status)
if [ -n "$EXP_ID" ] && [ "$STATUS" != created ]; then
  RES=$(api GET "experiments/$EXP_ID/" --jq "$SHOW")
  st_put --argjson r "$RES" '.experiment += {started_at: $r.started_at}'
  out "$RES"
  exit 0
fi

# Control is the flag's own value, so the environment must still serve the registered control.
NOW=$(fsx flag get "$FLAG" --jq '.value | tostring')
[ "$NOW" = "$(st .control)" ] || die "flag $FLAG no longer has the control value from setup.sh in this environment"
VARS=$(fsx feature variant list "$FLAG" --jq '[.[] | {key, id}]')
BODY=$(jq -cn --argjson fid "$FID" --arg name "$(st .name)" --arg hyp "$(prereg_hypothesis)" --arg sha "$PREREG_SHA" \
  --arg c "$(st .control)" --argjson vars "$VARS" --arg ship "$SHIP" --argjson split "$SPLIT" \
  --slurpfile s "$STATE" '{
    feature: $fid, name: $name,
    hypothesis: "\($hyp)\n\nPre-registered with its decision rule: prereg.md sha256 \($sha)",
    metrics: [$s[0].metrics | to_entries[] | {metric: .value.id, expected_direction: .value.expected}],
    experiment_rollout: {enabled: true, rollout_percentage: 100,
      feature_state_value: {type: "string", value: $c},
      multivariate_feature_state_values: [$vars[]
        | {multivariate_feature_option: .id, percentage_allocation: (if .key == $ship then $split else 0 end)}]}}')
env_info
if [ -z "$EXP_ID" ]; then
  SENDS='["flagsmith api <env>/experiments/ -X POST --input <body in plan-start.json>", "flagsmith api <env>/experiments/<new id>/start/ -X POST"]'
else
  SENDS="[\"flagsmith api <env>/experiments/$EXP_ID/start/ -X POST\"]"
fi
PLAN=$(jq -cn --argjson b "$BODY" --argjson s "$SENDS" --arg e "$EXP_ID" '{experiment: $e, body: $b, sends: $s}')
WILL="In environment $ENV_NAME (project $PROJECT, $API_URL): start experiment \"$(st .name)\" on flag $FLAG. $SPLIT% of identities get variant $SHIP ($(short "$(jq -r --arg k "$SHIP" '.variants[$k].value' "$STATE")")), the rest keep control; metrics $(st '[.metrics | to_entries[] | "\(.key) (\(.value.expected))"] | join(", ")'). The flag is locked while it runs. To stop it early: rollback.sh $DIR (ends it with control)."
gate start "$PLAN" "$WILL"

snapshot before_start
[ -n "$EXP_ID" ] || EXP_ID=$(api_body POST experiments/ "$BODY" --jq .id)
st_put --argjson id "$EXP_ID" '.experiment.id = $id'
RES=$(api POST "experiments/$EXP_ID/start/" --jq "$SHOW")
st_put --argjson r "$RES" '.experiment += {started_at: $r.started_at}'
out "$(printf '%s' "$RES" | jq -c --arg ship "$SHIP" --argjson split "$SPLIT" \
  '. + {split: {control: (100 - $split), ($ship): $split}}')"
