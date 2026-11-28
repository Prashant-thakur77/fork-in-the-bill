#!/bin/sh
# end.sh <dir> [--approve PLAN_ID --by NAME [--confirm-env NAME]]
# End the experiment with the rule's rollout decision (decision.json). The first run is a dry run:
# it prints exactly what will change and the call that will be sent (exit 10). --approve with the
# plan's id sends it, after saving how the flag is served now (rollback.before_end), then runs
# verify.sh. The plan includes the variant's value read live, so a change made after the plan was
# shown changes its id and the old approval is refused (exit 11).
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
env_info
if [ "$SHIP" = control ]; then
  VAR_ID=null
  VALUE=$(fsx flag get "$FLAG" --jq '.value | tostring')
  FIELDS="-F rollout_decision=control"
  WHAT="flag $FLAG's control value ($(short "$VALUE")) for every identity; variant weights stay 0"
else
  VAR_ID=$(jq -r --arg k "$SHIP" '.variants[$k].id // empty' "$STATE")
  [ -n "$VAR_ID" ] || die "no variant id for $SHIP in $STATE"
  VALUE=$(fsx feature variant list "$FLAG" --jq "[.[] | select(.id == $VAR_ID)][0].value // empty | tostring")
  [ -n "$VALUE" ] || die "variant $SHIP ($VAR_ID) is no longer on flag $FLAG"
  FIELDS="-F rollout_decision=variant -F rollout_variant=$VAR_ID"
  WHAT="variant $SHIP of flag $FLAG ($(short "$VALUE")) for every identity: its weight becomes 100% (the flag's own value stays control)"
fi
PLAN=$(jq -cn --argjson id "$EXP_ID" --arg flag "$FLAG" --arg ship "$SHIP" --arg value "$VALUE" --argjson vid "$VAR_ID" \
  --arg sha "$PREREG_SHA" --arg dsha "$(sha256 "$DIR/decision.json")" --arg f "$FIELDS" \
  '{experiment: $id, flag: $flag, serves: $ship, value: $value, rollout_variant: $vid,
    prereg_sha256: $sha, decision_sha256: $dsha,
    sends: ["flagsmith api <env>/experiments/\($id)/complete/ -X POST \($f)"]}')
WILL="In environment $ENV_NAME (project $PROJECT, $API_URL): end experiment $EXP_ID \"$(printf '%s' "$EXP" | jq -r .name)\" and serve $WHAT. The experiment's targeting is removed. Undo afterwards: rollback.sh $DIR."
gate end "$PLAN" "$WILL"

snapshot before_end
# shellcheck disable=SC2086 # FIELDS is a fixed list of -F key=value words
ENDED=$(api POST "experiments/$EXP_ID/complete/" $FIELDS --jq '{status, rollout_decision, rollout_variant, ended_at}')
st_put --argjson e "$ENDED" --arg ship "$SHIP" '.ended = ($e + {serves: $ship})'
VERIFY=$("$HERE/verify.sh" "$DIR") || {
  rc=$?
  out "$(jq -n --argjson e "$ENDED" --arg v "$VERIFY" '{ended: $e, verify: ($v | fromjson? // $v)}')"
  exit "$rc"
}
out "$(jq -n --argjson e "$ENDED" --argjson v "$VERIFY" --arg d "$DIR" '{ended: $e, verify: $v, undo: "rollback.sh \($d)"}')"
