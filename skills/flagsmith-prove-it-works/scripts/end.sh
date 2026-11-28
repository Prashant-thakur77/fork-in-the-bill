#!/bin/sh
# end.sh <dir>                                   print the plan and its id; change nothing (exit 10)
# end.sh <dir> --approve PLAN_ID --by NAME       end the experiment with the rule's rollout decision
#
# The approval gate. Without --approve nothing is sent: the plan says exactly what will change
# and is saved to <dir>/plan.json. PLAN_ID is a hash of that plan, so an approval only works for
# the plan the human saw; if anything changed since (decision, experiment, flag), it is refused
# (exit 11). After ending, verify.sh checks that a fresh identity gets the winner.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
shift
APPROVE=
BY=
while [ $# -gt 0 ]; do
  case $1 in
    --approve) APPROVE=$2 ;;
    --by) BY=$2 ;;
    *) die "unknown option: $1" ;;
  esac
  shift 2
done
check_prereg
[ -f "$DIR/decision.json" ] || die "no decision.json: run decide.sh first"
VERDICT=$(jq -r .verdict "$DIR/decision.json")
case $VERDICT in
  ship | keep_control) ;;
  *) die "the rule's verdict is \"$VERDICT\": nothing to end (wait: check again later; stop_srm: a human looks first)" ;;
esac
[ "$(st '.ended.status // empty')" = "" ] || die "already ended: $(st '.ended | tojson')"
load_env
FLAG=$(st .flag)
SHIP=$(jq -r .ship "$DIR/decision.json")
EXP_ID=$(st .experiment.id)
EXP=$(api GET "experiments/$EXP_ID/" --jq '{status, name}')
[ "$(printf '%s' "$EXP" | jq -r .status)" = running ] \
  || die "experiment $EXP_ID is $(printf '%s' "$EXP" | jq -r .status), not running; nothing sent"
CTX=$(fsx config --jq '{api: .apiUrl.value, project: .project.value, environment: .environment.name}')

# The value read live from Flagsmith, so a change made after the plan was shown changes its id.
if [ "$SHIP" = control ]; then
  VAR_ID=null
  VALUE=$(fsx flag get "$FLAG" --jq '.value | tostring')
else
  VAR_ID=$(jq -r --arg k "$SHIP" '.variants[$k].id // empty' "$STATE")
  [ -n "$VAR_ID" ] || die "no variant id for $SHIP in $STATE"
  VALUE=$(fsx feature variant list "$FLAG" --jq "[.[] | select(.id == $VAR_ID)][0].value // empty | tostring")
  [ -n "$VALUE" ] || die "variant $SHIP ($VAR_ID) is no longer on flag $FLAG"
fi
PLAN=$(jq -cn --argjson e "$EXP" --argjson c "$CTX" --argjson id "$EXP_ID" --arg flag "$FLAG" --arg ship "$SHIP" \
  --arg value "$VALUE" --argjson vid "$VAR_ID" --arg sha "$PREREG_SHA" --arg dsha "$(sha256 "$DIR/decision.json")" '
  {experiment: $id, name: $e.name, environment: $c.environment, project: $c.project, api: $c.api, flag: $flag,
   serves: $ship, value: $value, rollout_decision: (if $ship == "control" then "control" else "variant" end),
   rollout_variant: $vid, prereg_sha256: $sha, decision_sha256: $dsha}')
printf '%s\n' "$PLAN" | jq -S . >"$DIR/plan.json"
PLAN_ID=$(sha256 "$DIR/plan.json" | cut -c1-12)
SHORT=$(printf '%s' "$VALUE" | cut -c1-60)
[ ${#VALUE} -le 60 ] || SHORT="$SHORT..."
if [ "$SHIP" = control ]; then
  WILL="End experiment $EXP_ID \"$(printf '%s' "$EXP" | jq -r .name)\" in environment $(printf '%s' "$CTX" | jq -r .environment) (project $(printf '%s' "$CTX" | jq -r .project), $(printf '%s' "$CTX" | jq -r .api)) with rollout_decision=control. Every identity then gets flag $FLAG's control value ($SHORT); the experiment's targeting is removed and variant weights stay 0."
  UNDO=null
else
  WILL="End experiment $EXP_ID \"$(printf '%s' "$EXP" | jq -r .name)\" in environment $(printf '%s' "$CTX" | jq -r .environment) (project $(printf '%s' "$CTX" | jq -r .project), $(printf '%s' "$CTX" | jq -r .api)) with rollout_decision=variant, rollout_variant=$VAR_ID. Every identity then gets variant $SHIP of flag $FLAG ($SHORT): its weight becomes 100% and the experiment's targeting is removed. The flag's own value stays the control value."
  UNDO="flagsmith flag update $FLAG --weight $SHIP=0 --yes (also needs the human's yes)"
fi

if [ -z "$APPROVE" ]; then
  out "$(jq -n --arg id "$PLAN_ID" --arg will "$WILL" --arg undo "$UNDO" --arg d "$DIR" '
    {approval_needed: true, plan_id: $id, will: $will}
    + (if $undo == "null" then {} else {undo_after: $undo} end)
    + {approve_with: "end.sh \($d) --approve \($id) --by <name of the person who approved>"}')"
  exit 10
fi
[ "$APPROVE" = "$PLAN_ID" ] || {
  printf 'refused: plan changed since approval %s (current plan %s); show the new plan and ask again\n' "$APPROVE" "$PLAN_ID" >&2
  exit 11
}
[ -n "$BY" ] || die "--by NAME is required: the receipt records who approved"

if [ "$SHIP" = control ]; then
  ENDED=$(api POST "experiments/$EXP_ID/complete/" -F rollout_decision=control \
    --jq '{status, rollout_decision, rollout_variant, ended_at}')
else
  ENDED=$(api POST "experiments/$EXP_ID/complete/" -F rollout_decision=variant -F "rollout_variant=$VAR_ID" \
    --jq '{status, rollout_decision, rollout_variant, ended_at}')
fi
st_put --argjson e "$ENDED" --arg ship "$SHIP" --arg id "$PLAN_ID" --arg by "$BY" --arg at "$(now)" \
  '.ended = ($e + {serves: $ship}) | .approval = {plan_id: $id, by: $by, at: $at}'
VERIFY=$("$HERE/verify.sh" "$DIR") || {
  rc=$?
  out "$(jq -n --argjson e "$ENDED" --arg v "$VERIFY" '{ended: $e, verify: ($v | fromjson? // $v)}')"
  exit "$rc"
}
out "$(jq -n --argjson e "$ENDED" --argjson v "$VERIFY" --arg undo "$UNDO" \
  '{ended: $e, verify: $v} + (if $undo == "null" then {} else {undo: $undo} end)')"
