#!/usr/bin/env bash
# A stand-in for the GitHub CLI, for the demo only: run-demo.sh installs it as `gh` on PATH so the
# pull request step runs offline against a local bare git remote. It keeps pull requests as JSON
# files in $GH_STUB_DIR and answers only what the demo uses:
#   gh pr create --base B --head H --title T --body-file F|--body TEXT   prints the new PR's URL
#   gh pr view <url|number> --json <fields> [--jq <filter>]
#   gh pr comment <url|number> --body-file F|--body TEXT   prints the comment's URL
#   gh pr merge <url|number>    (the reviewer's merge: merges H into B in the bare remote)
# Anything else exits 1. The URLs it prints (https://git.example/demo/app/pull/N) are not real.
set -euo pipefail
DIR=${GH_STUB_DIR:?GH_STUB_DIR is not set}
REMOTE=${GH_STUB_REMOTE:?GH_STUB_REMOTE is not set}
mkdir -p "$DIR"
num() { printf '%s' "${1##*/}"; }
[ "${1:-}" = pr ] || { echo "gh stub: only 'gh pr' is supported" >&2; exit 1; }
cmd=${2:-}
shift 2
case $cmd in
  create)
    base= head= title= body=
    while [ $# -gt 0 ]; do
      case $1 in
        --base) base=$2 ;; --head) head=$2 ;; --title) title=$2 ;; --body-file) body=$(cat "$2") ;; --body) body=$2 ;;
        *) echo "gh stub: unsupported option $1" >&2; exit 1 ;;
      esac
      shift 2
    done
    git --git-dir "$REMOTE" rev-parse --verify -q "refs/heads/$head" >/dev/null || { echo "gh stub: $head was not pushed" >&2; exit 1; }
    n=$(( $(find "$DIR" -maxdepth 1 -name '*.json' | wc -l) + 1 ))
    url="https://git.example/demo/app/pull/$n"
    jq -n --argjson n "$n" --arg u "$url" --arg b "$base" --arg h "$head" --arg t "$title" --arg body "$body" \
      '{number: $n, url: $u, state: "OPEN", mergedAt: null, baseRefName: $b, headRefName: $h, title: $t, body: $body}' >"$DIR/$n.json"
    echo "$url"
    ;;
  view)
    f="$DIR/$(num "$1").json"
    shift
    [ -f "$f" ] || { echo "gh stub: no such pull request" >&2; exit 1; }
    fields= q=.
    while [ $# -gt 0 ]; do
      case $1 in --json) fields=$2 ;; --jq) q=$2 ;; *) echo "gh stub: unsupported option $1" >&2; exit 1 ;; esac
      shift 2
    done
    jq -r --arg f "$fields" '. as $pr | $f | split(",") | map({(.): $pr[.]}) | add' "$f" | jq -r "$q"
    ;;
  comment)
    f="$DIR/$(num "$1").json"
    shift
    [ -f "$f" ] || { echo "gh stub: no such pull request" >&2; exit 1; }
    body=
    while [ $# -gt 0 ]; do
      case $1 in --body-file) body=$(cat "$2") ;; --body) body=$2 ;; *) echo "gh stub: unsupported option $1" >&2; exit 1 ;; esac
      shift 2
    done
    jq --arg b "$body" '.comments = ((.comments // []) + [$b])' "$f" >"$f.tmp" && mv "$f.tmp" "$f"
    echo "$(jq -r .url "$f")#issuecomment-$(jq '.comments | length' "$f")"
    ;;
  merge)
    f="$DIR/$(num "$1").json"
    [ -f "$f" ] || { echo "gh stub: no such pull request" >&2; exit 1; }
    base=$(jq -r .baseRefName "$f")
    head=$(jq -r .headRefName "$f")
    n=$(jq -r .number "$f")
    clone="$DIR/merge-$n"
    git clone -q "$REMOTE" "$clone"
    git -C "$clone" checkout -q "$base"
    git -C "$clone" merge -q --no-ff -m "Merge pull request #$n from $head" "origin/$head"
    git -C "$clone" push -q origin "HEAD:$base"
    jq --arg at "$(date -u +%FT%TZ)" '.state = "MERGED" | .mergedAt = $at' "$f" >"$f.tmp" && mv "$f.tmp" "$f"
    ;;
  *) echo "gh stub: 'gh pr $cmd' is not supported" >&2; exit 1 ;;
esac
