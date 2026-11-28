/**
 * `forkbill-mcp approve <proposal-id>`: a person reads a rollout proposal at a terminal and signs
 * an approval for exactly that proposal.
 *
 * It refuses to run unless stdin is a TTY, so a program piping "approve" into it gets nothing.
 * The approval is an HMAC-SHA256 over the proposal's id and hash, the approver, and the approval's
 * start and expiry, keyed with FORKBILL_APPROVAL_SECRET from the person's own environment. The MCP
 * server holds the same secret only to verify, and never prints it. See the README's trust model
 * for what this does and does not stop.
 */

import { hostname, userInfo } from "node:os";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

import { canonicalJson, sha256Hex } from "forkbill";

import { approvalSecret, ConfigError, ROLLOUT_ENV } from "./config.js";
import { RolloutRefusal, RolloutState, renderProposal, signApproval } from "./rollout.js";

export interface ApproveIo {
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  env: Record<string, string | undefined>;
  home: string;
  now?: () => Date;
}

const USAGE = `Usage: forkbill-mcp approve <proposal-id> [--valid-minutes N] [--as NAME] [--state-dir DIR]

Shows the rollout proposal and asks you to confirm it at this terminal. On "approve" it writes an
approval signed with FORKBILL_APPROVAL_SECRET, which apply_rollout checks. stdin must be a TTY.

  --valid-minutes N   how long the approval stays usable (default 60, at most 1440)
  --as NAME           the approver name recorded (default: user@host)
  --state-dir DIR     where proposals live (default: FORKBILL_STATE_DIR, else ~/.forkbill)
`;

function parseArgs(argv: string[]): { id: string | null; minutes: number; as: string | null; stateDir: string | null } {
  let id: string | null = null;
  let minutes = 60;
  let as: string | null = null;
  let stateDir: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--valid-minutes") minutes = Number(argv[++i]);
    else if (a === "--as") as = argv[++i] ?? null;
    else if (a === "--state-dir") stateDir = argv[++i] ?? null;
    else if (a.startsWith("--")) throw new ConfigError(`unknown option ${a}`);
    else id = a;
  }
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new ConfigError("--valid-minutes must be a whole number from 1 to 1440");
  return { id, minutes, as, stateDir };
}

/** Run the approve command. Returns the exit code: 0 approved, 1 declined, 2 refused or failed. */
export async function runApprove(argv: string[], io: ApproveIo): Promise<number> {
  const say = (text: string): void => void io.stderr.write(`${text}\n`);
  if (argv.includes("--help") || argv.includes("-h")) {
    io.stderr.write(USAGE);
    return 0;
  }
  // First, before anything is read: a person has to be at a terminal.
  if (io.stdin.isTTY !== true) {
    say("forkbill-mcp approve: refused: stdin is not a terminal. Approving a rollout needs a person typing at a TTY; a script or an agent cannot pipe an answer in.");
    return 2;
  }
  let args: ReturnType<typeof parseArgs>;
  let secret: string | null;
  try {
    args = parseArgs(argv);
    secret = approvalSecret(io.env, (p) => readFileSync(p, "utf8"));
  } catch (err) {
    say(`forkbill-mcp approve: ${(err as Error).message}`);
    return 2;
  }
  if (args.id === null) {
    io.stderr.write(USAGE);
    return 2;
  }
  if (secret === null) {
    say(`forkbill-mcp approve: set ${ROLLOUT_ENV.secret[0]} (or ${ROLLOUT_ENV.secretFile[0]}) in your own environment first; the MCP server must be given the same secret to verify approvals.`);
    return 2;
  }
  const now = io.now ?? (() => new Date());
  const dir = args.stateDir ?? (io.env[ROLLOUT_ENV.stateDir[0]]?.trim() || `${io.home.replace(/\/$/, "")}/.forkbill`);
  const state = new RolloutState(dir, now);
  let stored;
  try {
    stored = state.loadProposal(args.id);
  } catch (err) {
    say(`forkbill-mcp approve: ${err instanceof RolloutRefusal ? err.message : `cannot read the proposal: ${(err as Error).message}`}`);
    return 2;
  }
  const done = state.applied(stored.proposal_id);
  if (done) {
    say(`forkbill-mcp approve: proposal ${stored.proposal_id} was already applied (audit seq ${done.seq}); nothing to approve.`);
    return 2;
  }

  io.stdout.write(`${renderProposal(stored)}\n\n`);
  io.stdout.write(
    `Approving signs an approval for exactly this proposal (sha256 ${stored.proposal_sha256.slice(0, 16)}...), usable once, for ${args.minutes} minutes.\n`,
  );
  const rl = createInterface({ input: io.stdin, output: io.stdout, terminal: true });
  let answer: string;
  try {
    answer = (await rl.question('Type "approve" to approve it, anything else to cancel: ')).trim();
  } finally {
    rl.close();
  }
  let approver = args.as;
  if (approver === null) {
    try {
      approver = `${userInfo().username}@${hostname()}`;
    } catch {
      approver = "unknown";
    }
  }
  if (answer !== "approve") {
    state.log("rollout_declined", { proposal_id: stored.proposal_id, proposal_sha256: stored.proposal_sha256, by: approver, at: now().toISOString() });
    io.stdout.write("Not approved. Nothing was signed; the decline is in the audit log.\n");
    return 1;
  }
  const at = now();
  const approval = signApproval(
    {
      forkbill_approval: 1,
      proposal_id: stored.proposal_id,
      proposal_sha256: stored.proposal_sha256,
      decision: "approve",
      approver,
      via: "tty",
      approved_at: at.toISOString(),
      expires_at: new Date(at.getTime() + args.minutes * 60_000).toISOString(),
    },
    secret,
  );
  const file = state.saveApproval(approval);
  const rec = state.log("rollout_approved", {
    proposal_id: approval.proposal_id,
    proposal_sha256: approval.proposal_sha256,
    approver: approval.approver,
    via: approval.via,
    approved_at: approval.approved_at,
    expires_at: approval.expires_at,
    approval_sha256: sha256Hex(canonicalJson(approval)),
  });
  io.stdout.write(
    `Approved by ${approver} until ${approval.expires_at}.\nApproval written to ${file} (audit seq ${rec.seq}).\nThe agent can now call apply_rollout with proposal_id ${approval.proposal_id}.\n`,
  );
  return 0;
}
