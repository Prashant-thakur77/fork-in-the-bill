#!/usr/bin/env bash
# Smoke test for the experimentation starter: run the one command from nothing, check every
# piece answers and the experiment reaches a decision, run it again (it must be idempotent),
# check a signed webhook and an unsigned one, then tear everything down.
#
#   selfhost/starter/smoke.sh            (needs Docker; about 5 minutes; deletes the stack after)
#   KEEP=1 selfhost/starter/smoke.sh     (leave the stack running afterwards)
#
# Use a host where nothing else runs as compose project forkbill-selfhost, or set
# COMPOSE_PROJECT_NAME (and ports) first: the script tears its project down at the start.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SELFHOST=$(cd "$HERE/.." && pwd)
QS="$SELFHOST/quickstart.sh"
fail() { printf 'SMOKE FAIL: %s\n' "$*" >&2; exit 1; }
pass() { printf 'SMOKE ok: %s\n' "$*"; }

"$QS" --down >/dev/null
[ -n "${KEEP:-}" ] || trap '"$QS" --down >/dev/null 2>&1 || true' EXIT

out=$(mktemp)
"$QS" --no-open | tee "$out"
grep -q '^decision: ' "$out" || fail "the first run printed no decision"
pass "cold start reached a decision"

port=$(sed -n 's/^STARTER_APP_PORT=//p' "$SELFHOST/.env" | tail -1)
app="http://localhost:${port:-8080}"
curl -fsS "$app/" | grep -q 'data-variant=' || fail "sample page has no variant"
curl -fsS "$app/results" | grep -q 'results.js' || fail "results page missing"
state=$(curl -fsS "$app/api/state")
jq -e '.registration.matches == true' <<<"$state" >/dev/null || fail "registration hash does not match Flagsmith's"
jq -e '.flagsmith.as_of != null and (.flagsmith.metrics | length) == 2' <<<"$state" >/dev/null || fail "no Flagsmith results"
jq -e '.live.total_exposed >= .live.planned' <<<"$state" >/dev/null || fail "planned sample not exposed"
pass "sample app, results page and /api/state answer; registration matches; results present"

# A webhook without a valid signature is refused; a signed one is recorded.
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
  --data '{"event_type":"FLAG_UPDATED","data":{}}' "$app/webhooks/flagsmith")
[ "$code" = 401 ] || fail "unsigned webhook got HTTP $code, expected 401"
secret=$(sed -n 's/^STARTER_WEBHOOK_SECRET=//p' "$SELFHOST/.state/starter.env")
body='{"event_type":"FLAG_UPDATED","data":{"timestamp":"2026-01-01T00:00:00Z","new_state":{"feature":{"name":"smoke_check"},"enabled":true},"previous_state":{"feature":{"name":"smoke_check"},"enabled":false}}}'
sig=$(printf '%s' "$body" | openssl dgst -sha256 -hmac "$secret" | awk '{print $NF}')
code=$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' \
  -H "X-Flagsmith-Signature: $sig" --data "$body" "$app/webhooks/flagsmith")
[ "$code" = 200 ] || fail "signed webhook got HTTP $code, expected 200"
curl -fsS "$app/api/state" | jq -e '.live.webhooks | map(.feature) | index("smoke_check") != null' >/dev/null \
  || fail "signed webhook not shown on the results page"
pass "webhook signature checked both ways"

# Provisioning reports on stderr, so keep both streams.
"$QS" --no-open --no-wait >"$out" 2>&1
grep -q 'exists, running, registration hash matches' "$out" || fail "second run did not reuse the experiment"
# Provisioning prints "<object>: created" and bootstrap a bare "created" when they make something.
grep -qE ': created|^created$' "$out" && fail "second run created something: $(grep -E ': created|^created$' "$out")"
pass "second run reused everything"

if [ -n "${KEEP:-}" ]; then
  pass "stack left running (KEEP=1)"
fi
echo "SMOKE PASSED"
