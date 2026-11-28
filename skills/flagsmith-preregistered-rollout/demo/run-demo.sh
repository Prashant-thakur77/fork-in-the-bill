#!/usr/bin/env bash
# The skill's demo run, end to end against a self-hosted Flagsmith with Experimentation, plus the
# same job done with plain CLI calls and full JSON (the "naive" run) for the token comparison.
#
#   set -a; . selfhost/.state/credentials.env; set +a     # from the Fork in the Bill repo
#   skills/flagsmith-preregistered-rollout/demo/run-demo.sh <workdir>
#
# Traffic is SIMULATED: `forkbill demo` (the repo's kit) plays N identities through the Python
# SDK (exposure via get_experiment_flag, then task_cost/task_solved events). No model is called.
# Writes <workdir>/out/{transcript.md, naive-transcript.md, steps.jsonl}. The environment key is
# replaced by <env> in everything written.
set -euo pipefail
SKILL_SRC=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
WORK=${1:?usage: run-demo.sh <workdir>}
N=${N:-200}
FORKBILL=${FORKBILL:-forkbill}
POLICIES=${POLICIES:-$SKILL_SRC/../../flagsmith/policies}
APP="$WORK/app"
OUT="$WORK/out"
rm -rf "$APP" "$OUT"
mkdir -p "$APP/config" "$OUT"
APP=$(cd "$APP" && pwd)
OUT=$(cd "$OUT" && pwd)
ENV_KEY=$(flagsmith config --jq .environment.value)
API=${FLAGSMITH_API_URL:?source the instance credentials first}

KIT_SRC=${KIT_SRC:-$SKILL_SRC/../../kit/forkbill}

# The agent's repository: the skill installed by copying its folder, the two routing policies, and
# the code that reads the flag and sends the events (the kit's RoutedLanes, which the simulated
# traffic below runs).
git -C "$APP" init -q
git -C "$APP" config user.name "demo operator"
git -C "$APP" config user.email operator@example.invalid
mkdir -p "$APP/.agents/skills" "$APP/src"
cp -r "$SKILL_SRC" "$APP/.agents/skills/flagsmith-preregistered-rollout"
rm -rf "$APP/.agents/skills/flagsmith-preregistered-rollout/demo"
cp "$POLICIES/control.json" "$POLICIES/lanes_v1.json" "$APP/config/"
cp "$KIT_SRC/lanes.py" "$KIT_SRC/demo.py" "$APP/src/"
git -C "$APP" add -A
git -C "$APP" commit -q -m "App with the skill installed"

redact() { sed "s/$ENV_KEY/<env>/g"; }

# step KIND TITLE COMMAND  Run COMMAND in the app repo; record it for the transcript and the counts.
step() {
  local kind=$1 title=$2 cmd=$3 out err rc=0
  out=$(mktemp)
  err=$(mktemp)
  (cd "$APP" && bash -c "$cmd") >"$out" 2>"$err" || rc=$?
  redact <"$out" >"$out.r"
  redact <"$err" >"$err.r"
  jq -cn --arg kind "$kind" --arg title "$title" --arg cmd "$cmd" --argjson rc "$rc" \
    --rawfile out "$out.r" --rawfile err "$err.r" --arg at "$(date -u +%FT%TZ)" \
    '{kind: $kind, title: $title, command: $cmd, stdout: $out, stderr: $err, exit: $rc, at: $at}' >>"$OUT/steps.jsonl"
  {
    printf '### %s\n\n```console\n$ %s\n' "$title" "$cmd"
    cat "$out.r" "$err.r"
    [ -z "$(tail -c1 "$err.r")" ] && [ -z "$(tail -c1 "$out.r")" ] || echo
    printf '```\n\nexit %s\n\n' "$rc"
  } >>"$OUT/$kind.md"
  rm -f "$out" "$err" "$out.r" "$err.r"
  return 0
}
note() { printf '%s\n\n' "$2" >>"$OUT/$1.md"; }
plan_id() { jq -r --arg t "$1" 'select(.kind == "transcript" and .title == $t) | .stdout | fromjson | .plan_id' "$OUT/steps.jsonl"; }
yes_to() { note transcript "**The agent shows \`will\` and \`sends\` to the human and asks. The human (the demo operator) answers yes to plan \`$1\` and types the environment's name, \`Demo\`.**"; }
traffic() { # traffic KIND FLAG PREFIX
  note "$1" "**Simulated traffic (not part of the skill, not counted):** \`forkbill demo --n $N --prefix $3 --flag $2\` plays $N identities through the Flagsmith Python SDK. No model is called."
  "$FORKBILL" demo --n "$N" --prefix "$3" --flag "$2" --kill-flag "" \
    --api-url "$API/api/v1/" --events-api-url "$API/api/" --out "$WORK/traffic-$3" \
    | sed -n '/^{/,$p' | jq -c '.by_variant | map_values({n, cost_mean, solve_rate})' | redact >"$WORK/traffic-$3.json"
  note "$1" "Simulator summary (its own arithmetic): \`$(cat "$WORK/traffic-$3.json")\`"
}

S=.agents/skills/flagsmith-preregistered-rollout/scripts
D=experiments/agent-routing
BY="--by 'demo operator' --confirm-env Demo"
# The operator marks the demo environment as production, so every change needs its name typed.
export FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo
{
  echo "# Demo run: flagsmith-preregistered-rollout"
  echo
  echo "Self-hosted Flagsmith with Experimentation ($(flagsmith --version)), started $(date -u +%FT%TZ)."
  echo "Every command below is one the agent runs from the app repository, with its full output."
  echo "The environment key is shown as \`<env>\`. The operator set"
  echo "\`FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo\`, so this run treats the environment as production:"
  echo "every change needs the plan id the human approved and the environment's name typed by them."
  echo
} >"$OUT/transcript.md"

step transcript "1. Inspect" "$S/inspect.sh $D agent_routing --events task_cost,task_solved"
SETUP="$S/setup.sh $D agent_routing --control @config/control.json --variant lanes_v1=@config/lanes_v1.json --metric task_cost:mean:down:decrease --metric task_solved:occurrence:up:not_decrease"
step transcript "2a. Flag, keyed variant, metrics: the plan (dry run)" "$SETUP"
ID=$(plan_id "2a. Flag, keyed variant, metrics: the plan (dry run)")
yes_to "$ID"
step transcript "2b. Flag, keyed variant, metrics: approved" "$SETUP --approve $ID $BY"
step transcript "3. Pre-register (hash + git commit and tag)" "$S/prereg.sh $D --name 'lanes_v1 delegate routing vs control (simulated traffic)' --hypothesis 'Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).' --ship lanes_v1 --primary task_cost:0.95 --guardrail task_solved:0.05 --min-n 50 --git"
step transcript "4a. Create and start: the plan (dry run)" "$S/start.sh $D"
ID=$(plan_id "4a. Create and start: the plan (dry run)")
yes_to "$ID"
step transcript "4b. Create and start: approved" "$S/start.sh $D --approve $ID $BY"
step transcript "5a. Progress before any traffic" "$S/status.sh $D"
step transcript "6a. Apply the rule (too early)" "$S/decide.sh $D"
traffic transcript agent_routing skill
step transcript "5b. Progress after traffic" "$S/status.sh $D --refresh"
step transcript "6b. Apply the rule" "$S/decide.sh $D"
step transcript "7a. End with the rollout decision: the plan (dry run)" "$S/end.sh $D"
ID=$(plan_id "7a. End with the rollout decision: the plan (dry run)")
note transcript "**The agent shows \`will\` and \`sends\` to the human and asks. The human answers yes to plan \`$ID\`. The agent first passes the approval without the typed environment name:**"
step transcript "7b. Approval without the typed name is refused" "$S/end.sh $D --approve $ID --by 'demo operator'"
note transcript "**The human types the environment's name, \`Demo\`.**"
step transcript "7c. End with the rollout decision and verify: approved" "$S/end.sh $D --approve $ID $BY"
step transcript "8. Receipt" "$S/receipt.sh $D && git add $D && git commit -q -m 'Experiment receipt: agent_routing' && git log --oneline -3"
step transcript "9. The one-command rollback is ready (dry run only; not approved, nothing changes)" "$S/rollback.sh $D"
cp "$APP/$D/receipt.md" "$OUT/receipt.md"
cp "$APP/$D/prereg.md" "$OUT/prereg.md"
unset FLAGSMITH_PRODUCTION_ENVIRONMENTS


# The same job with plain CLI calls and full JSON output, on its own flag and metrics. The SDK URL
# variable is unset here so the plain `flagsmith evaluate` call works (the skill handles it).
unset FLAGSMITH_SDK_API_URL
export ENV="$ENV_KEY"
{
  echo "# The same job without the skill: plain CLI calls, full JSON"
  echo
  echo "Same instance, same steps, flag \`agent_routing_naive\` and metrics \`naive_task_cost\` /"
  echo "\`naive_task_solved\` on the same events: what an agent reads when it calls the CLI without"
  echo "\`--jq\`. \`\$ENV\` holds the environment key (shown as \`<env>\` in outputs). Writing the"
  echo "pre-registration and the receipt by hand is counted from the skill's own files."
  echo
} >"$OUT/naive.md"
E='api/v1/environments/$ENV'
nv() { jq -r --arg t "$1" "select(.kind == \"naive\" and .title == \$t) | .stdout | fromjson | $2" "$OUT/steps.jsonl"; }

step naive "1. Inspect: context" "flagsmith config --json"
step naive "1. Inspect: auth" "flagsmith auth status --json"
step naive "1. Inspect: warehouse" "flagsmith api $E/warehouse-connections/"
step naive "1. Inspect: flag" "flagsmith flag get agent_routing_naive --json"
step naive "1. Inspect: experiments" "flagsmith api $E/experiments/"
step naive "2. Create the flag" "flagsmith feature create agent_routing_naive --value \"\$(cat config/control.json)\" --enabled --json"
step naive "2. Add the keyed variant" "flagsmith feature variant add agent_routing_naive --key lanes_v1 --value \"\$(cat config/lanes_v1.json)\" --weight 0 --json"
step naive "2. Read the flag and variant ids" "flagsmith feature get agent_routing_naive --json"
step naive "2. List metrics" "flagsmith api $E/experiment-metrics/"
step naive "2. Create metric naive_task_cost" "flagsmith api $E/experiment-metrics/ -X POST --input - <<'J'
{\"name\": \"naive_task_cost\", \"description\": \"\", \"aggregation\": \"mean\", \"direction\": \"down\", \"definition\": {\"version\": 1, \"event\": \"task_cost\"}}
J"
step naive "2. Create metric naive_task_solved" "flagsmith api $E/experiment-metrics/ -X POST --input - <<'J'
{\"name\": \"naive_task_solved\", \"description\": \"\", \"aggregation\": \"occurrence\", \"direction\": \"up\", \"definition\": {\"version\": 1, \"event\": \"task_solved\"}}
J"
sed 's/agent_routing/agent_routing_naive/g' "$APP/$D/prereg.md" >"$APP/prereg-naive.md"
step naive "3. Pre-register: hash and tag" "sha256sum prereg-naive.md && git add prereg-naive.md && git commit -q -m 'Pre-register agent_routing_naive' && git tag prereg-naive && git log --oneline -1"
FID=$(nv "2. Read the flag and variant ids" .id)
VID=$(nv "2. Read the flag and variant ids" '.variants[0].id')
MC=$(nv "2. Create metric naive_task_cost" .id)
MS=$(nv "2. Create metric naive_task_solved" .id)
NSHA=$(sha256sum "$APP/prereg-naive.md" | cut -c1-64)
BODY=$(jq -n --arg c "$(jq -c . "$APP/config/control.json")" --arg sha "$NSHA" \
  --argjson f "$FID" --argjson v "$VID" --argjson mc "$MC" --argjson ms "$MS" '{
  feature: $f, name: "naive run (simulated traffic)",
  hypothesis: "Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).\n\nPre-registered: prereg-naive.md sha256 \($sha)",
  metrics: [{metric: $mc, expected_direction: "decrease"}, {metric: $ms, expected_direction: "not_decrease"}],
  experiment_rollout: {enabled: true, rollout_percentage: 100, feature_state_value: {type: "string", value: $c},
    multivariate_feature_state_values: [{multivariate_feature_option: $v, percentage_allocation: 50}]}}')
step naive "4. Create the experiment" "flagsmith api $E/experiments/ -X POST --input - <<'J'
$BODY
J"
XID=$(nv "4. Create the experiment" .id)
step naive "4. Start the experiment" "flagsmith api $E/experiments/$XID/start/ -X POST"
traffic naive agent_routing_naive naive
step naive "5. Refresh exposures" "flagsmith api $E/experiments/$XID/exposures/refresh/ -X POST"
step naive "5. Refresh results" "flagsmith api $E/experiments/$XID/results/refresh/ -X POST"
for _ in $(seq 1 30); do # wait for the task processor (not counted)
  [ -z "$(flagsmith api "api/v1/environments/$ENV/experiments/$XID/results/" --jq '.results.as_of // empty')" ] || break
  sleep 3
done
step naive "5. Read the results" "flagsmith api $E/experiments/$XID/results/"
step naive "5. Read the experiment" "flagsmith api $E/experiments/$XID/"
step naive "7. End with the rollout decision" "flagsmith api $E/experiments/$XID/complete/ -X POST -F rollout_decision=variant -F rollout_variant=$VID"
step naive "7. Verify: the flag" "flagsmith flag get agent_routing_naive --json"
step naive "7. Verify: a fresh identity" "flagsmith evaluate agent_routing_naive --identity verify-naive-1 --json"
mv "$OUT/naive.md" "$OUT/naive-transcript.md"
echo "demo done: $OUT"
