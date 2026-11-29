#!/usr/bin/env bash
# An agent that decides an experiment's winner, proposes the rollout and waits for a person.
#
# On the self-hosted Flagsmith: create an experiment, register the decision rule while it is still
# "created", start it, run simulated traffic, then drive the forkbill-mcp server over stdio with a
# scripted client (client.mjs): results, rule, proposal, an apply that is refused because nobody
# has approved, the approval at a terminal, the apply that goes through, and the flag read back.
#
#   examples/10-approval-rollout/run.sh
#   FLAG=ex10_routing_b KILL_FLAG=ex10_kill_b examples/10-approval-rollout/run.sh   # a second run
#   APPROVER=<name> examples/10-approval-rollout/run.sh   # waits at step 7 for that person to run
#                                                          # approve.sh at a terminal of their own
#
# The server is the one built from kit/mcp (`cd kit && npm ci && npm run build`); set
# FORKBILL_MCP_COMMAND="npx -y forkbill-mcp@0.2.0" to use the published package instead.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../common.sh
source "$HERE/../common.sh"
need node openssl script

FLAG=${FLAG:-ex10_routing}
KILL_FLAG=${KILL_FLAG:-ex10_kill}
N=${N:-200}
P="$ROOT/flagsmith/policies"
WORK="$HERE/work"
rm -rf "$WORK"
mkdir -p "$WORK"
SAVE=${EXAMPLE_OUTPUT_DIR:-$WORK}
CLI="$ROOT/kit/mcp/dist/src/cli.js"
export FORKBILL_MCP_COMMAND=${FORKBILL_MCP_COMMAND:-node $CLI}
# shellcheck disable=SC2086  # the command is words on purpose
forkbill_mcp() { $FORKBILL_MCP_COMMAND "$@"; }
now_ms() { date +%s%3N; }
secs() { awk -v ms="$1" 'BEGIN { printf "%.1f", ms / 1000 }'; }
if [ "$FORKBILL_MCP_COMMAND" = "node $CLI" ] && [ ! -f "$CLI" ]; then
  die "no $CLI: build the server first (cd kit && npm ci && npm run build)"
fi

# What the MCP host's configuration gives the server. The Admin API key is the instance's master
# key from selfhost/.state/credentials.env; the approval secret is a file only its path is passed
# around as. The client in client.mjs gets no variable it does not pass on to the server.
hostport=${FLAGSMITH_API_URL#*://}
admin_key_var="FLAGSMITH_API_KEY_${hostport//[.:]/_}"
export FLAGSMITH_ENVIRONMENT=$ENV_KEY
export FLAGSMITH_ADMIN_API_URL="$FLAGSMITH_API_URL/api/v1/"
export FLAGSMITH_ADMIN_API_KEY=${!admin_key_var:?no $admin_key_var in selfhost/.state/credentials.env}
export FORKBILL_STATE_DIR="$WORK/state"
export FORKBILL_FLAG=$FLAG FORKBILL_KILL_FLAG=$KILL_FLAG
# The server's refusals are tool results the client prints; its own log would repeat them.
export FORKBILL_LOG_LEVEL=error
(umask 077 && openssl rand -hex 32 >"$WORK/approval.secret")
export FORKBILL_APPROVAL_SECRET_FILE="$WORK/approval.secret"
export PROPOSAL_ID_FILE="$WORK/proposal-id.txt"
cd "$HERE"

echo "== 1. forkbill init: flag $FLAG, variant lanes_v1, kill switch $KILL_FLAG, four metrics, experiment (created, not started)"
forkbill init --flag "$FLAG" --kill-flag "$KILL_FLAG" \
  --control "$P/control.json" --variant "lanes_v1=$P/lanes_v1.json" \
  --metrics "$ROOT/flagsmith/metrics.json" \
  --hypothesis-file "$EXAMPLES/hypothesis.md" \
  --experiment-name "example 10: approval before rollout (simulated traffic, not study data)" \
  --ids-out "$WORK/ids.json" | jq -c '{experiment, variants: .ids.variants}'
EXP_ID=$(jq -r .experiment.id "$WORK/ids.json")
EXP="api/v1/environments/$ENV_KEY/experiments/$EXP_ID"

echo "== 2. the decision rule, registered through the server while the experiment is still 'created'"
echo "rule.json sha256 $(sha256sum rule.json | cut -d' ' -f1):"
jq -c . rule.json
node client.mjs register "$EXP_ID" rule.json "$SAVE/transcript-register.jsonl"

echo "== 3. start the experiment"
fs_api POST "$EXP/start/" | jq -c '{id, status, started_at}'

echo "== 4. forkbill demo: $N simulated identities through the Python SDK"
mark=$(event_mark)
forkbill demo --n "$N" --prefix ex10 --flag "$FLAG" --kill-flag "$KILL_FLAG" "${SDK_URLS[@]}" --out "$WORK/run"
sent=$(($(jq -s 'map(select(.exposed)) | length' "$WORK/run/tasks.jsonl") + $(wc -l <"$WORK/run/events.jsonl")))
expect_events "$mark" ex10: "$sent"

echo "== 5. the agent: results, the rule, a proposal, and an apply nobody has approved"
jq '.primary.min_chance_to_win = 0.5' rule.json >"$WORK/rule-edited.json"
t0=$(now_ms)
node client.mjs propose "$EXP_ID" rule.json "$SAVE/transcript-propose.jsonl" "$WORK/rule-edited.json"
t_propose=$(($(now_ms) - t0))
echo "the agent's session took $(secs "$t_propose") s, starting the server included"
PROPOSAL=$(cat "$PROPOSAL_ID_FILE")
echo "the experiment is still: $(fs_api GET "$EXP/" | jq -c '{status, rollout_decision}')"

echo "== 6. approval without a terminal is refused"
echo "\$ printf 'approve\\n' | forkbill-mcp approve $PROPOSAL"
rc=0
printf 'approve\n' | forkbill_mcp approve "$PROPOSAL" || rc=$?
echo "exit $rc"
[ "$rc" -eq 2 ] || die "approve from a pipe should exit 2"

echo "== 7. the person approves at a terminal (recorded with script(1); see README for who typed)"
if [ -n "${APPROVER:-}" ]; then
  # A person approves from a terminal of their own with approve.sh, which reads what it needs from
  # these two files. This script only waits for the approval the server writes.
  {
    printf 'export FORKBILL_STATE_DIR=%q FORKBILL_APPROVAL_SECRET_FILE=%q FORKBILL_LOG_LEVEL=error\n' \
      "$FORKBILL_STATE_DIR" "$FORKBILL_APPROVAL_SECRET_FILE"
    printf 'FORKBILL_MCP_COMMAND=%q SAVE=%q APPROVER=%q\n' "$FORKBILL_MCP_COMMAND" "$SAVE" "$APPROVER"
  } >"$WORK/approver.env"
  printf '%s\n' "$PROPOSAL" >"$WORK/pending-proposal.txt"
  echo "waiting for $APPROVER to run examples/10-approval-rollout/approve.sh at a terminal (proposal $PROPOSAL)"
  deadline=$(($(date +%s) + ${APPROVAL_WAIT_SECONDS:-3600}))
  until [ -f "$FORKBILL_STATE_DIR/approvals/$PROPOSAL.json" ]; do
    [ "$(date +%s)" -lt "$deadline" ] || die "no approval within ${APPROVAL_WAIT_SECONDS:-3600} s"
    sleep 2
  done
else
  # script(1) gives the command a pseudo-terminal. The answer is typed into it by this script
  # after the prompt has had time to appear, standing in for the person at the keyboard.
  { sleep 3; printf 'approve\r'; sleep 1; } \
    | script -q -e -c "$FORKBILL_MCP_COMMAND approve $PROPOSAL --as 'demo approver'" "$SAVE/approve-tty.typescript" >/dev/null
fi
sed -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/\r//g' -e '/^Script \(started\|done\)/d' "$SAVE/approve-tty.typescript"

echo "== 8. the agent applies the approved proposal"
t0=$(now_ms)
node client.mjs apply "$PROPOSAL" "$SAVE/transcript-apply.jsonl"
t_apply=$(($(now_ms) - t0))
echo "the agent's session took $(secs "$t_apply") s, starting the server included"

echo "== 9. checked from outside the server: the experiment, the flag and five new identities"
fs_api GET "$EXP/" | jq -c '{id, status, ended_at, rollout_decision, rollout_variant}'
fs flag get "$FLAG" --json \
  | jq -c '{feature, enabled, own_value: (.value | fromjson | .policy), segment_overrides, variants: [.variants[] | {key, weight}]}'
forkbill demo --n 5 --prefix ex10-after --flag "$FLAG" --kill-flag "$KILL_FLAG" "${SDK_URLS[@]}" --out "$WORK/after" >/dev/null
jq -r '[.identity, "policy=" + .policy.policy, "delegate=" + .policy.delegate.model, "flag_source=" + .flag_source, "exposed=" + (.exposed | tostring)] | join("  ")' "$WORK/after/tasks.jsonl"

echo "== 10. the audit log: every registration, evaluation, proposal, refusal, approval and apply"
jq -c '{seq, ts, event: .payload.event} + (.payload | {proposal_id, outcome, reason, approver} | with_entries(select(.value != null)))' "$FORKBILL_STATE_DIR/audit.jsonl"
forkbill_mcp verify-log
"$PYTHON" -m integrity.verify_ledger "$FORKBILL_STATE_DIR/audit.jsonl"

echo "== 11. time, from this run's clock and the audit log's timestamps"
echo "agent, results to proposal (step 5):  $(secs "$t_propose") s"
echo "agent, apply and read-back (step 8):  $(secs "$t_apply") s"
jq -rs '
  def at(e): (map(select(.payload.event == e)) | first | .ts);
  def ms(t): (t | sub("\\.(?<f>[0-9]+)\\+00:00$"; "Z") | fromdateiso8601) * 1000 + (t | capture("\\.(?<f>[0-9]{3})") | .f | tonumber);
  "audit log: proposed \(at("rollout_proposed")), approved \(at("rollout_approved")), applied \(at("rollout_applied"))",
  "proposal to approval: \(((ms(at("rollout_approved")) - ms(at("rollout_proposed"))) / 1000)) s (a scripted keystroke waits 3 s; a person takes as long as reading takes)",
  "approval to applied:  \(((ms(at("rollout_applied")) - ms(at("rollout_approved"))) / 1000)) s (this script then starts the agent'"'"'s next session)"' "$FORKBILL_STATE_DIR/audit.jsonl"

if [ "$SAVE" != "$WORK" ]; then
  cp "$FORKBILL_STATE_DIR/audit.jsonl" "$SAVE/audit.jsonl"
  cp "$FORKBILL_STATE_DIR/proposals/$PROPOSAL.json" "$SAVE/proposal.json"
  cp "$FORKBILL_STATE_DIR/approvals/$PROPOSAL.json" "$SAVE/approval.json"
  cp "$(ls -t "$FORKBILL_STATE_DIR"/results/*.json | head -1)" "$SAVE/flagsmith-results.json"
  echo "saved the audit log, the proposal, the approval and Flagsmith's results to ${SAVE#"$ROOT"/}/"
fi
