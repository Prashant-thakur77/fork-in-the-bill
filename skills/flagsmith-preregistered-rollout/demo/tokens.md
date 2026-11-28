# Token counts for the demo run

Counted with tiktoken `cl100k_base` (and `o200k_base` in brackets) by `count_tokens.py`, from
`steps.jsonl`: every command the agent wrote and everything it printed, exactly as in the transcripts.

| | skill | naive (plain CLI, full JSON) |
|---|---:|---:|
| Commands the agent writes | 586 | 1,895 |
| Output the agent reads | 1,705 | 5,325 |
| SKILL.md, loaded on use | 1,642 | - |
| **Whole job** | **3,933** [3,947] | **7,220** [7,237] |

Always in context (name + description): 140 tokens. Loaded only after a failure, not in this run: `references/cli-calls.md` 961, `references/errors.md` 862.

## By phase

| Phase | skill | naive |
|---|---:|---:|
| 1. Inspect | 98 | 1,368 |
| 2. Flag, variant, metrics | 470 | 1,144 |
| 3. Pre-register | 184 | 409 |
| 4. Create and start | 347 | 1,164 |
| 5. Progress / results | 165 | 1,235 |
| 6. Apply the rule | 283 | 0 |
| 7. End with the rollout decision + verify | 458 | 1,144 |
| 8. Receipt | 105 | 756 |
| 9. Rollback ready (dry run) | 181 | 0 |

## Every step of the skill run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1. Inspect | 0 | 30 | 68 |
| 2a. Flag, keyed variant, metrics: the plan (dry run) | 10 | 64 | 287 |
| 2b. Flag, keyed variant, metrics: approved | 0 | 84 | 35 |
| 3. Pre-register (hash + git commit and tag) | 0 | 106 | 78 |
| 4a. Create and start: the plan (dry run) | 10 | 19 | 238 |
| 4b. Create and start: approved | 0 | 39 | 51 |
| 5a. Progress before any traffic | 0 | 19 | 24 |
| 6a. Apply the rule (too early) | 0 | 21 | 117 |
| 5b. Progress after traffic | 0 | 21 | 101 |
| 6b. Apply the rule | 0 | 21 | 124 |
| 7a. End with the rollout decision: the plan (dry run) | 10 | 19 | 214 |
| 7b. Approval without the typed name is refused | 13 | 35 | 36 |
| 7c. End with the rollout decision and verify: approved | 0 | 39 | 115 |
| 8. Receipt | 0 | 49 | 56 |
| 9. The one-command rollback is ready (dry run only; not approved, nothing changes) | 10 | 20 | 161 |

## Every step of the naive run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1. Inspect: context | 0 | 5 | 171 |
| 1. Inspect: auth | 0 | 6 | 372 |
| 1. Inspect: warehouse | 0 | 15 | 94 |
| 1. Inspect: flag | 1 | 10 | 31 |
| 1. Inspect: experiments | 0 | 13 | 651 |
| 2. Create the flag | 0 | 20 | 152 |
| 2. Add the keyed variant | 0 | 32 | 114 |
| 2. Read the flag and variant ids | 0 | 10 | 288 |
| 2. List metrics | 0 | 15 | 215 |
| 2. Create metric naive_task_cost | 0 | 68 | 78 |
| 2. Create metric naive_task_solved | 0 | 71 | 81 |
| 3. Pre-register: hash and tag | 0 | 46 | 57 |
| 4. Create the experiment | 0 | 370 | 177 |
| 4. Start the experiment | 0 | 19 | 598 |
| 5. Refresh exposures | 0 | 23 | 0 |
| 5. Refresh results | 0 | 21 | 0 |
| 5. Read the results | 0 | 16 | 398 |
| 5. Read the experiment | 0 | 15 | 762 |
| 7. End with the rollout decision | 0 | 32 | 613 |
| 7. Verify: the flag | 0 | 10 | 320 |
| 7. Verify: a fresh identity | 0 | 16 | 153 |
| write prereg.md by hand | 0 | 306 | 0 |
| write a receipt by hand (summary, no call log) | 0 | 756 | 0 |
