/**
 * `forkbill-mcp approve <proposal-id>`: a person reads a rollout proposal at a terminal and signs
 * an approval for exactly that proposal.
 *
 * It refuses to run unless stdin is a TTY, so a program piping "approve" into it gets nothing.
 * The approval is an HMAC-SHA256 over the proposal's id and hash, the approver, and the approval's
 * start and expiry, keyed with FORKBILL_APPROVAL_SECRET from the person's own environment. The MCP
 * server holds the same secret only to verify, and never prints it. See the README's trust model
 * for what this does and does not stop.
 *
 * The approver is not typed. It is the GitHub login that the GitHub CLI on this machine is signed
 * in as (`gh api user`), recorded as `github:<login>`, or else the operating-system account,
 * recorded as `os:<user>@<host>`. When FORKBILL_APPROVERS lists GitHub logins, only those logins
 * can approve at a terminal too.
 */

import { execFile } from "node:child_process";
import { hostname, userInfo } from "node:os";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";

import { canonicalJson, sha256Hex } from "forkbill";

import { approvalSecret, ConfigError, ROLLOUT_ENV } from "./config.js";
import { loadFlagChange, renderFlagChange } from "./flagchange.js";
import { RolloutRefusal, RolloutState, renderProposal, signApproval } from "./rollout.js";

export interface ApproveIo {
  stdin: NodeJS.ReadableStream & { isTTY?: boolean };
  stdout: NodeJS.WritableStream;
  stderr: NodeJS.WritableStream;
  env: Record<string, string | undefined>;
  home: string;
  now?: () => Date;
  /** Runs a command and returns its stdout; tests replace it. Defaults to running it for real. */
  run?: (cmd: string, args: string[]) => Promise<string>;
}

export type IdentitySource = "auto" | "github" | "os";

const GITHUB_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

function runCommand(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 10_000, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });
}

/**
 * Who is approving, read from this machine rather than typed: the GitHub CLI's signed-in login
 * (`github:<login>`), or the operating-system account (`os:<user>@<host>`).
 */
export async function resolveApprover(
  source: IdentitySource,
  run: (cmd: string, args: string[]) => Promise<string> = runCommand,
  gh = "gh",
): Promise<{ approver: string; how: string }> {
  if (source !== "os") {
    let login = "";
    try {
      login = (await run(gh, ["api", "user", "--jq", ".login"])).trim();
    } catch {
      login = "";
    }
    if (GITHUB_LOGIN.test(login)) return { approver: `github:${login}`, how: "the GitHub CLI's signed-in account (gh api user)" };
    if (source === "github") throw new ConfigError("--identity github: `gh api user` returned no login; sign in with `gh auth login` first");
  }
  let user: string;
  try {
    user = `${userInfo().username}@${hostname()}`;
  } catch {
    throw new ConfigError("cannot read this machine's account name; sign in to the GitHub CLI and use --identity github");
  }
  return { approver: `os:${user}`, how: "this machine's operating-system account" };
}

const USAGE = `Usage: forkbill-mcp approve <proposal-id> [--valid-minutes N] [--identity auto|github|os] [--state-dir DIR]

Shows the proposal (a rollout, rp-..., or a flag change, fc-...) and asks you to confirm it at this
terminal. On "approve" it writes an approval signed with FORKBILL_APPROVAL_SECRET, which
apply_rollout or apply_flag_change checks. A flag change in an environment listed in
FORKBILL_PROTECTED_ENVIRONMENTS also asks you to type that environment's name. stdin must be a TTY.

The approver is read from this machine, not typed: the GitHub CLI's signed-in login
(github:<login>, from \`gh api user\`), else the operating-system account (os:<user>@<host>).
When FORKBILL_APPROVERS lists GitHub logins, only those logins can approve.

  --valid-minutes N   how long the approval stays usable (default 60, at most 1440)
  --identity SOURCE   auto (default: GitHub login if signed in, else OS account), github or os
  --state-dir DIR     where proposals live (default: FORKBILL_STATE_DIR, else ~/.forkbill)
`;

function parseArgs(argv: string[]): { id: string | null; minutes: number; identity: IdentitySource; stateDir: string | null } {
  let id: string | null = null;
  let minutes = 60;
  let identity: IdentitySource = "auto";
  let stateDir: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--valid-minutes") minutes = Number(argv[++i]);
    else if (a === "--as") throw new ConfigError("--as was removed in 0.2.1: the approver is read from the GitHub CLI's login or the OS account (see --identity)");
    else if (a === "--identity") {
      const v = argv[++i];
      if (v !== "auto" && v !== "github" && v !== "os") throw new ConfigError("--identity must be auto, github or os");
      identity = v;
    } else if (a === "--state-dir") stateDir = argv[++i] ?? null;
    else if (a.startsWith("--")) throw new ConfigError(`unknown option ${a}`);
    else id = a;
  }
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new ConfigError("--valid-minutes must be a whole number from 1 to 1440");
  return { id, minutes, identity, stateDir };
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
  // Two kinds of proposal share this command: a rollout (rp-) and a flag change (fc-).
  const isFlagChange = args.id.startsWith("fc-");
  let stored: { proposal_id: string; proposal_sha256: string; proposal: { created_at: string } };
  let shown: string;
  let protectedName: string | null = null;
  try {
    if (isFlagChange) {
      const fc = loadFlagChange(state, args.id);
      stored = fc;
      shown = renderFlagChange(fc);
      if (fc.proposal.environment.protected) protectedName = fc.proposal.environment.name;
    } else {
      const rp = state.loadProposal(args.id);
      stored = rp;
      shown = renderProposal(rp);
    }
  } catch (err) {
    say(`forkbill-mcp approve: ${err instanceof RolloutRefusal ? err.message : `cannot read the proposal: ${(err as Error).message}`}`);
    return 2;
  }
  const done = isFlagChange
    ? (state.events("flag_change_applied").find((r) => r.payload["proposal_id"] === stored.proposal_id) ?? null)
    : state.applied(stored.proposal_id);
  if (done) {
    say(`forkbill-mcp approve: proposal ${stored.proposal_id} was already applied (audit seq ${done.seq}); nothing to approve.`);
    return 2;
  }

  let who: { approver: string; how: string };
  try {
    who = await resolveApprover(args.identity, io.run ?? runCommand, io.env[ROLLOUT_ENV.ghBin[0]]?.trim() || "gh");
  } catch (err) {
    say(`forkbill-mcp approve: ${(err as Error).message}`);
    return 2;
  }
  const allowed = (io.env[ROLLOUT_ENV.approvers[0]] ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
  if (allowed.length > 0 && !(who.approver.startsWith("github:") && allowed.includes(who.approver.slice("github:".length).toLowerCase()))) {
    say(
      `forkbill-mcp approve: refused: ${who.approver} is not one of ${ROLLOUT_ENV.approvers[0]} (${allowed.join(", ")}). Sign in to the GitHub CLI as one of them.`,
    );
    return 2;
  }

  io.stdout.write(`${shown}\n\n`);
  io.stdout.write(`You are approving as ${who.approver} (${who.how}).\n`);
  io.stdout.write(
    `Approving signs an approval for exactly this proposal (sha256 ${stored.proposal_sha256.slice(0, 16)}...), usable once, for ${args.minutes} minutes.\n`,
  );
  const rl = createInterface({ input: io.stdin, output: io.stdout, terminal: true });
  let answer: string;
  let typedName: string | null = null;
  try {
    answer = (await rl.question('Type "approve" to approve it, anything else to cancel: ')).trim();
    if (answer === "approve" && protectedName !== null) {
      typedName = (await rl.question(`This changes the protected environment ${protectedName}. Type its name to confirm: `)).trim();
    }
  } finally {
    rl.close();
  }
  const approver = who.approver;
  if (answer === "approve" && protectedName !== null && typedName !== protectedName) {
    state.log("rollout_declined", {
      proposal_id: stored.proposal_id,
      proposal_sha256: stored.proposal_sha256,
      by: approver,
      at: now().toISOString(),
      reason: "the protected environment's name was not typed",
    });
    io.stdout.write(`Not approved: the name typed was not ${protectedName}. Nothing was signed; the decline is in the audit log.\n`);
    return 1;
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
    ...(protectedName !== null ? { protected_environment_confirmed: protectedName } : {}),
  });
  io.stdout.write(
    `Approved by ${approver} until ${approval.expires_at}.\nApproval written to ${file} (audit seq ${rec.seq}).\nThe agent can now call ${isFlagChange ? "apply_flag_change" : "apply_rollout"} with proposal_id ${approval.proposal_id}.\n`,
  );
  return 0;
}
