#!/bin/sh
# verify.sh <dir>
# After end.sh or rollback.sh: does the environment serve the expected value to everyone? Reads the flag's
# variant weights and evaluates the flag for a fresh, transient identity (nothing is persisted).
# Exit 12 when the flag does not serve what the experiment was ended with. Read-only.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need "$FS" jq
use_dir "${1:-}"
WANT=$(st 'if .rolled_back then "control" else (.ended.serves // empty) end')
[ -n "$WANT" ] || die "the experiment has not been ended by end.sh"
load_env
FLAG=$(st .flag)
if [ "$WANT" = control ]; then
  WANT_VALUE=$(st .control)
else
  WANT_VALUE=$(jq -r --arg k "$WANT" '.variants[$k].value' "$STATE")
fi

FLAG_NOW=$(fsx flag get "$FLAG" --jq '{enabled, segment_overrides,
  weights: ([.variants[]? | {key: (.key // (.id | tostring)), value: .weight}] | from_entries)}')
WHO="verify-$(date -u +%Y%m%d%H%M%S)-$$"
SEEN=$(fsx evaluate "$FLAG" --identity "$WHO" --jq '{variant, value: (.value | tostring), reason, enabled}')

RES=$(jq -n --argjson f "$FLAG_NOW" --argjson s "$SEEN" --arg want "$WANT" --arg wv "$WANT_VALUE" --arg who "$WHO" '
  ($s.variant == $want and $s.value == $wv and $s.enabled == true
   and (if $want == "control" then ([$f.weights[]] | all(. == 0)) else $f.weights[$want] == 100 end)) as $ok
  | {ok: $ok, serves: $want, enabled: $f.enabled, weights: $f.weights,
     fresh_identity: {id: $who, variant: $s.variant, reason: $s.reason, value_matches: ($s.value == $wv)}}')
st_put --argjson v "$RES" --arg at "$(now)" '.verified = ($v + {at: $at})'
out "$RES"
[ "$(printf '%s' "$RES" | jq -r .ok)" = true ] || {
  printf 'verification failed: flag %s does not serve %s to a fresh identity; report this, do not change the flag\n' "$FLAG" "$WANT" >&2
  exit 12
}
