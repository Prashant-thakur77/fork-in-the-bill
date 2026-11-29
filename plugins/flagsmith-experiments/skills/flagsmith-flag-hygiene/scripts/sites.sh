#!/bin/sh
# sites.sh <dir>
# Read-only. For every flag inventory.sh kept because tracked files read it while it is fully rolled
# out (everyone gets one value: no override, and a plain flag or one variant at 100%): the exact
# code sites (`git grep -n -w`) and what this environment serves, which is the branch to keep. It
# never edits code. Writes <dir>/sites.json for pr.sh. One `flagsmith flag get` per flag, to check
# it is still served that way.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq git
use_dir "${1:-}"
[ -f "$DIR/inventory.json" ] || die "no $DIR/inventory.json: run inventory.sh first"
REPO=$(st '.inventory.repo // "."')
git -C "$REPO" rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "$REPO is not in a git work tree"
NAMES=$(jq -r '.[] | select(.verdict == "keep" and (.reasons | any(test("sites.sh")))) | .flag' "$DIR/inventory.json")
[ -n "$NAMES" ] || {
  out '{"remove":[],"do":"no flag is both read in code and fully rolled out"}'
  exit 0
}
load_env
ROWS='[]'
for NAME in $NAMES; do
  S=$(served "$NAME")
  [ "$(printf '%s' "$S" | jq -r '.rolled_out != null and .overrides == 0')" = true ] \
    || die "$NAME is no longer served one way to everyone ($(printf '%s' "$S" | jq -c .)): run inventory.sh again"
  SITES=$(code_sites "$NAME")
  [ "$(printf '%s' "$SITES" | jq length)" -gt 0 ] || die "no tracked file mentions $NAME any more: run inventory.sh again"
  ROWS=$(printf '%s' "$ROWS" | jq -c --arg n "$NAME" --argjson s "$S" --argjson c "$SITES" \
    '. + [{flag: $n, serves: ($s | {enabled, value}), rolled_out: $s.rolled_out, sites: $c,
           files: ($c | map(split(":")[0]) | unique)}]')
done
printf '%s\n' "$ROWS" | jq . >"$DIR/sites.json"
st_put --arg at "$(now)" --arg head "$(git -C "$REPO" rev-parse HEAD)" '.sites = {at: $at, head: $head}'
out "$(jq -n --argjson r "$ROWS" --arg d "$DIR" '{remove: [$r[] | {flag, serves, sites}],
  do: "In these files only, keep what serves says and delete the other branch; then pr.sh \($d)"}')"
