#!/bin/sh
# rollback.sh <dir> [--approve PLAN_ID --by NAME [--confirm-env NAME]]
# One command back: unarchive every flag archive.sh archived. Same gate as every change: a dry run
# first (exit 10), --approve with the plan's id to send it. Then checks they are listed again.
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
FLAGS=$(st '.archived.flags // [] | tojson')
[ "$(printf '%s' "$FLAGS" | jq length)" -gt 0 ] || die "nothing archived in $DIR: nothing to roll back"
[ "$(st '.restored.at // empty')" = "" ] || die "already restored: $(st '.restored | tojson')"
load_env
env_info
PLAN=$(printf '%s' "$FLAGS" | jq -c '{restore: ., sends: [.[] | "flagsmith feature update \(.) --unarchive"]}')
WILL="Unarchive $(printf '%s' "$FLAGS" | jq length) flag(s) in project $PROJECT ($API_URL): $(printf '%s' "$FLAGS" | jq -r 'join(", ")'). They return to the flag list; how they are served never changed."
gate restore "$PLAN" "$WILL"
for NAME in $(printf '%s' "$FLAGS" | jq -r '.[]'); do
  fsx feature update "$NAME" --unarchive >/dev/null
done
st_put --arg at "$(now)" '.restored = {at: $at}'
VERIFY=$("$HERE/verify.sh" "$DIR") || {
  rc=$?
  out "$(jq -n --arg v "$VERIFY" '{restored: true, verify: ($v | fromjson? // $v)}')"
  exit "$rc"
}
out "$(jq -n --argjson f "$FLAGS" --argjson v "$VERIFY" '{restored: $f, verify: $v}')"
