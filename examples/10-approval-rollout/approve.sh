#!/usr/bin/env bash
# The person's half of `APPROVER=<name> run.sh`: shows the pending rollout proposal at this
# terminal and asks for the word. The session is recorded with script(1) next to the run's output.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
WORK="$HERE/work"
[ -f "$WORK/approver.env" ] || { echo "no pending proposal: start APPROVER=<name> run.sh first" >&2; exit 1; }
# shellcheck source=/dev/null
source "$WORK/approver.env"
PROPOSAL=$(cat "$WORK/pending-proposal.txt")
[ -t 0 ] || { echo "run this at a terminal; the approval refuses piped input" >&2; exit 2; }
# The approver is read by the server's CLI from this machine (the GitHub CLI's login, else the OS
# account); APPROVER only names who run.sh is waiting for.
exec script -q -e -c "$FORKBILL_MCP_COMMAND approve $PROPOSAL" "$SAVE/approve-tty.typescript"
