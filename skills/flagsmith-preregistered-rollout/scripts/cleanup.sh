#!/bin/sh
# cleanup.sh <dir> [--ref GIT_REF] [--approve PLAN_ID --by NAME [--confirm-env NAME]]
# Optional, after the rollout: archive the flag once no code reads it. Refused while any tracked
# file at GIT_REF (default: the work tree; pass the branch the code change merged into, e.g.
# origin/main) still mentions the flag, with the places listed. Same gate as every change: a dry
# run first (exit 10), --approve with the plan's id to send it. Archiving applies to the whole
# project and is undone with `flagsmith feature update <flag> --unarchive`.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq git
use_dir "${1:-}"
shift
REF=
APPROVE=
BY=
CONFIRM_ENV=
while [ $# -gt 0 ]; do
  case $1 in
    --ref) REF=$2 ;;
    --approve) APPROVE=$2 ;;
    --by) BY=$2 ;;
    --confirm-env) CONFIRM_ENV=$2 ;;
    *) die "unknown option: $1" ;;
  esac
  shift 2
done
[ "$(st '.ended.status // empty')" != "" ] || die "the experiment has not been ended: cleanup comes after end.sh"
[ "$(st '.rolled_back.at // empty')" = "" ] || die "the rollout was rolled back: agree with the human what the flag should serve before any cleanup"
[ "$(st '.cleaned.at // empty')" = "" ] || die "already archived: $(st '.cleaned | tojson')"
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "cleanup needs a git work tree to check that no code reads the flag"
[ -z "$REF" ] || git rev-parse --verify -q "$REF^{commit}" >/dev/null || die "not a git ref: $REF"
FLAG=$(st .flag)
WINNER=$(st .ended.serves)
READS=$(flag_reads "$REF")
if [ -n "$READS" ]; then
  out "$(printf '%s\n' "$READS" | jq -Rn --arg f "$FLAG" --arg w "$WINNER" --arg at "${REF:-the work tree}" '
    [inputs | capture("^(?<at>[^:]+:[0-9]+):(?<text>.*)$") | "\(.at): \(.text | gsub("^\\s+"; "") | .[0:80])"] as $r
    | {cleanup: "not yet", reads_at: $at, reads: ($r | length), places: $r[0:10],
       do: "Code at \($at) still reads \($f). Keep only the \($w) branch in these places (or use its value directly), merge that change, then run cleanup.sh again with --ref <the merged branch>."}')"
  exit 1
fi
load_env
env_info
PLAN=$(jq -cn --arg f "$FLAG" --arg w "$WINNER" --arg r "${REF:-work tree}" --arg h "$(git rev-parse "${REF:-HEAD}")" \
  '{cleanup: "archive", flag: $f, winner: $w, checked: $r, commit: $h, sends: ["flagsmith feature update \($f) --archive"]}')
WILL="Archive flag $FLAG in project $PROJECT ($API_URL; every environment, not only $ENV_NAME). No tracked file at ${REF:-the work tree} ($(git rev-parse --short "${REF:-HEAD}")) mentions it. It leaves the flag list but is still served as now ($WINNER), in case something outside this repository still reads it. Undo: flagsmith feature update $FLAG --unarchive."
gate cleanup "$PLAN" "$WILL"

snapshot before_cleanup
fsx feature update "$FLAG" --archive >/dev/null
LISTED=$(fsx feature list --jq "[.[] | select(.name == \"$FLAG\")] | length")
ALL=$(fsx feature list --include-archived --jq "[.[] | select(.name == \"$FLAG\")] | length")
OK=false
[ "$LISTED" != 0 ] || [ "$ALL" = 0 ] || OK=true
st_put --arg at "$(now)" --argjson ok "$OK" --arg r "${REF:-work tree}" '.cleaned = {archived: $ok, checked: $r, at: $at}'
[ "$OK" = true ] || {
  out "$(jq -n --arg f "$FLAG" '{archived: false, flag: $f}')"
  printf 'archive not confirmed: flag %s is still in the feature list; report this\n' "$FLAG" >&2
  exit 12
}
SERVED=$("$HERE/verify.sh" "$DIR") || {
  rc=$?
  out "$(jq -n --arg f "$FLAG" --arg v "$SERVED" '{archived: true, flag: $f, still_served: ($v | fromjson? // $v)}')"
  exit "$rc"
}
out "$(jq -n --arg f "$FLAG" --argjson v "$SERVED" '{archived: true, flag: $f,
  still_served: {ok: $v.ok, serves: $v.serves, reason: $v.fresh_identity.reason},
  undo: "flagsmith feature update \($f) --unarchive"}')"
