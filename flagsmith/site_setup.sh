#!/usr/bin/env bash
# The flag and metric for the experiment on the site's own visitors (prereg/site-1.md).
#
#   flagsmith/site_setup.sh
#
# Creates, or checks, in the environment bound by flagsmith.json:
#   - site_home_cta: enabled, value "board" (control: the hero's main button opens the board),
#     one keyed variant use_it (value "use_it": the button opens the Use it page), weight 0
#   - the metric site_hero_click: occurrence of the event of the same name, up is better
# and writes the ids to flagsmith/site-ids.json, in the shape render_experiment reads.
# The split is set by the experiment, not here.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$HERE/lib.sh"
need "$FS_BIN" jq
require_auth

FLAG=site_home_cta
CONTROL=board
VKEY=use_it
VVALUE=use_it
METRIC=site_hero_click
IDS_OUT=${IDS_OUT:-$HERE/site-ids.json}
ENV=$(env_key)

echo "== flag $FLAG"
rc=0
FEATURE=$(fs_maybe feature get "$FLAG" --json) || rc=$?
[ "$rc" -eq 0 ] || [ "$rc" -eq 3 ] || exit "$rc"
if [ "$rc" -eq 3 ]; then
  fs feature create "$FLAG" --value "$CONTROL" --enabled \
    --description "Main button of the home page hero. board (control): Open the board, to /live. use_it: Use it on your agent, to /use-it. Experiment on real visitors, prereg/site-1.md." >/dev/null
  FEATURE=$(fs feature get "$FLAG" --json)
  echo "created"
else
  [ "$(jq -r '.default_value' <<<"$FEATURE")" = "$CONTROL" ] \
    || die "$FLAG exists with a value other than $CONTROL; refusing to change it"
  echo "exists with the control value"
fi

LIST=$(fs feature variant list "$FLAG" --json)
HAVE=$(jq -c --arg k "$VKEY" '[.[] | select(.key == $k)][0] // empty' <<<"$LIST")
if [ -z "$HAVE" ]; then
  fs feature variant add "$FLAG" --value "$VVALUE" --key "$VKEY" --weight 0 >/dev/null
  echo "variant $VKEY: created"
else
  [ "$(jq -r '.value' <<<"$HAVE")" = "$VVALUE" ] || die "variant $VKEY of $FLAG has a different value"
  echo "variant $VKEY: exists with the same value"
fi

echo "== metric $METRIC"
EXISTING=$(fs_api GET "api/v1/environments/$ENV/experiment-metrics/?page_size=999")
EXISTING=$(jq -c 'if type == "array" then . else .results end' <<<"$EXISTING")
HAVE=$(jq -c --arg n "$METRIC" '[.[] | select(.name == $n)][0] // empty' <<<"$EXISTING")
if [ -z "$HAVE" ]; then
  BODY=$(jq -nc --arg n "$METRIC" '{name: $n, aggregation: "occurrence", direction: "up",
    description: "First click on the home hero main button, sent once per visitor through the site Worker.",
    definition: {version: 1, event: $n}}')
  MID=$(fs_api POST "api/v1/environments/$ENV/experiment-metrics/" "$BODY" | jq -r .id)
  echo "created ($MID)"
else
  [ "$(jq -r '.aggregation + " " + .direction + " " + .definition.event' <<<"$HAVE")" = "occurrence up $METRIC" ] \
    || die "metric $METRIC exists with a different definition"
  MID=$(jq -r .id <<<"$HAVE")
  echo "exists ($MID)"
fi

FEATURE=$(fs feature get "$FLAG" --json)
LIST=$(fs feature variant list "$FLAG" --json)
jq -n --arg flag "$FLAG" --arg metric "$METRIC" --argjson feature "$FEATURE" --argjson variants "$LIST" \
  --argjson mid "$MID" --arg api "${FLAGSMITH_API_URL:-https://api.flagsmith.com}" '
  {api_url: $api,
   features: {($flag): $feature.id},
   variants: {($flag): ($variants | map(select(.key != null) | {(.key): .id}) | add // {})},
   metrics: {($metric): $mid}}' >"$IDS_OUT"
echo "ids written to $IDS_OUT"
cat "$IDS_OUT"
