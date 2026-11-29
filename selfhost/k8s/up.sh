#!/usr/bin/env bash
# The experimentation starter on Kubernetes: Flagsmith 2.295.2 from Flagsmith's official Helm chart on a local kind
# cluster, then the same pre-registered experiment as selfhost/quickstart.sh, run to an outcome.
#
#   selfhost/k8s/up.sh            create the cluster, install Flagsmith, run the starter's experiment to an outcome
#   selfhost/k8s/up.sh --decide   end the experiment with the registered rule's outcome (quickstart.sh --decide)
#   selfhost/k8s/down.sh          delete the cluster and the local state
#
# What it reuses rather than repeats: selfhost/bootstrap.sh initialises Flagsmith (SELFHOST_RUNTIME=k8s runs the
# one-off `flagsmith bootstrap` in the API pod), the sample app image and its provisioning, traffic and results code
# are selfhost/starter unchanged, and the decision is applied by selfhost/quickstart.sh --decide. Flagsmith and the
# sample app are port-forwarded to localhost:8000 and localhost:8080, the ports the compose path uses.
#
# Needs: docker, kind, helm, kubectl, jq, curl, openssl and the Flagsmith CLI v2 (FLAGSMITH_BIN or on PATH).
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SELFHOST=$(cd "$HERE/.." && pwd)
STATE="$SELFHOST/.state"
CLUSTER=${KIND_CLUSTER:-forkbill-starter}
NS=${K8S_NAMESPACE:-forkbill}
RELEASE=flagsmith           # the chart's fullname is then "flagsmith", so the API is deployment/service flagsmith-api
CHART_VERSION=0.85.0        # appVersion 2.294.0; values.yaml pins the image to 2.295.2 by digest
STARTER_IMAGE=forkbill-starter:local
FS_PORT=8000
APP_PORT=8080
TRAFFIC_VISITORS=${TRAFFIC_VISITORS:-4000}
TRAFFIC_RATE=${TRAFFIC_RATE:-40}
T0=$(date +%s)

say() { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
elapsed() { local s=$(($(date +%s) - T0)); printf '%dm%02ds' $((s / 60)) $((s % 60)); }
need() { for t in "$@"; do command -v "$t" >/dev/null || die "$t is required"; done; }
k() { kubectl -n "$NS" "$@"; }

# retry N CMD...: run CMD up to N times, waiting 30 s, then 90 s, then 90 s (Docker Hub's anonymous pull limit).
retry() {
  local n=$1 i=1 wait=30
  shift
  until "$@"; do
    [ "$i" -lt "$n" ] || return 1
    say "  retry $i/$((n - 1)) in ${wait}s: $*"
    sleep "$wait"
    i=$((i + 1))
    wait=90
  done
}

# port_forward NAME SERVICE LOCAL REMOTE: one background kubectl port-forward per name, restarted on every run.
port_forward() {
  local pidf="$STATE/k8s-pf-$1.pid"
  if [ -f "$pidf" ]; then kill "$(cat "$pidf")" 2>/dev/null || true; fi
  nohup kubectl -n "$NS" port-forward "svc/$2" "$3:$4" >"$STATE/k8s-pf-$1.log" 2>&1 &
  echo $! >"$pidf"
}

wait_http() { # wait_http URL SECONDS
  for _ in $(seq 1 "$2"); do
    curl -fsS -o /dev/null --max-time 2 "$1" 2>/dev/null && return 0
    sleep 1
  done
  return 1
}

need docker kind helm kubectl jq curl openssl
FS_BIN=${FLAGSMITH_BIN:-$(command -v flagsmith || true)}
[ -n "$FS_BIN" ] || die "the Flagsmith CLI v2 is required (set FLAGSMITH_BIN or put flagsmith on PATH)"
export FLAGSMITH_BIN=$FS_BIN
mkdir -p "$STATE"
chmod 700 "$STATE"

# ----------------------------------------------------------------------------------------- --decide
if [ "${1:-}" = "--decide" ]; then
  port_forward flagsmith flagsmith-api "$FS_PORT" 8000
  port_forward app starter-app "$APP_PORT" 8080
  wait_http "http://localhost:$FS_PORT/health/liveness/" 60 || die "Flagsmith does not answer on localhost:$FS_PORT"
  wait_http "http://localhost:$APP_PORT/healthz" 60 || die "the sample app does not answer on localhost:$APP_PORT"
  exec "$SELFHOST/quickstart.sh" --decide
fi

say "Experimentation starter on Kubernetes (kind cluster $CLUSTER, namespace $NS)"

step "kind cluster"
if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
  say "exists"
else
  retry 3 kind create cluster --name "$CLUSTER" --wait 120s
fi
kubectl config use-context "kind-$CLUSTER" >/dev/null
kubectl get namespace "$NS" >/dev/null 2>&1 || kubectl create namespace "$NS" >/dev/null

step "images from Docker Hub, pulled with retries and loaded into the cluster"
# docker.flagsmith.com images are pulled by the cluster itself; Postgres comes from Docker Hub, whose anonymous
# pull limit is shared per runner address, so it is pulled here with retries and side-loaded.
for img in bitnamilegacy/postgresql:15.3.0-debian-11-r7; do
  retry 3 docker pull --quiet "$img" >/dev/null
  kind load docker-image "$img" --name "$CLUSTER" >/dev/null
  say "  $img"
done

step "Flagsmith from the official Helm chart (flagsmith/flagsmith $CHART_VERSION)"
# The Django secret key and the warehouse credentials secret are made here, once, and kept in the cluster.
if ! k get secret flagsmith-local >/dev/null 2>&1; then
  k create secret generic flagsmith-local \
    --from-literal=django-secret-key="$(openssl rand -hex 32)" \
    --from-literal=warehouse-credentials-secret="$(openssl rand -hex 32)" >/dev/null
fi
WAREHOUSE_SECRET=$(k get secret flagsmith-local -o jsonpath='{.data.warehouse-credentials-secret}' | base64 -d)
retry 3 helm repo add flagsmith https://flagsmith.github.io/flagsmith-charts/ --force-update >/dev/null
retry 3 helm repo update flagsmith >/dev/null
retry 2 helm upgrade --install "$RELEASE" flagsmith/flagsmith --version "$CHART_VERSION" -n "$NS" \
  -f "$HERE/values.yaml" \
  --set api.secretKeyFromExistingSecret.enabled=true \
  --set api.secretKeyFromExistingSecret.name=flagsmith-local \
  --set api.secretKeyFromExistingSecret.key=django-secret-key \
  --set-string api.extraEnv.WAREHOUSE_CREDENTIALS_SECRET="$WAREHOUSE_SECRET" \
  --wait --timeout 15m >/dev/null
k rollout status deploy/flagsmith-api --timeout=10m >/dev/null
k rollout status deploy/flagsmith-task-processor --timeout=10m >/dev/null
k get pods -o wide | sed 's/^/  /'

step "port-forward Flagsmith to localhost:$FS_PORT"
port_forward flagsmith flagsmith-api "$FS_PORT" 8000
wait_http "http://localhost:$FS_PORT/health/liveness/" 90 || die "Flagsmith does not answer through the port-forward; see $STATE/k8s-pf-flagsmith.log"
say "up"

step "Flagsmith with Experimentation (selfhost/bootstrap.sh, run against the cluster)"
SELFHOST_RUNTIME=k8s K8S_NAMESPACE="$NS" K8S_API_DEPLOYMENT=flagsmith-api FLAGSMITH_PORT="$FS_PORT" \
  "$SELFHOST/bootstrap.sh" | sed '/^Self-hosted Flagsmith is up/,$d'
[ -f "$STATE/credentials.env" ] || die "bootstrap.sh did not write selfhost/.state/credentials.env"

step "registration (hashed before the experiment exists)"
mkdir -p "$STATE/starter"
SHA=$(sha256sum "$SELFHOST/starter/registration.md" | cut -d' ' -f1)
if [ -f "$STATE/starter/registration.sha256" ] && [ "$(cat "$STATE/starter/registration.sha256")" != "$SHA" ]; then
  die "selfhost/starter/registration.md changed after the experiment was created; start over with selfhost/k8s/down.sh"
fi
printf '%s\n' "$SHA" >"$STATE/starter/registration.sha256"
say "selfhost/starter/registration.md sha256 $SHA"

# The app's keys, as quickstart.sh writes them: the Demo environment's server-side and client-side keys, and the
# Master API key bootstrap.sh minted (the results page reads Flagsmith's results through the Admin API).
cred() { sed -n "s/^$1=//p" "$STATE/credentials.env" | tail -1; }
SECRET=""
[ ! -f "$STATE/starter.env" ] || SECRET=$(sed -n 's/^STARTER_WEBHOOK_SECRET=//p' "$STATE/starter.env")
SECRET=${SECRET:-$(openssl rand -hex 24)}
(
  umask 077
  {
    echo "FLAGSMITH_SERVER_KEY=$(cred FLAGSMITH_SERVER_KEY)"
    echo "FLAGSMITH_ADMIN_KEY=$(cred "FLAGSMITH_API_KEY_localhost_$FS_PORT")"
    echo "FLAGSMITH_ENVIRONMENT_KEY=$(jq -r .environment "$STATE/flagsmith.json")"
    echo "FLAGSMITH_PROJECT_ID=$(jq -r .project "$STATE/flagsmith.json")"
    echo "STARTER_WEBHOOK_SECRET=$SECRET"
    echo "STARTER_REGISTRATION_SHA256=$SHA"
  } >"$STATE/starter.env"
)
k delete secret starter-env --ignore-not-found >/dev/null
k create secret generic starter-env --from-env-file="$STATE/starter.env" >/dev/null

step "sample app image (selfhost/starter), loaded into the cluster"
docker build --quiet -t "$STARTER_IMAGE" "$SELFHOST/starter" >/dev/null
kind load docker-image "$STARTER_IMAGE" --name "$CLUSTER" >/dev/null
say "built and loaded"

FLAGSMITH_IN_CLUSTER="http://flagsmith-api.$NS.svc.cluster.local:8000"
# Flagsmith only accepts webhook URLs whose host has a dot; the service's cluster name has several.
WEBHOOK_URL="http://starter-app.$NS.svc.cluster.local:8080/webhooks/flagsmith"

step "flag, variant, metrics, experiment and webhook (selfhost/starter/experiment.json)"
if [ ! -s "$STATE/starter/provision.json" ]; then
  k delete job starter-provision --ignore-not-found >/dev/null
  k apply -f - >/dev/null <<EOF
apiVersion: batch/v1
kind: Job
metadata: {name: starter-provision}
spec:
  backoffLimit: 0
  template:
    spec:
      restartPolicy: Never
      containers:
        - name: provision
          image: $STARTER_IMAGE
          imagePullPolicy: Never
          command: ["python", "-m", "starter.provision"]
          envFrom: [{secretRef: {name: starter-env}}]
          env:
            - {name: FLAGSMITH_URL, value: "$FLAGSMITH_IN_CLUSTER"}
            - {name: STARTER_WEBHOOK_URL, value: "$WEBHOOK_URL"}
EOF
  k wait --for=condition=complete job/starter-provision --timeout=5m >/dev/null ||
    { k logs job/starter-provision >&2 || true; die "provisioning failed"; }
  # The summary is the one JSON line on stdout; progress goes to stderr, which the pod log mixes in.
  k logs job/starter-provision | grep '^{' | tail -1 >"$STATE/starter/provision.json"
fi
jq -e .experiment.id "$STATE/starter/provision.json" >/dev/null || die "no experiment id in provision.json"
EXP_ID=$(jq -r .experiment.id "$STATE/starter/provision.json")
say "experiment $EXP_ID created and started"

step "sample app (deployment and service starter-app)"
k apply -f - >/dev/null <<EOF
apiVersion: apps/v1
kind: Deployment
metadata: {name: starter-app}
spec:
  replicas: 1
  selector: {matchLabels: {app: starter-app}}
  template:
    metadata: {labels: {app: starter-app}}
    spec:
      containers:
        - name: app
          image: $STARTER_IMAGE
          imagePullPolicy: Never
          command: ["python", "-m", "starter.app"]
          ports: [{containerPort: 8080}]
          envFrom: [{secretRef: {name: starter-env}}]
          env:
            - {name: FLAGSMITH_URL, value: "$FLAGSMITH_IN_CLUSTER"}
            - {name: FLAGSMITH_PUBLIC_URL, value: "http://localhost:$FS_PORT"}
            - {name: STARTER_EVALUATION, value: local}
          readinessProbe:
            httpGet: {path: /healthz, port: 8080}
            periodSeconds: 2
          volumeMounts: [{name: data, mountPath: /var/lib/starter}]
      volumes: [{name: data, emptyDir: {}}]
---
apiVersion: v1
kind: Service
metadata: {name: starter-app}
spec:
  selector: {app: starter-app}
  ports: [{port: 8080, targetPort: 8080}]
EOF
k rollout status deploy/starter-app --timeout=5m >/dev/null
port_forward app starter-app "$APP_PORT" 8080
wait_http "http://localhost:$APP_PORT/healthz" 90 || die "the sample app does not answer through the port-forward"
APP="http://localhost:$APP_PORT"
say "up at $APP"

step "SIMULATED traffic: $TRAFFIC_VISITORS registered visitors, played once inside the app's pod"
k exec deploy/starter-app -c app -- env STARTER_APP_URL=http://localhost:8080 \
  TRAFFIC_VISITORS="$TRAFFIC_VISITORS" TRAFFIC_RATE="$TRAFFIC_RATE" python -m starter.traffic | tail -3 | sed 's/^/  /'

step "following the experiment until the registered rule has an outcome"
STATE_NOW=""
for _ in $(seq 1 240); do
  if S=$(curl -fsS --max-time 5 "$APP/api/state" 2>/dev/null); then
    STATE_NOW=$(jq -r .decision.state <<<"$S")
    case "$STATE_NOW" in roll_out | keep_control | ended) break ;; esac
  fi
  sleep 5
done
case "$STATE_NOW" in
  roll_out | keep_control | ended) ;;
  *) die "no outcome after 20 minutes (state: ${STATE_NOW:-none}); see $APP/results" ;;
esac
say "decision: $(jq -r .decision.headline <<<"$S") ($(jq -r .decision.detail <<<"$S"))"
say "registered rule: $(jq -r .registration.rule <<<"$S")"

cat <<EOT

Ready after $(elapsed).

  Sample app           $APP/
  Results dashboard    $APP/results
  Flagsmith dashboard  http://localhost:$FS_PORT/   (log in as $(cred ADMIN_EMAIL); password in selfhost/.state/credentials.env)
  Kubernetes           kubectl -n $NS get pods      (cluster kind-$CLUSTER)

  Apply the decision:  selfhost/k8s/up.sh --decide
  Delete everything:   selfhost/k8s/down.sh
EOT
