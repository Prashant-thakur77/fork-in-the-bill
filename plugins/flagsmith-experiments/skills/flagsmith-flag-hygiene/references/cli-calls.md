# The Flagsmith CLI calls each script makes

All calls go through the Flagsmith CLI v2 and are logged to `<dir>/calls.jsonl` with the
environment key replaced by `<env>`.

| Script | Calls |
|---|---|
| `inventory.sh` | `flagsmith config`, `flagsmith environment get <env>`, `flagsmith api api/v1/projects/<p>/features/?page_size=999 --jq ...`, `flagsmith api api/v1/projects/<p>/tags/ --jq ...`, `flagsmith api api/v1/environments/<env>/featurestates/?page_size=999 --jq ...`; then `git grep -l -w` per flag (no Flagsmith call) |
| `archive.sh` | the same context calls, then per approved flag `flagsmith flag get <flag> --jq ...` (saved for rollback) and `flagsmith feature update <flag> --archive`; then `verify.sh` |
| `verify.sh` | `flagsmith feature list --jq ...` and `flagsmith feature list --include-archived --jq ...` |
| `rollback.sh` | per archived flag `flagsmith feature update <flag> --unarchive`; then `verify.sh` |
| `receipt.sh` | none (reads `<dir>`), and `gh pr comment` with `--pr` |

Every list call is trimmed with `--jq` to the fields the classification uses, so the whole
inventory costs four Admin API calls and a few hundred tokens of output however many flags there are.
