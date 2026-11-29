# Example 12: an agent watches an experiment, and changes a flag only after a person approves

`run.sh` runs against the self-hosted Flagsmith from `selfhost/bootstrap.sh` (as example 10 does)
and drives the `forkbill-mcp` server built from `kit/mcp` with a scripted MCP client,
`client.mjs`. No model is called: the "agent" is a fixed sequence of tool calls, so every run does
the same thing and every message is in the transcripts.

```bash
selfhost/bootstrap.sh
(cd kit && npm ci && npm run build)
examples/12-flag-change-approval/run.sh
```

It takes about ten minutes, most of it the watch waiting for its second poll: Flagsmith accepts
one results refresh per 5 minutes, so `watch_experiment` polls every 6 by default.

## What it does

| Step | What happens |
|---|---|
| 1–2 | `forkbill init` creates the flag `ex12_routing` (control and `lanes_v1`), the kill switch `ex12_kill`, four metrics and an experiment. The rule from example 10 is registered with `register_decision_rule` while the experiment is still `created`; then it starts. |
| 3 | 20 simulated identities: too few for Flagsmith to give a verdict. |
| 4 | `watch_experiment` starts (every 360 s, at most 20 minutes). Its first poll refreshes the results and the rule says keep (or Flagsmith has no results yet). While it waits, 200 more identities arrive. The next poll refreshes again, the rule holds, and the watch writes the rollout proposal (`rp-…`) and stops. It does not apply it: the experiment is still running afterwards. |
| 5 | Before the change: the kill switch is off. |
| 6 | `propose_flag_change` for the kill switch on. The proposal holds the state read from Flagsmith now, the exact Admin API request (`PATCH …/featurestates/<id>/ {"enabled": true}`) and what is served afterwards. Nothing is sent. The agent then calls `apply_flag_change` and is refused: nobody has approved. |
| 7 | `forkbill-mcp approve fc-…` at a terminal (script(1) stands in for the person). The run sets `FORKBILL_PROTECTED_ENVIRONMENTS=Demo`, so after `approve` the command asks for the environment's name; `demo` is typed, and that is not an approval. |
| 8–9 | Approved again, with `Demo` typed. `apply_flag_change` sends the request, reads the flag back, and asks Flagsmith what three new identities get; the receipt lists the checks. A second apply with the same approval is refused. |
| 10 | Checked from outside the server: the Flagsmith CLI reads the kill switch on, and a new identity through the Python kit is served control with `flag_source=kill_switch`. |
| 11 | The same for turning the kill switch off; a new identity is in the experiment again. |
| 12 | The audit log: registration, every poll's evaluation, the proposals, the refusals, the declined and accepted approvals, and both applies, hash-chained and verified twice. |

## The trust model

- A proposal is a file named by the hash of its content. `apply_flag_change` refuses a proposal
  that was edited after it was written, one that nobody approved, one whose approval expired or
  was used, and one whose flag changed in Flagsmith after the proposal read it.
- Approval is `forkbill-mcp approve <id>` at a terminal (it refuses piped input), the same command
  that approves rollouts. It shows the change, asks for `approve`, and for an environment in
  `FORKBILL_PROTECTED_ENVIRONMENTS` also its name. The approval is HMAC-signed with a secret the
  agent's client never sees.
- `watch_experiment` only reads and proposes. Turning its proposal into a rollout is
  `apply_rollout`, after the same approval.

`.github/workflows/e2e-flag-change.yml` runs this on a clean GitHub runner on every change to the
server or this example and checks each of these steps.
