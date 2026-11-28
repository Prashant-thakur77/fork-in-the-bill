#!/usr/bin/env bash
# Copy the experimentation starter into a new folder that works on its own, ready to become a
# repository of your own (or a GitHub template repository).
#
#   selfhost/starter/export.sh ../my-experiments
#   cd ../my-experiments && git init && make quickstart
#
# The folder gets the compose file, bootstrap.sh, quickstart.sh, the starter app, the one helper
# file bootstrap.sh needs (flagsmith/lib.sh), the MIT licence, a Makefile, a .gitignore and a short README.
set -euo pipefail
HERE=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
SELFHOST=$(cd "$HERE/.." && pwd)
ROOT=$(cd "$SELFHOST/.." && pwd)
[ $# -eq 1 ] || { echo "usage: $0 <new folder>" >&2; exit 2; }
DEST=$1
if [ -e "$DEST" ] && [ -n "$(ls -A "$DEST" 2>/dev/null)" ]; then
  echo "$DEST exists and is not empty; pick a new folder" >&2
  exit 1
fi
mkdir -p "$DEST/selfhost/starter" "$DEST/flagsmith"
cp "$SELFHOST/docker-compose.yml" "$SELFHOST/bootstrap.sh" "$SELFHOST/quickstart.sh" "$DEST/selfhost/"
cp "$ROOT/flagsmith/lib.sh" "$DEST/flagsmith/"
cp "$ROOT/LICENSE" "$DEST/LICENSE"
# The starter itself, without caches or local state.
(cd "$HERE" && tar --exclude='__pycache__' --exclude='*.pyc' -cf - .) | (cd "$DEST/selfhost/starter" && tar -xf -)

cat >"$DEST/.gitignore" <<'EOF'
# Secrets, keys and local state written by selfhost/bootstrap.sh and selfhost/quickstart.sh
selfhost/.env
selfhost/.state/
selfhost/.tools/
__pycache__/
*.pyc
EOF

cat >"$DEST/Makefile" <<'EOF'
.DEFAULT_GOAL := help
.PHONY: help quickstart decide down smoke

help: ## List targets
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  %-12s %s\n", $$1, $$2}'

quickstart: ## Self-hosted Flagsmith + sample app + simulated A/B experiment + results page
	selfhost/quickstart.sh

decide: ## End the experiment with the registered rule's outcome
	selfhost/quickstart.sh --decide

down: ## Stop and delete everything (containers, volumes, selfhost/.state)
	selfhost/quickstart.sh --down

smoke: ## Run the quickstart from nothing, check it, tear it down (about 6 minutes)
	selfhost/starter/smoke.sh
EOF

cat >"$DEST/README.md" <<'EOF'
# Experimentation starter for self-hosted Flagsmith

One command gives you open-source Flagsmith with Experimentation on your own machine, a sample
app whose sign-up button comes from a flag, a pre-registered A/B experiment running on
simulated traffic, and a local results dashboard.

```sh
make quickstart        # or: selfhost/quickstart.sh
```

Needs Docker with Compose 2.24 or later, `curl`, `jq`, `openssl` and about 2 GB of memory for
Docker. The Flagsmith CLI is fetched into `selfhost/.tools/` if you do not have it.

When it finishes it prints:

- the sample app: http://localhost:8080/
- the results dashboard: http://localhost:8080/results
- the Flagsmith dashboard: http://localhost:8000/ (the admin password is in
  `selfhost/.state/credentials.env`)

`make decide` ends the experiment with the outcome of the registered decision rule, and
`make down` deletes everything.

## Make it yours

- `selfhost/starter/experiment.json`: the flag, its variants, the metrics and the split.
- `selfhost/starter/registration.md`: the hypothesis and the decision rule. It is hashed before
  the experiment is created, and the hash is stored in the experiment in Flagsmith.
- `selfhost/starter/starter/app.py`: the sample app. `serve_page` reads the flag with
  `get_experiment_flag` (which records the exposure) and `track` sends events.
- `selfhost/starter/starter/traffic.py`: the simulated visitors. Remove the `starter-traffic`
  service from `selfhost/docker-compose.yml` once real traffic arrives.

After changing the experiment, start over with `make down && make quickstart`.
EOF

chmod +x "$DEST/selfhost/quickstart.sh" "$DEST/selfhost/bootstrap.sh" "$DEST/selfhost/starter/smoke.sh" \
  "$DEST/selfhost/starter/export.sh"
echo "exported to $DEST ($(find "$DEST" -type f | wc -l | tr -d ' ') files)"
echo "next: cd $DEST && git init && make quickstart"
