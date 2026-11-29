#!/usr/bin/env bash
# Apply the decision rule of prereg/experiment-site-1.md to Flagsmith's results.
#
#   flagsmith/site_decide.sh <experiment-id>            read, save and print the outcome
#   flagsmith/site_decide.sh <experiment-id> --apply    and end the experiment with it
#
# Refreshes Flagsmith's results, saves the raw answer to analysis/flagsmith/site1/ and prints
# the rule line by line. --apply refuses before the registered end time and unless the
# experiment is running and the registration still has the hash in prereg/HASHES.txt.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
# shellcheck source=lib.sh
source "$HERE/lib.sh"
need "$FS_BIN" jq python3
require_auth

[ $# -ge 1 ] && [[ $1 =~ ^[0-9]+$ ]] || die "usage: $0 <experiment-id> [--apply]"
EXP=$1
APPLY=${2:-}
END_AT="2026-12-06T18:00:00Z"
MIN_PER_ARM=100
BAR=0.95
SRM_ALPHA=0.01
METRIC=$(jq -r '.metrics.site_hero_click' "$HERE/site-ids.json")
VARIANT_ID=$(jq -r '.variants.site_home_cta.use_it' "$HERE/site-ids.json")
ENV=$(env_key)

(cd "$ROOT" && grep ' prereg/experiment-site-1.md$' prereg/HASHES.txt | sha256sum -c --quiet) \
  || die "prereg/experiment-site-1.md does not have the hash in prereg/HASHES.txt"

fs_api POST "api/v1/environments/$ENV/experiments/$EXP/results/refresh/" >/dev/null || true
sleep 5
RAW=$(fs_api GET "api/v1/environments/$ENV/experiments/$EXP/results/")
mkdir -p "$ROOT/analysis/flagsmith/site1"
OUT="$ROOT/analysis/flagsmith/site1/results-$(date -u +%Y%m%dT%H%M%SZ).json"
printf '%s\n' "$RAW" >"$OUT"
echo "saved $OUT (sha256 $(sha256sum "$OUT" | cut -c1-16))"

# n, conversions and chance per arm for the metric, plus Flagsmith's sample-ratio p-value.
READ=$(jq -c --argjson m "$METRIC" '
  (.results.payload // {}) as $p
  | ([$p.metrics[]? | select(.metric_id == $m)][0] // {}) as $x
  | {control_n: ($x.variants.control.n // 0), use_it_n: ($x.variants.use_it.n // 0),
     control_clicks: ($x.variants.control.sum // 0), use_it_clicks: ($x.variants.use_it.sum // 0),
     chance: ($x.inference.use_it.chance_to_win // null), srm_p: ($p.srm_p_value // null)}' <<<"$RAW")
echo "read: $READ"

OUTCOME=$(python3 - "$READ" "$MIN_PER_ARM" "$BAR" "$SRM_ALPHA" <<'PY'
import json, math, sys
r = json.loads(sys.argv[1]); least = int(sys.argv[2]); bar = float(sys.argv[3]); alpha = float(sys.argv[4])
c, v = int(r["control_n"]), int(r["use_it_n"])
if min(c, v) < least:
    print(f"control|not enough data: {c} control and {v} use_it exposed, fewer than {least} in an arm"); sys.exit()
p = r["srm_p"]
if p is None:  # chi-square, one degree of freedom, against 50/50
    chi = (c - v) ** 2 / (c + v)
    p = math.erfc(math.sqrt(chi / 2))
if p < alpha:
    print(f"control|invalid split: sample-ratio p = {p:.4f}, below {alpha}"); sys.exit()
ch = r["chance"]
if ch is not None and ch >= bar:
    print(f"use_it|chance to beat control {ch:.3f} is at least {bar}")
else:
    print(f"control|chance to beat control {'none' if ch is None else f'{ch:.3f}'} is below {bar}")
PY
)
SHIP=${OUTCOME%%|*}
echo "outcome: ship $SHIP (${OUTCOME#*|})"

[ "$APPLY" = "--apply" ] || { echo "dry run: pass --apply to end the experiment with this outcome"; exit 0; }
[ "$(date -u +%s)" -ge "$(date -u -d "$END_AT" +%s)" ] || die "the registered end time is $END_AT; not ending before it"
STATUS=$(fs_api GET "api/v1/environments/$ENV/experiments/$EXP/" | jq -r .status)
[ "$STATUS" = running ] || die "experiment $EXP is $STATUS, not running"
if [ "$SHIP" = use_it ]; then
  BODY=$(jq -nc --argjson v "$VARIANT_ID" '{rollout_decision: "variant", rollout_variant: $v}')
else
  BODY='{"rollout_decision": "control"}'
fi
fs_api POST "api/v1/environments/$ENV/experiments/$EXP/complete/" "$BODY" \
  | jq '{id, status, ended_at, rollout_decision, rollout_variant}'
