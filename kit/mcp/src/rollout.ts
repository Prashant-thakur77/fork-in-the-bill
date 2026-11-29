/**
 * Decide, propose, approve, apply: the rollout of an experiment's winner, with a person in the
 * middle.
 *
 * - `registerRule` records a decision rule's SHA-256 for an experiment that has not started yet.
 * - `results` reads Flagsmith's results and saves the raw answer.
 * - `evaluate` applies the registered rule to them. A rule file whose hash differs is refused.
 * - `propose` writes a proposal: the rule's outcome, the exact End Experiment request and what the
 *   flag serves afterwards. Nothing is sent to Flagsmith.
 * - A person runs `forkbill-mcp approve <id>` (approve.ts), which signs an approval with a secret
 *   this module only ever uses to verify.
 * - `apply` refuses unless that approval verifies for exactly this proposal, then sends End
 *   Experiment, reads the experiment and the flag back and returns a receipt.
 *
 * Every step is appended to a hash-chained audit log in the repository's ledger format.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import {
  canonicalJson,
  DecisionRuleError,
  evaluateDecisionRule,
  Ledger,
  parseDecisionRule,
  ruleSha256,
  sha256Hex,
  summarizeResults,
  verifyLedger,
  type ConditionResult,
  type DecisionRule,
  type LedgerRecord,
  type MetricInfo,
  type ResultsSummary,
  type RuleEvaluation,
} from "forkbill";

import { asExperiment, environmentDefault, paths, type AdminApi, type Experiment, type FeatureState } from "./admin.js";
import { findApproval, type GitHub } from "./github.js";

/** A step that will not run, with the reason. Not an error in the server or in Flagsmith. */
export class RolloutRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RolloutRefusal";
  }
}

export const AUDIT_LOG = "audit.jsonl";

export interface RolloutOptions {
  admin: AdminApi;
  /** The environment key the Admin API paths use. Never written to a file or shown. */
  environment: string;
  stateDir: string;
  now?: () => Date;
  /** Wait between polls of a results refresh, in ms. */
  pollMs?: number;
  /** Give up waiting for a refresh after this many ms. */
  refreshTimeoutMs?: number;
  /** Approval by a GitHub issue comment, when configured. */
  github?: { client: GitHub; approvers: string[]; lifetimeMinutes: number };
}

/** Who approved a proposal, how, and what shows it. */
export interface ApprovalInfo {
  approver: string;
  via: "tty" | "github";
  approved_at: string;
  expires_at: string;
  /** The SHA-256 of the signed approval file, or the URL of the approving comment. */
  evidence: string;
}

export interface Registration {
  seq: number;
  hash: string;
  ts: string;
  rule_sha256: string;
  experiment_status: string;
}

export interface SavedResults {
  experiment: ExperimentView;
  summary: ResultsSummary;
  results_sha256: string;
  saved_to: string;
}

export interface ExperimentView {
  id: number;
  name: string;
  status: string;
  feature: string;
  variants: Record<string, number>;
  started_at: string | null;
  ended_at: string | null;
  rollout_decision: string | null;
  rollout_variant: number | null;
}

export interface EndRequest {
  method: "POST";
  /** The URL with the environment key shown as {environment}. */
  url: string;
  body: { rollout_decision: "control" } | { rollout_decision: "variant"; rollout_variant: number };
}

export interface Proposal {
  forkbill_proposal: 1;
  created_at: string;
  experiment: { id: number; name: string; status: string; feature: string; environment_ref: string; admin_api: string };
  rule: { sha256: string; file: string; name: string | null; registered: Registration };
  results: { as_of: string | null; sha256: string };
  evaluation: RuleEvaluation;
  request: EndRequest;
  after: { rollout: string; serves: string; value: string | null };
  summary: string;
}

export interface StoredProposal {
  proposal_id: string;
  proposal_sha256: string;
  proposal: Proposal;
}

/** What an approval is checked against: any stored proposal, rollout (rp-) or flag change (fc-). */
export interface Approvable {
  proposal_id: string;
  proposal_sha256: string;
  proposal: { created_at: string };
}

export interface Approval {
  forkbill_approval: 1;
  proposal_id: string;
  proposal_sha256: string;
  decision: "approve";
  approver: string;
  via: "tty";
  approved_at: string;
  expires_at: string;
  hmac_sha256: string;
}

const policyLabel = (value: unknown): string | null => {
  if (typeof value !== "string") return value === null || value === undefined ? null : String(value);
  try {
    const parsed = JSON.parse(value) as { policy?: unknown };
    if (parsed && typeof parsed.policy === "string") return `policy ${parsed.policy}`;
  } catch {
    // not JSON
  }
  return value.length > 80 ? `${value.slice(0, 77)}...` : value;
};

export const environmentRef = (environment: string): string => `sha256:${sha256Hex(environment).slice(0, 16)}`;

export function proposalId(proposal: Proposal): { id: string; sha256: string } {
  const sha256 = sha256Hex(canonicalJson(proposal));
  return { id: `rp-${sha256.slice(0, 16)}`, sha256 };
}

/** The bytes an approval's HMAC covers: every field but the HMAC, as canonical JSON. */
export function approvalMessage(a: Omit<Approval, "hmac_sha256">): string {
  const { forkbill_approval, proposal_id, proposal_sha256, decision, approver, via, approved_at, expires_at } = a;
  return canonicalJson({ forkbill_approval, proposal_id, proposal_sha256, decision, approver, via, approved_at, expires_at });
}

export function signApproval(a: Omit<Approval, "hmac_sha256">, secret: string): Approval {
  return { ...a, hmac_sha256: createHmac("sha256", secret).update(approvalMessage(a)).digest("hex") };
}

/** Why an approval does not authorise this proposal now, or null when it does. */
export function approvalProblem(stored: Approvable, approval: unknown, secret: string, now: Date): string | null {
  const a = approval as Partial<Approval> | null;
  if (!a || a.forkbill_approval !== 1 || typeof a.hmac_sha256 !== "string") return "the approval file is not a forkbill approval";
  for (const f of ["proposal_id", "proposal_sha256", "approver", "approved_at", "expires_at"] as const) {
    if (typeof a[f] !== "string") return `the approval has no ${f}`;
  }
  const expected = createHmac("sha256", secret).update(approvalMessage(a as Approval)).digest();
  const given = Buffer.from(a.hmac_sha256, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return "the approval's signature does not verify: it was not made with this server's approval secret, or it was edited after signing";
  }
  if (a.decision !== "approve") return `the approval's decision is ${String(a.decision)}, not approve`;
  if (a.proposal_id !== stored.proposal_id || a.proposal_sha256 !== stored.proposal_sha256) {
    return `the approval is for proposal ${a.proposal_id} (sha256 ${String(a.proposal_sha256).slice(0, 12)}...), not for ${stored.proposal_id} (sha256 ${stored.proposal_sha256.slice(0, 12)}...)`;
  }
  const approvedAt = Date.parse(a.approved_at!);
  const expiresAt = Date.parse(a.expires_at!);
  if (!Number.isFinite(approvedAt) || !Number.isFinite(expiresAt)) return "the approval's times are not ISO timestamps";
  if (approvedAt < Date.parse(stored.proposal.created_at)) return "the approval is older than the proposal";
  if (approvedAt > now.getTime() + 5 * 60_000) return "the approval is dated in the future";
  if (now.getTime() >= expiresAt) return `the approval expired at ${a.expires_at}; ask for a new one`;
  return null;
}

function writePrivate(path: string, text: string): void {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text, { mode: 0o600 });
  renameSync(tmp, path);
}

/** The files under the state directory, shared by the server and the approve command. */
export class RolloutState {
  readonly ledger: Ledger;

  constructor(
    readonly dir: string,
    now?: () => Date,
  ) {
    this.ledger = new Ledger(join(dir, AUDIT_LOG), now ? { now } : {});
  }

  path(kind: "proposals" | "approvals" | "results", name: string): string {
    const d = join(this.dir, kind);
    mkdirSync(d, { recursive: true, mode: 0o700 });
    return join(d, name);
  }

  log(event: string, fields: Record<string, unknown>): LedgerRecord {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    return this.ledger.append("config", { event, ...fields });
  }

  events(event: string): LedgerRecord[] {
    return this.ledger.records().filter((r) => r.payload["event"] === event);
  }

  saveProposal(stored: { proposal_id: string }): string {
    const file = this.path("proposals", `${stored.proposal_id}.json`);
    writePrivate(file, `${JSON.stringify(stored, null, 2)}\n`);
    return file;
  }

  /** A proposal, checked against its own id and hash. */
  loadProposal(id: string): StoredProposal {
    if (!/^rp-[0-9a-f]{16}$/.test(id)) throw new RolloutRefusal(`${id} is not a proposal id (rp- and 16 hex digits)`);
    const file = join(this.dir, "proposals", `${id}.json`);
    if (!existsSync(file)) throw new RolloutRefusal(`no proposal ${id} in ${join(this.dir, "proposals")}`);
    const stored = JSON.parse(readFileSync(file, "utf8")) as StoredProposal;
    const check = proposalId(stored.proposal);
    if (check.id !== id || check.sha256 !== stored.proposal_sha256 || stored.proposal_id !== id) {
      throw new RolloutRefusal(`proposal ${id} was changed after it was written: its content hashes to ${check.sha256}`);
    }
    const logged = this.events("rollout_proposed").find((r) => r.payload["proposal_id"] === id);
    if (!logged || logged.payload["proposal_sha256"] !== check.sha256) {
      throw new RolloutRefusal(`proposal ${id} is not in the audit log with this content`);
    }
    return stored;
  }

  saveApproval(a: Approval): string {
    const file = this.path("approvals", `${a.proposal_id}.json`);
    writePrivate(file, `${JSON.stringify(a, null, 2)}\n`);
    return file;
  }

  loadApproval(id: string): unknown {
    const file = join(this.dir, "approvals", `${id}.json`);
    if (!existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as unknown;
    } catch {
      return { unreadable: true };
    }
  }

  applied(id: string): LedgerRecord | null {
    return this.events("rollout_applied").find((r) => r.payload["proposal_id"] === id) ?? null;
  }
}

function experimentView(e: Experiment): ExperimentView {
  const variants: Record<string, number> = {};
  for (const o of e.feature.multivariate_options) if (o.key) variants[o.key] = o.id;
  return {
    id: e.id,
    name: e.name,
    status: e.status,
    feature: e.feature.name,
    variants,
    started_at: e.started_at,
    ended_at: e.ended_at,
    rollout_decision: e.rollout_decision,
    rollout_variant: e.rollout_variant,
  };
}

function metricMap(e: Experiment): Record<number, MetricInfo> {
  const out: Record<number, MetricInfo> = {};
  for (const m of e.metrics) out[m.metric] = { name: m.metric_name, aggregation: m.aggregation, direction: m.direction };
  return out;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

function conditionLine(c: ConditionResult): string {
  return `[${c.passed ? "pass" : "FAIL"}] ${c.id}: ${c.reason}`;
}

export class Rollout {
  readonly state: RolloutState;
  readonly admin: AdminApi;
  private readonly environment: string;
  private readonly now: () => Date;
  private readonly pollMs: number;
  private readonly refreshTimeoutMs: number;
  private readonly github: RolloutOptions["github"] | null;

  constructor(opts: RolloutOptions) {
    this.admin = opts.admin;
    this.environment = opts.environment;
    this.now = opts.now ?? (() => new Date());
    this.state = new RolloutState(opts.stateDir, this.now);
    this.pollMs = opts.pollMs ?? 1000;
    this.refreshTimeoutMs = opts.refreshTimeoutMs ?? 60_000;
    this.github = opts.github ?? null;
  }

  get environmentRef(): string {
    return environmentRef(this.environment);
  }

  private shown(path: string): string {
    return `${this.admin.base}${path.split(this.environment).join("{environment}")}`;
  }

  async experiment(id: number): Promise<Experiment> {
    return asExperiment(await this.admin.request("GET", paths.experiment(this.environment, id)));
  }

  registration(experimentId: number): Registration | null {
    const rec = this.state
      .events("rule_registered")
      .find((r) => r.payload["experiment_id"] === experimentId && r.payload["environment_ref"] === this.environmentRef);
    if (!rec) return null;
    return {
      seq: rec.seq,
      hash: rec.hash,
      ts: rec.ts,
      rule_sha256: String(rec.payload["rule_sha256"]),
      experiment_status: String(rec.payload["experiment_status"]),
    };
  }

  private readRule(path: string): { rule: DecisionRule; sha256: string; text: string; file: string } {
    const file = resolve(path);
    let bytes: Buffer;
    try {
      bytes = readFileSync(file);
    } catch (err) {
      throw new RolloutRefusal(`cannot read the rule file ${file}: ${(err as Error).message}`);
    }
    const text = bytes.toString("utf8");
    return { rule: parseDecisionRule(text), sha256: ruleSha256(bytes), text, file };
  }

  /** Register a rule for an experiment that has not started. A second, different rule is refused. */
  async registerRule(experimentId: number, rulePath: string): Promise<Record<string, unknown>> {
    const { rule, sha256, text, file } = this.readRule(rulePath);
    const existing = this.registration(experimentId);
    if (existing) {
      if (existing.rule_sha256 === sha256) return { already_registered: true, experiment_id: experimentId, rule_sha256: sha256, registration: existing };
      throw new RolloutRefusal(
        `experiment ${experimentId} already has a registered rule (sha256 ${existing.rule_sha256}, audit seq ${existing.seq}); a registration cannot be replaced`,
      );
    }
    const e = await this.experiment(experimentId);
    if (e.status !== "created") {
      throw new RolloutRefusal(
        `experiment ${experimentId} is ${e.status}: a rule can only be registered before the experiment starts (status created), so that it is fixed before any result exists`,
      );
    }
    const view = experimentView(e);
    if (!(rule.treatment in view.variants)) {
      throw new RolloutRefusal(`the rule's treatment ${rule.treatment} is not a variant of ${e.feature.name} (variants: ${Object.keys(view.variants).join(", ") || "none"})`);
    }
    const names = e.metrics.map((m) => m.metric_name);
    for (const m of [rule.primary.metric, rule.guardrail.metric, rule.no_guardrail_loss.metric]) {
      if (!names.includes(m)) throw new RolloutRefusal(`the rule names metric ${m}, which experiment ${experimentId} does not have (it has ${names.join(", ")})`);
    }
    const rec = this.state.log("rule_registered", {
      experiment_id: experimentId,
      experiment_name: e.name,
      experiment_status: e.status,
      experiment_created_at: e.created_at,
      environment_ref: this.environmentRef,
      admin_api: this.admin.base,
      rule_file: basename(file),
      rule_sha256: sha256,
      rule_text: text,
    });
    return {
      already_registered: false,
      experiment_id: experimentId,
      rule_sha256: sha256,
      registration: { seq: rec.seq, hash: rec.hash, ts: rec.ts, rule_sha256: sha256, experiment_status: e.status },
      rule,
    };
  }

  /** Flagsmith's results for an experiment, refreshed first unless `refresh` is false. */
  async results(experimentId: number, refresh: boolean): Promise<SavedResults> {
    const e = await this.experiment(experimentId);
    let raw: unknown;
    if (refresh) {
      await this.admin.request("POST", paths.refresh(this.environment, experimentId));
      const deadline = Date.now() + this.refreshTimeoutMs;
      for (;;) {
        raw = await this.admin.request("GET", paths.results(this.environment, experimentId));
        const r = (raw as { results?: { as_of?: string; refresh_requested_at?: string } | null } | null)?.results;
        if (r?.as_of && (!r.refresh_requested_at || r.as_of >= r.refresh_requested_at)) break;
        if (Date.now() > deadline) throw new RolloutRefusal(`Flagsmith had not finished refreshing the results of experiment ${experimentId} after ${this.refreshTimeoutMs / 1000} s; its task processor may be down`);
        await sleep(this.pollMs);
      }
    } else {
      raw = await this.admin.request("GET", paths.results(this.environment, experimentId));
    }
    const summary = summarizeResults(raw, metricMap(e));
    const results_sha256 = sha256Hex(canonicalJson(raw));
    const stamp = (summary.as_of ?? this.now().toISOString()).replace(/[^0-9A-Za-z]/g, "");
    const saved_to = this.state.path("results", `experiment-${experimentId}-${stamp}.json`);
    writePrivate(saved_to, `${JSON.stringify(raw, null, 2)}\n`);
    return { experiment: experimentView(e), summary, results_sha256, saved_to };
  }

  /** Apply the registered rule. Refuses a rule file that is not the registered one. */
  async evaluate(experimentId: number, rulePath: string, refresh = false) {
    const { rule, sha256, file } = this.readRule(rulePath);
    const registered = this.registration(experimentId);
    if (!registered) {
      throw new RolloutRefusal(
        `experiment ${experimentId} has no registered rule in ${this.state.ledger.path}: register one with register_decision_rule before the experiment starts`,
      );
    }
    if (registered.rule_sha256 !== sha256) {
      throw new RolloutRefusal(
        `the rule file ${file} hashes to ${sha256}, but the rule registered for experiment ${experimentId} (audit seq ${registered.seq}, ${registered.ts}) is ${registered.rule_sha256}: the rule was changed after registration`,
      );
    }
    const res = await this.results(experimentId, refresh);
    const evaluation = evaluateDecisionRule(rule, res.summary);
    const rec = this.state.log("rule_evaluated", {
      experiment_id: experimentId,
      environment_ref: this.environmentRef,
      rule_sha256: sha256,
      results_sha256: res.results_sha256,
      results_as_of: res.summary.as_of,
      outcome: evaluation.outcome,
      rollout: evaluation.rollout,
      conditions: Object.fromEntries(evaluation.conditions.map((c) => [c.id, { passed: c.passed, value: c.value, bar: c.bar }])),
    });
    return { rule, rule_sha256: sha256, rule_file: file, registered, results: res, evaluation, audit: { seq: rec.seq, hash: rec.hash } };
  }

  /** Write a proposal from the rule's outcome. Sends nothing to Flagsmith. */
  async propose(experimentId: number, rulePath: string) {
    const ev = await this.evaluate(experimentId, rulePath);
    const e = await this.experiment(experimentId);
    if (e.status !== "running") {
      throw new RolloutRefusal(`experiment ${experimentId} is ${e.status}, not running: there is nothing to end, so nothing is proposed`);
    }
    const view = experimentView(e);
    const ship = ev.evaluation.outcome === "ship";
    let body: EndRequest["body"];
    let after: Proposal["after"];
    if (ship) {
      const optionId = view.variants[ev.rule.treatment];
      if (optionId === undefined) throw new RolloutRefusal(`${ev.rule.treatment} is no longer a variant of ${e.feature.name}`);
      const option = e.feature.multivariate_options.find((o) => o.id === optionId);
      body = { rollout_decision: "variant", rollout_variant: optionId };
      after = {
        rollout: ev.rule.treatment,
        serves: `every identity gets ${ev.rule.treatment}: Flagsmith sets option ${optionId} to 100% on the environment's own feature state and removes the experiment's segment override; the flag's own value is left as it is`,
        value: policyLabel(option?.string_value ?? option?.integer_value ?? option?.boolean_value ?? null),
      };
    } else {
      body = { rollout_decision: "control" };
      const fs = environmentDefault(await this.admin.request("GET", paths.featureStates(this.environment, e.feature.id)));
      const weights = (fs?.multivariate_feature_state_values ?? []).filter((w) => w.percentage_allocation > 0);
      after = {
        rollout: ev.rule.control,
        serves:
          weights.length === 0
            ? `every identity gets the flag's own value (${ev.rule.control}): Flagsmith removes the experiment's segment override, and no variant has weight on the environment's own feature state`
            : `Flagsmith removes the experiment's segment override; the environment's own weights then apply (${weights.map((w) => `option ${w.multivariate_feature_option} ${w.percentage_allocation}%`).join(", ")})`,
        value: policyLabel(fs?.feature_state_value ?? null),
      };
    }
    const request: EndRequest = { method: "POST", url: this.shown(paths.complete(this.environment, experimentId)), body };
    const failed = ev.evaluation.conditions.filter((c) => !c.passed).map((c) => c.id);
    // What a person reads first: the change, the reason with each figure and bar, what follows.
    const summary = [
      `${ship ? `SHIP ${ev.rule.treatment}` : `KEEP ${ev.rule.control}`}: end experiment ${experimentId} ("${e.name}") on flag ${e.feature.name} with ${JSON.stringify(body)}.`,
      ship
        ? `Why: every condition of the rule registered before the experiment started (${basename(ev.rule_file)}, sha256 ${ev.rule_sha256.slice(0, 12)}) holds on Flagsmith's results as of ${ev.results.summary.as_of ?? "unknown"}:`
        : `Why: ${failed.join(" and ")} ${failed.length === 1 ? "fails" : "fail"} under the rule registered before the experiment started (${basename(ev.rule_file)}, sha256 ${ev.rule_sha256.slice(0, 12)}), on Flagsmith's results as of ${ev.results.summary.as_of ?? "unknown"}:`,
      ...ev.evaluation.conditions.map((c) => `  ${conditionLine(c)}`),
      `After: ${after.serves.split(":")[0]}${after.value ? ` (${after.value})` : ""}.`,
      "Nothing has been sent to Flagsmith. It changes only when a person approves this proposal.",
    ].join("\n");
    const proposal: Proposal = {
      forkbill_proposal: 1,
      created_at: this.now().toISOString(),
      experiment: { id: e.id, name: e.name, status: e.status, feature: e.feature.name, environment_ref: this.environmentRef, admin_api: this.admin.base },
      rule: { sha256: ev.rule_sha256, file: basename(ev.rule_file), name: ev.rule.name, registered: ev.registered },
      results: { as_of: ev.results.summary.as_of, sha256: ev.results.results_sha256 },
      evaluation: ev.evaluation,
      request,
      after,
      summary,
    };
    const { id, sha256 } = proposalId(proposal);
    const stored: StoredProposal = { proposal_id: id, proposal_sha256: sha256, proposal };
    const file = this.state.saveProposal(stored);
    const rec = this.state.log("rollout_proposed", {
      proposal_id: id,
      proposal_sha256: sha256,
      experiment_id: experimentId,
      environment_ref: this.environmentRef,
      outcome: ev.evaluation.outcome,
      rollout: after.rollout,
      request,
      rule_sha256: ev.rule_sha256,
      results_sha256: ev.results.results_sha256,
    });
    let issue: { url: string; number: number } | { error: string } | null = null;
    if (this.github) {
      try {
        const opened = await this.github.client.createIssue(
          `Approve rollout ${id}: ${proposal.evaluation.outcome} ${proposal.evaluation.rollout} for experiment ${experimentId}`,
          [
            "An agent proposes ending a Flagsmith experiment. Nothing has been sent to Flagsmith.",
            "",
            "```text",
            renderProposal(stored),
            "```",
            "",
            `To approve, one of ${this.github.approvers.map((a) => `\`${a}\``).join(", ")} comments exactly:`,
            "",
            "```text",
            `/approve ${id}`,
            "```",
            "",
            `The comment must not be edited afterwards and counts for ${this.github.lifetimeMinutes} minutes. Not commenting is declining.`,
          ].join("\n"),
        );
        this.state.log("rollout_issue_opened", { proposal_id: id, repo: this.github.client.repo, issue_number: opened.number, issue_url: opened.url });
        issue = opened;
      } catch (err) {
        issue = { error: (err as Error).message };
      }
    }
    return { stored, file, issue, audit: { seq: rec.seq, hash: rec.hash } };
  }

  /**
   * Re-read the results on an interval and apply the registered rule each time. The first time
   * the rule says ship, write the rollout proposal and stop; never apply. Stops early when the
   * experiment is no longer running, and at `maxMs`. `sleep` and the clock are injectable for tests.
   */
  async watch(
    experimentId: number,
    rulePath: string,
    opts: { intervalMs: number; maxMs: number; refresh: boolean; sleep?: (ms: number) => Promise<void> },
  ): Promise<{
    polls: Array<{ at: string; results_as_of: string | null; experiment_status: string; outcome: string; failing: string[] }>;
    stopped: "ship" | "not_running" | "time_limit";
    proposal: Awaited<ReturnType<Rollout["propose"]>> | null;
  }> {
    const wait = opts.sleep ?? sleep;
    const started = this.now().getTime();
    const polls: Array<{ at: string; results_as_of: string | null; experiment_status: string; outcome: string; failing: string[] }> = [];
    this.state.log("watch_started", { experiment_id: experimentId, environment_ref: this.environmentRef, interval_ms: opts.intervalMs, max_ms: opts.maxMs, refresh: opts.refresh });
    for (;;) {
      const e = await this.experiment(experimentId);
      if (e.status !== "running") {
        polls.push({ at: this.now().toISOString(), results_as_of: null, experiment_status: e.status, outcome: "none", failing: [] });
        this.state.log("watch_stopped", { experiment_id: experimentId, reason: "not_running", polls: polls.length });
        return { polls, stopped: "not_running", proposal: null };
      }
      let ev: Awaited<ReturnType<Rollout["evaluate"]>>;
      try {
        ev = await this.evaluate(experimentId, rulePath, opts.refresh);
      } catch (err) {
        // Early in an experiment Flagsmith may have no results to read yet: that is a poll, not a failure.
        if (!(err instanceof DecisionRuleError) || !/has no results|no payload\.metrics/.test(err.message)) throw err;
        polls.push({ at: this.now().toISOString(), results_as_of: null, experiment_status: e.status, outcome: "no_results", failing: [] });
        if (this.now().getTime() - started + opts.intervalMs > opts.maxMs) {
          this.state.log("watch_stopped", { experiment_id: experimentId, reason: "time_limit", polls: polls.length });
          return { polls, stopped: "time_limit", proposal: null };
        }
        await wait(opts.intervalMs);
        continue;
      }
      const failing = ev.evaluation.conditions.filter((c) => !c.passed).map((c) => c.id);
      polls.push({ at: this.now().toISOString(), results_as_of: ev.results.summary.as_of, experiment_status: e.status, outcome: ev.evaluation.outcome, failing });
      if (ev.evaluation.outcome === "ship") {
        const proposal = await this.propose(experimentId, rulePath);
        this.state.log("watch_stopped", { experiment_id: experimentId, reason: "ship", polls: polls.length, proposal_id: proposal.stored.proposal_id });
        return { polls, stopped: "ship", proposal };
      }
      if (this.now().getTime() - started + opts.intervalMs > opts.maxMs) {
        this.state.log("watch_stopped", { experiment_id: experimentId, reason: "time_limit", polls: polls.length });
        return { polls, stopped: "time_limit", proposal: null };
      }
      await wait(opts.intervalMs);
    }
  }

  /** Why apply would refuse before any approval is looked at, or null. Reads no Flagsmith state. */
  private preconditionProblem(stored: StoredProposal): string | null {
    const id = stored.proposal_id;
    const done = this.state.applied(id);
    if (done) return `proposal ${id} was already applied (audit seq ${done.seq}); an approval is good for one apply`;
    if (stored.proposal.experiment.environment_ref !== this.environmentRef) {
      return `proposal ${id} is for environment ${stored.proposal.experiment.environment_ref}, but this server is configured for ${this.environmentRef}`;
    }
    const chain = verifyLedger(this.state.ledger.path);
    if (!chain.ok) return `the audit log does not verify (${chain.errors[0]}); nothing is applied from a log that was edited`;
    const reg = this.registration(stored.proposal.experiment.id);
    if (!reg || reg.rule_sha256 !== stored.proposal.rule.sha256) return `the proposal's rule is not the one registered for experiment ${stored.proposal.experiment.id}`;
    return null;
  }

  /** The approval that authorises this proposal now: a signed file from the terminal, or a GitHub comment. */
  async approval(stored: StoredProposal, secret: string | null): Promise<{ info: ApprovalInfo } | { problem: string }> {
    const id = stored.proposal_id;
    const problems: string[] = [];
    const file = this.state.loadApproval(id);
    if (file !== null) {
      const problem =
        secret === null
          ? "this server has no approval secret (FORKBILL_APPROVAL_SECRET), so it cannot check the approval file"
          : approvalProblem(stored, file, secret, this.now());
      if (problem === null) {
        const a = file as Approval;
        return { info: { approver: a.approver, via: "tty", approved_at: a.approved_at, expires_at: a.expires_at, evidence: `sha256:${sha256Hex(canonicalJson(a))}` } };
      }
      problems.push(problem);
    }
    const issue = this.state.events("rollout_issue_opened").find((r) => r.payload["proposal_id"] === id);
    if (this.github && issue) {
      const comments = await this.github.client.comments(Number(issue.payload["issue_number"]));
      const found = findApproval(comments, id, this.github.approvers, new Date(stored.proposal.created_at), this.now(), this.github.lifetimeMinutes);
      if ("comment" in found) {
        const c = found.comment;
        return { info: { approver: `github:${c.login}`, via: "github", approved_at: c.created_at, expires_at: found.expiresAt.toISOString(), evidence: c.html_url } };
      }
      problems.push(`${found.problem} (${String(issue.payload["issue_url"])})`);
    }
    if (problems.length === 0) problems.push(`nobody has approved proposal ${id} yet`);
    return { problem: problems.join("; ") };
  }

  /** Send the approved End Experiment request, read everything back and log a receipt. */
  async apply(proposalId: string, secret: string | null, sdkCheck?: (flag: string) => Promise<unknown>) {
    const stored = this.state.loadProposal(proposalId);
    const pre = this.preconditionProblem(stored);
    const found = pre === null ? await this.approval(stored, secret) : { problem: pre };
    if ("problem" in found) {
      this.state.log("apply_refused", { proposal_id: proposalId, reason: found.problem });
      throw new RolloutRefusal(found.problem);
    }
    const p = stored.proposal;
    const approval = found.info;
    const before = await this.experiment(p.experiment.id);
    if (before.status !== "running") {
      const reason = `experiment ${p.experiment.id} is ${before.status}, not running; nothing was sent`;
      this.state.log("apply_refused", { proposal_id: proposalId, reason });
      throw new RolloutRefusal(reason);
    }
    let response: unknown;
    try {
      response = await this.admin.request("POST", paths.complete(this.environment, p.experiment.id), p.request.body);
    } catch (err) {
      this.state.log("apply_failed", { proposal_id: proposalId, error: (err as Error).message });
      throw err;
    }
    const after = await this.experiment(p.experiment.id);
    const fs: FeatureState | null = environmentDefault(await this.admin.request("GET", paths.featureStates(this.environment, after.feature.id)));
    const view = experimentView(after);
    const keyOf = (option: number): string => Object.entries(view.variants).find(([, v]) => v === option)?.[0] ?? `option ${option}`;
    const weights: Record<string, number> = {};
    for (const w of fs?.multivariate_feature_state_values ?? []) weights[keyOf(w.multivariate_feature_option)] = w.percentage_allocation;
    const body = p.request.body;
    const checks: Record<string, boolean> = {
      experiment_completed: after.status === "completed",
      rollout_decision_matches: after.rollout_decision === body.rollout_decision,
    };
    if (body.rollout_decision === "variant") {
      checks["rollout_variant_matches"] = after.rollout_variant === body.rollout_variant;
      checks["variant_weight_100"] = (fs?.multivariate_feature_state_values ?? []).some(
        (w) => w.multivariate_feature_option === body.rollout_variant && w.percentage_allocation === 100,
      );
    }
    let sdk: unknown = null;
    if (sdkCheck) {
      try {
        sdk = await sdkCheck(after.feature.name);
      } catch (err) {
        sdk = { error: (err as Error).message };
      }
    }
    const reads = Array.isArray(sdk) ? (sdk as Array<{ value: string | null }>) : null;
    if (reads && reads.length > 0 && p.after.value !== null && p.after.serves.startsWith("every identity")) {
      checks["new_identities_get_rollout"] = reads.every((r) => r.value === p.after.value);
    }
    const verified = Object.values(checks).every(Boolean);
    const key = after.rollout_variant === null ? null : keyOf(after.rollout_variant);
    const served = reads ? [...new Set(reads.map((r) => r.value ?? "no value"))] : [];
    const summary = [
      `${verified ? "APPLIED" : "SENT, BUT FLAGSMITH DOES NOT READ BACK AS PROPOSED"}: experiment ${after.id} is ${after.status} with rollout ${after.rollout_decision}${key ? ` (${key})` : ""}. Approved by ${approval.approver} (${approval.via}) at ${approval.approved_at}.`,
      `Sent: ${p.request.method} ${p.request.url} ${JSON.stringify(body)}`,
      `Flag ${after.feature.name} now: own value ${policyLabel(fs?.feature_state_value ?? null) ?? "none"}, variant weights ${JSON.stringify(weights)}${
        reads ? `; ${reads.length} new identities read through the SDK got ${served.join(", ")}` : ""
      }.`,
      `Checks: ${Object.entries(checks)
        .map(([k, v]) => `${k} ${v ? "yes" : "NO"}`)
        .join(", ")}.`,
    ].join("\n");
    const receipt = {
      proposal_id: proposalId,
      proposal_sha256: stored.proposal_sha256,
      summary,
      approval,
      sent: p.request,
      flagsmith_answer: {
        status: (response as { status?: unknown } | null)?.status ?? null,
        rollout_decision: (response as { rollout_decision?: unknown } | null)?.rollout_decision ?? null,
        rollout_variant: (response as { rollout_variant?: unknown } | null)?.rollout_variant ?? null,
      },
      experiment_after: {
        status: after.status,
        rollout_decision: after.rollout_decision,
        rollout_variant: after.rollout_variant,
        rollout_variant_key: key,
        ended_at: after.ended_at,
      },
      flag_after: {
        flag: after.feature.name,
        enabled: fs?.enabled ?? null,
        own_value: policyLabel(fs?.feature_state_value ?? null),
        variant_weights: weights,
      },
      sdk_check: sdk,
      checks,
      verified,
    };
    const rec = this.state.log("rollout_applied", receipt);
    return { ...receipt, audit: { seq: rec.seq, hash: rec.hash, log: this.state.ledger.path } };
  }
}

/** The proposal as a person reads it before approving. */
export function renderProposal(stored: StoredProposal): string {
  const p = stored.proposal;
  const e = p.experiment;
  const lines = [
    `Rollout proposal ${stored.proposal_id}`,
    "",
    p.summary,
    "",
    "Details",
    `  proposal    sha256 ${stored.proposal_sha256}, written ${p.created_at}`,
    `  experiment  ${e.id} "${e.name}" on flag ${e.feature} (${e.status} when proposed)`,
    `  Flagsmith   ${e.admin_api} (environment ${e.environment_ref})`,
    `  rule        ${p.rule.file}${p.rule.name ? ` "${p.rule.name}"` : ""}, sha256 ${p.rule.sha256}`,
    `              registered ${p.rule.registered.ts} (audit seq ${p.rule.registered.seq}) while the experiment was ${p.rule.registered.experiment_status}`,
    `  results     as of ${p.results.as_of ?? "unknown"}, raw answer sha256 ${p.results.sha256}`,
    `  request     ${p.request.method} ${p.request.url}`,
    `              ${JSON.stringify(p.request.body)}`,
    `  afterwards  ${p.after.serves}`,
  ];
  return lines.join("\n");
}
