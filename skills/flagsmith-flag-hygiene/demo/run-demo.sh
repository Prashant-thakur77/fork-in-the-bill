#!/usr/bin/env bash
# The skill's demo run, end to end against a self-hosted Flagsmith, plus the same job done with
# plain CLI calls and full JSON (the "naive" run) for the token comparison.
#
#   set -a; . selfhost/.state/credentials.env; set +a     # from the Fork in the Bill repo
#   skills/flagsmith-flag-hygiene/demo/run-demo.sh <workdir>
#
# Seeds a project with eight flags and an application repository whose code reads two of them:
#   old_banner, legacy_export, promo_2025   no code reads them                 -> archive
#   checkout_v2                              variant at 100%, no code reads it  -> archive
#   dark_mode                                read in src/ui.py, segment override -> keep
#   new_pricing                              variant at 100%, read in code      -> code removed in a
#                                                                                  PR, archived after the merge
#   kill_payments                            "Permanent" in its description     -> keep
#   maintenance_mode                         tagged permanent                   -> keep
# The app repository pushes to a local bare git remote, and `gh` is demo/gh-stub.sh: pull requests
# are JSON files in <workdir>, and the reviewer's merge is `gh pr merge` on that stub. Nothing goes
# to GitHub. Writes <workdir>/out/{transcript.md, naive-transcript.md, steps.jsonl, receipt.md,
# pr-body.md}. The environment key is replaced by <env> in everything written. This is a script,
# not an agent session: the code edit an agent would make is a fixed command here.
set -euo pipefail
SKILL_SRC=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
WORK=${1:?usage: run-demo.sh <workdir>}
mkdir -p "$WORK"
WORK=$(cd "$WORK" && pwd)
APP="$WORK/app"
OUT="$WORK/out"
REMOTE="$WORK/remote.git"
rm -rf "${APP:?}" "${OUT:?}" "${REMOTE:?}" "${WORK:?}/gh" "${WORK:?}/bin"
mkdir -p "$APP/src" "$OUT" "$WORK/bin"
cp "$SKILL_SRC/demo/gh-stub.sh" "$WORK/bin/gh"
export PATH="$WORK/bin:$PATH" GH_STUB_DIR="$WORK/gh" GH_STUB_REMOTE="$REMOTE"
export FLAGSMITH_NO_INPUT=1
ENV_KEY=$(flagsmith config --jq .environment.value)
PROJECT=$(flagsmith config --jq .project.value)

redact() { sed "s/$ENV_KEY/<env>/g"; }

# --- seed the project (not part of the skill, not counted) ---------------------------------------
seed() { flagsmith "$@" >/dev/null; }
seed feature create old_banner --description "Homepage banner for the spring sale" --value "Spring sale" --enabled
seed feature create legacy_export --description "CSV export, old code path"
seed feature create promo_2025 --description "2025 promo code field" --value "SAVE25" --enabled
seed feature create checkout_v2 --description "New checkout flow" --value "v1" --enabled
seed feature variant add checkout_v2 --key v2 --value "v2" --weight 100
seed feature create dark_mode --description "Dark theme" --enabled
seed segment create beta_users --rules '{"type":"ALL","rules":[{"type":"ANY","conditions":[{"operator":"EQUAL","property":"plan","value":"beta"}]}]}'
seed flag update dark_mode --disable --segment beta_users --yes
seed feature create new_pricing --description "New pricing table" --value "old" --enabled
seed feature variant add new_pricing --key new --value "new" --weight 100
seed feature create kill_payments --description "Permanent kill switch for payments" --enabled
seed feature create maintenance_mode --description "Maintenance page"
TID=$(flagsmith api "api/v1/projects/$PROJECT/tags/" -X POST -F label=permanent -F color='#3d4db6' --jq .id)
MID=$(flagsmith feature get maintenance_mode --jq .id)
printf '{"tags":[%s]}' "$TID" | flagsmith api "api/v1/projects/$PROJECT/features/$MID/" -X PATCH --input - >/dev/null

# --- the application repository, with the skill installed by copying its folder -----------------
git init -q --bare -b main "$REMOTE"
git -C "$APP" init -q -b main
git -C "$APP" config user.name "demo operator"
git -C "$APP" config user.email operator@example.invalid
mkdir -p "$APP/.agents/skills"
cp -r "$SKILL_SRC" "$APP/.agents/skills/flagsmith-flag-hygiene"
rm -rf "$APP/.agents/skills/flagsmith-flag-hygiene/demo" "$APP/.agents/skills/flagsmith-flag-hygiene/agent-run"
cat >"$APP/src/ui.py" <<'PY'
def theme(flags):
    return "dark" if flags.is_feature_enabled("dark_mode") else "light"
PY
cat >"$APP/src/pricing.py" <<'PY'
def table(flags):
    if flags.get_feature_value("new_pricing") == "new":
        return ["Starter 9", "Team 29", "Scale 99"]
    return ["Basic 10", "Pro 30"]


def heading(flags):
    return "New pricing" if flags.get_feature_value("new_pricing") == "new" else "Pricing"
PY
git -C "$APP" add -A
git -C "$APP" commit -q -m "App with the skill installed"
git -C "$APP" remote add origin "$REMOTE"
git -C "$APP" push -q -u origin main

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

S=.agents/skills/flagsmith-flag-hygiene/scripts
D=flag-hygiene/demo
BY="--by 'demo operator' --confirm-env Demo"
export FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo
{
  echo "# Demo run: flagsmith-flag-hygiene"
  echo
  echo "Self-hosted Flagsmith ($(flagsmith --version)), started $(date -u +%FT%TZ). This is not an agent"
  echo "session: \`run-demo.sh\`, a script, ran SKILL.md's commands in order from the app repository, and"
  echo "the operator answered each gate. The project was seeded with eight flags; the app's code reads"
  echo "\`dark_mode\` (which has a segment override) and \`new_pricing\` (a variant at 100%). The operator"
  echo "set \`FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo\`, so every Flagsmith change needs the approved plan id"
  echo "and the environment's name typed. The environment key is shown as \`<env>\`."
  echo
  echo "The pull request goes to a local bare git remote, and \`gh\` is \`demo/gh-stub.sh\`, a stand-in"
  echo "that keeps pull requests as local files: its URLs (\`git.example\`) are not real and nothing"
  echo "reaches GitHub. Step 3b, the code edit, is the agent's own work in a real session; here it is a"
  echo "fixed command, counted like any other."
  echo
} >"$OUT/transcript.md"

step transcript "1a. Inventory with the default 14-day rule: every flag is too new" "$S/inventory.sh $D"
step transcript "1b. Inventory, flags changed today allowed (the operator's choice for this demo)" "$S/inventory.sh $D --min-age-days 0"
note transcript "**The operator, standing in for a teammate, adds a line that reads \`promo_2025\` and commits it after the inventory.** \`echo 'PROMO = flags.get_feature_value(\"promo_2025\")' > src/promo.py; git add src/promo.py; git commit -m 'Read promo_2025'\`"
(cd "$APP" && echo 'PROMO = flags.get_feature_value("promo_2025")' >src/promo.py && git add src/promo.py && git commit -q -m "Read promo_2025")
step transcript "2a. Archive plan refused: code changed since the inventory" "$S/archive.sh $D"
note transcript "**The operator reverts that commit.** \`git revert --no-edit HEAD\`"
(cd "$APP" && git revert --no-edit HEAD >/dev/null)
step transcript "2b. Archive: the plan (dry run)" "$S/archive.sh $D"
ID=$(plan_id "2b. Archive: the plan (dry run)")
note transcript "**Gate: the operator answers yes to plan \`$ID\`. To show the production check, the script first passes that approval without the typed environment name:**"
step transcript "2c. Approval without the typed name is refused" "$S/archive.sh $D --approve $ID --by 'demo operator'"
step transcript "2d. Approval for a plan id that is not the one shown is refused" "$S/archive.sh $D --approve 000000000000 $BY"
note transcript "**The operator types the environment's name, \`Demo\`.**"
step transcript "2e. Archive: approved" "$S/archive.sh $D --approve $ID $BY"
step transcript "3a. Code that still reads a fully rolled-out flag (read-only)" "$S/sites.sh $D"
EDIT="cat > src/pricing.py <<'PY'
def table(flags):
    return [\"Starter 9\", \"Team 29\", \"Scale 99\"]


def heading(flags):
    return \"New pricing\"
PY"
step transcript "3b. The agent removes the dead branch, keeping what is served" "$EDIT"
step transcript "3c. Pull request: the plan (dry run)" "$S/pr.sh $D"
ID=$(plan_id "3c. Pull request: the plan (dry run)")
note transcript "**Gate: the operator answers yes to plan \`$ID\`.** A pull request changes nothing in Flagsmith, so no environment name is asked for."
step transcript "3d. Pull request: approved" "$S/pr.sh $D --approve $ID --by 'demo operator'"
step transcript "3e. Archive before the merge is refused" "$S/archive.sh $D"
note transcript "**A reviewer merges the pull request** (\`gh pr merge 1\` on the stub: a merge commit into \`main\` in the bare remote)."
gh pr merge 1
step transcript "4a. After the merge: pull" "git pull -q && git log --oneline -1"
step transcript "4b. Archive the flag whose code is gone: the plan (dry run)" "$S/archive.sh $D"
ID=$(plan_id "4b. Archive the flag whose code is gone: the plan (dry run)")
note transcript "**Gate: the operator answers yes to plan \`$ID\` and types \`Demo\`.**"
step transcript "4c. Archive: approved" "$S/archive.sh $D --approve $ID $BY"
step transcript "5. Verify" "$S/verify.sh $D"
step transcript "6. Receipt" "$S/receipt.sh $D && git add $D && git commit -q -m 'Flag hygiene receipt' && git log --oneline -2"
step transcript "7. The one-command rollback is ready (dry run only; not approved, nothing changes)" "$S/rollback.sh $D"
cp "$APP/$D/receipt.md" "$OUT/receipt.md"
cp "$APP/$D/pr-body.md" "$OUT/pr-body.md"
unset FLAGSMITH_PRODUCTION_ENVIRONMENTS

# --- the same job with plain CLI calls and full JSON output ---------------------------------------
# Run by this script, not an agent: what an agent doing the job by hand would type and read. The
# archive and verify are done on fresh flags with the same names' fates (the skill already archived
# the originals), so the naive run seeds four more unused flags and a fifth at 100% that
# src/naive_pricing.py reads first (not counted).
for F in naive_banner naive_export naive_promo naive_checkout; do seed feature create "$F" --description "unused" --enabled; done
seed feature create naive_pricing --description "New pricing table" --value "old" --enabled
seed feature variant add naive_pricing --key new --value "new" --weight 100
sed 's/new_pricing/naive_pricing/g' >"$APP/src/naive_pricing.py" <<'PY'
def table(flags):
    if flags.get_feature_value("new_pricing") == "new":
        return ["Starter 9", "Team 29", "Scale 99"]
    return ["Basic 10", "Pro 30"]


def heading(flags):
    return "New pricing" if flags.get_feature_value("new_pricing") == "new" else "Pricing"
PY
(cd "$APP" && git add src/naive_pricing.py && git commit -q -m "Read naive_pricing" && git push -q)
{
  echo "# The same job without the skill: plain CLI calls, full JSON"
  echo
  echo "Run by the same script (\`run-demo.sh\`), not an agent: list every flag, read each one's state,"
  echo "look for each in the code, check tags, remove the dead branch of the fully rolled-out flag and"
  echo "open its pull request (the same edit, and the same evidence written into the body by hand), check"
  echo "the merge, archive the unused ones and check the list. Same local remote and \`gh\` stand-in as"
  echo "the skill run. Writing the receipt by hand is counted from the skill's own receipt."
  echo
} >"$OUT/naive.md"
step naive "1. List flags" "flagsmith feature list --json"
step naive "1. List tags" "flagsmith api api/v1/projects/$PROJECT/tags/"
for F in old_banner legacy_export promo_2025 checkout_v2 dark_mode new_pricing kill_payments maintenance_mode naive_banner naive_export naive_promo naive_checkout naive_pricing; do
  step naive "1. Read flag $F" "flagsmith flag get $F --json"
  step naive "1. Search the code for $F" "git grep -n -w -F -e $F -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true"
done
step naive "2. Remove the dead branch" "$(printf '%s\n' "$EDIT" | sed 's#src/pricing.py#src/naive_pricing.py#')"
BODY=$(sed -e 's/new_pricing/naive_pricing/g' -e 's#src/pricing.py#src/naive_pricing.py#g' "$OUT/pr-body.md")
step naive "2. Branch, commit, push, open the pull request" "git switch -q -c remove-naive-pricing && git commit -q -m 'Remove the naive_pricing flag from code' -- src/naive_pricing.py && git push -q -u origin remove-naive-pricing && gh pr create --base main --head remove-naive-pricing --title 'Remove the naive_pricing flag from code' --body '$BODY' && git switch -q main"
gh pr merge 2
step naive "3. Check the pull request is merged" "gh pr view 2 --json state,mergedAt"
step naive "3. Pull and check the code no longer reads it" "git pull -q && git grep -n -w -F -e naive_pricing -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true"
for F in naive_banner naive_export naive_promo naive_checkout naive_pricing; do
  step naive "4. Archive $F" "flagsmith feature update $F --archive --json"
done
step naive "5. Check the list" "flagsmith feature list --include-archived --json"
mv "$OUT/naive.md" "$OUT/naive-transcript.md"
echo "demo done: $OUT"
