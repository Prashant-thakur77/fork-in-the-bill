#!/bin/sh
# receipt.sh <dir>
# Write <dir>/receipt.md: the pre-registration hash, the results the rule read, the decision, the
# approval, what Flagsmith served afterwards, and every Flagsmith CLI call made. No Flagsmith call.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need jq
use_dir "${1:-}"
check_prereg
R="$DIR/receipt.md"
EMPTY=$(mktemp)
printf '{}\n' >"$EMPTY"
jfile() { if [ -f "$1" ]; then printf '%s' "$1"; else printf '%s' "$EMPTY"; fi; }
[ -f "$LOG" ] || : >"$LOG"

jq -rn --slurpfile s "$STATE" --slurpfile res "$(jfile "$DIR/results.json")" \
  --slurpfile dec "$(jfile "$DIR/decision.json")" --slurpfile plan "$(jfile "$DIR/plan.json")" \
  --slurpfile calls "$LOG" --arg sha "$PREREG_SHA" --arg at "$(now)" '
  $s[0] as $s | $res[0] as $res | $dec[0] as $dec | $plan[0] as $plan
  | def r3: if . == null then "-" else (. * 1000 | round / 1000 | tostring) end;
    def cell: tostring | gsub("\\|"; "\\|");
    def arg: gsub("\\s+"; " ") | if length > 90 then .[0:87] + "..." else . end
      | if test("[ \"{}|$]") then tojson else . end;
  "# Experiment receipt: \($s.name // $s.flag)",
  "",
  "| | |", "|---|---|",
  "| Flag | `\($s.flag)` (feature \($s.feature_id)) |",
  "| Where | \($plan.environment // "-") environment, project \($plan.project // "-"), \($plan.api // "-") |",
  "| Pre-registration | `prereg.md` sha256 `\($sha)`, written \($s.prereg.written_at)"
    + (if $s.prereg.git then ", git commit `\($s.prereg.git.commit)`, tag `\($s.prereg.git.tag)`" else "" end) + " |",
  "| Experiment | \($s.experiment.id), started \($s.experiment.started_at // "-"), ended \($s.ended.ended_at // "not ended") |",
  "| Decision | \($dec.verdict // "-") (ship `\($dec.ship // "-")`), decided \($dec.decided_at // "-") from results as of \($dec.results_as_of // "-") |",
  "| Approval | " + (if $s.approval then "plan `\($s.approval.plan_id)` approved by \($s.approval.by | cell) at \($s.approval.at)" else "none" end) + " |",
  "| Ended with | " + (if $s.ended then "rollout_decision=\($s.ended.rollout_decision)" + (if $s.ended.rollout_variant then ", rollout_variant=\($s.ended.rollout_variant)" else "" end) + ", status \($s.ended.status)" else "-" end) + " |",
  "| Verified | " + (if $s.verified then "\(if $s.verified.serves_winner then "yes" else "NO" end): fresh identity `\($s.verified.fresh_identity.id)` got `\($s.verified.fresh_identity.variant)` (\($s.verified.fresh_identity.reason)), weights \($s.verified.weights | tojson) at \($s.verified.at)" else "-" end) + " |",
  "",
  "## Results the rule read (Flagsmith, as of \($res.as_of // "-"))",
  "",
  "| metric | arm | n | mean | chance to beat control | lift | 95% interval |",
  "|---|---|---|---|---|---|---|",
  ($res.metrics // [] | .[] | . as $m | ($m.n | keys[]) as $arm
    | ($m.inference[$arm] // null) as $i
    | "| \($m.metric) | \($arm) | \($m.n[$arm]) | \($m.mean[$arm] | r3) | \($i.chance_to_win? | r3) | \($i.lift? | r3) | "
      + (if $i then "[\($i.ci_low | r3), \($i.ci_high | r3)]" else "-" end) + " |"),
  "",
  "Sample ratio p-value: \($res.srm_p | r3)",
  "",
  "## Rule checks",
  "",
  ($dec.checks // [] | .[] | "- \(.)"),
  "",
  "## Flagsmith CLI calls (\($calls | length))",
  "",
  "```text",
  ($calls | reduce .[] as $c ([]; if length > 0 and .[-1].argv == $c.argv and .[-1].exit == $c.exit
      then .[-1].times += 1 else . + [$c + {times: 1}] end)
    | .[] | "\(.at)  flagsmith \(.argv | map(arg) | join(" "))"
      + (if .exit != 0 then "  [exit \(.exit)]" else "" end) + (if .times > 1 then "  (x\(.times))" else "" end)),
  "```",
  "",
  "Written \($at) by receipt.sh. The environment key is shown as <env>."' >"$R"
rm -f "$EMPTY"
out "$(jq -n --arg r "$R" --argjson c "$(wc -l <"$LOG" | tr -d ' ')" '{receipt: $r, calls: $c}')"
