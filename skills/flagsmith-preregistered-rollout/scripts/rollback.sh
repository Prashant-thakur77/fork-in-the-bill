#!/bin/sh
# rollback.sh <dir> [--approve PLAN_ID --by NAME [--confirm-env NAME]]
# One command back to control. While the experiment runs: end it now with rollout_decision=control.
# After end.sh rolled a variant out: put the flag's variant weights (and enabled state) back to
# what was saved just before (rollback.before_end). Same gate as every change: a dry run first
# (exit 10), --approve with the plan's id to send it. Then checks that a fresh identity gets control.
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
[ "$(st '.rolled_back.at // empty')" = "" ] || die "already rolled back: $(st '.rolled_back | tojson')"
EXP_ID=$(st '.experiment.id // empty')
[ -n "$EXP_ID" ] || die "no experiment in $DIR: nothing to roll back"
load_env
FLAG=$(st .flag)
env_info
STATUS=$(api GET "experiments/$EXP_ID/" --jq .status)
if [ "$STATUS" = running ]; then
  HOW=end_with_control
  SEND="flagsmith api <env>/experiments/$EXP_ID/complete/ -X POST -F rollout_decision=control"
  WILL="In environment $ENV_NAME (project $PROJECT, $API_URL): end experiment $EXP_ID now with rollout_decision=control, before the rule has decided. Every identity gets flag $FLAG's control value again."
elif [ "$(st '.ended.serves // empty')" != "" ] && [ "$(st .ended.serves)" != control ]; then
  HOW=restore_weights
  SAVED=$(st '.rollback.before_end // empty | tojson')
  [ -n "$SAVED" ] || die "no saved state from before end.sh in $STATE"
  WEIGHTS=$(printf '%s' "$SAVED" | jq -r '[.weights | to_entries[] | "\(.key)=\(.value + 0)"] | join(",")')
  TOGGLE=$(printf '%s' "$SAVED" | jq -r 'if .enabled then "--enable" else "--disable" end')
  SEND="flagsmith flag update $FLAG --weight $WEIGHTS $TOGGLE --yes"
  WILL="In environment $ENV_NAME (project $PROJECT, $API_URL): put flag $FLAG back as it was before the rollout (saved $(printf '%s' "$SAVED" | jq -r .at)): weights $WEIGHTS, $(printf '%s' "$SAVED" | jq -r 'if .enabled then "enabled" else "disabled" end'). Every identity gets the control value again."
else
  die "experiment $EXP_ID is $STATUS and serves control already: nothing to roll back"
fi
PLAN=$(jq -cn --arg how "$HOW" --arg s "$SEND" --argjson id "$EXP_ID" --arg f "$FLAG" \
  '{rollback: $how, experiment: $id, flag: $f, sends: [$s]}')
gate rollback "$PLAN" "$WILL"

snapshot before_rollback
if [ "$HOW" = end_with_control ]; then
  DONE=$(api POST "experiments/$EXP_ID/complete/" -F rollout_decision=control --jq '{status, rollout_decision, ended_at}')
  st_put --argjson e "$DONE" '.ended = ($e + {serves: "control"})'
else
  fsx flag update "$FLAG" --weight "$WEIGHTS" "$TOGGLE" --yes >/dev/null
  DONE=$(jq -cn --arg w "$WEIGHTS" '{weights: $w}')
fi
st_put --arg how "$HOW" --arg at "$(now)" '.rolled_back = {how: $how, at: $at}'
VERIFY=$("$HERE/verify.sh" "$DIR") || {
  rc=$?
  out "$(jq -n --argjson d "$DONE" --arg v "$VERIFY" '{rolled_back: $d, verify: ($v | fromjson? // $v)}')"
  exit "$rc"
}
out "$(jq -n --argjson d "$DONE" --argjson v "$VERIFY" '{rolled_back: $d, verify: $v}')"
