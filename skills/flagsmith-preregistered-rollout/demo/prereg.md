# Pre-registration: lanes_v1 delegate routing vs control (simulated traffic)

Flag `agent_routing`: control (the flag's own value) against variant `lanes_v1`, which the experiment serves to 50% of identities.
Written 2026-11-28T20:16:32Z, before the experiment was created. Never edited: its SHA-256 goes into the
Flagsmith experiment's hypothesis, and every later step checks it.

## Hypothesis

<!-- hypothesis:start -->
Sending the delegate lane to the cheaper model (lanes_v1) lowers mean cost per task (task_cost) and does not lower the solve rate (task_solved).
<!-- hypothesis:end -->

## Decision rule

Decided once, at the first results check where both arms have at least 50 identities:

- roll out `lanes_v1` to everyone if `task_cost` has chance to beat control >= 0.95
  and guardrail `task_solved` has chance to beat control >= 0.05
- otherwise end the experiment with control
- if Flagsmith's sample ratio check gives srm_p_value < 0.01, stop and ask a human

```json
{"ship":"lanes_v1","split":50,"min_n":50,"primary":{"metric":"task_cost","min_chance":0.95},"guardrails":[{"metric":"task_solved","min_chance":0.05}],"srm_alpha":0.01}
```
