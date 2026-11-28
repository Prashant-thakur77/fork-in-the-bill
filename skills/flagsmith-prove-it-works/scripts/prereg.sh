#!/bin/sh
# prereg.sh <dir> --name TEXT --hypothesis TEXT|--hypothesis-file FILE --ship KEY
#           --primary METRIC:MIN_CHANCE [--guardrail METRIC:MIN_CHANCE]... [--min-n N] [--split PCT] [--git]
# Write <dir>/prereg.md (hypothesis + decision rule) once, before the experiment exists, and
# record its SHA-256. With --git, commit the file and tag the commit. No Flagsmith call.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/lib.sh"
need jq
use_dir "${1:-}"
shift
NAME=
HYP=
SHIP=
PRIMARY=
GUARDS='[]'
MIN_N=50
SPLIT=50
GIT=0
while [ $# -gt 0 ]; do
  case $1 in
    --git) GIT=1; shift; continue ;;
    --name) NAME=$2 ;;
    --hypothesis) HYP=$2 ;;
    --hypothesis-file) [ -f "$2" ] || die "not found: $2"; HYP=$(cat "$2") ;;
    --ship) SHIP=$2 ;;
    --primary) PRIMARY=$2 ;;
    --guardrail) GUARDS=$(printf '%s' "$GUARDS" | jq -c --arg s "$2" '. + [$s]') ;;
    --min-n) MIN_N=$2 ;;
    --split) SPLIT=$2 ;;
    *) die "unknown option: $1" ;;
  esac
  shift 2
done
[ -n "$NAME" ] && [ -n "$HYP" ] && [ -n "$SHIP" ] && [ -n "$PRIMARY" ] \
  || die "--name, --hypothesis, --ship and --primary are required"
[ ! -f "$DIR/prereg.md" ] \
  || die "$DIR/prereg.md already exists (sha256 $(sha256 "$DIR/prereg.md")); a pre-registration is written once: use a new <dir> for a new experiment"
[ "$(st '.experiment.id // empty')" = "" ] || die "an experiment already exists for $DIR"
FLAG=$(st '.flag // empty')
[ -n "$FLAG" ] || die "run setup.sh first"
[ "$(jq -r --arg k "$SHIP" '.variants | has($k)' "$STATE")" = true ] \
  || die "--ship $SHIP is not a variant of $FLAG (have: $(st '.variants | keys | join(", ")'))"

# Rule as data: thresholds are Flagsmith's chance_to_win against control for the shipped variant.
RULE=$(jq -cn --arg ship "$SHIP" --arg p "$PRIMARY" --argjson g "$GUARDS" --argjson n "$MIN_N" --argjson s "$SPLIT" '
  def metric($spec): ($spec | split(":")) as $x
    | if ($x | length) != 2 then error("metric threshold is METRIC:MIN_CHANCE, got \($spec)") else
        {metric: $x[0], min_chance: ($x[1] | tonumber)} end;
  {ship: $ship, split: $s, min_n: $n, primary: metric($p), guardrails: [$g[] | metric(.)], srm_alpha: 0.01}') \
  || die "could not read the thresholds"
for M in $(printf '%s' "$RULE" | jq -r '.primary.metric, .guardrails[].metric'); do
  [ "$(jq -r --arg m "$M" '.metrics | has($m)' "$STATE")" = true ] || die "metric $M was not set up by setup.sh"
done
printf '%s' "$RULE" | jq -e '.split > 0 and .split < 100 and .min_n >= 1
  and ([.primary, .guardrails[]] | all(.min_chance >= 0 and .min_chance <= 1))' >/dev/null \
  || die "--split must be 1-99, --min-n >= 1, thresholds between 0 and 1"

WRITTEN=$(now)
{
  printf '# Pre-registration: %s\n\n' "$NAME"
  printf 'Flag `%s`: control (the flag'"'"'s own value) against variant `%s`, which the experiment serves to %s%% of identities.\n' \
    "$FLAG" "$SHIP" "$SPLIT"
  printf 'Written %s, before the experiment was created. Never edited: its SHA-256 goes into the\n' "$WRITTEN"
  printf 'Flagsmith experiment'"'"'s hypothesis, and every later step checks it.\n\n'
  printf '## Hypothesis\n\n<!-- hypothesis:start -->\n%s\n<!-- hypothesis:end -->\n\n' "$HYP"
  printf '## Decision rule\n\n'
  printf 'Decided once, at the first results check where both arms have at least %s identities:\n\n' "$MIN_N"
  printf '%s' "$RULE" | jq -r '
    "- roll out `\(.ship)` to everyone if `\(.primary.metric)` has chance to beat control >= \(.primary.min_chance)",
    (.guardrails[] | "  and guardrail `\(.metric)` has chance to beat control >= \(.min_chance)"),
    "- otherwise end the experiment with control",
    "- if Flagsmith'"'"'s sample ratio check gives srm_p_value < \(.srm_alpha), stop and ask a human"'
  printf '\n```json\n%s\n```\n' "$RULE"
} >"$DIR/prereg.md"
SHA=$(sha256 "$DIR/prereg.md")
st_put --arg sha "$SHA" --arg at "$WRITTEN" --arg name "$NAME" '.prereg = {sha256: $sha, written_at: $at} | .name = $name'

GITJSON=null
if [ "$GIT" = 1 ]; then
  need git
  git -C "$DIR" rev-parse --is-inside-work-tree >/dev/null 2>&1 || die "--git: $DIR is not in a git work tree"
  TAG="prereg-$FLAG-$(printf '%s' "$SHA" | cut -c1-8)"
  git -C "$DIR" add prereg.md
  git -C "$DIR" commit -q -m "Pre-register experiment: $NAME" -- prereg.md
  git -C "$DIR" tag "$TAG"
  COMMIT=$(git -C "$DIR" rev-parse --short HEAD)
  st_put --arg c "$COMMIT" --arg t "$TAG" '.prereg.git = {commit: $c, tag: $t}'
  GITJSON=$(jq -cn --arg c "$COMMIT" --arg t "$TAG" '{commit: $c, tag: $t}')
fi
out "$(jq -n --arg p "$DIR/prereg.md" --arg sha "$SHA" --argjson g "$GITJSON" '{prereg: $p, sha256: $sha, git: $g}')"
