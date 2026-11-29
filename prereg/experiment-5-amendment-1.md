# Experiment 5, amendment 1: its own flag, so it runs alongside experiment 4

Status: registered before experiment 5's first task, hashed in `prereg/HASHES.txt` and tagged `prereg-exp5-amend1`. Written on 2026-11-29 after `prereg/experiment-5.md` was tagged (`prereg-exp5`) and before experiment 5 was created in Flagsmith.

## What changes

Experiment 5 reads its routing policy from a new flag, `agent_routing_exp5`, instead of `agent_routing`.
- The new flag's own value is the `lanes_v1` policy (`flagsmith/policies/lanes_v1.json`), which is experiment 5's `control`.
- Its only variant is `lanes_v3` (`flagsmith/policies/lanes_v3.json`), which differs from `lanes_v1` only in `main.model`.
- The kill switch is still `routing_kill`.
- The worker runs with `--routing-flag agent_routing_exp5 --identity-prefix exp5:` and records both in the run's `meta.json`.
- The offline assignment check (`integrity/verify_assignment.py`), the routing-only snapshot digest (`analysis/analyse.py`) and `analysis/decide.py` read the flag from that `meta.json`.
- The run has its own runner VM, its own queue, ledger and budget ($12, `BUDGET_USD_EXP5`).

## Why

Experiment 4 is running on `agent_routing` with the all-Sonnet `control` policy as the flag's own value, and will run for several more hours. Experiment 5's `control` must be the `lanes_v1` policy. One flag cannot hold both values at once, so running experiment 5 now, rather than after experiment 4, needs its own flag. The new flag was created at about 14:15Z on 2026-11-29. Creating it does not change `agent_routing` or `routing_kill`, so experiment 4's assignments and its routing-only snapshot digest are unaffected. Its whole-environment snapshot hash changes once, because the environment now holds one more flag.

## What does not change

The hypothesis, arms (policy values), metrics, decision rule, margin m = 20 percentage points, reused pool (`tasks/pools/exp5.jsonl.gz`), identity prefix, exclusions, stopping rule, spend cap and the limits stated in the registration are all unchanged. The decision is still applied by `analysis/decide.py`, which ends the Flagsmith experiment on `agent_routing_exp5`.
