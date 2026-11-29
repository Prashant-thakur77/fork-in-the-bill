# Demo run: flagsmith-flag-hygiene

Self-hosted Flagsmith (flagsmith version v2.0.0), started 2026-11-29T18:24:25Z. This is not an agent
session: `run-demo.sh`, a script, ran SKILL.md's commands in order from the app repository, and
the operator answered each gate. The project was seeded with eight flags; the app's code reads
`dark_mode` (which has a segment override) and `new_pricing` (a variant at 100%). The operator
set `FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo`, so every Flagsmith change needs the approved plan id
and the environment's name typed. The environment key is shown as `<env>`.

The pull request goes to a local bare git remote, and `gh` is `demo/gh-stub.sh`, a stand-in
that keeps pull requests as local files: its URLs (`git.example`) are not real and nothing
reaches GitHub. Step 3b, the code edit, is the agent's own work in a real session; here it is a
fixed command, counted like any other.

### 1a. Inventory with the default 14-day rule: every flag is too new

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/inventory.sh flag-hygiene/demo
{"api":"http://localhost:8000","project":"1","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","flags":8,"to_archive":[],"keep":["checkout_v2: changed 0 day(s) ago, under 14","dark_mode: changed 0 day(s) ago, under 14","kill_payments: marked permanent","legacy_export: changed 0 day(s) ago, under 14","maintenance_mode: marked permanent","new_pricing: changed 0 day(s) ago, under 14","old_banner: changed 0 day(s) ago, under 14","promo_2025: changed 0 day(s) ago, under 14"],"next":"archive.sh <dir> shows the archive plan (dry run)"}
```

exit 0

### 1b. Inventory, flags changed today allowed (the operator's choice for this demo)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/inventory.sh flag-hygiene/demo --min-age-days 0
{"api":"http://localhost:8000","project":"1","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","flags":8,"to_archive":["checkout_v2","legacy_export","old_banner","promo_2025"],"keep":["dark_mode: read in 1 tracked file(s)","kill_payments: marked permanent","maintenance_mode: marked permanent","new_pricing: read in 1 tracked file(s); fully rolled out (variant new at 100%): sites.sh lists the code to remove"],"next":"archive.sh <dir> shows the archive plan (dry run); sites.sh <dir> lists the code to remove"}
```

exit 0

**The operator, standing in for a teammate, adds a line that reads `promo_2025` and commits it after the inventory.** `echo 'PROMO = flags.get_feature_value("promo_2025")' > src/promo.py; git add src/promo.py; git commit -m 'Read promo_2025'`

### 2a. Archive plan refused: code changed since the inventory

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo
refused: tracked files now mention promo_2025: run inventory.sh again before archiving (after a merge, git pull first)
```

exit 1

**The operator reverts that commit.** `git revert --no-edit HEAD`

### 2b. Archive: the plan (dry run)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo
{"approval_needed":true,"step":"archive","plan_id":"a47067c20cff","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"Archive 4 flag(s) in project 1 (http://localhost:8000; every environment, not only Demo): checkout_v2, legacy_export, old_banner, promo_2025. No tracked file in . mentions them. Archived flags leave the flag list but are still served as now, in case something outside this repository reads them. Undo for all of them: rollback.sh flag-hygiene/demo.","sends":["flagsmith feature update checkout_v2 --archive","flagsmith feature update legacy_export --archive","flagsmith feature update old_banner --archive","flagsmith feature update promo_2025 --archive"],"approve_with":"archive.sh flag-hygiene/demo --approve a47067c20cff --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**Gate: the operator answers yes to plan `a47067c20cff`. To show the production check, the script first passes that approval without the typed environment name:**

### 2c. Approval without the typed name is refused

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo --approve a47067c20cff --by 'demo operator'
refused: environment "Demo" counts as production (FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it); --confirm-env must be its name, typed by the person approving
```

exit 13

### 2d. Approval for a plan id that is not the one shown is refused

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo --approve 000000000000 --by 'demo operator' --confirm-env Demo
refused: the plan changed since approval 000000000000 (current plan a47067c20cff); show the new plan and ask again
```

exit 11

**The operator types the environment's name, `Demo`.**

### 2e. Archive: approved

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo --approve a47067c20cff --by 'demo operator' --confirm-env Demo
{"archived":["checkout_v2","legacy_export","old_banner","promo_2025"],"verify":{"expect":"archived","flags":[{"flag":"checkout_v2","in_list":false,"exists":true,"code_refs":0},{"flag":"legacy_export","in_list":false,"exists":true,"code_refs":0},{"flag":"old_banner","in_list":false,"exists":true,"code_refs":0},{"flag":"promo_2025","in_list":false,"exists":true,"code_refs":0}],"ok":true},"undo":"rollback.sh flag-hygiene/demo"}
```

exit 0

### 3a. Code that still reads a fully rolled-out flag (read-only)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/sites.sh flag-hygiene/demo
{"remove":[{"flag":"new_pricing","serves":{"enabled":true,"value":"new"},"sites":["src/pricing.py:2:if flags.get_feature_value(\"new_pricing\") == \"new\":","src/pricing.py:8:return \"New pricing\" if flags.get_feature_value(\"new_pricing\") "]}],"do":"In these files only, keep what serves says and delete the other branch; then pr.sh flag-hygiene/demo"}
```

exit 0

### 3b. The agent removes the dead branch, keeping what is served

```console
$ cat > src/pricing.py <<'PY'
def table(flags):
    return ["Starter 9", "Team 29", "Scale 99"]


def heading(flags):
    return "New pricing"
PY
```

exit 0

### 3c. Pull request: the plan (dry run)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/pr.sh flag-hygiene/demo
{"approval_needed":true,"step":"pr","plan_id":"4fd07e791758","environment":"Demo","will":"Pull request into main from new branch remove-flags/new_pricing: one commit of src/pricing.py (diff flag-hygiene/demo/pr.diff, body flag-hygiene/demo/pr-body.md). Nothing changes in Flagsmith.","sends":["git switch -c remove-flags/new_pricing","git commit -m \"Remove the new_pricing flag from code\" -- src/pricing.py","git push -u origin remove-flags/new_pricing","gh pr create --base main --head remove-flags/new_pricing --title \"Remove the new_pricing flag from code\" --body-file flag-hygiene/demo/pr-body.md","git switch main"],"approve_with":"pr.sh flag-hygiene/demo --approve 4fd07e791758 --by <who approved>"}
```

exit 10

**Gate: the operator answers yes to plan `4fd07e791758`.** A pull request changes nothing in Flagsmith, so no environment name is asked for.

### 3d. Pull request: approved

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/pr.sh flag-hygiene/demo --approve 4fd07e791758 --by 'demo operator'
{"pr":"https://git.example/demo/app/pull/1","flags":["new_pricing"],"next":"once a person merges it: git pull, then archive.sh flag-hygiene/demo"}
```

exit 0

### 3e. Archive before the merge is refused

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo
refused: nothing to archive yet: https://git.example/demo/app/pull/1 is OPEN, not merged; run this again after it merges
```

exit 1

**A reviewer merges the pull request** (`gh pr merge 1` on the stub: a merge commit into `main` in the bare remote).

### 4a. After the merge: pull

```console
$ git pull -q && git log --oneline -1
a627bdd Merge pull request #1 from remove-flags/new_pricing
```

exit 0

### 4b. Archive the flag whose code is gone: the plan (dry run)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo
{"approval_needed":true,"step":"archive-2","plan_id":"f77fc4cb9be4","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"Archive 1 flag(s) in project 1 (http://localhost:8000; every environment, not only Demo): new_pricing. No tracked file in . mentions them. new_pricing: code removed in https://git.example/demo/app/pull/1, merged 2026-11-29T18:24:36Z. Archived flags leave the flag list but are still served as now, in case something outside this repository reads them. Undo for all of them: rollback.sh flag-hygiene/demo.","sends":["flagsmith feature update new_pricing --archive"],"approve_with":"archive.sh flag-hygiene/demo --approve f77fc4cb9be4 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**Gate: the operator answers yes to plan `f77fc4cb9be4` and types `Demo`.**

### 4c. Archive: approved

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo --approve f77fc4cb9be4 --by 'demo operator' --confirm-env Demo
{"archived":["checkout_v2","legacy_export","old_banner","promo_2025","new_pricing"],"verify":{"expect":"archived","flags":[{"flag":"checkout_v2","in_list":false,"exists":true,"code_refs":0},{"flag":"legacy_export","in_list":false,"exists":true,"code_refs":0},{"flag":"old_banner","in_list":false,"exists":true,"code_refs":0},{"flag":"promo_2025","in_list":false,"exists":true,"code_refs":0},{"flag":"new_pricing","in_list":false,"exists":true,"code_refs":0}],"ok":true},"undo":"rollback.sh flag-hygiene/demo"}
```

exit 0

### 5. Verify

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/verify.sh flag-hygiene/demo
{"expect":"archived","flags":[{"flag":"checkout_v2","in_list":false,"exists":true,"code_refs":0},{"flag":"legacy_export","in_list":false,"exists":true,"code_refs":0},{"flag":"old_banner","in_list":false,"exists":true,"code_refs":0},{"flag":"promo_2025","in_list":false,"exists":true,"code_refs":0},{"flag":"new_pricing","in_list":false,"exists":true,"code_refs":0}],"ok":true}
```

exit 0

### 6. Receipt

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/receipt.sh flag-hygiene/demo && git add flag-hygiene/demo && git commit -q -m 'Flag hygiene receipt' && git log --oneline -2
{"receipt":"flag-hygiene/demo/receipt.md"}
2f05922 Flag hygiene receipt
a627bdd Merge pull request #1 from remove-flags/new_pricing
```

exit 0

### 7. The one-command rollback is ready (dry run only; not approved, nothing changes)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/rollback.sh flag-hygiene/demo
{"approval_needed":true,"step":"restore","plan_id":"ef0cc8373cea","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"Unarchive 5 flag(s) in project 1 (http://localhost:8000): checkout_v2, legacy_export, old_banner, promo_2025, new_pricing. They return to the flag list; how they are served never changed.","sends":["flagsmith feature update checkout_v2 --unarchive","flagsmith feature update legacy_export --unarchive","flagsmith feature update old_banner --unarchive","flagsmith feature update promo_2025 --unarchive","flagsmith feature update new_pricing --unarchive"],"approve_with":"rollback.sh flag-hygiene/demo --approve ef0cc8373cea --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

