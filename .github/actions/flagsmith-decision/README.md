# Flagsmith experiment decision (GitHub Action)

Reads a Flagsmith experiment's results through the Admin API, applies a decision rule you wrote
down before the experiment started, and reports the outcome in the job summary: each condition with
its figure, its bar and pass or fail. It sets `outcome` (`ship` or `keep`) and `rollout` as outputs,
so a later step or a person can act on them.

It is **read-only**: two GET requests (the experiment and its results), nothing else. Ending the
experiment stays a separate, deliberate step: by hand, with `flagsmith api .../complete/`, or through
the approval gate of [`forkbill-mcp`](../../../kit/mcp/README.md). Keys are masked in the log.

```yaml
- uses: Prashant-thakur77/fork-in-the-bill/.github/actions/flagsmith-decision@main
  id: rule
  with:
    api-url: https://api.flagsmith.com/api/v1/        # or your self-hosted Flagsmith
    admin-key: ${{ secrets.FLAGSMITH_ADMIN_KEY }}
    environment-key: ${{ secrets.FLAGSMITH_ENVIRONMENT_KEY }}
    experiment-id: 1774
    rule-file: decision-rule.json
    expected-rule-sha256: 76be18a0...                 # optional: the hash you registered
    fail-on-keep: false
- run: echo "rule says ${{ steps.rule.outputs.outcome }} ${{ steps.rule.outputs.rollout }}"
```

| Input | |
|---|---|
| `api-url` | Admin API base URL (`/api/v1` is added if missing) |
| `admin-key` | Organisation (Admin API) key |
| `environment-key` | The environment's key |
| `experiment-id` | Flagsmith experiment id |
| `rule-file` | The decision rule (format below) |
| `expected-rule-sha256` | Optional: refuse to apply a rule file whose hash differs from the registered one |
| `fail-on-keep` | Optional, default `false`: fail the step when the rule keeps control |
| `forkbill-version` | Optional: version of the [`forkbill`](https://www.npmjs.com/package/forkbill) rule engine (default `0.2.0`) |

Outputs: `outcome`, `rollout`, `rule-sha256`.

## The rule

The same format `forkbill-mcp` and the study use (unknown fields are refused, so a typo cannot drop a
condition):

```json
{
  "forkbill_rule": 1,
  "name": "ship the variant if it is cheaper and solves about as many tasks",
  "control": "control",
  "treatment": "lanes_v1",
  "primary": { "metric": "task_cost", "min_chance_to_win": 0.95 },
  "guardrail": { "metric": "task_solved", "margin": 0.2, "min_probability": 0.9, "prior": [1, 1] },
  "no_guardrail_loss": { "metric": "task_solved", "losing_below": 0.05 }
}
```

`ship` needs all three: Flagsmith's chance to beat control on the primary metric at least the bar,
a Beta-posterior probability that the guardrail metric drops by less than the margin, and Flagsmith
not reporting the guardrail metric as losing.

## Evidence

- Unit test (`test/decide.test.mjs`, run in this repository's CI): on Flagsmith's saved results for
  the study's experiment 3, the action ships `lanes_v1`, the decision the study applied.
- End to end: the [starter template's e2e workflow](https://github.com/Prashant-thakur77/flagsmith-experiment-starter/actions/workflows/e2e.yml)
  boots self-hosted Flagsmith on a clean runner, runs the starter's experiment, calls this action
  on it and checks its outcome equals the starter's own decision.
