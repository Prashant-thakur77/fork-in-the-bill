/**
 * Approval by a GitHub issue comment, through the GitHub CLI (`gh`) and its own login.
 *
 * With FORKBILL_GITHUB_REPO and FORKBILL_APPROVERS set, propose_rollout opens an issue holding
 * the proposal, and apply_rollout accepts a comment on it whose whole text is
 * `/approve <proposal-id>`, written by one of the listed logins, never edited, and younger than
 * the approval lifetime. The server only reads comments; it never writes one.
 */

import { spawn } from "node:child_process";

export interface IssueComment {
  login: string;
  body: string;
  created_at: string;
  updated_at: string;
  html_url: string;
}

export class GitHubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GitHubError";
  }
}

export class GitHub {
  constructor(
    readonly repo: string,
    private readonly bin: string,
    private readonly env: Record<string, string | undefined>,
    private readonly timeoutMs = 60_000,
  ) {}

  private run(args: string[], input = ""): Promise<string> {
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin, args, { env: { ...this.env, GH_PROMPT_DISABLED: "1" }, stdio: ["pipe", "pipe", "pipe"], timeout: this.timeoutMs });
      let out = "";
      let err = "";
      child.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
      child.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
      child.on("error", (e) => reject(new GitHubError(`could not run ${this.bin}: ${e.message}`)));
      child.on("close", (code) =>
        code === 0 ? resolve(out) : reject(new GitHubError(`${this.bin} ${args.slice(0, 2).join(" ")} exited ${code}: ${(err || out).trim().slice(0, 400)}`)),
      );
      child.stdin.end(input);
    });
  }

  /** Open an issue and return its URL and number. */
  async createIssue(title: string, body: string): Promise<{ url: string; number: number }> {
    const out = await this.run(["issue", "create", "--repo", this.repo, "--title", title, "--body-file", "-"], body);
    const url = out.trim().split("\n").pop() ?? "";
    const m = /\/issues\/(\d+)$/.exec(url);
    if (!m) throw new GitHubError(`gh issue create printed no issue URL: ${out.slice(0, 200)}`);
    return { url, number: Number(m[1]) };
  }

  /** The first 100 comments of an issue. */
  async comments(issue: number): Promise<IssueComment[]> {
    const out = await this.run(["api", `repos/${this.repo}/issues/${issue}/comments?per_page=100`]);
    const list = JSON.parse(out) as Array<Record<string, any>>;
    return list.map((c) => ({
      login: String(c["user"]?.login ?? ""),
      body: String(c["body"] ?? ""),
      created_at: String(c["created_at"] ?? ""),
      updated_at: String(c["updated_at"] ?? ""),
      html_url: String(c["html_url"] ?? ""),
    }));
  }
}

/** The comment that approves `proposalId`, or why none does. */
export function findApproval(
  comments: IssueComment[],
  proposalId: string,
  approvers: string[],
  notBefore: Date,
  now: Date,
  lifetimeMinutes: number,
): { comment: IssueComment; expiresAt: Date } | { problem: string } {
  const allowed = new Set(approvers.map((a) => a.toLowerCase()));
  const wanted = comments.filter((c) => c.body.trim() === `/approve ${proposalId}`);
  if (wanted.length === 0) return { problem: `no "/approve ${proposalId}" comment on the issue yet` };
  const reasons: string[] = [];
  for (const c of wanted) {
    const created = Date.parse(c.created_at);
    const expires = new Date(created + lifetimeMinutes * 60_000);
    if (!allowed.has(c.login.toLowerCase())) reasons.push(`${c.login} is not in FORKBILL_APPROVERS`);
    else if (c.updated_at !== c.created_at) reasons.push(`the comment by ${c.login} was edited after it was written`);
    else if (!(created >= notBefore.getTime())) reasons.push(`the comment by ${c.login} is older than the proposal`);
    else if (now.getTime() >= expires.getTime()) reasons.push(`the comment by ${c.login} is more than ${lifetimeMinutes} minutes old`);
    else return { comment: c, expiresAt: expires };
  }
  return { problem: `no comment approves it: ${reasons.join("; ")}` };
}
