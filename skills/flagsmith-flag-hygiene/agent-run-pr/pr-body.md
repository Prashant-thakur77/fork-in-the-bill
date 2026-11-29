Removes the code that reads `new_pricing`. Flagsmith serves it one way to everyone, so only the
served branch is kept and the branch that can no longer run is deleted.

| Flag | In Demo (project 1, http://localhost:8000) | Kept in code | Code sites before this change |
|---|---|---|---|
| `new_pricing` | variant new at 100%, no segment or identity override | enabled: true, value: `new` | `src/pricing.py:2`, `src/pricing.py:8` |

Inventory: 2026-11-29T18:38:47Z; each flag unchanged for at least 0 day(s). Flagsmith was read again just
before this pull request was opened.

After this merges, the flags are archived with `archive.sh flag-hygiene/agent` (approval gated). It checks that
this pull request is merged and that no tracked file mentions them. Archived flags keep being
served as now, and `rollback.sh flag-hygiene/agent` puts them back in the flag list.
