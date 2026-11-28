#!/usr/bin/env node
/**
 * `forkbill-mcp`: the server on stdio. stdout carries the protocol and nothing else; logs go to
 * stderr and never contain the environment key.
 *
 * Two commands are for a person, not for the server: `approve` signs a rollout approval at a
 * terminal, and `verify-log` checks the audit log's hash chain.
 */

import { homedir } from "node:os";
import { join } from "node:path";

import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { verifyLedger } from "forkbill";

import { runApprove } from "./approve.js";
import { ENV, ROLLOUT_ENV } from "./config.js";
import { AUDIT_LOG } from "./rollout.js";
import { createForkbillServer } from "./server.js";

const HELP = `forkbill-mcp: an MCP server (stdio) that puts an agent's model routing behind a Flagsmith experiment,
and proposes the experiment's rollout for a person to approve.

Usage: forkbill-mcp                       start the server on stdin/stdout
       forkbill-mcp approve <proposal-id> show a rollout proposal and approve it at a terminal
       forkbill-mcp verify-log [file]     check the audit log's hash chain (default: the state directory's)
       forkbill-mcp --help                show this text

Configuration is by environment variable only:
  ${ENV.key[0]}             Flagsmith environment key (or ${ENV.key[1]})
  ${ENV.apiUrl[0]}            SDK API base for self-hosted Flagsmith, e.g. http://localhost:8000/api/v1/
  ${ENV.eventsApiUrl[0]}         events API base, e.g. http://localhost:8000/api/ (required with the line above)
  ${ENV.edgeUrl[0]}           Edge Proxy SDK base, for the edge modes
  ${ENV.mode[0]}                    remote (default), local, edge or edge-local
  ${ENV.flag[0]}                    routing flag name (default agent_routing)
  ${ENV.killFlag[0]}               kill switch flag name (default routing_kill; "none" turns it off)
  ${ENV.pricingFile[0]}            path of a pricing table to use instead of the built-in one
  ${ENV.timeout[0]} request timeout for flag reads (default 10)
  ${ENV.retries[0]}                 retries of a flag read after a network error (default 3)
  ${ENV.logLevel[0]}               debug, info, warn (default), error or silent; logs go to stderr

Rollout tools (decide, propose, apply after a person approves):
  ${ROLLOUT_ENV.environment[0]}            the environment key the Admin API paths use
  ${ROLLOUT_ENV.adminVia[0]}               http (default) or cli (the Flagsmith CLI's own login)
  ${ROLLOUT_ENV.adminApiUrl[0]}          Admin API base, e.g. http://localhost:8000/api/v1/ (http)
  ${ROLLOUT_ENV.adminApiKey[0]}          organisation API key, sent as "Api-Key" (http)
  ${ROLLOUT_ENV.flagsmithBin[0]}                     the Flagsmith CLI (cli; default flagsmith)
  ${ROLLOUT_ENV.stateDir[0]}              proposals, approvals and the audit log (default ~/.forkbill)
  ${ROLLOUT_ENV.secret[0]}        approval secret, 32 characters or more (or ${ROLLOUT_ENV.secretFile[0]})
  ${ROLLOUT_ENV.githubRepo[0]}            owner/name: also accept "/approve <id>" comments on an issue per proposal
  ${ROLLOUT_ENV.approvers[0]}              the GitHub logins whose comment approves (with the line above)
  ${ROLLOUT_ENV.githubMinutes[0]} how long such a comment counts (default 1440); ${ROLLOUT_ENV.ghBin[0]} names gh
`;

async function serve(): Promise<void> {
  const app = createForkbillServer({ env: process.env });
  let closing = false;
  const shutdown = async (): Promise<void> => {
    if (closing) return;
    closing = true;
    await app.close().catch(() => undefined);
    await app.server.close().catch(() => undefined);
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
  // The client hanging up ends the session: send what is buffered, then leave.
  process.stdin.on("end", () => void shutdown());
  process.stdin.on("close", () => void shutdown());
  await app.server.connect(new StdioServerTransport());
}

function verifyLog(file: string | undefined): number {
  const dir = process.env[ROLLOUT_ENV.stateDir[0]]?.trim() || join(homedir(), ".forkbill");
  const report = verifyLedger(file ?? join(dir, AUDIT_LOG));
  for (const err of report.errors) process.stderr.write(`MISMATCH ${err}\n`);
  process.stdout.write(`${report.path}: ${report.records} records, chain ${report.ok ? "verifies" : "BROKEN"}, last hash ${report.lastHash}\n`);
  return report.ok ? 0 : 1;
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "--help" || command === "-h") {
    process.stderr.write(HELP);
    return;
  }
  if (command === "approve") {
    process.exitCode = await runApprove(rest, {
      stdin: process.stdin,
      stdout: process.stdout,
      stderr: process.stderr,
      env: process.env,
      home: homedir(),
    });
    return;
  }
  if (command === "verify-log") {
    process.exitCode = verifyLog(rest[0]);
    return;
  }
  if (command !== undefined) {
    process.stderr.write(`forkbill-mcp: unknown command ${command}\n\n${HELP}`);
    process.exitCode = 2;
    return;
  }
  await serve();
}

main().catch((err: unknown) => {
  process.stderr.write(`forkbill-mcp: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
