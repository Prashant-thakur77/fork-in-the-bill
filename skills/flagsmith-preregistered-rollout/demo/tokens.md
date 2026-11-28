# Token counts for the demo run

Counted with tiktoken `cl100k_base` (and `o200k_base` in brackets) by `count_tokens.py`, from
`steps.jsonl`: every command `run-demo.sh` ran (what an agent following SKILL.md would write) and
everything it printed (what that agent would read), exactly as in the transcripts.

| | skill | naive (plain CLI, full JSON) |
|---|---:|---:|
| Commands (an agent would write) | 736 | 1,978 |
| Output (an agent would read) | 2,045 | 6,200 |
| SKILL.md, loaded on use | 1,894 | - |
| **Whole job** | **4,675** [4,680] | **8,178** [8,180] |

Always in context (name + description): 156 tokens. Loaded only after a failure, not in this run: `references/cli-calls.md` 1,042, `references/errors.md` 964.

## By phase

| Phase | skill | naive |
|---|---:|---:|
| 1. Inspect | 99 | 1,358 |
| 2. Flag, variant, metrics | 472 | 1,144 |
| 3. Pre-register | 177 | 407 |
| 4. Create and start | 349 | 1,158 |
| 5. Progress / results | 167 | 1,233 |
| 6. Apply the rule | 281 | 0 |
| 7. End with the rollout decision + verify | 457 | 1,142 |
| 8. Receipt | 106 | 781 |
| 9. Rollback ready (dry run) | 182 | 0 |
| 10. Cleanup: archive the flag once the code stops reading it | 401 | 955 |
| 11. Final receipt | 90 | 0 |

## Every step of the skill run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1. Inspect | 0 | 31 | 68 |
| 2a. Flag, keyed variant, metrics: the plan (dry run) | 10 | 65 | 287 |
| 2b. Flag, keyed variant, metrics: approved | 0 | 85 | 35 |
| 3. Pre-register (hash + git commit and tag) | 0 | 107 | 70 |
| 4a. Create and start: the plan (dry run) | 10 | 20 | 238 |
| 4b. Create and start: approved | 0 | 40 | 51 |
| 5a. Progress before any traffic | 0 | 20 | 24 |
| 6a. Apply the rule (too early) | 0 | 22 | 115 |
| 5b. Progress after traffic | 0 | 22 | 101 |
| 6b. Apply the rule | 0 | 22 | 122 |
| 7a. End with the rollout decision: the plan (dry run) | 10 | 20 | 212 |
| 7b. Approval without the typed name is refused | 13 | 35 | 36 |
| 7c. End with the rollout decision and verify: approved | 0 | 39 | 115 |
| 8. Receipt | 0 | 50 | 56 |
| 9. The one-command rollback is ready (dry run only; not approved, nothing changes) | 10 | 21 | 161 |
| 10a. Cleanup while the code still reads the flag is refused | 1 | 21 | 100 |
| 10b. Cleanup: the plan (dry run) | 10 | 24 | 164 |
| 10c. Cleanup: approved | 0 | 42 | 50 |
| 11. Final receipt | 0 | 50 | 40 |

## Every step of the naive run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1. Inspect: context | 0 | 5 | 171 |
| 1. Inspect: auth | 0 | 6 | 371 |
| 1. Inspect: warehouse | 0 | 15 | 94 |
| 1. Inspect: flag | 1 | 10 | 31 |
| 1. Inspect: experiments | 0 | 13 | 642 |
| 2. Create the flag | 0 | 20 | 152 |
| 2. Add the keyed variant | 0 | 32 | 114 |
| 2. Read the flag and variant ids | 0 | 10 | 288 |
| 2. List metrics | 0 | 15 | 215 |
| 2. Create metric naive_task_cost | 0 | 68 | 78 |
| 2. Create metric naive_task_solved | 0 | 71 | 81 |
| 3. Pre-register: hash and tag | 0 | 46 | 55 |
| 4. Create the experiment | 0 | 368 | 175 |
| 4. Start the experiment | 0 | 19 | 596 |
| 5. Refresh exposures | 0 | 23 | 0 |
| 5. Refresh results | 0 | 21 | 0 |
| 5. Read the results | 0 | 16 | 398 |
| 5. Read the experiment | 0 | 15 | 760 |
| 7. End with the rollout decision | 0 | 32 | 611 |
| 7. Verify: the flag | 0 | 10 | 320 |
| 7. Verify: a fresh identity | 0 | 16 | 153 |
| 10. Cleanup: find the flag's reads | 1 | 37 | 0 |
| 10. Cleanup: archive the flag | 0 | 12 | 299 |
| 10. Cleanup: check it is archived | 0 | 11 | 596 |
| write prereg.md by hand | 0 | 306 | 0 |
| write a receipt by hand (summary, no cleanup plan or call log) | 0 | 781 | 0 |
