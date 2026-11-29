#!/bin/sh
# receipt.sh <dir> [--pr N]
# Writes <dir>/receipt.md: what was checked, every flag with its verdict and evidence, what was
# archived, the pull request that removed dead code (pr.sh), who approved which plan, what verify.sh
# found, the rollback command, and every Flagsmith CLI call made (from <dir>/calls.jsonl, key
# redacted). --pr N also posts it as a comment with gh. Commit <dir>.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need jq
use_dir "${1:-}"
PR=
[ "${2:-}" != --pr ] || PR=${3:-}
[ -f "$DIR/inventory.json" ] || die "no $DIR/inventory.json: run inventory.sh first"
VERIFY=
if [ "$(st '.archived.at // empty')" != "" ]; then
  VERIFY=$("$HERE/verify.sh" "$DIR" 2>/dev/null) || true
fi
{
  printf '# Flag hygiene receipt\n\n'
  printf 'Inventory: %s, repository path `%s`, flags changed less than %s day(s) ago left alone.\n\n' \
    "$(st .inventory.at)" "$(st .inventory.repo)" "$(st .inventory.min_age_days)"
  printf '| Flag | Verdict | Why | Files that mention it | Days since change |\n|---|---|---|---|---|\n'
  jq -r '.[] | "| `\(.flag)` | \(.verdict) | \(.reasons | join("; ")) | \(.evidence.refs) | \(.evidence.days_since_change // "n/a") |"' "$DIR/inventory.json"
  printf '\n## Changes\n\n'
  if [ "$(st '.pr.url // empty')" != "" ]; then
    printf 'Dead code removed in %s (%s): %s no longer read in %s. The PR body holds the evidence.\n\n' \
      "$(st .pr.url)" "$(st 'if .pr.state == "MERGED" then "merged \(.pr.merged_at)" else "not merged when this receipt was written" end')" \
      "$(st '.pr.flags | map("`\(.)`") | join(", ")')" "$(st '.pr.files | map("`\(.)`") | join(", ")')"
  fi
  if [ "$(st '.archived.at // empty')" = "" ]; then
    printf 'Nothing archived.\n'
  else
    printf 'Archived: %s.\n\n' "$(st '.rollback as $r | .archived.flags | map("`\(.)` at \($r[.].archived_at // "?")") | join(", ")')"
    printf 'Approved: %s\n\n' "$(st '.approvals // {} | to_entries | map("\(.key) plan `\(.value.plan_id)` by \(.value.by) at \(.value.at)" + (if .value.production_confirmed then " (production name typed)" else "" end)) | join("; ")')"
    [ -z "$VERIFY" ] || printf 'Verify: `%s`\n\n' "$VERIFY"
    if [ "$(st '.restored.at // empty')" != "" ]; then
      printf 'Rolled back (unarchived) at %s.\n\n' "$(st .restored.at)"
    else
      printf 'Undo, in one command (gated): `rollback.sh %s`. Archived flags are still served as before until someone deletes them.\n\n' "$DIR"
    fi
  fi
  printf '## Flagsmith CLI calls\n\n'
  if [ -f "$LOG" ]; then
    jq -r '"- `flagsmith \(.argv | join(" "))` (exit \(.exit))"' "$LOG"
  fi
} >"$DIR/receipt.md"
if [ -n "$PR" ]; then
  need gh
  gh pr comment "$PR" --body-file "$DIR/receipt.md" >/dev/null
fi
out "$(jq -n --arg f "$DIR/receipt.md" --arg pr "$PR" '{receipt: $f} + (if $pr == "" then {} else {posted_to_pr: $pr} end)')"
