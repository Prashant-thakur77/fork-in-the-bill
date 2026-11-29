# Demo run: flagsmith-flag-hygiene

Self-hosted Flagsmith (flagsmith version v2.0.0), started 2026-11-29T14:11:35Z. This is not an agent
session: `run-demo.sh`, a script, ran SKILL.md's commands in order from the app repository, and
the operator answered each gate. The project was seeded with eight flags; the app's code reads
`dark_mode` and `new_pricing`. The operator set `FLAGSMITH_PRODUCTION_ENVIRONMENTS=Demo`, so
every change needs the approved plan id and the environment's name typed. The environment key
is shown as `<env>`.

### 1a. Inventory with the default 14-day rule: every flag is too new

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/inventory.sh flag-hygiene/demo
{"api":"http://localhost:8000","project":"1","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","flags":8,"to_archive":[],"keep":["checkout_v2: changed 0 day(s) ago, under 14","dark_mode: changed 0 day(s) ago, under 14","kill_payments: marked permanent","legacy_export: changed 0 day(s) ago, under 14","maintenance_mode: marked permanent","new_pricing: changed 0 day(s) ago, under 14","old_banner: changed 0 day(s) ago, under 14","promo_2025: changed 0 day(s) ago, under 14"],"next":"archive.sh <dir> shows the archive plan (dry run)"}
```

exit 0

### 1b. Inventory, flags changed today allowed (the operator's choice for this demo)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/inventory.sh flag-hygiene/demo --min-age-days 0
{"api":"http://localhost:8000","project":"1","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","flags":8,"to_archive":["checkout_v2","legacy_export","old_banner","promo_2025"],"keep":["dark_mode: read in 1 tracked file(s)","kill_payments: marked permanent","maintenance_mode: marked permanent","new_pricing: read in 1 tracked file(s); fully rolled out (variant new at 100%): remove the other branch in code first"],"next":"archive.sh <dir> shows the archive plan (dry run)"}
```

exit 0

**The operator, standing in for a teammate, adds a line that reads `promo_2025` and commits it after the inventory.** `echo 'PROMO = flags.get_feature_value("promo_2025")' > src/promo.py; git add src/promo.py; git commit -m 'Read promo_2025'`

### 2a. Archive plan refused: code changed since the inventory

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo
refused: tracked files now mention promo_2025: run inventory.sh again before archiving
```

exit 1

**The operator reverts that commit.** `git revert --no-edit HEAD`

### 2b. Archive: the plan (dry run)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo
{"approval_needed":true,"step":"archive","plan_id":"c85698c23ae0","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"Archive 4 flag(s) in project 1 (http://localhost:8000; every environment, not only Demo): checkout_v2, legacy_export, old_banner, promo_2025. No tracked file in . mentions them. Archived flags leave the flag list but are still served as now, in case something outside this repository reads them. Undo for all of them: rollback.sh flag-hygiene/demo.","sends":["flagsmith feature update checkout_v2 --archive","flagsmith feature update legacy_export --archive","flagsmith feature update old_banner --archive","flagsmith feature update promo_2025 --archive"],"approve_with":"archive.sh flag-hygiene/demo --approve c85698c23ae0 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

**Gate: the operator answers yes to plan `c85698c23ae0`. To show the production check, the script first passes that approval without the typed environment name:**

### 2c. Approval without the typed name is refused

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo --approve c85698c23ae0 --by 'demo operator'
refused: environment "Demo" counts as production (FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it); --confirm-env must be its name, typed by the person approving
```

exit 13

### 2d. Approval for a plan id that is not the one shown is refused

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo --approve 000000000000 --by 'demo operator' --confirm-env Demo
refused: the plan changed since approval 000000000000 (current plan c85698c23ae0); show the new plan and ask again
```

exit 11

**The operator types the environment's name, `Demo`.**

### 2e. Archive: approved

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/archive.sh flag-hygiene/demo --approve c85698c23ae0 --by 'demo operator' --confirm-env Demo
{"archived":["checkout_v2","legacy_export","old_banner","promo_2025"],"verify":{"expect":"archived","flags":[{"flag":"checkout_v2","in_list":false,"exists":true,"code_refs":0},{"flag":"legacy_export","in_list":false,"exists":true,"code_refs":0},{"flag":"old_banner","in_list":false,"exists":true,"code_refs":0},{"flag":"promo_2025","in_list":false,"exists":true,"code_refs":0}],"ok":true},"undo":"rollback.sh flag-hygiene/demo"}
```

exit 0

### 3. Verify

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/verify.sh flag-hygiene/demo
{"expect":"archived","flags":[{"flag":"checkout_v2","in_list":false,"exists":true,"code_refs":0},{"flag":"legacy_export","in_list":false,"exists":true,"code_refs":0},{"flag":"old_banner","in_list":false,"exists":true,"code_refs":0},{"flag":"promo_2025","in_list":false,"exists":true,"code_refs":0}],"ok":true}
```

exit 0

### 4. Receipt

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/receipt.sh flag-hygiene/demo && git add flag-hygiene/demo && git commit -q -m 'Flag hygiene receipt' && git log --oneline -2
{"receipt":"flag-hygiene/demo/receipt.md"}
fb164f3 Flag hygiene receipt
8f33a77 Revert "Read promo_2025"
```

exit 0

### 5. The one-command rollback is ready (dry run only; not approved, nothing changes)

```console
$ .agents/skills/flagsmith-flag-hygiene/scripts/rollback.sh flag-hygiene/demo
{"approval_needed":true,"step":"restore","plan_id":"cbcaccf05464","environment":"Demo","production":"FLAGSMITH_PRODUCTION_ENVIRONMENTS lists it","will":"Unarchive 4 flag(s) in project 1 (http://localhost:8000): checkout_v2, legacy_export, old_banner, promo_2025. They return to the flag list; how they are served never changed.","sends":["flagsmith feature update checkout_v2 --unarchive","flagsmith feature update legacy_export --unarchive","flagsmith feature update old_banner --unarchive","flagsmith feature update promo_2025 --unarchive"],"approve_with":"rollback.sh flag-hygiene/demo --approve cbcaccf05464 --by <who approved> --confirm-env <environment name as that person typed it>"}
```

exit 10

