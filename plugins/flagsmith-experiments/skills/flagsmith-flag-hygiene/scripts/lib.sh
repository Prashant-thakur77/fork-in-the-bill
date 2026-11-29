# shellcheck shell=sh
# Shared helpers, sourced by every script in this folder. POSIX sh + jq + the Flagsmith CLI v2.
# (The same helpers as the flagsmith-preregistered-rollout skill; here the change-request rule
# applies to archive and restore, the two changes this skill makes in Flagsmith.)
#
# Credentials stay with the CLI (`flagsmith login`, or a Master API key in the environment).
# Nothing here prints a key: the environment key is replaced by <env> in every error and log line.
# Every CLI call is appended to <dir>/calls.jsonl for the receipt.

set -eu

FS=${FLAGSMITH_BIN:-flagsmith}
export FLAGSMITH_NO_INPUT=1
# The CLI takes the instance origin as its SDK URL and adds /api/v1 itself. The URL SDKs take
# (ending in /api/v1/) makes `flagsmith evaluate` call /api/v1/api/v1/... and fail with 405.
if [ -n "${FLAGSMITH_SDK_API_URL:-}" ]; then
  _sdk=${FLAGSMITH_SDK_API_URL%/}
  export FLAGSMITH_SDK_API_URL="${_sdk%/api/v1}"
fi
HERE=${HERE:-$(cd "$(dirname "$0")" && pwd)}

die() {
  printf 'refused: %s\n' "$*" >&2
  exit 1
}

need() {
  for _c in "$@"; do
    command -v "$_c" >/dev/null 2>&1 || die "missing command: $_c"
  done
}

now() { date -u +%Y-%m-%dT%H:%M:%SZ; }

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

# use_dir DIR  Set DIR, STATE and LOG; create the folder and an empty state on first use.
use_dir() {
  [ -n "${1:-}" ] || die "usage: $(basename "$0") <dir> ..."
  DIR=${1%/}
  mkdir -p "$DIR"
  STATE="$DIR/state.json"
  LOG="$DIR/calls.jsonl"
  [ -f "$STATE" ] || printf '{}\n' >"$STATE"
}

# st FILTER  Read from state.json (raw output).
st() { jq -r "$1" "$STATE"; }

# st_put JQ_ARGS... FILTER  Update state.json in place.
st_put() {
  jq "$@" "$STATE" >"$STATE.tmp" && mv "$STATE.tmp" "$STATE"
}

redact() {
  if [ -n "${ENV_KEY:-}" ]; then
    printf '%s\n' "$1" | sed "s/$ENV_KEY/<env>/g"
  else
    printf '%s\n' "$1"
  fi
}

log_call() {
  _lc_rc=$1
  shift
  [ -n "${LOG:-}" ] || return 0
  printf '%s\0' "$@" | jq -Rsc --arg at "$(now)" --arg k "${ENV_KEY:-}" --argjson rc "$_lc_rc" \
    '{at: $at, argv: (split("\u0000") | .[:-1] | map(if $k == "" then . else gsub($k; "<env>") end)), exit: $rc}' \
    >>"$LOG"
}

# run_cli MODE ARGS...  MODE is `die` (any failure stops the script) or `maybe` (a "not found"
# error returns 3 quietly). On failure the CLI's own error text and any response body are shown
# as they came, with the environment key redacted, and the script exits with the CLI's code.
run_cli() {
  _mode=$1
  shift
  _err=$(mktemp)
  _rc=0
  if [ "${FSX_STDIN:-}" = 1 ]; then
    _out=$("$FS" "$@" 2>"$_err") || _rc=$?
  else
    _out=$("$FS" "$@" 2>"$_err" </dev/null) || _rc=$?
  fi
  log_call "$_rc" "$@"
  if [ "$_rc" -ne 0 ]; then
    if [ "$_mode" = maybe ] && grep -q 'not found' "$_err"; then
      rm -f "$_err"
      return 3
    fi
    {
      printf 'Flagsmith error (exit %s) from: flagsmith %s\n' "$_rc" "$(redact "$*")"
      redact "$(cat "$_err")"
      [ -z "$_out" ] || redact "$_out"
    } >&2
    rm -f "$_err"
    exit "$_rc"
  fi
  rm -f "$_err"
  printf '%s\n' "$_out"
}

fsx() { run_cli die "$@"; }
fsx_maybe() { run_cli maybe "$@"; }

# api METHOD PATH [ARGS...]  Admin API call under api/v1/environments/<env>/.
api() {
  _m=$1
  _p=$2
  shift 2
  fsx api "api/v1/environments/$ENV_KEY/$_p" -X "$_m" "$@"
}

# api_body METHOD PATH JSON [ARGS...]  The same, with JSON sent as the request body.
api_body() {
  _m=$1
  _p=$2
  _b=$3
  shift 3
  printf '%s' "$_b" | FSX_STDIN=1 fsx api "api/v1/environments/$ENV_KEY/$_p" -X "$_m" --input - "$@"
}

# load_env  Set ENV_KEY from FLAGSMITH_ENVIRONMENT or the CLI's bound flagsmith.json.
load_env() {
  ENV_KEY=${FLAGSMITH_ENVIRONMENT:-}
  [ -n "$ENV_KEY" ] || ENV_KEY=$(fsx config --jq '.environment.value // empty')
  [ -n "$ENV_KEY" ] || die "no environment bound: run \`flagsmith init\` or set FLAGSMITH_ENVIRONMENT"
  case $ENV_KEY in *[!A-Za-z0-9_-]*) die "unexpected characters in the environment key" ;; esac
}

check_name() {
  case $1 in '' | *[!A-Za-z0-9_.-]*) die "$2 must be letters, digits, _ . - (got: $1)" ;; esac
}

# read_value SPEC  A value, or @path for a file's contents (JSON files are compacted).
read_value() {
  case $1 in
    @*)
      _f=${1#@}
      [ -f "$_f" ] || die "value file not found: $_f"
      jq -ce . "$_f" 2>/dev/null || cat "$_f"
      ;;
    *) printf '%s\n' "$1" ;;
  esac
}

# prereg_rule  The decision rule: the JSON block in prereg.md.
prereg_rule() {
  sed -n '/^```json$/,/^```$/p' "$DIR/prereg.md" | sed '1d;$d' | jq -ce . \
    || die "$DIR/prereg.md has no readable decision rule block"
}

# prereg_hypothesis  The text between the hypothesis markers in prereg.md.
prereg_hypothesis() {
  sed -n '/<!-- hypothesis:start -->/,/<!-- hypothesis:end -->/p' "$DIR/prereg.md" | sed '1d;$d'
}

# check_prereg  Stop unless prereg.md still has the hash recorded when it was written.
check_prereg() {
  [ -f "$DIR/prereg.md" ] || die "no $DIR/prereg.md: run prereg.sh first"
  _want=$(st '.prereg.sha256 // empty')
  _have=$(sha256 "$DIR/prereg.md")
  [ "$_want" = "$_have" ] || die "$DIR/prereg.md hashes to $_have but was registered as $_want; a pre-registration is never edited"
  PREREG_SHA=$_have
}

# out JSON  Print one compact JSON line.
out() { printf '%s\n' "$1" | jq -c .; }

# env_info  Set ENV_NAME, ENV_ID, PROJECT, API_URL and PROD: empty, or why this environment counts as
# production (FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it, its name or dashboard banner says prod
# or live, or it requires change request approvals).
env_info() {
  _ctx=$(fsx config --jq '"\(.apiUrl.value) \(.project.value)"')
  API_URL=${_ctx%% *}
  PROJECT=${_ctx#* }
  _e=$(fsx environment get "$ENV_KEY" --jq '{id, name, banner: (.banner_text // ""), approvals: (.minimum_change_request_approvals // 0)}')
  ENV_NAME=$(printf '%s' "$_e" | jq -r .name)
  ENV_ID=$(printf '%s' "$_e" | jq -r .id)
  CR_APPROVALS=$(printf '%s' "$_e" | jq -r '.approvals // 0')
  PROD=$(printf '%s' "$_e" | jq -r --arg list "${FLAGSMITH_PRODUCTION_ENVIRONMENTS:-}" '
    .name as $n
    | if ($list | split(",") | map(gsub("^ +| +$"; "")) | index($n)) != null then "FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it"
    elif (.name | test("prod|live"; "i")) then "its name says so"
    elif (.banner | test("prod|live"; "i")) then "its dashboard banner says so"
    elif .approvals > 0 then "it requires change request approvals"
    else "" end')
}

# gate STEP PLAN_JSON WILL  The approval gate in front of every change. PLAN_JSON holds what will
# be sent (`sends`, plus anything the change depends on); it is saved as <dir>/plan-STEP.json and
# PLAN_ID is its hash, so an approval only works for the plan the person saw. Without --approve:
# print the plan and exit 10 (dry run). Wrong id: exit 11. A production environment also needs
# --confirm-env with its exact name, typed by the person (exit 13 otherwise). In an environment
# that requires change request approvals, a change to what it serves (start, end, rollback) is
# never sent directly: the plan is printed for a change request and the script exits 14.
gate() {
  _step=$1
  printf '%s\n' "$2" | jq -S --arg e "$ENV_NAME" --arg p "$PROJECT" --arg a "$API_URL" \
    '. + {environment: $e, project: $p, api: $a}' >"$DIR/plan-$_step.json"
  PLAN_ID=$(sha256 "$DIR/plan-$_step.json" | cut -c1-12)
  case $_step in
    archive | archive-* | restore)
      if [ "${CR_APPROVALS:-0}" -gt 0 ]; then
        out "$(jq -n --arg s "$_step" --arg e "$ENV_NAME" --argjson n "$CR_APPROVALS" --arg will "$3" \
          --arg d "$DIR" --slurpfile p "$DIR/plan-$_step.json" '
          {change_request_required: true, step: $s, environment: $e, approvals_needed: $n, will: $will,
           sends: $p[0].sends,
           do: "\($e) requires \($n) approval(s) on change requests, so this is not sent directly. Raise a change request in Flagsmith with exactly this change; once it is approved and published, check with verify.sh \($d)."}')"
        exit 14
      fi
      ;;
  esac
  if [ -z "${APPROVE:-}" ]; then
    out "$(jq -n --arg s "$_step" --arg id "$PLAN_ID" --arg will "$3" --arg e "$ENV_NAME" --arg prod "$PROD" \
      --arg cmd "$(basename "$0") $DIR" --slurpfile p "$DIR/plan-$_step.json" '
      {approval_needed: true, step: $s, plan_id: $id, environment: $e}
      + (if $prod == "" then {} else {production: $prod} end)
      + {will: $will, sends: $p[0].sends,
         approve_with: ("\($cmd) --approve \($id) --by <who approved>"
           + (if $prod == "" then "" else " --confirm-env <environment name as that person typed it>" end))}')"
    exit 10
  fi
  if [ "$APPROVE" != "$PLAN_ID" ]; then
    printf 'refused: the plan changed since approval %s (current plan %s); show the new plan and ask again\n' \
      "$APPROVE" "$PLAN_ID" >&2
    exit 11
  fi
  [ -n "${BY:-}" ] || die "--by NAME is required: the receipt records who approved"
  if [ -n "$PROD" ] && [ "${CONFIRM_ENV:-}" != "$ENV_NAME" ]; then
    printf 'refused: environment "%s" counts as production (%s); --confirm-env must be its name, typed by the person approving\n' \
      "$ENV_NAME" "$PROD" >&2
    exit 13
  fi
  st_put --arg s "$_step" --arg id "$PLAN_ID" --arg by "$BY" --arg at "$(now)" --arg prod "$PROD" \
    '.approvals[$s] = ({plan_id: $id, by: $by, at: $at} + (if $prod == "" then {} else {production_confirmed: $prod} end))'
}

# snapshot NAME  Save how the flag is served right now (value, enabled, variant weights) as
# rollback.NAME in state.json; rollback.sh restores from it.
snapshot() {
  _snap=$(fsx flag get "$FLAG" --jq '{value: (.value | tostring), enabled,
    weights: ([.variants[]? | {key: (.key // (.id | tostring)), value: .weight}] | from_entries)}')
  st_put --arg n "$1" --argjson s "$_snap" --arg at "$(now)" '.rollback[$n] = ($s + {at: $at})'
}

# flag_reads [REF]  Lines of tracked files that mention $FLAG, as path:line:text, at REF (a git
# ref such as origin/main) or in the work tree, leaving out <dir> and .agents. Nothing outside git.
flag_reads() {
  command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1 || return 0
  if [ -n "${1:-}" ]; then
    git grep -n -F -e "$FLAG" "$1" -- . ":(exclude)$DIR" ":(exclude).agents" | cut -d: -f2-
  else
    git grep -n -F -e "$FLAG" -- . ":(exclude)$DIR" ":(exclude).agents" || true
  fi
}

# served NAME  What this environment serves for NAME, as one line of JSON: enabled, the value code
# reads (a variant's value when one is at 100%), how it is rolled out, and the override count.
served() {
  fsx flag get "$1" --jq '([.variants[]? | select(.weight >= 100)] | first) as $v
    | {enabled, value: (if $v then $v.value else .value end),
       rolled_out: (if $v then "variant \($v.key) at 100%" elif ((.variants // []) | length) > 0 then null
                    else "single value for everyone" end),
       overrides: ((.segment_overrides // 0) + (.identity_overrides // 0))}'
}

# code_sites NAME  Tracked lines under $REPO that mention NAME as a whole word, as path:line:text with
# paths from the repository root, leaving out <dir> and .agents. One JSON array.
code_sites() {
  { git -C "$REPO" grep -n --full-name -w -F -e "$1" -- . ":(exclude)$DIR" ":(exclude).agents" 2>/dev/null || true; } \
    | jq -Rsc 'split("\n") | map(select(. != "") | sub(":\\s+"; ":") | .[0:80])'
}

# short TEXT  The first 60 characters of TEXT, for plans.
short() {
  if [ ${#1} -le 60 ]; then printf '%s' "$1"; else printf '%s...' "$(printf '%s' "$1" | cut -c1-60)"; fi
}
