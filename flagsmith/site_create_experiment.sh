#!/usr/bin/env bash
# Create (not start) site experiment 1 from its template and its registration.
#
#   flagsmith/site_create_experiment.sh            print the body that would be sent
#   flagsmith/site_create_experiment.sh --create   send it
#
# The hypothesis is the block in prereg/experiment-site-1.md, word for word. Ids come from
# flagsmith/site-ids.json (site_setup.sh). Start it with flagsmith/start_experiment.sh <id>.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=lib.sh
source "$HERE/lib.sh"
need "$FS_BIN" jq
require_auth

TEMPLATE=$HERE/experiment-site-1.json
PREREG=$HERE/../prereg/experiment-site-1.md
IDS=$HERE/site-ids.json
[ -f "$IDS" ] || die "$IDS not found; run flagsmith/site_setup.sh first"

ENV=$(env_key)
BODY=$(render_experiment "$TEMPLATE" "$IDS" "$HERE/policies" "$PREREG")

# Control is the flag's own value: refuse if the environment value is not "board".
CURRENT=$(fs flag get site_home_cta --json | jq -r .value)
[ "$CURRENT" = "$(jq -r .experiment_rollout.feature_state_value.value <<<"$BODY")" ] \
  || die "site_home_cta's environment value is not the template's control value"

echo "hypothesis ($(jq -r .hypothesis <<<"$BODY" | wc -c) bytes) from prereg/experiment-site-1.md"
if [ "${1:-}" != "--create" ]; then
  jq 'del(.hypothesis)' <<<"$BODY"
  echo "dry run: pass --create to send it"
  exit 0
fi
CREATED=$(fs_api POST "api/v1/environments/$ENV/experiments/" "$BODY")
jq '{id, name, status, feature: .feature.id}' <<<"$CREATED"
echo "start it with: flagsmith/start_experiment.sh $(jq -r .id <<<"$CREATED")"
