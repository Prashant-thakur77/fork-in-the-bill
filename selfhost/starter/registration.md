# Registration: sign-up button copy (starter experiment)

This file is the plan for the starter's A/B experiment, written before the experiment exists.
`selfhost/quickstart.sh` hashes it (sha256) before it creates anything in Flagsmith, stores the
hash in the experiment's `hypothesis` field, and refuses to carry on if the file changes later.
The results dashboard checks the file it reads against the hash Flagsmith holds.

To run your own experiment, change the hypothesis and the decision rule below, and the flag,
variant and metrics in `experiment.json`, then start over with `selfhost/quickstart.sh --down`
and `selfhost/quickstart.sh`.

**The traffic is simulated.** `starter/traffic.py` plays 4,000 visitors with fixed sign-up
rates of 10% under control and 13% under `free_trial`, so the experiment has a known right answer.

<!-- hypothesis:start -->
Changing the sample page's sign-up button from "Sign up" (control) to "Start my free trial" (variant free_trial) raises the share of visitors who sign up. Simulated traffic: the generator signs up 10% of control visitors and 13% of free_trial visitors.
<!-- hypothesis:end -->

## Decision rule

Fixed now, applied once the planned number of visitors has been exposed:

- primary metric `signup` (occurrence, higher is better);
- planned sample: 4,000 exposed visitors, split 50/50;
- roll out `free_trial` if Flagsmith's `chance_to_win` for `signup` is at least 0.95;
- otherwise keep control.

No decision is read off the results before the planned sample is in. `seconds_on_page` is
informational and does not enter the rule.

<!-- decision:start -->
{"primary_metric": "signup", "variant": "free_trial", "planned_exposures": 4000, "roll_out_if_chance_to_win_at_least": 0.95}
<!-- decision:end -->
