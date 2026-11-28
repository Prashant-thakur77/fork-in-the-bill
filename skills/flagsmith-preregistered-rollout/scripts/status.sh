#!/bin/sh
# status.sh <dir> [--refresh]
# The experiment's status and Flagsmith's results, reduced to what the decision rule reads:
# identities per arm, chance to beat control and lift per metric, the sample ratio p-value.
# --refresh asks Flagsmith to recompute first (allowed once per 5 minutes; a refusal is reported
# and the last computed results are shown) and waits up to 90 s for the task processor.
# The full-precision snapshot is saved to <dir>/results.json for decide.sh and the receipt.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
REFRESH=0
[ "${2:-}" != --refresh ] || REFRESH=1
load_env
EXP_ID=$(st '.experiment.id // empty')
[ -n "$EXP_ID" ] || die "no experiment in $DIR: run start.sh first"
NAMES=$(jq -c '.metrics | to_entries | map({key: (.value.id | tostring), value: .key}) | from_entries' "$STATE")
EXP=$(api GET "experiments/$EXP_ID/" --jq '{status, started_at, ended_at}')

# refresh WHAT  POST <experiment>/WHAT/refresh/. A 429 is Flagsmith's rate limit: reported, not retried.
refresh() {
  _e=$(mktemp)
  _r=0
  _o=$("$FS" api "api/v1/environments/$ENV_KEY/experiments/$EXP_ID/$1/refresh/" -X POST 2>"$_e" </dev/null) || _r=$?
  log_call "$_r" api "api/v1/environments/$ENV_KEY/experiments/$EXP_ID/$1/refresh/" -X POST
  if [ "$_r" -eq 0 ]; then
    rm -f "$_e"
    echo accepted
  elif grep -q 'returned 429' "$_e"; then
    printf 'refused (429): %s\n' "$(grep '^{' "$_e" | jq -r '.detail // .' 2>/dev/null | head -1)"
    rm -f "$_e"
  else
    {
      printf 'Flagsmith error (exit %s) from: flagsmith api .../experiments/%s/%s/refresh/ -X POST\n' "$_r" "$EXP_ID" "$1"
      redact "$(cat "$_e")"
      [ -z "$_o" ] || redact "$_o"
    } >&2
    rm -f "$_e"
    exit "$_r"
  fi
}

SNAP="$NAMES as \$names | .results as \$r | if \$r == null then {as_of: null} else {
  as_of: \$r.as_of, is_final: \$r.is_final, last_error_at: \$r.last_error_at, srm_p: \$r.payload.srm_p_value,
  metrics: [\$r.payload.metrics[]? | {metric: (\$names[.metric_id | tostring] // (.metric_id | tostring)),
    n: (.variants | map_values(.n)),
    mean: (.variants | map_values(if (.n // 0) > 0 then .sum / .n else null end)),
    inference: ((.inference // {}) | map_values(if . == null then null else {chance_to_win, lift, ci_low, ci_high} end))}]
} end"

NOTE=null
if [ "$REFRESH" = 1 ]; then
  BEFORE=$(api GET "experiments/$EXP_ID/results/" --jq '.results.as_of // ""')
  R1=$(refresh exposures)
  R2=$(refresh results)
  NOTE=$(jq -cn --arg a "$R1" --arg b "$R2" '{exposures: $a, results: $b}')
  if [ "$R2" = accepted ]; then
    t=0
    while [ "$t" -lt 90 ]; do
      sleep 3
      t=$((t + 3))
      AS_OF=$(api GET "experiments/$EXP_ID/results/" --jq '.results.as_of // ""')
      [ -z "$AS_OF" ] || [ "$AS_OF" = "$BEFORE" ] || break
    done
  fi
fi
RES=$(api GET "experiments/$EXP_ID/results/" --jq "$SNAP")
printf '%s\n' "$RES" >"$DIR/results.json"

out "$(jq -n --argjson e "$EXP" --argjson r "$RES" --argjson note "$NOTE" '
  def r3: if . == null then null else (. * 1000 | round / 1000) end;
  {status: $e.status, as_of: $r.as_of, refresh: $note,
   n: ($r.metrics[0].n // null), srm_p: ($r.srm_p | r3),
   metrics: (($r.metrics // []) | map({key: .metric, value: (
     if (.inference | length) == 0 or ([.inference[]] | all(. == null)) then "collecting data"
     else (.inference | map_values(if . == null then null else {ctw: (.chance_to_win | r3), lift: (.lift | r3)} end)) end)})
     | from_entries)}
  | if .refresh == null then del(.refresh) else . end')"
