#!/bin/sh
# pr.sh <dir> [--base BRANCH] [--approve PLAN_ID --by NAME]
# After the dead branches of the flags sites.sh listed were removed by hand: one pull request with
# that code change. Refused when no file changed, when a file outside sites.sh's code sites changed,
# when `git grep` still finds a flag, or when Flagsmith no longer serves what sites.sh recorded.
# Same gate as every change: a dry run first (exit 10) with the plan id; the plan holds a hash of
# the diff and of the PR body, so any edit after approval changes the id. Approved: a new branch, a
# commit of only those files, push to origin, `gh pr create` with the evidence in the body, and
# back to the base branch. Nothing changes in Flagsmith: archive.sh archives the flags after the
# merge. --base defaults to the current branch.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq git gh
use_dir "${1:-}"
shift
APPROVE=
BY=
BASE=
while [ $# -gt 0 ]; do
  case $1 in
    --approve) APPROVE=$2 ;;
    --by) BY=$2 ;;
    --base) BASE=$2 ;;
    *) die "unknown option: $1" ;;
  esac
  shift 2
done
[ -f "$DIR/sites.json" ] || die "no $DIR/sites.json: run sites.sh first"
[ "$(jq length "$DIR/sites.json")" -gt 0 ] || die "sites.sh listed no flag"
[ "$(st '.pr.url // empty')" = "" ] || die "this folder already has a pull request: $(st .pr.url)"
REPO=$(st '.inventory.repo // "."')
TOP=$(git -C "$REPO" rev-parse --show-toplevel)
REL=$(git rev-parse --show-prefix)$DIR
[ -n "$BASE" ] || BASE=$(git -C "$TOP" symbolic-ref --short HEAD 2>/dev/null) || die "detached HEAD: pass --base"
git -C "$TOP" remote get-url origin >/dev/null 2>&1 || die "no git remote named origin to push to"
FLAGS=$(jq -c '[.[].flag]' "$DIR/sites.json")
ALLOWED=$(jq -c '[.[].files[]] | unique' "$DIR/sites.json")

# Only the listed files may have changed (this folder aside), and the flags must be gone from them.
CHANGED=$(git -C "$TOP" status --porcelain --untracked-files=all | cut -c4- \
  | jq -Rsc --arg d "$REL/" 'split("\n") | map(select(. != "" and (startswith($d) | not)))')
[ "$(printf '%s' "$CHANGED" | jq length)" -gt 0 ] || die "no file changed: remove the dead branch in the files sites.sh listed first"
OUTSIDE=$(jq -nr --argjson c "$CHANGED" --argjson a "$ALLOWED" '$c - $a | join(", ")')
[ -z "$OUTSIDE" ] || die "files outside the code sites changed: $OUTSIDE (commit, stash or undo them first)"
LEFT=
for NAME in $(printf '%s' "$FLAGS" | jq -r '.[]'); do
  L=$(code_sites "$NAME" | jq -r 'join("; ")')
  [ -z "$L" ] || LEFT="$LEFT $NAME at $L;"
done
[ -z "$LEFT" ] || die "still in code:$LEFT remove every read first"
FILES=$(printf '%s' "$CHANGED" | jq -r 'join(" ")')

load_env
env_info
for NAME in $(printf '%s' "$FLAGS" | jq -r '.[]'); do
  WANT=$(jq -c --arg n "$NAME" '.[] | select(.flag == $n) | {serves, rolled_out}' "$DIR/sites.json")
  HAVE=$(served "$NAME")
  HAVE=$(printf '%s' "$HAVE" | jq -c '{serves: {enabled, value}, rolled_out, overrides}')
  [ "$(jq -n --argjson w "$WANT" --argjson h "$HAVE" '$h.overrides == 0 and ($h | del(.overrides)) == $w')" = true ] \
    || die "Flagsmith now serves $NAME as $HAVE, not as sites.sh recorded: run inventory.sh and sites.sh again"
done

# shellcheck disable=SC2086
git -C "$TOP" diff HEAD -- $FILES >"$DIR/pr.diff"
LIST=$(printf '%s' "$FLAGS" | jq -r 'join(", ")')
BRANCH="remove-flags/$(printf '%s' "$FLAGS" | jq -r 'join("-")' | cut -c1-50)"
TITLE="Remove the $LIST flag$(printf '%s' "$FLAGS" | jq -r 'if length > 1 then "s" else "" end') from code"
! git -C "$TOP" show-ref --verify --quiet "refs/heads/$BRANCH" || die "branch $BRANCH already exists"
{
  printf 'Removes the code that reads %s. Flagsmith serves it one way to everyone, so only the\n' \
    "$(printf '%s' "$FLAGS" | jq -r 'map("`\(.)`") | join(", ")')"
  printf 'served branch is kept and the branch that can no longer run is deleted.\n\n'
  printf '| Flag | In %s (project %s, %s) | Kept in code | Code sites before this change |\n|---|---|---|---|\n' \
    "$ENV_NAME" "$PROJECT" "$API_URL"
  jq -r '.[] | "| `\(.flag)` | \(.rolled_out), no segment or identity override | enabled: \(.serves.enabled), value: `\(.serves.value // "null")` | \(.sites | map("`" + (split(":")[0:2] | join(":")) + "`") | join(", ")) |"' "$DIR/sites.json"
  printf '\nInventory: %s; each flag unchanged for at least %s day(s). Flagsmith was read again just\n' \
    "$(st .inventory.at)" "$(st .inventory.min_age_days)"
  printf 'before this pull request was opened.\n\n'
  printf 'After this merges, the flags are archived with `archive.sh %s` (approval gated). It checks that\n' "$DIR"
  printf 'this pull request is merged and that no tracked file mentions them. Archived flags keep being\n'
  printf 'served as now, and `rollback.sh %s` puts them back in the flag list.\n' "$DIR"
} >"$DIR/pr-body.md"
BODY=$(cd "$DIR" && pwd)/pr-body.md
PLAN=$(jq -nc --argjson f "$FLAGS" --argjson files "$CHANGED" --arg b "$BASE" --arg br "$BRANCH" --arg t "$TITLE" \
  --arg dsha "$(sha256 "$DIR/pr.diff")" --arg bsha "$(sha256 "$DIR/pr-body.md")" --arg d "$DIR" '
  {pr: {flags: $f, base: $b, branch: $br, title: $t, files: $files, diff_sha256: $dsha, body_sha256: $bsha},
   sends: ["git switch -c \($br)", "git commit -m \"\($t)\" -- \($files | join(" "))", "git push -u origin \($br)",
           "gh pr create --base \($b) --head \($br) --title \"\($t)\" --body-file \($d)/pr-body.md", "git switch \($b)"]}')
WILL="Pull request into $BASE from new branch $BRANCH: one commit of $FILES (diff $DIR/pr.diff, body $DIR/pr-body.md). Nothing changes in Flagsmith."
PROD=
gate pr "$PLAN" "$WILL"

fail() {
  git -C "$TOP" switch -q "$BASE" 2>/dev/null || true
  die "$1 failed (branch $BRANCH, back on $BASE); nothing changed in Flagsmith"
}
git -C "$TOP" switch -q -c "$BRANCH" || die "git switch -c $BRANCH failed"
# shellcheck disable=SC2086
git -C "$TOP" commit -q -m "$TITLE" -- $FILES || fail "git commit"
{ git -C "$TOP" push -q -u origin "$BRANCH" 2>&1 >/dev/null | sed -E 's#//[^/@ ]+@#//<credentials>@#g' >&2; } || true
git -C "$TOP" ls-remote --exit-code --heads origin "$BRANCH" >/dev/null 2>&1 || fail "git push"
URL=$(cd "$TOP" && gh pr create --base "$BASE" --head "$BRANCH" --title "$TITLE" --body-file "$BODY") || fail "gh pr create"
URL=$(printf '%s\n' "$URL" | tail -n1)
git -C "$TOP" switch -q "$BASE"
st_put --arg u "$URL" --arg br "$BRANCH" --arg b "$BASE" --argjson f "$FLAGS" --argjson files "$CHANGED" \
  --arg c "$(git -C "$TOP" rev-parse "$BRANCH")" --arg at "$(now)" \
  '.pr = {url: $u, branch: $br, base: $b, flags: $f, files: $files, commit: $c, at: $at}'
out "$(jq -n --arg u "$URL" --arg br "$BRANCH" --argjson f "$FLAGS" --arg d "$DIR" \
  '{pr: $u, flags: $f, next: "once a person merges it: git pull, then archive.sh \($d)"}')"
