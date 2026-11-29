#!/usr/bin/env bash
# Example 11, part (b): an experiment on self-hosted Flagsmith driven through two MCP servers.
#
# Flagsmith's official MCP server (flagsmith-mcp, from the Flagsmith repository at the tag matching the
# self-hosted version, over stdio) reads the project, the flag, its variants and the experiment before,
# during and after. forkbill-mcp registers the decision rule while the experiment is created, evaluates
# it, proposes the rollout, refuses the apply until a person approves at a terminal, then applies it.
#
#   selfhost/bootstrap.sh && (cd kit && npm ci && npm run build)
#   examples/11-flagsmith-mcp-and-forkbill/run.sh
#
# Needs uv (for uvx). FLAGSMITH_MCP_REF pins the Flagsmith repository ref (default: v2.295.2, the
# self-hosted image's version).
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=../common.sh
source "$HERE/../common.sh"
need node uvx script jq

FLAG=${FLAG:-ex11_routing}
KILL_FLAG=${KILL_FLAG:-ex11_kill}
N=${N:-200}
P="$ROOT/flagsmith/policies"
WORK="$HERE/work"
rm -rf "$WORK"
mkdir -p "$WORK"
SAVE=${EXAMPLE_OUTPUT_DIR:-$WORK}
mkdir -p "$SAVE"
RULE="$ROOT/examples/10-approval-rollout/rule.json"
CLI="$ROOT/kit/mcp/dist/src/cli.js"
export FORKBILL_MCP_COMMAND=${FORKBILL_MCP_COMMAND:-node $CLI}
[ -f "$CLI" ] || die "no $CLI: build the server first (cd kit && npm ci && npm run build)"

# What each server is given. Flagsmith's: the API URL and the instance's master (Organisation) API key.
# forkbill-mcp: the same key for the Admin API, the environment key, a state directory and an approval secret.
hostport=${FLAGSMITH_API_URL#*://}
admin_key_var="FLAGSMITH_API_KEY_${hostport//[.:]/_}"
ADMIN_KEY=${!admin_key_var:?no $admin_key_var in selfhost/.state/credentials.env}
export FLAGSMITH_MCP_COMMAND="uvx --from git+https://github.com/Flagsmith/flagsmith.git@${FLAGSMITH_MCP_REF:-v2.295.2}#subdirectory=mcp flagsmith-mcp"
export FLAGSMITH_API_TOKEN=$ADMIN_KEY
export FLAGSMITH_ENVIRONMENT=$ENV_KEY
export FLAGSMITH_ADMIN_API_URL="$FLAGSMITH_API_URL/api/v1/"
export FLAGSMITH_ADMIN_API_KEY=$ADMIN_KEY
export FORKBILL_STATE_DIR="$WORK/state"
export FORKBILL_FLAG=$FLAG FORKBILL_KILL_FLAG=$KILL_FLAG
export FORKBILL_LOG_LEVEL=error
(umask 077 && openssl rand -hex 32 >"$WORK/approval.secret")
export FORKBILL_APPROVAL_SECRET_FILE="$WORK/approval.secret"
PROJECT_ID=$(jq -r .project "$ROOT/selfhost/.state/flagsmith.json")
export PROJECT_ID
cd "$HERE"
flow() { node "$HERE/flow.mjs" "$@" "$WORK/ids.json" "$SAVE" "$RULE"; }

echo "== 1. forkbill init: flag $FLAG, variant lanes_v1, kill switch $KILL_FLAG, metrics, experiment (created)"
forkbill init --flag "$FLAG" --kill-flag "$KILL_FLAG" \
  --control "$P/control.json" --variant "lanes_v1=$P/lanes_v1.json" \
  --metrics "$ROOT/flagsmith/metrics.json" \
  --hypothesis-file "$EXAMPLES/hypothesis.md" \
  --experiment-name "example 11: two MCP servers (simulated traffic, not study data)" \
  --ids-out "$WORK/ids.json" | jq -c '{experiment, variants: .ids.variants}'
EXP_ID=$(jq -r .experiment.id "$WORK/ids.json")
EXP="api/v1/environments/$ENV_KEY/experiments/$EXP_ID"

echo "== 2. Flagsmith's MCP server inspects the project, the flag, its variants and the experiment"
flow inspect

echo "== 3. forkbill-mcp registers the decision rule while the experiment is still 'created'"
flow register

echo "== 4. start the experiment and run $N simulated identities"
fs_api POST "$EXP/start/" | jq -c '{id, status}'
mark=$(event_mark)
forkbill demo --n "$N" --prefix ex11 --flag "$FLAG" --kill-flag "$KILL_FLAG" "${SDK_URLS[@]}" --out "$WORK/run"
sent=$(($(jq -s 'map(select(.exposed)) | length' "$WORK/run/tasks.jsonl") + $(wc -l <"$WORK/run/events.jsonl")))
expect_events "$mark" ex11: "$sent"

echo "== 5. Flagsmith's MCP server reads the results; forkbill-mcp evaluates, proposes, and is refused the apply"
flow decide
PROPOSAL=$(cat "$SAVE/proposal-id.txt")

echo "== 6. the approval at a terminal (script(1) types the word, standing in for the person)"
{ sleep 3; printf 'approve\r'; sleep 1; } \
  | script -q -e -c "$FORKBILL_MCP_COMMAND approve $PROPOSAL --identity os" "$SAVE/approve-tty.typescript" >/dev/null
sed -e 's/\x1b\[[0-9;?]*[A-Za-z]//g' -e 's/\r//g' -e '/^Script \(started\|done\)/d' "$SAVE/approve-tty.typescript" | tail -4

echo "== 7. forkbill-mcp applies the approved proposal; a second apply is refused"
flow apply

echo "== 8. Flagsmith's MCP server reads the flag and the experiment back"
flow verify

echo "== 9. the audit log"
jq -c '{seq, event: .payload.event} + (.payload | {proposal_id, outcome, approver} | with_entries(select(.value != null)))' "$FORKBILL_STATE_DIR/audit.jsonl"
forkbill_mcp() { $FORKBILL_MCP_COMMAND "$@"; }
forkbill_mcp verify-log
cp "$FORKBILL_STATE_DIR/audit.jsonl" "$SAVE/audit.jsonl"
echo "saved to ${SAVE#"$ROOT"/}/"
