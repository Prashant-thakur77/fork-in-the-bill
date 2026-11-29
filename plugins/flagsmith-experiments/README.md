# flagsmith-experiments

A Claude Code plugin with four Flagsmith tools:

- Flagsmith's official MCP server (`flagsmith`, hosted at `https://mcp.flagsmith.com`; it asks you to sign in to
  Flagsmith the first time, or use your own `FLAGSMITH_MCP_URL`);

- the MCP server [`forkbill-mcp`](../../kit/mcp/README.md) 0.3.0, started with
  `npx -y forkbill-mcp@0.3.0` (Node 22 or later);
- the Agent Skill [`flagsmith-preregistered-rollout`](../../skills/README.md), which needs the
  Flagsmith CLI v2, `jq` and a POSIX shell;
- the Agent Skill [`flagsmith-flag-hygiene`](../../skills/flagsmith-flag-hygiene/SKILL.md), which finds
  stale flags, lists the code sites of fully rolled-out ones for the agent to remove, opens that
  pull request with `gh`, and archives the flags behind the same gates (dry-run plan, typed
  production name, saved state and rollback), the rolled-out ones only after the merge.

## Install

```text
/plugin marketplace add Prashant-thakur77/fork-in-the-bill
/plugin install flagsmith-experiments@fork-in-the-bill
```

The marketplace add clones the whole repository, about 570 MB because the run logs are committed. To fetch only the plugin (about 2 MB), add it from a shell instead:
`claude plugin marketplace add Prashant-thakur77/fork-in-the-bill --sparse .claude-plugin plugins`, then
`claude plugin install flagsmith-experiments@fork-in-the-bill`.

The skill runs as `/flagsmith-experiments:flagsmith-preregistered-rollout`, or on its own when you
ask Claude to A/B test a flag or ship an experiment's winner. The server shows in `/mcp` as
`plugin:flagsmith-experiments:forkbill`.

## Configuration

The plugin holds no keys. `.mcp.json` passes each variable the server reads through from the
environment Claude Code starts in, as `${NAME:-}`; an unset variable reaches the server empty,
which it treats as not set. Export the ones you need before starting Claude Code:

| For | Variables |
|---|---|
| The routing tools | `FLAGSMITH_SERVER_KEY`; for self-hosted Flagsmith also `FLAGSMITH_SDK_API_URL` and `FLAGSMITH_EVENTS_API_URL`; optional `FLAGSMITH_EDGE_API_URL`, `FORKBILL_MODE`, `FORKBILL_FLAG`, `FORKBILL_KILL_FLAG`, `FORKBILL_PRICING_FILE`, `FORKBILL_REQUEST_TIMEOUT_SECONDS`, `FORKBILL_RETRIES`, `FORKBILL_LOG_LEVEL` |
| The rollout tools | `FLAGSMITH_ENVIRONMENT`, `FLAGSMITH_ADMIN_API_URL`, `FLAGSMITH_ADMIN_API_KEY` (or `FORKBILL_ADMIN_VIA=cli` with `FLAGSMITH_BIN`), `FORKBILL_APPROVAL_SECRET_FILE` (or `FORKBILL_APPROVAL_SECRET`), optional `FORKBILL_STATE_DIR` and `FORKBILL_PROTECTED_ENVIRONMENTS` |
| Approval by GitHub comment, and who may approve | `FORKBILL_GITHUB_REPO`, `FORKBILL_APPROVERS` (the GitHub logins allowed to approve, by comment or at a terminal), optional `FORKBILL_GITHUB_APPROVAL_MINUTES`, `FORKBILL_GH_BIN` |
| Flagsmith's official MCP server (`flagsmith`) | none: it connects to `https://mcp.flagsmith.com` and signs in through `/mcp` the first time (OAuth). For self-hosted Flagsmith set `FLAGSMITH_MCP_URL` to your MCP server's URL. See [example 11](../../examples/11-flagsmith-mcp-and-forkbill/README.md) |

What each one means is in [`kit/mcp/README.md`](../../kit/mcp/README.md#configuration). The
person who approves a rollout or a flag change runs `npx forkbill-mcp@0.3.0 approve <id>` at their own terminal
with the same `FORKBILL_STATE_DIR` and secret. The skill reads its Flagsmith login from
`flagsmith login` or the CLI's own environment, not from the plugin.

`skills/flagsmith-preregistered-rollout/` and `skills/flagsmith-flag-hygiene/` here are copies of each skill's `SKILL.md`, `scripts/` and
`references/`, because a plugin cannot load files outside its own folder;
`tests/unit/test_claude_plugin.py` fails if the copy differs from
[`skills/flagsmith-preregistered-rollout/`](../../skills/flagsmith-preregistered-rollout/).
