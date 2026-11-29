#!/bin/sh
# verify.sh <dir>
# Read-only. For every flag archive.sh archived (or rollback.sh restored): is it out of (or back in)
# the project's flag list, and does any tracked file mention it? Exit 12 if Flagsmith does not show
# what it should. Archived flags are still served as before; this checks the flag list, not serving.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
FLAGS=$(st '.archived.flags // [] | tojson')
[ "$(printf '%s' "$FLAGS" | jq length)" -gt 0 ] || die "nothing archived in $DIR yet"
RESTORED=$(st '.restored.at // empty')
load_env
LISTED=$(fsx feature list --jq '[.[].name]')
ALL=$(fsx feature list --include-archived --jq '[.[].name]')
REPO=$(st '.inventory.repo // "."')
REFS='{}'
if command -v git >/dev/null 2>&1 && git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  for NAME in $(printf '%s' "$FLAGS" | jq -r '.[]'); do
    C=$(git -C "$REPO" grep -l -w -F -e "$NAME" -- . ":(exclude)$DIR" ":(exclude).agents" 2>/dev/null | wc -l | tr -d ' ')
    REFS=$(printf '%s' "$REFS" | jq -c --arg n "$NAME" --argjson c "$C" '. + {($n): $c}')
  done
fi
RESULT=$(jq -cn --argjson f "$FLAGS" --argjson l "$LISTED" --argjson a "$ALL" --argjson r "$REFS" --arg restored "$RESTORED" '
  [$f[] | . as $n | {flag: $n, in_list: ($l | index($n) != null), exists: ($a | index($n) != null), code_refs: ($r[$n] // 0)}] as $rows
  | {expect: (if $restored == "" then "archived" else "restored" end), flags: $rows,
     ok: (if $restored == ""
          then all($rows[]; (.in_list | not) and .exists and .code_refs == 0)
          else all($rows[]; .in_list) end)}')
out "$RESULT"
[ "$(printf '%s' "$RESULT" | jq -r .ok)" = true ] || exit 12
