#!/usr/bin/env bash
# An agent that watches an experiment and changes a flag only after a person approves it.
#
# On the self-hosted Flagsmith: create an experiment, register the decision rule, start it, send
# a little simulated traffic and start watch_experiment; send the rest while it waits; it
# proposes the rollout the first time the rule holds, and stops there. Then the agent proposes
# turning the kill switch on; its apply is refused; a person approves at a terminal (scripted
# with script(1)); the apply goes through, the flag reads back on and a new identity is served
# control. Then the same for turning the kill switch off again.
#
#   examples/12-flag-change-approval/run.sh
#   WATCH_INTERVAL=360 WATCH_MINUTES=20 examples/12-flag-change-approval/run.sh
#
# The server is the one built from kit/mcp (`cd kit && npm ci && npm run build`); set
# FORKBILL_MCP_COMMAND="npx -y forkbill-mcp@0.3.0" to use the published package instead.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../common.sh
source "$HERE/../common.sh"
need node openssl script

FLAG=${FLAG:-ex12_routing}
KILL_FLAG=${KILL_FLAG:-ex12_kill}
N_EARLY=${N_EARLY:-20}
N=${N:-200}
# Flagsmith accepts one results refresh per 5 minutes; the watch polls every 6 by default.
WATCH_INTERVAL=${WATCH_INTERVAL:-360}
WATCH_MINUTES=${WATCH_MINUTES:-20}
P="$ROOT/flagsmith/policies"
RULE="$EXAMPLES/10-approval-rollout/rule.json"
WORK="$HERE/work"
(cd "$HERE" && rm -rf work && mkdir work)
SAVE=${EXAMPLE_OUTPUT_DIR:-$WORK}
CLI="$ROOT/kit/mcp/dist/src/cli.js"
export FORKBILL_MCP_COMMAND=${FORKBILL_MCP_COMMAND:-node $CLI}
# shellcheck disable=SC2086  # the command is words on purpose
forkbill_mcp() { $FORKBILL_MCP_COMMAND "$@"; }
if [ "$FORKBILL_MCP_COMMAND" = "node $CLI" ] && [ ! -f "$CLI" ]; then
  die "no $CLI: build the server first (cd kit && npm ci && npm run build)"
fi

# What the MCP host's configuration gives the server: the instance's master key as the Admin API
# key, the approval secret as a file path, and the environment the selfhost bootstrap made
# ("Demo") listed as protected, so approving a change to it means typing its name.
hostport=${FLAGSMITH_API_URL#*://}
admin_key_var="FLAGSMITH_API_KEY_${hostport//[.:]/_}"
export FLAGSMITH_ENVIRONMENT=$ENV_KEY
export FLAGSMITH_ADMIN_API_URL="$FLAGSMITH_API_URL/api/v1/"
export FLAGSMITH_ADMIN_API_KEY=${!admin_key_var:?no $admin_key_var in selfhost/.state/credentials.env}
export FORKBILL_STATE_DIR="$WORK/state"
export FORKBILL_FLAG=$FLAG FORKBILL_KILL_FLAG=$KILL_FLAG
export FORKBILL_PROTECTED_ENVIRONMENTS=${FORKBILL_PROTECTED_ENVIRONMENTS:-Demo}
export FORKBILL_LOG_LEVEL=error
(umask 077 && openssl rand -hex 32 >"$WORK/approval.secret")
export FORKBILL_APPROVAL_SECRET_FILE="$WORK/approval.secret"
export PROPOSAL_ID_FILE="$WORK/proposal-id.txt" WATCH_PROPOSAL_FILE="$WORK/watch-proposal.txt"
cd "$HERE"

# approve_at_terminal ID TYPESCRIPT  script(1) gives the approve command a pseudo-terminal; this
# script types "approve" and then the protected environment's name, after each prompt has had
# time to appear, standing in for the person at the keyboard.
approve_at_terminal() {
  { sleep 3; printf 'approve\r'; sleep 2; printf '%s\r' "$FORKBILL_PROTECTED_ENVIRONMENTS"; sleep 1; } \
    | script -q -e -c "$FORKBILL_MCP_COMMAND approve $1 --identity os" "$2" >/dev/null
  sed -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/\r//g' -e '/^Script \(started\|done\)/d' "$2"
}

# one_identity PREFIX  A new identity through the Python kit, and what it was served.
one_identity() {
  forkbill demo --n 1 --prefix "$1" --flag "$FLAG" --kill-flag "$KILL_FLAG" "${SDK_URLS[@]}" --out "$WORK/$1" >/dev/null
  jq -r '[.identity, "policy=" + .policy.policy, "flag_source=" + .flag_source] | join("  ")' "$WORK/$1/tasks.jsonl"
}

echo "== 1. forkbill init: flag $FLAG, variant lanes_v1, kill switch $KILL_FLAG, four metrics, experiment (created)"
forkbill init --flag "$FLAG" --kill-flag "$KILL_FLAG" \
  --control "$P/control.json" --variant "lanes_v1=$P/lanes_v1.json" \
  --metrics "$ROOT/flagsmith/metrics.json" \
  --hypothesis-file "$EXAMPLES/hypothesis.md" \
  --experiment-name "example 12: watch, then an approved flag change (simulated traffic, not study data)" \
  --ids-out "$WORK/ids.json" | jq -c '{experiment, variants: .ids.variants}'
EXP_ID=$(jq -r .experiment.id "$WORK/ids.json")
EXP="api/v1/environments/$ENV_KEY/experiments/$EXP_ID"

echo "== 2. register the decision rule while the experiment is still 'created', then start it"
node client.mjs register "$EXP_ID" "$RULE" "$SAVE/transcript-register.jsonl"
fs_api POST "$EXP/start/" | jq -c '{id, status, started_at}'

echo "== 3. $N_EARLY simulated identities, too few for Flagsmith to give a verdict"
mark=$(event_mark)
forkbill demo --n "$N_EARLY" --prefix ex12a --flag "$FLAG" --kill-flag "$KILL_FLAG" "${SDK_URLS[@]}" --out "$WORK/early"
sent=$(($(jq -s 'map(select(.exposed)) | length' "$WORK/early/tasks.jsonl") + $(wc -l <"$WORK/early/events.jsonl")))
expect_events "$mark" ex12a "$sent"

echo "== 4. watch_experiment: every $WATCH_INTERVAL s for up to $WATCH_MINUTES min; $N more identities arrive while it waits"
node client.mjs watch "$EXP_ID" "$RULE" "$WATCH_INTERVAL" "$WATCH_MINUTES" "$SAVE/transcript-watch.jsonl" >"$WORK/watch.txt" &
watch_pid=$!
sleep 20
mark=$(event_mark)
forkbill demo --n "$N" --prefix ex12b --flag "$FLAG" --kill-flag "$KILL_FLAG" "${SDK_URLS[@]}" --out "$WORK/run"
sent=$(($(jq -s 'map(select(.exposed)) | length' "$WORK/run/tasks.jsonl") + $(wc -l <"$WORK/run/events.jsonl")))
expect_events "$mark" ex12b "$sent"
echo "waiting for the watch's next poll"
rc=0
wait "$watch_pid" || rc=$?
cat "$WORK/watch.txt"
[ "$rc" -eq 0 ] || die "watch_experiment did not propose (exit $rc)"
echo "the experiment is still: $(fs_api GET "$EXP/" | jq -c '{status, rollout_decision}') (the watch proposes, it never applies)"

echo "== 5. before the change: the kill switch and a new identity"
fs flag get "$KILL_FLAG" --json | jq -c '{feature, enabled}'
one_identity ex12-before

echo "== 6. the agent proposes turning the kill switch on; its apply is refused"
node client.mjs propose "$KILL_FLAG" on "lanes_v1 is misbehaving: send every new task to control" "$SAVE/transcript-propose-on.jsonl"
ON=$(cat "$PROPOSAL_ID_FILE")

echo "== 7. a wrong name typed for the protected environment is not an approval"
{ sleep 3; printf 'approve\r'; sleep 2; printf 'demo\r'; sleep 1; } \
  | script -q -e -c "$FORKBILL_MCP_COMMAND approve $ON --identity os" "$SAVE/approve-wrong-name.typescript" >/dev/null || true
sed -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/\r//g' -e '/^Script \(started\|done\)/d' "$SAVE/approve-wrong-name.typescript"
[ ! -f "$FORKBILL_STATE_DIR/approvals/$ON.json" ] || die "a wrong environment name approved the change"

echo "== 8. the person approves at a terminal and types the environment's name"
approve_at_terminal "$ON" "$SAVE/approve-on.typescript"

echo "== 9. the agent applies it; Flagsmith reads back on"
node client.mjs apply "$ON" "$SAVE/transcript-apply-on.jsonl"

echo "== 10. checked from outside the server"
fs flag get "$KILL_FLAG" --json | jq -c '{feature, enabled}'
one_identity ex12-killed

echo "== 11. the agent proposes turning the kill switch off; approved; applied"
node client.mjs propose "$KILL_FLAG" off "lanes_v1 is fixed: let the experiment serve it again" "$SAVE/transcript-propose-off.jsonl"
OFF=$(cat "$PROPOSAL_ID_FILE")
approve_at_terminal "$OFF" "$SAVE/approve-off.typescript"
node client.mjs apply "$OFF" "$SAVE/transcript-apply-off.jsonl"
fs flag get "$KILL_FLAG" --json | jq -c '{feature, enabled}'
one_identity ex12-after

echo "== 12. the audit log"
jq -c '{seq, ts, event: .payload.event} + (.payload | {proposal_id, outcome, reason, approver, protected_environment_confirmed} | with_entries(select(.value != null)))' "$FORKBILL_STATE_DIR/audit.jsonl"
forkbill_mcp verify-log
"$PYTHON" -m integrity.verify_ledger "$FORKBILL_STATE_DIR/audit.jsonl"

if [ "$SAVE" != "$WORK" ]; then
  cp "$FORKBILL_STATE_DIR/audit.jsonl" "$SAVE/audit.jsonl"
  for id in "$ON" "$OFF" "$(cat "$WATCH_PROPOSAL_FILE")"; do
    cp "$FORKBILL_STATE_DIR/proposals/$id.json" "$SAVE/proposal-$id.json"
  done
  cp "$FORKBILL_STATE_DIR/approvals/$ON.json" "$SAVE/approval-on.json"
  cp "$FORKBILL_STATE_DIR/approvals/$OFF.json" "$SAVE/approval-off.json"
  echo "saved the audit log, the proposals and the approvals to ${SAVE#"$ROOT"/}/"
fi
