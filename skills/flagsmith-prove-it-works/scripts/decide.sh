#!/bin/sh
# decide.sh <dir>
# Apply the registered rule (prereg.md) to Flagsmith's results (results.json from status.sh).
# Verdicts: wait (not enough data yet), ship (roll out the variant), keep_control, stop_srm (the
# sample ratio check failed: a human looks first). The first ship/keep_control is final: later
# runs print it again and never recompute, so the outcome cannot be re-rolled by peeking.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
check_prereg
if [ -f "$DIR/decision.json" ] && jq -e '.verdict == "ship" or .verdict == "keep_control"' "$DIR/decision.json" >/dev/null; then
  out "$(jq -c '{verdict, ship, checks, final: "decided at \(.decided_at); not recomputed"}' "$DIR/decision.json")"
  exit 0
fi
[ -f "$DIR/results.json" ] || die "no results.json: run status.sh --refresh first"
load_env
EXP_ID=$(st .experiment.id)
FS_CHECK=$(api GET "experiments/$EXP_ID/" --jq "{status, prereg_in_hypothesis: (.hypothesis | contains(\"$PREREG_SHA\"))}")
[ "$(printf '%s' "$FS_CHECK" | jq -r .prereg_in_hypothesis)" = true ] \
  || die "the Flagsmith experiment's hypothesis does not carry this pre-registration's hash $PREREG_SHA"

RULE=$(prereg_rule)
DECISION=$(jq -n --argjson R "$RULE" --slurpfile S "$DIR/results.json" --arg sha "$PREREG_SHA" --arg at "$(now)" \
  --argjson fs "$FS_CHECK" '
  $S[0] as $S
  | ($S.metrics // []) as $M
  | def m(name): ([$M[] | select(.metric == name)][0]);
    def ctw(name): (m(name).inference[$R.ship].chance_to_win? // null);
    def r3: if . == null then null else (. * 1000 | round / 1000) end;
    (m($R.primary.metric).n // {}) as $n
  | [ {check: "n control", value: ($n.control // 0), need: $R.min_n},
      {check: "n \($R.ship)", value: ($n[$R.ship] // 0), need: $R.min_n} ]
    | map(. + {ok: (.value >= .need)}) as $nchecks
  | [ $R.primary, $R.guardrails[] ]
    | map(ctw(.metric) as $c | {check: "\(.metric) chance", value: $c, need: .min_chance,
        ok: ($c != null and $c >= .min_chance)}) as $mchecks
  | {check: "srm_p", value: $S.srm_p, need: $R.srm_alpha, ok: ($S.srm_p == null or $S.srm_p >= $R.srm_alpha)} as $srm
  | (if $S.as_of == null then "wait"
     elif ($nchecks | all(.ok) | not) then "wait"
     elif ($mchecks | any(.value == null)) then "wait"
     elif ($srm.ok | not) then "stop_srm"
     elif ($mchecks | all(.ok)) then "ship"
     else "keep_control" end) as $v
  | {verdict: $v,
     ship: (if $v == "ship" then $R.ship elif $v == "keep_control" then "control" else null end),
     checks: [($nchecks + $mchecks + [$srm])[]
       | "\(.check) \(.value | if type == "number" then r3 else . end) (need \(if .check == "srm_p" then "null or " else "" end)>= \(.need)): \(if .ok then "ok" else "no" end)"],
     experiment_status: $fs.status, results_as_of: $S.as_of, prereg_sha256: $sha, decided_at: $at}')
printf '%s\n' "$DECISION" >"$DIR/decision.json"
out "$(printf '%s' "$DECISION" | jq -c '{verdict, ship, checks}
  + (if .experiment_status != "running" then {experiment_status} else {} end)')"
