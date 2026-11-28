#!/bin/sh
# start.sh <dir>
# Create the experiment from prereg.md (its hypothesis carries the file's SHA-256) and start it.
# Every variant of the flag is in the rollout; the shipped one gets the registered split, others 0.
# Safe to run again: an experiment already recorded or already carrying this hash is reused.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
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
  elif [ "$(printf '%s' "$OPEN" | jq length)" -gt 0 ]; then
    die "flag $FLAG already has an unfinished experiment: $(printf '%s' "$OPEN" | jq -c 'map({id, status})')"
  fi
fi

if [ -z "$EXP_ID" ]; then
  # Control is the flag's own value, so the environment must still serve the registered control.
  NOW=$(fsx flag get "$FLAG" --jq '.value | tostring')
  [ "$NOW" = "$(st .control)" ] || die "flag $FLAG no longer has the control value from setup.sh in this environment"
  VARS=$(fsx feature variant list "$FLAG" --jq '[.[] | {key, id}]')
  HYP=$(prereg_hypothesis)
  BODY=$(jq -cn --argjson fid "$FID" --arg name "$(st .name)" --arg hyp "$HYP" --arg sha "$PREREG_SHA" \
    --arg c "$(st .control)" --argjson vars "$VARS" --arg ship "$SHIP" --argjson split "$SPLIT" \
    --slurpfile s "$STATE" '{
      feature: $fid, name: $name,
      hypothesis: "\($hyp)\n\nPre-registered with its decision rule: prereg.md sha256 \($sha)",
      metrics: [$s[0].metrics | to_entries[] | {metric: .value.id, expected_direction: .value.expected}],
      experiment_rollout: {enabled: true, rollout_percentage: 100,
        feature_state_value: {type: "string", value: $c},
        multivariate_feature_state_values: [$vars[]
          | {multivariate_feature_option: .id, percentage_allocation: (if .key == $ship then $split else 0 end)}]}}')
  EXP_ID=$(api_body POST experiments/ "$BODY" --jq .id)
fi
st_put --argjson id "$EXP_ID" '.experiment.id = $id'

STATUS=$(api GET "experiments/$EXP_ID/" --jq .status)
if [ "$STATUS" = created ]; then
  RES=$(api POST "experiments/$EXP_ID/start/" --jq "$SHOW")
else
  RES=$(api GET "experiments/$EXP_ID/" --jq "$SHOW")
fi
st_put --argjson r "$RES" '.experiment += {started_at: $r.started_at}'
out "$(printf '%s' "$RES" | jq -c --arg ship "$SHIP" --argjson split "$SPLIT" \
  '. + {split: {control: (100 - $split), ($ship): $split}}')"
