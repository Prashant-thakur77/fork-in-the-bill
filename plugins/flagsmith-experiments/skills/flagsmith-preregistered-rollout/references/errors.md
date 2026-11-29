# Flagsmith messages this job can hit

Read this only when a step fails. Each entry: what Flagsmith said, what it means, what to do.
None of these is fixed by retrying the same call.

| Flagsmith says | Meaning | Do |
|---|---|---|
| `this organisation's plan allows N project(s)` | Plan limit | Tell the human; use an existing project |
| `feature "<flag>" not found in project N` | Wrong project or name | `flagsmith config` shows the bound project; check the name with the human |
| `Must include all feature's variants.` | Rollout misses a variant | `start.sh` adds every variant; someone added one between steps: rerun `start.sh` |
| `"<key>" is not a valid choice.` on `rollout_decision` | A variant key was sent as the decision | Decision is `control`, `variant` or `disable`; the variant goes in `rollout_variant` as its numeric id (`end.sh` does this) |
| `Variant not found for the experiment's feature.` | `rollout_variant` id is not on this flag | The variant was deleted or re-created; show the human, don't guess an id |
| `Unable to transition experiment status.` | Start on a running experiment, or end on an ended one | Check with `status.sh`; nothing to do if it is already in the wanted state |
| `A refresh was requested recently. Try again later. Expected available in N seconds.` (429) | Results refresh is allowed once per 5 minutes | `status.sh` reports it and shows the last results; check again after N seconds |
| `"results": null` or `collecting data` | Not computed yet, or under 50 identities / 5 conversions per arm | `decide.sh` says `wait`; make sure traffic reaches the flag through the SDK |
| `evaluating flags on .../api/v1 returned 405` | `FLAGSMITH_SDK_API_URL` includes `/api/v1`; the CLI adds it again | The scripts strip it; for your own calls set the SDK URL to the instance origin |
| 401 or 403 from any call | No or wrong credentials | `flagsmith login`, or a Master API key; never paste a key into the chat |
| `warehouse` list empty in `inspect.sh` | No warehouse connection | Results cannot be computed; the human connects one (Cloud: managed warehouse) |

## The scripts' own exit codes

| Exit | Meaning | Do |
|---|---|---|
| 1 with `refused: ...` | Stopped before sending anything | Read the reason; usually a step is missing or something differs from what was set up |
| 10 | Dry run: a plan is waiting for approval | Show `will` and `sends`, ask, rerun with `--approve` only after a yes |
| 11 | The plan changed after it was shown | Show the new plan and ask again |
| 12 | After end or rollback, a fresh identity doesn't get what it should | Report it with the output; don't change the flag |
| 13 | Production environment and `--confirm-env` missing or not its exact name | Ask the person to type the environment's name |
| 14 | The environment requires change request approvals; nothing was sent | Give the human the printed `will` and `sends` to raise as a change request in Flagsmith; after it is published, check with `status.sh` or `verify.sh` |
| 1 from `cleanup.sh` with `places` | Code at the given ref still mentions the flag | Change the code to keep only the winner's branch, merge, rerun with `--ref <merged branch>` |

## Behaviour worth knowing

- The experiment's control is the flag's own environment value. `start.sh` refuses if the flag no
  longer serves the control value `setup.sh` recorded.
- Ending with `rollout_decision=variant` sets that variant's weight to 100 on the environment and
  removes the experiment's segment override. The flag's own value stays the old control value, so
  `flag get` still shows it; `verify.sh` checks weights and a fresh identity instead.
- `chance_to_win` for a metric with direction `down` is already the chance of being lower.
- The CLI prints the request URL in its errors, which contains the environment key; the scripts
  replace it with `<env>`. Don't paste raw CLI errors from your own calls without doing the same.
