# Token counts for the demo run

Counted with tiktoken `cl100k_base` (and `o200k_base` in brackets) by `count_tokens.py`, from
`steps.jsonl`: every command `run-demo.sh` ran (what an agent following SKILL.md would write) and
everything it printed (what that agent would read), exactly as in the transcripts. Eight flags;
the job now includes removing `new_pricing`'s dead branch, its pull request (to a local bare
remote through `gh-stub.sh`, not GitHub) and archiving it after the merge. The naive run does the
same with plain commands and writes the PR body by hand.

| | skill | naive (plain CLI, full JSON) |
|---|---:|---:|
| Commands (an agent would write) | 483 | 1,705 |
| Output (an agent would read) | 1,766 | 2,811 |
| SKILL.md, loaded on use | 1,812 | - |
| **Whole job** | **4,061** [4,093] | **4,516** [4,527] |

Saving: 10.1% with `cl100k_base`. Always in context (name + description): 193 tokens.

Before the pull request path (commit 58e662e, `cl100k_base`): skill 2,822 (SKILL.md 1,545), naive 3,444, saving 18.1%. That job stopped at the archive; the code change for `new_pricing` was left to a person.

## Every step of the skill run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1a. Inventory with the default 14-day rule: every flag is too new | 0 | 20 | 163 |
| 1b. Inventory, flags changed today allowed (the operator's choice for this demo) | 0 | 26 | 135 |
| 2a. Archive plan refused: code changed since the inventory | 1 | 19 | 28 |
| 2b. Archive: the plan (dry run) | 10 | 19 | 202 |
| 2c. Approval without the typed name is refused | 13 | 33 | 36 |
| 2d. Approval for a plan id that is not the one shown is refused | 11 | 36 | 31 |
| 2e. Archive: approved | 0 | 37 | 122 |
| 3a. Code that still reads a fully rolled-out flag (read-only) | 0 | 19 | 94 |
| 3b. The agent removes the dead branch, keeping what is served | 0 | 44 | 0 |
| 3c. Pull request: the plan (dry run) | 10 | 19 | 187 |
| 3d. Pull request: approved | 0 | 34 | 40 |
| 3e. Archive before the merge is refused | 1 | 19 | 31 |
| 4a. After the merge: pull | 0 | 12 | 16 |
| 4b. Archive the flag whose code is gone: the plan (dry run) | 10 | 19 | 202 |
| 4c. Archive: approved | 0 | 39 | 146 |
| 5. Verify | 0 | 20 | 112 |
| 6. Receipt | 0 | 48 | 36 |
| 7. The one-command rollback is ready (dry run only; not approved, nothing changes) | 10 | 20 | 185 |

## Every step of the naive run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1. List flags | 0 | 6 | 426 |
| 1. List tags | 0 | 11 | 84 |
| 1. Read flag old_banner | 0 | 8 | 78 |
| 1. Search the code for old_banner | 0 | 31 | 0 |
| 1. Read flag legacy_export | 0 | 8 | 76 |
| 1. Search the code for legacy_export | 0 | 31 | 0 |
| 1. Read flag promo_2025 | 0 | 10 | 79 |
| 1. Search the code for promo_2025 | 0 | 33 | 0 |
| 1. Read flag checkout_v2 | 0 | 9 | 118 |
| 1. Search the code for checkout_v2 | 0 | 32 | 0 |
| 1. Read flag dark_mode | 0 | 8 | 72 |
| 1. Search the code for dark_mode | 0 | 31 | 24 |
| 1. Read flag new_pricing | 0 | 9 | 115 |
| 1. Search the code for new_pricing | 0 | 32 | 0 |
| 1. Read flag kill_payments | 0 | 8 | 75 |
| 1. Search the code for kill_payments | 0 | 31 | 0 |
| 1. Read flag maintenance_mode | 0 | 8 | 72 |
| 1. Search the code for maintenance_mode | 0 | 31 | 0 |
| 1. Read flag naive_banner | 0 | 8 | 72 |
| 1. Search the code for naive_banner | 0 | 31 | 0 |
| 1. Read flag naive_export | 0 | 8 | 72 |
| 1. Search the code for naive_export | 0 | 31 | 0 |
| 1. Read flag naive_promo | 0 | 9 | 73 |
| 1. Search the code for naive_promo | 0 | 32 | 0 |
| 1. Read flag naive_checkout | 0 | 8 | 72 |
| 1. Search the code for naive_checkout | 0 | 31 | 0 |
| 1. Read flag naive_pricing | 0 | 9 | 116 |
| 1. Search the code for naive_pricing | 0 | 32 | 62 |
| 2. Remove the dead branch | 0 | 47 | 0 |
| 2. Branch, commit, push, open the pull request | 0 | 325 | 11 |
| 3. Check the pull request is merged | 0 | 11 | 30 |
| 3. Pull and check the code no longer reads it | 0 | 37 | 0 |
| 4. Archive naive_banner | 0 | 10 | 54 |
| 4. Archive naive_export | 0 | 10 | 54 |
| 4. Archive naive_promo | 0 | 11 | 56 |
| 4. Archive naive_checkout | 0 | 10 | 54 |
| 4. Archive naive_pricing | 0 | 11 | 99 |
| 5. Check the list | 0 | 11 | 767 |
| write a receipt by hand | 0 | 686 | 0 |
