#!/bin/sh
# archive.sh <dir> [--approve PLAN_ID --by NAME [--confirm-env NAME]]
# Archive the flags inventory.sh marked "archive", and the flags whose code pr.sh removed once that
# pull request is merged (`gh pr view`). Before planning it checks again that no tracked file
# mentions them (anything that changed since the inventory is refused, so run inventory.sh again;
# after a merge, git pull first). Same gate as every change: a dry run first (exit 10) with the plan
# id, the exact list and the evidence for each flag; --approve with that id to send it. Each flag's
# state in this environment is saved first, so rollback.sh can unarchive them all in one command.
# Run it again after the merge: flags archived before are left out.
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
[ -f "$DIR/inventory.json" ] || die "no $DIR/inventory.json: run inventory.sh first"
[ "$(st '.restored.at // empty')" = "" ] || die "rolled back in this folder: start a new folder with inventory.sh"
BEFORE=$(st '.archived.flags // [] | tojson')
CANDIDATES=$(jq -c --argjson b "$BEFORE" '[.[] | select(.verdict == "archive" and (.flag as $f | $b | index($f) | not))]' "$DIR/inventory.json")
# The flags whose code a merged pull request removed join the list, with the merge as evidence.
PR_URL=$(st '.pr.url // empty')
PENDING=
if [ -n "$PR_URL" ] && [ "$(jq --argjson b "$BEFORE" '.pr.flags - $b | length' "$STATE")" -gt 0 ]; then
  need gh
  PRS=$(gh pr view "$PR_URL" --json state,mergedAt --jq '"\(.state) \(.mergedAt // "")"')
  if [ "${PRS%% *}" = MERGED ]; then
    st_put --arg m "${PRS#* }" '.pr.state = "MERGED" | .pr.merged_at = $m'
    CANDIDATES=$(jq -c --argjson c "$CANDIDATES" --argjson b "$BEFORE" --slurpfile s "$STATE" '
      $s[0].pr as $pr
      | $c + [.[] | select(.flag as $f | ($pr.flags | index($f)) and ($b | index($f) | not))
              | .reasons = [.reasons[0], "code removed in \($pr.url), merged \($pr.merged_at)"]]' "$DIR/inventory.json")
  else
    PENDING="$PR_URL is ${PRS%% *}, not merged"
  fi
fi
[ "$(printf '%s' "$CANDIDATES" | jq length)" -gt 0 ] || {
  [ -z "$PENDING" ] || die "nothing to archive yet: $PENDING; run this again after it merges"
  out '{"archive":"nothing","do":"inventory.sh found no flag to archive"}'
  exit 0
}
REPO=$(st '.inventory.repo // "."')
# The code may have changed since the inventory: refuse rather than archive a flag something reads.
STALE=
if command -v git >/dev/null 2>&1 && git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  for NAME in $(printf '%s' "$CANDIDATES" | jq -r '.[].flag'); do
    C=$(git -C "$REPO" grep -l -w -F -e "$NAME" -- . ":(exclude)$DIR" ":(exclude).agents" 2>/dev/null | wc -l | tr -d ' ')
    [ "$C" = 0 ] || STALE="$STALE $NAME"
  done
fi
[ -z "$STALE" ] || die "tracked files now mention$STALE: run inventory.sh again before archiving (after a merge, git pull first)"
load_env
env_info
LIST=$(printf '%s' "$CANDIDATES" | jq -r '[.[].flag] | join(", ")')
PR_NOTE=$(printf '%s' "$CANDIDATES" | jq -r '[.[] | select(.reasons[1]? // "" | startswith("code removed")) | "\(.flag): \(.reasons[1])"]
  | if length == 0 then "" else " " + join("; ") + "." end')
PLAN=$(printf '%s' "$CANDIDATES" | jq -c '{archive: [.[] | {flag, why: (.reasons | join("; ")), evidence}],
  sends: [.[] | "flagsmith feature update \(.flag) --archive"]}')
WILL="Archive $(printf '%s' "$CANDIDATES" | jq length) flag(s) in project $PROJECT ($API_URL; every environment, not only $ENV_NAME): $LIST. No tracked file in $REPO mentions them.$PR_NOTE Archived flags leave the flag list but are still served as now, in case something outside this repository reads them. Undo for all of them: rollback.sh $DIR."
RUNS=$(st '.archived.runs // (if .archived.at then 1 else 0 end)')
STEP=archive
[ "$RUNS" = 0 ] || STEP="archive-$((RUNS + 1))"
gate "$STEP" "$PLAN" "$WILL"

DONE=$BEFORE
for NAME in $(printf '%s' "$CANDIDATES" | jq -r '.[].flag'); do
  SNAP=$(fsx flag get "$NAME" --jq '{value: (.value | tostring), enabled}')
  st_put --arg n "$NAME" --argjson s "$SNAP" --arg at "$(now)" '.rollback[$n] = ($s + {archived_at: $at})'
  fsx feature update "$NAME" --archive >/dev/null
  DONE=$(printf '%s' "$DONE" | jq -c --arg n "$NAME" '. + [$n]')
done
st_put --argjson d "$DONE" --arg at "$(now)" --argjson r "$((RUNS + 1))" '.archived = {flags: $d, at: $at, runs: $r}'
VERIFY=$("$HERE/verify.sh" "$DIR") || {
  rc=$?
  out "$(jq -n --argjson d "$DONE" --arg v "$VERIFY" '{archived: $d, verify: ($v | fromjson? // $v)}')"
  exit "$rc"
}
out "$(jq -n --argjson d "$DONE" --argjson v "$VERIFY" --arg dir "$DIR" --arg p "$PENDING" \
  '{archived: $d, verify: $v, undo: "rollback.sh \($dir)"} + (if $p == "" then {} else {pr_pending: $p} end)')"
