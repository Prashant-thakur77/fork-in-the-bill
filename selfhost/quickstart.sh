#!/usr/bin/env bash
# Experimentation starter for self-hosted Flagsmith: one command from nothing to a running,
# pre-registered A/B experiment with a sample app, simulated traffic and a results dashboard.
#
#   selfhost/quickstart.sh             bring it all up, wait for the result (safe to run again)
#   selfhost/quickstart.sh --no-wait   bring it up and return once the URLs are printed
#   selfhost/quickstart.sh --decide    end the experiment with the registered rule's outcome
#   selfhost/quickstart.sh --down      stop and delete everything it created, volumes included
#   options: --no-open (do not open a browser)
#
# 1. checks Docker, Compose v2.24+, curl, jq, openssl, memory, disk, free ports and a free
#    subnet; fetches the pinned Flagsmith CLI v2.0.0 into selfhost/.tools/ when it is missing
#    (sha256 checked);
# 2. selfhost/bootstrap.sh: Flagsmith 2.295.2 and Postgres with Experimentation on, the admin
#    user, organisation, project, environment `Demo`, its server-side key and the warehouse;
# 3. hashes selfhost/starter/registration.md before anything exists in Flagsmith;
# 4. builds the sample app image and runs its provisioning step (selfhost/starter/experiment.json):
#    flag signup_button with variant free_trial, switch show_banner, metrics signup and
#    seconds_on_page, the experiment (started, registration hash in its hypothesis) and a webhook;
# 5. starts the sample app and the SIMULATED traffic (4,000 visitors), prints the URLs, then
#    follows the experiment until Flagsmith's results are in and the decision rule has an outcome.
#
# Keys and the admin password stay in selfhost/.state/ (mode 600 files); nothing secret is printed.
set -euo pipefail

HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$HERE/.." && pwd)
STATE="$HERE/.state"
TOOLS="$HERE/.tools"
COMPOSE_FILE="$HERE/docker-compose.yml"
CLI_VERSION=2.0.0
# sha256 of flagsmith_${CLI_VERSION}_<os>_<arch>.tar.gz from github.com/Flagsmith/flagsmith-cli releases
# (a function, not an associative array: macOS ships bash 3.2)
cli_sha256() {
  case "$1" in
    linux_amd64) echo 7f7cf6f67682b369dbb33c6f7a11e5edb558397b26852409c46f931236aed179 ;;
    linux_arm64) echo a32cccda31558854b648623fdaf3a6429dc7e0f7bf0da53c9802a1f64eb21645 ;;
    darwin_amd64) echo baf9600d1760e33cf4adb30e9e3b1ec6bafe75350f70d776234bbaed7dea3ed7 ;;
    darwin_arm64) echo e20a8318b783781fdb36fd50740e47f203444baecae569f4f206c22c4042ad2f ;;
  esac
}

WAIT=1 OPEN=1 ACTION=up
for arg in "$@"; do
  case "$arg" in
    --down) ACTION=down ;;
    --decide) ACTION=decide ;;
    --no-wait) WAIT=0 ;;
    --no-open) OPEN=0 ;;
    -h | --help) sed -n '2,24p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg (see --help)" >&2; exit 2 ;;
  esac
done

T0=$(date +%s)
say() { printf '%s\n' "$*"; }
step() { printf '\n== %s\n' "$*"; }
ok() { printf '  ok    %s\n' "$*"; }
warn() { printf '  warn  %s\n' "$*"; }
die() { printf '\nquickstart: %s\n' "$*" >&2; exit 1; }
elapsed() { echo "$(($(date +%s) - T0)) s"; }

# --------------------------------------------------------------------------- settings
# selfhost/.env holds the instance's secrets (bootstrap.sh) and any setting chosen here, so every
# later command (rerun, --decide, --down) talks to the same compose project and ports.
touch "$HERE/.env"
chmod 600 "$HERE/.env"
env_get() { sed -n "s/^$1=//p" "$HERE/.env" | tail -1; }
env_set() {
  [ ! -s "$HERE/.env" ] || [ -z "$(tail -c1 "$HERE/.env")" ] || echo >>"$HERE/.env"
  echo "$1=$2" >>"$HERE/.env"
}
# A value given in the caller's environment wins once and is then kept in selfhost/.env.
for v in COMPOSE_PROJECT_NAME FLAGSMITH_PORT STARTER_APP_PORT SELFHOST_SUBNET STARTER_EVALUATION TRAFFIC_RATE; do
  if [ -n "${!v:-}" ] && [ "$(env_get "$v")" != "${!v}" ]; then
    sed -i.bak "/^$v=/d" "$HERE/.env" && rm -f "$HERE/.env.bak"
    env_set "$v" "${!v}"
  fi
done
PROJECT=$(env_get COMPOSE_PROJECT_NAME)
PROJECT=${PROJECT:-forkbill-selfhost}
compose() { docker compose -f "$COMPOSE_FILE" --env-file "$HERE/.env" -p "$PROJECT" --profile starter "$@"; }
# Compose's per-container progress lines go to stderr; keep errors, drop the progress.
quiet_progress() { grep -vE '^ *(Container|Network|Volume|Image) ' >&2 || true; }

if [ "$ACTION" = down ]; then
  step "tear down compose project $PROJECT"
  docker compose -f "$COMPOSE_FILE" --env-file "$HERE/.env" -p "$PROJECT" --profile starter --profile edge \
    down -v --remove-orphans 2> >(quiet_progress)
  rm -rf "$STATE"
  say "removed the containers, the database and starter volumes, and selfhost/.state/"
  say "kept selfhost/.env (ports and secrets for the next start) and selfhost/.tools/ (the CLI)"
  exit 0
fi

# --------------------------------------------------------------------------- prerequisites
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
# ours PORT: true when a container of this compose project already publishes PORT.
ours() { docker ps --filter "label=com.docker.compose.project=$PROJECT" --format '{{.Ports}}' | grep -q "127.0.0.1:$1->"; }
pick_port() { # pick_port NAME DEFAULT
  local name=$1 want=$2 given p
  given=$(env_get "$name")
  p=${given:-$want}
  if ! port_busy "$p" || ours "$p"; then
    [ -n "$given" ] || [ "$p" = "$want" ] || env_set "$name" "$p"
    ok "port $p free for $name"
    return
  fi
  [ -z "$given" ] || die "port $p ($name in selfhost/.env) is in use by something else; change it or free it"
  for p in $(seq $((want + 1)) $((want + 50))); do
    if ! port_busy "$p"; then
      env_set "$name" "$p"
      warn "port $want is in use; $name=$p (saved in selfhost/.env)"
      return
    fi
  done
  die "no free port in $want..$((want + 50)) for $name; set $name in selfhost/.env"
}

subnets_in_use() {
  docker network ls -q | xargs -r docker network inspect \
    -f '{{.Name}} {{range .IPAM.Config}}{{.Subnet}} {{end}}' 2>/dev/null | grep -v "^${PROJECT}_default " || true
}

install_cli() {
  local os arch key url tmp want
  os=$(uname -s | tr '[:upper:]' '[:lower:]')
  arch=$(uname -m)
  case "$arch" in x86_64 | amd64) arch=amd64 ;; aarch64 | arm64) arch=arm64 ;; esac
  key="${os}_${arch}"
  want=$(cli_sha256 "$key")
  [ -n "$want" ] || die "no pinned Flagsmith CLI build for $key; install it yourself: curl -fsSL https://get.flagsmith.com | sh"
  url="https://github.com/Flagsmith/flagsmith-cli/releases/download/v${CLI_VERSION}/flagsmith_${CLI_VERSION}_${key}.tar.gz"
  tmp=$(mktemp -d)
  curl -fsSL -o "$tmp/cli.tgz" "$url" || die "could not download $url"
  local got
  got=$( (command -v sha256sum >/dev/null && sha256sum "$tmp/cli.tgz" || shasum -a 256 "$tmp/cli.tgz") | cut -d' ' -f1)
  [ "$got" = "$want" ] || die "Flagsmith CLI download has sha256 $got, expected $want"
  mkdir -p "$TOOLS/bin"
  printf '*\n' >"$TOOLS/.gitignore"
  tar -xzf "$tmp/cli.tgz" -C "$tmp"
  install -m 755 "$tmp/flagsmith" "$TOOLS/bin/flagsmith"
  rm -rf "$tmp"
}

sha256_of() { (command -v sha256sum >/dev/null && sha256sum "$1" || shasum -a 256 "$1") | cut -d' ' -f1; }

prerequisites() {
  step "prerequisites"
  command -v docker >/dev/null || die "Docker is not installed: https://docs.docker.com/get-docker/"
  local info
  info=$(docker info --format '{{.ServerVersion}}|{{.MemTotal}}|{{.NCPU}}|{{.DockerRootDir}}' 2>&1) \
    || die "cannot reach the Docker daemon: $info"
  IFS='|' read -r dver dmem dcpu droot <<<"$info"
  ok "Docker $dver, daemon reachable ($dcpu CPUs)"
  local cver
  cver=$(docker compose version --short 2>/dev/null | sed 's/^v//') || die "Docker Compose v2 is missing (docker compose version failed)"
  IFS=. read -r cmaj cmin _ <<<"$cver"
  if [ "${cmaj:-0}" -lt 2 ] || { [ "$cmaj" -eq 2 ] && [ "${cmin:-0}" -lt 24 ]; }; then
    die "Docker Compose $cver is too old; this needs 2.24 or later"
  fi
  ok "Docker Compose $cver"
  local c
  for c in curl jq openssl tar; do command -v "$c" >/dev/null || die "missing command: $c"; done
  ok "curl, jq, openssl, tar"
  local gib=$((dmem / 1024 / 1024 / 1024))
  if [ "$dmem" -lt $((2 * 1024 * 1024 * 1024)) ]; then
    die "Docker has $gib GiB of memory; the stack needs about 1.5 GiB, so give Docker at least 2 GiB"
  fi
  ok "Docker memory ${gib} GiB (the stack uses about 1 GiB)"
  if [ -r /proc/meminfo ]; then
    local avail
    avail=$(awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo)
    if [ "$avail" -lt 1500 ]; then warn "only $avail MiB of memory available on this host"; else ok "$avail MiB of memory available"; fi
  fi
  if df -Pk "$droot" >/dev/null 2>&1; then
    local free_gb
    free_gb=$(df -Pk "$droot" | awk 'NR == 2 {print int($4 / 1024 / 1024)}')
    if [ "$free_gb" -lt 4 ]; then warn "$free_gb GB free under $droot; the images need about 1.5 GB"; else ok "$free_gb GB free for images"; fi
  fi
  pick_port FLAGSMITH_PORT 8000
  pick_port STARTER_APP_PORT 8080
  local want used sn
  want=$(env_get SELFHOST_SUBNET)
  used=$(subnets_in_use)
  if [ -n "$want" ]; then
    if grep -qw -- "$want" <<<"$used"; then die "subnet $want (SELFHOST_SUBNET) is used by another Docker network"; fi
    ok "subnet $want"
  elif grep -qw "10.213.0.0/24" <<<"$used"; then
    for sn in $(seq 214 254); do
      if ! grep -qw "10.$sn.0.0/24" <<<"$used"; then
        env_set SELFHOST_SUBNET "10.$sn.0.0/24"
        warn "10.213.0.0/24 is taken by another Docker network; SELFHOST_SUBNET=10.$sn.0.0/24 (saved in selfhost/.env)"
        break
      fi
    done
  else
    ok "subnet 10.213.0.0/24"
  fi
  if command -v flagsmith >/dev/null && flagsmith --version 2>/dev/null | grep -q 'v2\.'; then
    FLAGSMITH_BIN=$(command -v flagsmith)
  elif [ -x "$TOOLS/bin/flagsmith" ]; then
    FLAGSMITH_BIN="$TOOLS/bin/flagsmith"
  else
    say "  ...   Flagsmith CLI v2 not found; fetching v$CLI_VERSION from GitHub releases into selfhost/.tools/bin"
    install_cli
    FLAGSMITH_BIN="$TOOLS/bin/flagsmith"
  fi
  export FLAGSMITH_BIN
  ok "Flagsmith CLI $("$FLAGSMITH_BIN" --version | awk '{print $NF}') (${FLAGSMITH_BIN/#$ROOT\//})"
}

load_settings() {
  APP_PORT=$(env_get STARTER_APP_PORT)
  APP_PORT=${APP_PORT:-8080}
  FS_PORT=$(env_get FLAGSMITH_PORT)
  FS_PORT=${FS_PORT:-8000}
  APP="http://localhost:$APP_PORT"
  # In a GitHub Codespace the browser reaches the ports through forwarded URLs.
  if [ -z "${FLAGSMITH_PUBLIC_URL:-}" ] && [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
    export FLAGSMITH_PUBLIC_URL="https://$CODESPACE_NAME-$FS_PORT.$GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN"
  fi
}

state_json() { curl -fsS --max-time 5 "$APP/api/state"; }

# --------------------------------------------------------------------------- --decide
if [ "$ACTION" = decide ]; then
  load_settings
  [ -f "$STATE/credentials.env" ] || die "nothing is running: run selfhost/quickstart.sh first"
  S=$(state_json) || die "the sample app does not answer on $APP"
  DECISION=$(jq -r .decision.state <<<"$S")
  EXP_ID=$(jq -r .experiment.id <<<"$S")
  say "decision rule: $(jq -r .decision.headline <<<"$S") ($(jq -r .decision.detail <<<"$S"))"
  case "$DECISION" in
    roll_out) BODY=(-F rollout_decision=variant -F "rollout_variant=$(jq -r --arg v "$(jq -r .registration.variant <<<"$S")" '.flag.variants[$v]' "$STATE/starter/provision.json")") ;;
    keep_control) BODY=(-F rollout_decision=control) ;;
    ended) say "experiment $EXP_ID is already completed"; exit 0 ;;
    *) die "no outcome yet ($DECISION); the rule is applied once the planned sample is in and Flagsmith has results" ;;
  esac
  # shellcheck source=../flagsmith/lib.sh
  source "$ROOT/flagsmith/lib.sh"
  set -a
  # shellcheck disable=SC1091
  source "$STATE/credentials.env"
  set +a
  FS_BIN=${FLAGSMITH_BIN:-$(command -v flagsmith || echo "$TOOLS/bin/flagsmith")}
  ENV_KEY=$(jq -r .environment "$STATE/flagsmith.json")
  "$FS_BIN" api "api/v1/environments/$ENV_KEY/experiments/$EXP_ID/complete/" -X POST "${BODY[@]}" \
    | jq -c '{id, status, ended_at, rollout_decision, rollout_variant}'
  say "the flag now serves the outcome to everyone; the webhook shows the change on $APP/results"
  exit 0
fi

# --------------------------------------------------------------------------- up
say "Experimentation starter for self-hosted Flagsmith (compose project $PROJECT)"
prerequisites
load_settings
export COMPOSE_PROJECT_NAME=$PROJECT

step "Flagsmith with Experimentation (selfhost/bootstrap.sh)"
# bootstrap.sh prints its own next steps for the kit demo; the starter's follow below.
"$HERE/bootstrap.sh" 2> >(quiet_progress) | sed '/^Self-hosted Flagsmith is up/,$d'
[ -f "$STATE/credentials.env" ] || die "bootstrap.sh did not write selfhost/.state/credentials.env"

step "registration (hashed before the experiment exists)"
mkdir -p "$STATE/starter"
REG="$HERE/starter/registration.md"
SHA=$(sha256_of "$REG")
if [ -f "$STATE/starter/registration.sha256" ]; then
  HELD=$(cat "$STATE/starter/registration.sha256")
  [ "$HELD" = "$SHA" ] || die "selfhost/starter/registration.md changed after the experiment was created
  (sha256 $HELD then, $SHA now). Put it back, or start over: selfhost/quickstart.sh --down"
  say "selfhost/starter/registration.md sha256 $SHA (unchanged since the experiment was created)"
else
  printf '%s\n' "$SHA" >"$STATE/starter/registration.sha256"
  say "selfhost/starter/registration.md sha256 $SHA"
  say "recorded in selfhost/.state/starter/registration.sha256; it goes into the experiment's hypothesis"
fi

# The app's keys: the Demo environment's server-side SDK key and client-side key, and the Master
# API key bootstrap.sh minted (the dashboard reads results through the Admin API).
cred() { sed -n "s/^$1=//p" "$STATE/credentials.env" | tail -1; }
SECRET=""
[ ! -f "$STATE/starter.env" ] || SECRET=$(sed -n 's/^STARTER_WEBHOOK_SECRET=//p' "$STATE/starter.env")
SECRET=${SECRET:-$(openssl rand -hex 24)}
(
  umask 077
  {
    echo "# Starter app keys. Local only; never commit."
    echo "FLAGSMITH_SERVER_KEY=$(cred FLAGSMITH_SERVER_KEY)"
    echo "FLAGSMITH_ADMIN_KEY=$(cred "FLAGSMITH_API_KEY_localhost_$FS_PORT")"
    echo "FLAGSMITH_ENVIRONMENT_KEY=$(jq -r .environment "$STATE/flagsmith.json")"
    echo "FLAGSMITH_PROJECT_ID=$(jq -r .project "$STATE/flagsmith.json")"
    echo "STARTER_WEBHOOK_SECRET=$SECRET"
    echo "STARTER_REGISTRATION_SHA256=$SHA"
  } >"$STATE/starter.env"
)
chmod 600 "$STATE/starter.env"

step "sample app image (selfhost/starter)"
compose build --quiet starter-app starter-traffic 2> >(quiet_progress)
say "built"

step "flag, variant, metrics, experiment and webhook (selfhost/starter/experiment.json)"
compose run --rm --no-deps -T starter-app python -m starter.provision \
  >"$STATE/starter/provision.json" 2> >(sed 's/^/  /' | quiet_progress)
EXP_ID=$(jq -r .experiment.id "$STATE/starter/provision.json")

step "sample app and SIMULATED traffic"
# --no-deps: Flagsmith is already up, and a plain `up` would run the one-shot migrations again.
compose up -d --no-deps starter-app 2> >(quiet_progress)
for _ in $(seq 1 90); do
  curl -fsS -o /dev/null --max-time 2 "$APP/healthz" 2>/dev/null && break
  sleep 1
done
curl -fsS -o /dev/null --max-time 2 "$APP/healthz" || die "the sample app did not come up; see: docker compose -p $PROJECT logs starter-app"
compose up -d --no-deps starter-traffic 2> >(quiet_progress)
PLANNED=$(state_json | jq -r .live.planned 2>/dev/null || echo "the planned")
say "sample app up; the traffic generator plays the $PLANNED registered visitors once (ids sim-00000 up)"

cat <<EOT

Ready after $(elapsed).

  Sample app           $APP/
  Results dashboard    $APP/results
  Flagsmith dashboard  http://localhost:$FS_PORT/  (experiment $EXP_ID is linked from the results page)
                       log in as $(cred ADMIN_EMAIL); password: grep ADMIN_PASSWORD selfhost/.state/credentials.env

  Try it: toggle show_banner in the Flagsmith dashboard and watch the results page and the sample app.
  Stop and delete everything:  selfhost/quickstart.sh --down
EOT

if [ "$OPEN" -eq 1 ] && [ -z "${CI:-}" ] && [ -t 1 ]; then
  if [ "$(uname -s)" = Darwin ]; then
    open "$APP/results" >/dev/null 2>&1 || true
  elif [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open >/dev/null; then
    xdg-open "$APP/results" >/dev/null 2>&1 || true
  fi
fi

[ "$WAIT" -eq 1 ] || exit 0

step "following the experiment (Ctrl-C stops watching; the stack keeps running)"
trap 'printf "\nstopped watching after %s; everything is still running at %s/results\n" "$(elapsed)" "$APP"; exit 0' INT
LAST=""
for _ in $(seq 1 240); do
  S=$(state_json 2>/dev/null) || { sleep 5; continue; }
  STATE_NOW=$(jq -r .decision.state <<<"$S")
  LINE=$(jq -r '"  \(.live.total_exposed) of \(.live.planned) visitors exposed (" +
    ([.live.arms | to_entries[] | "\(.key) \(.value.exposed), \(.value.signups) signed up"] | join("; ")) +
    ") · " + .decision.headline' <<<"$S")
  if [ "$LINE" != "$LAST" ]; then
    printf '%s  [%s]\n' "$LINE" "$(elapsed)"
    LAST=$LINE
  fi
  case "$STATE_NOW" in roll_out | keep_control | ended) break ;; esac
  sleep 5
done
case "${STATE_NOW:-}" in
  roll_out | keep_control | ended) ;;
  *) say "no outcome after 20 minutes; the results page shows where it got to"; exit 1 ;;
esac

step "Flagsmith's results (as of $(jq -r .flagsmith.as_of <<<"$S"))"
jq -r '.arms as $arms | .registration.primary_metric as $p
  | (["metric"] + ($arms | map(. + " n", . + " mean")) + ["lift", "95% interval", "chance_to_win"]),
    (.flagsmith.metrics[] | . as $m | ($arms | map(select(. != "control"))[0]) as $v
     | [$m.metric] + ($arms | map(($m.arms[.].n | tostring),
         ($m.arms[.].mean | if . == null then "-" else (. * 10000 | round / 10000 | tostring) end)))
       + (($m.inference[$v] // {}) as $i
          | [($i.lift // null | if . == null then "-" else (. * 1000 | round / 1000 | tostring) end),
             (if $i.ci_low == null then "-" else "[\($i.ci_low * 1000 | round / 1000), \($i.ci_high * 1000 | round / 1000)]" end),
             ($i.chance_to_win // null | if . == null then "-" else (. * 1000 | round / 1000 | tostring) end)]))
  | @tsv' <<<"$S" | column -t -s $'\t' | sed 's/^/  /'
say ""
say "decision: $(jq -r .decision.headline <<<"$S") ($(jq -r .decision.detail <<<"$S"))"
say "registered rule: $(jq -r .registration.rule <<<"$S")"
say "done in $(elapsed). To apply the decision in Flagsmith: selfhost/quickstart.sh --decide"
