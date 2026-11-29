# Token counts for the demo run

Counted with tiktoken `cl100k_base` (and `o200k_base` in brackets) by `count_tokens.py`, from
`steps.jsonl`: every command `run-demo.sh` ran (what an agent following SKILL.md would write) and
everything it printed (what that agent would read), exactly as in the transcripts. Eight flags.

| | skill | naive (plain CLI, full JSON) |
|---|---:|---:|
| Commands (an agent would write) | 280 | 1,025 |
| Output (an agent would read) | 997 | 2,419 |
| SKILL.md, loaded on use | 1,545 | - |
| **Whole job** | **2,822** [2,842] | **3,444** [3,459] |

Saving: 18.1% with `cl100k_base`. Always in context (name + description): 166 tokens.

## Every step of the skill run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1a. Inventory with the default 14-day rule: every flag is too new | 0 | 20 | 163 |
| 1b. Inventory, flags changed today allowed (the operator's choice for this demo) | 0 | 26 | 125 |
| 2a. Archive plan refused: code changed since the inventory | 1 | 19 | 20 |
| 2b. Archive: the plan (dry run) | 10 | 19 | 204 |
| 2c. Approval without the typed name is refused | 13 | 34 | 36 |
| 2d. Approval for a plan id that is not the one shown is refused | 11 | 36 | 32 |
| 2e. Archive: approved | 0 | 38 | 122 |
| 3. Verify | 0 | 20 | 92 |
| 4. Receipt | 0 | 48 | 34 |
| 5. The one-command rollback is ready (dry run only; not approved, nothing changes) | 10 | 20 | 169 |

## Every step of the naive run

| Step | exit | command | output |
|---|---:|---:|---:|
| 1. List flags | 0 | 6 | 425 |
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
| 1. Search the code for new_pricing | 0 | 32 | 18 |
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
| 2. Archive naive_banner | 0 | 10 | 54 |
| 2. Archive naive_export | 0 | 10 | 54 |
| 2. Archive naive_promo | 0 | 11 | 56 |
| 2. Archive naive_checkout | 0 | 10 | 54 |
| 3. Check the list | 0 | 11 | 676 |
| write a receipt by hand | 0 | 478 | 0 |
