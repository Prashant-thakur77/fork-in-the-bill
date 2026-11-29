# The same job without the skill: plain CLI calls, full JSON

Run by the same script (`run-demo.sh`), not an agent: list every flag, read each one's state,
look for each in the code, check tags, remove the dead branch of the fully rolled-out flag and
open its pull request (the same edit, and the same evidence written into the body by hand), check
the merge, archive the unused ones and check the list. Same local remote and `gh` stand-in as
the skill run. Writing the receipt by hand is counted from the skill's own receipt.

### 1. List flags

```console
$ flagsmith feature list --json
[
  {
    "id": 33,
    "name": "dark_mode",
    "description": "Dark theme",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 35,
    "name": "kill_payments",
    "description": "Permanent kill switch for payments",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 36,
    "name": "maintenance_mode",
    "description": "Maintenance page",
    "type": "standard",
    "default_value": null,
    "enabled": false
  },
  {
    "id": 37,
    "name": "naive_banner",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 38,
    "name": "naive_export",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 39,
    "name": "naive_promo",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 40,
    "name": "naive_checkout",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 41,
    "name": "naive_pricing",
    "description": "New pricing table",
    "type": "multivariate",
    "default_value": "old",
    "enabled": true,
    "variants": [
      {
        "id": 10,
        "value": "new",
        "weight": 100,
        "key": "new"
      }
    ]
  }
]
```

exit 0

### 1. List tags

```console
$ flagsmith api api/v1/projects/1/tags/
{"count":1,"next":null,"previous":null,"results":[{"id":3,"label":"permanent","color":"#3d4db6","description":null,"project":1,"uuid":"246f3140-d716-4f3f-9cb1-a6ec95e2f062","is_permanent":false,"is_system_tag":false,"type":"NONE"}]}
```

exit 0

### 1. Read flag old_banner

```console
$ flagsmith flag get old_banner --json
{
  "feature": "old_banner",
  "type": "standard",
  "description": "Homepage banner for the spring sale",
  "enabled": true,
  "value": "Spring sale",
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for old_banner

```console
$ git grep -n -w -F -e old_banner -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag legacy_export

```console
$ flagsmith flag get legacy_export --json
{
  "feature": "legacy_export",
  "type": "standard",
  "description": "CSV export, old code path",
  "enabled": false,
  "value": null,
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for legacy_export

```console
$ git grep -n -w -F -e legacy_export -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag promo_2025

```console
$ flagsmith flag get promo_2025 --json
{
  "feature": "promo_2025",
  "type": "standard",
  "description": "2025 promo code field",
  "enabled": true,
  "value": "SAVE25",
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for promo_2025

```console
$ git grep -n -w -F -e promo_2025 -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag checkout_v2

```console
$ flagsmith flag get checkout_v2 --json
{
  "feature": "checkout_v2",
  "type": "multivariate",
  "description": "New checkout flow",
  "enabled": true,
  "value": "v1",
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new",
  "variants": [
    {
      "id": 8,
      "value": "v2",
      "weight": 100,
      "key": "v2"
    }
  ]
}
```

exit 0

### 1. Search the code for checkout_v2

```console
$ git grep -n -w -F -e checkout_v2 -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag dark_mode

```console
$ flagsmith flag get dark_mode --json
{
  "feature": "dark_mode",
  "type": "standard",
  "description": "Dark theme",
  "enabled": true,
  "value": null,
  "segment_overrides": 1,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for dark_mode

```console
$ git grep -n -w -F -e dark_mode -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
src/ui.py:2:    return "dark" if flags.is_feature_enabled("dark_mode") else "light"
```

exit 0

### 1. Read flag new_pricing

```console
$ flagsmith flag get new_pricing --json
{
  "feature": "new_pricing",
  "type": "multivariate",
  "description": "New pricing table",
  "enabled": true,
  "value": "old",
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new",
  "variants": [
    {
      "id": 9,
      "value": "new",
      "weight": 100,
      "key": "new"
    }
  ]
}
```

exit 0

### 1. Search the code for new_pricing

```console
$ git grep -n -w -F -e new_pricing -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag kill_payments

```console
$ flagsmith flag get kill_payments --json
{
  "feature": "kill_payments",
  "type": "standard",
  "description": "Permanent kill switch for payments",
  "enabled": true,
  "value": null,
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for kill_payments

```console
$ git grep -n -w -F -e kill_payments -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag maintenance_mode

```console
$ flagsmith flag get maintenance_mode --json
{
  "feature": "maintenance_mode",
  "type": "standard",
  "description": "Maintenance page",
  "enabled": false,
  "value": null,
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for maintenance_mode

```console
$ git grep -n -w -F -e maintenance_mode -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag naive_banner

```console
$ flagsmith flag get naive_banner --json
{
  "feature": "naive_banner",
  "type": "standard",
  "description": "unused",
  "enabled": true,
  "value": null,
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for naive_banner

```console
$ git grep -n -w -F -e naive_banner -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag naive_export

```console
$ flagsmith flag get naive_export --json
{
  "feature": "naive_export",
  "type": "standard",
  "description": "unused",
  "enabled": true,
  "value": null,
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for naive_export

```console
$ git grep -n -w -F -e naive_export -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag naive_promo

```console
$ flagsmith flag get naive_promo --json
{
  "feature": "naive_promo",
  "type": "standard",
  "description": "unused",
  "enabled": true,
  "value": null,
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for naive_promo

```console
$ git grep -n -w -F -e naive_promo -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag naive_checkout

```console
$ flagsmith flag get naive_checkout --json
{
  "feature": "naive_checkout",
  "type": "standard",
  "description": "unused",
  "enabled": true,
  "value": null,
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new"
}
```

exit 0

### 1. Search the code for naive_checkout

```console
$ git grep -n -w -F -e naive_checkout -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 1. Read flag naive_pricing

```console
$ flagsmith flag get naive_pricing --json
{
  "feature": "naive_pricing",
  "type": "multivariate",
  "description": "New pricing table",
  "enabled": true,
  "value": "old",
  "segment_overrides": 0,
  "identity_overrides": 0,
  "code_references": 0,
  "lifecycle_stage": "new",
  "variants": [
    {
      "id": 10,
      "value": "new",
      "weight": 100,
      "key": "new"
    }
  ]
}
```

exit 0

### 1. Search the code for naive_pricing

```console
$ git grep -n -w -F -e naive_pricing -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
src/naive_pricing.py:2:    if flags.get_feature_value("naive_pricing") == "new":
src/naive_pricing.py:8:    return "New pricing" if flags.get_feature_value("naive_pricing") == "new" else "Pricing"
```

exit 0

### 2. Remove the dead branch

```console
$ cat > src/naive_pricing.py <<'PY'
def table(flags):
    return ["Starter 9", "Team 29", "Scale 99"]


def heading(flags):
    return "New pricing"
PY
```

exit 0

### 2. Branch, commit, push, open the pull request

```console
$ git switch -q -c remove-naive-pricing && git commit -q -m 'Remove the naive_pricing flag from code' -- src/naive_pricing.py && git push -q -u origin remove-naive-pricing && gh pr create --base main --head remove-naive-pricing --title 'Remove the naive_pricing flag from code' --body 'Removes the code that reads `naive_pricing`. Flagsmith serves it one way to everyone, so only the
served branch is kept and the branch that can no longer run is deleted.

| Flag | In Demo (project 1, http://localhost:8000) | Kept in code | Code sites before this change |
|---|---|---|---|
| `naive_pricing` | variant new at 100%, no segment or identity override | enabled: true, value: `new` | `src/naive_pricing.py:2`, `src/naive_pricing.py:8` |

Inventory: 2026-11-29T18:24:27Z; each flag unchanged for at least 0 day(s). Flagsmith was read again just
before this pull request was opened.

After this merges, the flags are archived with `archive.sh flag-hygiene/demo` (approval gated). It checks that
this pull request is merged and that no tracked file mentions them. Archived flags keep being
served as now, and `rollback.sh flag-hygiene/demo` puts them back in the flag list.' && git switch -q main
https://git.example/demo/app/pull/2
```

exit 0

### 3. Check the pull request is merged

```console
$ gh pr view 2 --json state,mergedAt
{
  "state": "MERGED",
  "mergedAt": "2026-11-29T18:24:48Z"
}
```

exit 0

### 3. Pull and check the code no longer reads it

```console
$ git pull -q && git grep -n -w -F -e naive_pricing -- . ':(exclude).agents' ':(exclude)flag-hygiene' || true
```

exit 0

### 4. Archive naive_banner

```console
$ flagsmith feature update naive_banner --archive --json
{
  "id": 37,
  "name": "naive_banner",
  "description": "unused",
  "type": "standard",
  "default_value": null,
  "enabled": true
}
✓ Updated feature naive_banner (37)
```

exit 0

### 4. Archive naive_export

```console
$ flagsmith feature update naive_export --archive --json
{
  "id": 38,
  "name": "naive_export",
  "description": "unused",
  "type": "standard",
  "default_value": null,
  "enabled": true
}
✓ Updated feature naive_export (38)
```

exit 0

### 4. Archive naive_promo

```console
$ flagsmith feature update naive_promo --archive --json
{
  "id": 39,
  "name": "naive_promo",
  "description": "unused",
  "type": "standard",
  "default_value": null,
  "enabled": true
}
✓ Updated feature naive_promo (39)
```

exit 0

### 4. Archive naive_checkout

```console
$ flagsmith feature update naive_checkout --archive --json
{
  "id": 40,
  "name": "naive_checkout",
  "description": "unused",
  "type": "standard",
  "default_value": null,
  "enabled": true
}
✓ Updated feature naive_checkout (40)
```

exit 0

### 4. Archive naive_pricing

```console
$ flagsmith feature update naive_pricing --archive --json
{
  "id": 41,
  "name": "naive_pricing",
  "description": "New pricing table",
  "type": "multivariate",
  "default_value": "old",
  "enabled": true,
  "variants": [
    {
      "id": 10,
      "value": "new",
      "weight": 100,
      "key": "new"
    }
  ]
}
✓ Updated feature naive_pricing (41)
```

exit 0

### 5. Check the list

```console
$ flagsmith feature list --include-archived --json
[
  {
    "id": 29,
    "name": "old_banner",
    "description": "Homepage banner for the spring sale",
    "type": "standard",
    "default_value": "Spring sale",
    "enabled": true
  },
  {
    "id": 30,
    "name": "legacy_export",
    "description": "CSV export, old code path",
    "type": "standard",
    "default_value": null,
    "enabled": false
  },
  {
    "id": 31,
    "name": "promo_2025",
    "description": "2025 promo code field",
    "type": "standard",
    "default_value": "SAVE25",
    "enabled": true
  },
  {
    "id": 32,
    "name": "checkout_v2",
    "description": "New checkout flow",
    "type": "multivariate",
    "default_value": "v1",
    "enabled": true,
    "variants": [
      {
        "id": 8,
        "value": "v2",
        "weight": 100,
        "key": "v2"
      }
    ]
  },
  {
    "id": 33,
    "name": "dark_mode",
    "description": "Dark theme",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 34,
    "name": "new_pricing",
    "description": "New pricing table",
    "type": "multivariate",
    "default_value": "old",
    "enabled": true,
    "variants": [
      {
        "id": 9,
        "value": "new",
        "weight": 100,
        "key": "new"
      }
    ]
  },
  {
    "id": 35,
    "name": "kill_payments",
    "description": "Permanent kill switch for payments",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 36,
    "name": "maintenance_mode",
    "description": "Maintenance page",
    "type": "standard",
    "default_value": null,
    "enabled": false
  },
  {
    "id": 37,
    "name": "naive_banner",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 38,
    "name": "naive_export",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 39,
    "name": "naive_promo",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 40,
    "name": "naive_checkout",
    "description": "unused",
    "type": "standard",
    "default_value": null,
    "enabled": true
  },
  {
    "id": 41,
    "name": "naive_pricing",
    "description": "New pricing table",
    "type": "multivariate",
    "default_value": "old",
    "enabled": true,
    "variants": [
      {
        "id": 10,
        "value": "new",
        "weight": 100,
        "key": "new"
      }
    ]
  }
]
```

exit 0

