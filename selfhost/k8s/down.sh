#!/usr/bin/env bash
# Delete what selfhost/k8s/up.sh created: the port-forwards, the kind cluster (Flagsmith, Postgres, the sample app)
# and the local state in selfhost/.state.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
STATE="$(cd "$HERE/.." && pwd)/.state"
CLUSTER=${KIND_CLUSTER:-forkbill-starter}
for pidf in "$STATE"/k8s-pf-*.pid; do
  [ -f "$pidf" ] || continue
  kill "$(cat "$pidf")" 2>/dev/null || true
done
if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  kind delete cluster --name "$CLUSTER"
fi
rm -rf "${STATE:?}"
echo "deleted the kind cluster $CLUSTER and selfhost/.state"
