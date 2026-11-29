#!/bin/sh
# receipt.sh <dir> [--pr NUMBER]
# Write <dir>/receipt.md: the pre-registration hash (and its git tag), the results the rule read,
# the decision, who approved each change, the saved rollback state, what Flagsmith served
# afterwards, and every Flagsmith CLI call made. No Flagsmith call. With --pr, also post it as a
# comment on that pull request with `gh` (needs gh logged in).
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need jq
use_dir "${1:-}"
PR=
[ "${2:-}" != --pr ] || PR=${3:?--pr needs a pull request number}
check_prereg
R="$DIR/receipt.md"
EMPTY=$(mktemp)
printf '{}\n' >"$EMPTY"
jfile() { if [ -f "$1" ]; then printf '%s' "$1"; else printf '%s' "$EMPTY"; fi; }
[ -f "$LOG" ] || : >"$LOG"
FLAG=$(st .flag)
READS=$(flag_reads)
# Keep the cleanup plan in state, so the receipt still shows it after the flag is archived.
if [ -n "$READS" ] && [ "$(st '.ended != null and .cleaned == null and .rolled_back == null')" = true ]; then
  st_put --arg r "$READS" --arg at "$(now)" '.cleanup_plan = {at: $at, places: ($r | split("\n") | map(select(length > 0)))}'
fi

jq -rn --slurpfile s "$STATE" --slurpfile res "$(jfile "$DIR/results.json")" \
  --slurpfile dec "$(jfile "$DIR/decision.json")" --slurpfile plan "$(jfile "$DIR/plan-end.json")" \
  --slurpfile calls "$LOG" --arg sha "$PREREG_SHA" --arg at "$(now)" --arg d "$DIR" --arg reads "$READS" '
  $s[0] as $s | $res[0] as $res | $dec[0] as $dec | $plan[0] as $plan
  | def r3: if . == null then "-" else (. * 1000 | round / 1000 | tostring) end;
    def cell: tostring | gsub("\\|"; "\\|");
    def arg: gsub("\\s+"; " ") | if length > 90 then .[0:87] + "..." else . end
      | if test("[ \"{}|$]") then tojson else . end;
    def served: "value \(.value | .[0:40] | cell)..., \(if .enabled then "enabled" else "disabled" end), weights \(.weights | tojson)";
  "# Experiment receipt: \($s.name // $s.flag)",
  "",
  "| | |", "|---|---|",
  "| Flag | `\($s.flag)` (feature \($s.feature_id)) |",
  "| Where | \($plan.environment // "-") environment, project \($plan.project // "-"), \($plan.api // "-") |",
  "| Pre-registration | `prereg.md` sha256 `\($sha)`, written \($s.prereg.written_at)"
    + (if $s.prereg.git then ", git commit `\($s.prereg.git.commit)`, tag `\($s.prereg.git.tag)`" else "" end) + " |",
  "| Experiment | \($s.experiment.id), started \($s.experiment.started_at // "-"), ended \($s.ended.ended_at // "not ended") |",
  "| Decision | \($dec.verdict // "-") (ship `\($dec.ship // "-")`), decided \($dec.decided_at // "-") from results as of \($dec.results_as_of // "-") |",
  "| Approvals | " + (($s.approvals // {}) | to_entries | map("\(.key): plan `\(.value.plan_id)` by \(.value.by | cell) at \(.value.at)"
      + (if .value.production_confirmed then " (production, name typed)" else "" end)) | if length == 0 then "none" else join("; ") end) + " |",
  "| Ended with | " + (if $s.ended then "rollout_decision=\($s.ended.rollout_decision)" + (if $s.ended.rollout_variant then ", rollout_variant=\($s.ended.rollout_variant)" else "" end) + ", status \($s.ended.status)" else "-" end) + " |",
  "| Verified | " + (if $s.verified then "\(if $s.verified.ok then "yes" else "NO" end): fresh identity `\($s.verified.fresh_identity.id)` got `\($s.verified.fresh_identity.variant)` (\($s.verified.fresh_identity.reason)), weights \($s.verified.weights | tojson) at \($s.verified.at)" else "-" end) + " |",
  "| Rollback | " + (if $s.rolled_back then "done (\($s.rolled_back.how)) at \($s.rolled_back.at)"
      elif $s.rollback.before_end then "saved before end (\($s.rollback.before_end.at)): \($s.rollback.before_end | served); revert with `rollback.sh \($d)`"
      else "-" end) + " |",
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
  "## Cleanup plan",
  "",
  (($s.ended.serves // "") as $w
   | def places($list): [$list[0:20][] | capture("^(?<at>[^:]+:[0-9]+):(?<text>.*)$")
       | "- `\(.at)`: `\(.text | gsub("^\\s+"; "") | .[0:80] | gsub("`"; "'"'"'"))`"] | join("\n");
     def asks($n): "`\($s.flag)` now serves `\($w)` to everyone. `git grep` finds it in \($n) place(s); in each, keep only the `\($w)` branch (or use its value directly) and drop the other:\n\n";
   if $s.cleaned then
     (if $s.cleanup_plan then "Planned in the receipt of \($s.cleanup_plan.at): " + asks($s.cleanup_plan.places | length)
        + places($s.cleanup_plan.places) + "\n\n" else "" end)
     + "Done: flag `\($s.flag)` archived at \($s.cleaned.at) after `git grep` found no reads at \($s.cleaned.checked)"
     + (if $s.approvals.cleanup then " (plan `\($s.approvals.cleanup.plan_id)` approved by \($s.approvals.cleanup.by | cell))" else "" end) + "."
   elif ($s.ended | not) then "After the experiment ends."
   elif $s.rolled_back then "None: the rollout was rolled back."
   else ($reads | split("\n") | map(select(length > 0))) as $r
     | if ($r | length) == 0 then "No tracked file mentions `\($s.flag)` any more: `cleanup.sh \($d)` can archive it (gated)."
       else asks($r | length) + places($r)
         + "\n\nAfter that change merges, `cleanup.sh \($d) --ref <merged branch>` archives the flag (gated: dry run, approval, production name)."
       end end),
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
POSTED=null
if [ -n "$PR" ]; then
  need gh
  URL=$(gh pr comment "$PR" --body-file "$R")
  POSTED=$(jq -cn --arg u "$URL" '$u')
fi
out "$(jq -n --arg r "$R" --argjson c "$(wc -l <"$LOG" | tr -d ' ')" --argjson p "$POSTED" \
  '{receipt: $r, calls: $c} + (if $p == null then {} else {pr_comment: $p} end)')"
