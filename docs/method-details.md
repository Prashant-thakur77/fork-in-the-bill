# Method details

The registration's amendment, the power analysis, the harness changes made before registration, and the questions a careful reader asks about the integrity checks. The registered design itself is in the [README](../README.md#hypothesis-and-pre-registration).

## Amendment 1

[`prereg/experiment-1-amendment-1.md`](../prereg/experiment-1-amendment-1.md) (SHA-256 `f54a0cbbf415237a8c4fed55817e4d0d8055e6da8cde2bb2e146fb7bc1cc63c6`, tag `prereg-exp1-amend1`, commit `3b00eca` at 23:14:42 UTC, [CI run 45909781252](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/runs/45909781252)) was written after the experiment had started. Flagsmith shows no inference for a metric until each variant has 50 identities, and the fresh pool was expected to give about 43 per arm, so rule 1 could never have passed. The original registration missed this.

The amendment adds the next 80 pre-cutoff tasks (created 2026-03-01 to 2026-06-30, same stratum, same seeded order) as `tasks/pools/exp1b.jsonl.gz` ([ids](../tasks/pools/exp1b.txt)). When it was written, three tasks had finished and the author had seen only exposure and event counts, no result per arm and no cost. The arms, flag values, caps, metrics, margin, decision rule and stopping rule are unchanged. The fresh and pre-cutoff tiers are reported separately as a secondary analysis that does not enter the decision. See [D22](../DECISIONS.md#d22-experiment-1-grows-by-amendment-to-clear-flagsmiths-50-per-variant-floor).

## Power, and what was chosen after seeing data

The power figures come from [`analysis/power.py`](../analysis/power.py) on the pilot (18 tasks, 2000 simulations, seed 20260202), as stated in the registration and the amendment. At 70 tasks per arm, a 25% cut in mean cost is detected with 80% power, and a solve-rate drop of 20 points is detected with 80% power. If `lanes_v1` truly solves as many tasks as control, rule 2 passes 87% of the time. Small solve-rate losses can't be ruled out: a drop of 5 points would go undetected, and ruling it out would need roughly 800 tasks per arm.

The margin m = 20 points was chosen after the pilot had been run and looked at, and before any experiment task ran. It was set so that an arm truly as good as control passes the guardrail more often than not at this sample size ([D19](../DECISIONS.md#d19-the-guardrail-margin-is-20-points-because-the-fresh-pool-is-small)). A reader who would have wanted a tighter margin should read rule 2 as a check against large losses only.

## Harness changes before registration

Three changes made during the dry runs shaped the arms, and all three apply identically to both:

- [D16](../DECISIONS.md#d16-delegation-is-the-expected-way-to-do-grunt-work): the shared planner prompt tells the agent to delegate surveys, long reads and test runs, after a dry run in which it never delegated.
- [D17](../DECISIONS.md#d17-the-main-lane-sees-short-tool-output-long-output-goes-through-the-delegate): the planner's shell output was cut to 1 KB, which still produced no delegation.
- [D18](../DECISIONS.md#d18-planner-and-worker-the-main-lane-has-no-shell): the planner lost its shell entirely. It has `view_file`, `edit_file`, `delegate` and `submit`; the worker has `bash` in the same container.

Without these, the two arms would have run the same model on nearly every call and measured nothing. They were in place before the pilot, so the pilot, the registration and the experiment all use the same harness. The result applies to this planner/worker design, not to an agent that does its own grunt work.

## Four things a careful reader will ask about


- **The ledger has one more `task_done` record than the results table has tasks.** `swelive:gui-cs__Terminal.Gui-4860` ran twice in `lanes_v1`, because the worker was interrupted and its lease was re-queued as an infra retry; both attempts were unsolved. The analysis keeps the last attempt. Both attempts sent events to Flagsmith, which departs from the registration's "events are sent only for a task's final attempt"; the effect on the arm's mean cost in Flagsmith is about a hundredth of a cent, visible in the agreement check in [`analysis/results.md`](../analysis/results.md).
- **One snapshot file has no ledger record.** The snapshot count above is of files in `runs/exp1/env/`. `030-end.json` was written when a ledger parsing bug stopped the worker and the snapshotter (ledger record 317 describes the incident and the fix); its hash is the same as every other snapshot's.
- **Could someone else have sent events?** The environment's client-side key is public by design and is in the snapshots, because the offline re-derivation needs it ([D28](../DECISIONS.md#d28-environment-snapshots-keep-the-client-side-environment-key)). Only identities in our ledger enter our analysis, and Flagsmith's count and mean for each arm are compared with the ledger's in the agreement check, so outside traffic would show up as a mismatch.
- **Flagsmith's experiment 3 control mean differs from ours by about a fifth of a cent.** Flagsmith counts every identity that sent events: <!--n:exp3.arms.control.n_exposed:int-->63<!--/n--> in control, including the <!--n:exp3.arms.control.n_excluded:int-->2<!--/n--> tasks the registered rule excludes as infrastructure failures, against our <!--n:exp3.arms.control.n_analysed:int-->61<!--/n-->. The gap is listed in the agreement check in [`analysis/results.md`](../analysis/results.md), and the decision reads Flagsmith's verdict on its own counts.
