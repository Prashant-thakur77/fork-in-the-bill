# Flagsmith messages this job can hit

Read this only when a step fails. Each entry: what Flagsmith said, what it means, what to do.
None of these is fixed by retrying the same call.

| Flagsmith says | Meaning | Do |
|---|---|---|
| `feature "<flag>" not found in project N` | Wrong project, or the flag was deleted since the inventory | `flagsmith config` shows the bound project; run `inventory.sh` again |
| 401 or 403 from any call | No or wrong credentials, or a key without project admin rights | `flagsmith login`, or a Master API key; never paste a key into the chat |
| 404 on `api/v1/projects/N/features/` | The bound project id is wrong | `flagsmith init --project <id>`; check the id with the human |

## The scripts' own exit codes

| Exit | Meaning | Do |
|---|---|---|
| 1 with `refused: ...` | Stopped before sending anything | Read the reason; for "tracked files now mention", run `inventory.sh` again |
| 10 | Dry run: a plan is waiting for approval | Show `will`, `sends` and the evidence, ask, rerun with `--approve` only after a yes |
| 11 | The plan changed after it was shown | Show the new plan and ask again |
| 12 | After archive or rollback, the flag list isn't what it should be | Report it with the output; don't change the flags |
| 13 | Production environment and `--confirm-env` missing or not its exact name | Ask the person to type the environment's name |
| 14 | The environment requires change request approvals; nothing was sent | Give the human the printed `will` and `sends` to apply through Flagsmith's change process; then check with `verify.sh` |
