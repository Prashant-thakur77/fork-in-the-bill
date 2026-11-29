/**
 * Approval-gated flag changes: turn a feature on or off in one environment, set its value, or set
 * a multivariate flag's variant weights, with a person in the middle.
 *
 * - `propose` reads the feature and its environment state from Flagsmith's Admin API and writes a
 *   proposal: the state now, the exact request, and what will be served afterwards. Nothing is
 *   sent to Flagsmith.
 * - A person runs `forkbill-mcp approve <fc-id>` at a terminal (approve.ts); for an environment
 *   named in FORKBILL_PROTECTED_ENVIRONMENTS they also type the environment's name.
 * - `apply` refuses unless that approval verifies for exactly this proposal and the flag still
 *   reads as it did when the proposal was written; then it sends the one request, reads the flag
 *   back and returns a receipt with checks.
 *
 * Proposals, approvals and the hash-chained audit log are the rollout tools' own (rollout.ts).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { canonicalJson, sha256Hex, verifyLedger, type LedgerRecord } from "forkbill";

import { environmentDefault, type AdminApi, type FeatureState } from "./admin.js";
import { approvalProblem, environmentRef, RolloutRefusal, type RolloutState } from "./rollout.js";

export interface FlagChangeInput {
  /** The feature's name in the project. */
  feature: string;
  enabled?: boolean | undefined;
  /** The environment's own value for the feature. */
  value?: string | number | boolean | undefined;
  /** Variant key to percentage, for a multivariate feature. The rest goes to the flag's own value. */
  weights?: Record<string, number> | undefined;
  /** Why, in the caller's words; shown to the approver. */
  reason?: string | undefined;
}

export interface FlagView {
  enabled: boolean | null;
  value: string | number | boolean | null;
  /** Variant key to percentage. */
  weights: Record<string, number>;
}

export interface FlagChangeProposal {
  forkbill_flag_change: 1;
  created_at: string;
  environment: { ref: string; name: string; protected: boolean; admin_api: string };
  feature: { id: number; name: string; type: string | null };
  feature_state_id: number;
  before: FlagView;
  after: FlagView;
  request: { method: "PATCH"; url: string; body: Record<string, unknown> };
  reason: string | null;
  summary: string;
}

export interface StoredFlagChange {
  proposal_id: string;
  proposal_sha256: string;
  proposal: FlagChangeProposal;
}

interface Option {
  id: number;
  key: string | null;
}

interface FeatureInfo {
  id: number;
  name: string;
  type: string | null;
  options: Option[];
}

export const FLAG_CHANGE_ID = /^fc-[0-9a-f]{16}$/;

export function flagChangeId(proposal: FlagChangeProposal): { id: string; sha256: string } {
  const sha256 = sha256Hex(canonicalJson(proposal));
  return { id: `fc-${sha256.slice(0, 16)}`, sha256 };
}

const shownValue = (v: unknown): string => {
  if (v === null || v === undefined) return "none";
  const s = typeof v === "string" ? v : JSON.stringify(v);
  try {
    const parsed = JSON.parse(s) as { policy?: unknown };
    if (parsed && typeof parsed.policy === "string") return `policy ${parsed.policy}`;
  } catch {
    // not JSON
  }
  return s.length > 80 ? `${s.slice(0, 77)}...` : s;
};

const describe = (v: FlagView): string =>
  `${v.enabled === null ? "?" : v.enabled ? "on" : "off"}, value ${shownValue(v.value)}${Object.keys(v.weights).length ? `, weights ${JSON.stringify(v.weights)}` : ""}`;

const sameView = (a: FlagView, b: FlagView): boolean => canonicalJson(a) === canonicalJson(b);

export interface FlagChangeOptions {
  admin: AdminApi;
  environment: string;
  state: RolloutState;
  now: () => Date;
  /** Environment names that need their name typed at approval, compared without case. */
  protectedEnvironments: string[];
}

export class FlagChanges {
  constructor(private readonly opts: FlagChangeOptions) {}

  private get ref(): string {
    return environmentRef(this.opts.environment);
  }

  private shown(path: string): string {
    return `${this.opts.admin.base}${path.split(this.opts.environment).join("{environment}")}`;
  }

  private async environmentInfo(): Promise<{ name: string; project: number; versioned: boolean }> {
    const raw = (await this.opts.admin.request("GET", `environments/${this.opts.environment}/`)) as Record<string, unknown> | null;
    if (!raw || typeof raw["project"] !== "number") throw new RolloutRefusal("Flagsmith's environment answer has no project id");
    return { name: String(raw["name"] ?? ""), project: raw["project"], versioned: raw["use_v2_feature_versioning"] === true };
  }

  private async feature(project: number, name: string): Promise<FeatureInfo> {
    const raw = (await this.opts.admin.request("GET", `projects/${project}/features/?search=${encodeURIComponent(name)}`)) as
      | { results?: Array<Record<string, unknown>> }
      | Array<Record<string, unknown>>
      | null;
    const list = Array.isArray(raw) ? raw : (raw?.results ?? []);
    const f = list.find((x) => x["name"] === name);
    if (!f) throw new RolloutRefusal(`the project has no feature named ${name}`);
    const options = (Array.isArray(f["multivariate_options"]) ? f["multivariate_options"] : []) as Array<Record<string, unknown>>;
    return {
      id: Number(f["id"]),
      name,
      type: typeof f["type"] === "string" ? f["type"] : null,
      options: options.map((o) => ({ id: Number(o["id"]), key: typeof o["key"] === "string" ? o["key"] : null })),
    };
  }

  private async state(feature: FeatureInfo): Promise<{ fs: FeatureState; view: FlagView }> {
    const fs = environmentDefault(await this.opts.admin.request("GET", `environments/${this.opts.environment}/featurestates/?feature=${feature.id}`));
    if (!fs) throw new RolloutRefusal(`feature ${feature.name} has no environment-level state in this environment`);
    const keyOf = (option: number): string => feature.options.find((o) => o.id === option)?.key ?? `option ${option}`;
    const weights: Record<string, number> = {};
    for (const w of fs.multivariate_feature_state_values ?? []) weights[keyOf(w.multivariate_feature_option)] = w.percentage_allocation;
    const value = fs.feature_state_value;
    return {
      fs,
      view: { enabled: fs.enabled, value: value === undefined ? null : (value as string | number | boolean | null), weights },
    };
  }

  private isProtected(name: string): boolean {
    return this.opts.protectedEnvironments.some((p) => p.toLowerCase() === name.toLowerCase());
  }

  /** Write a proposal for one change to one feature's environment state. Sends nothing. */
  async propose(input: FlagChangeInput): Promise<{ stored: StoredFlagChange; file: string; audit: { seq: number; hash: string } }> {
    if (input.enabled === undefined && input.value === undefined && input.weights === undefined) {
      throw new RolloutRefusal("say what to change: enabled, value or weights");
    }
    const env = await this.environmentInfo();
    if (env.versioned) {
      throw new RolloutRefusal(
        `environment ${env.name} uses Flagsmith's feature versioning (v2): a change there is a new feature version, which this tool does not create; change it in Flagsmith's dashboard or with the Flagsmith CLI`,
      );
    }
    const feature = await this.feature(env.project, input.feature);
    const { fs, view: before } = await this.state(feature);
    const body: Record<string, unknown> = {};
    const after: FlagView = structuredClone(before);
    if (input.enabled !== undefined) {
      body["enabled"] = input.enabled;
      after.enabled = input.enabled;
    }
    if (input.value !== undefined) {
      body["feature_state_value"] = input.value;
      after.value = input.value;
    }
    if (input.weights !== undefined) {
      if (feature.options.length === 0) throw new RolloutRefusal(`${feature.name} has no variants, so it has no weights to set`);
      let total = 0;
      for (const [key, pct] of Object.entries(input.weights)) {
        if (!feature.options.some((o) => o.key === key)) {
          throw new RolloutRefusal(`${key} is not a variant of ${feature.name} (variants: ${feature.options.map((o) => o.key ?? o.id).join(", ")})`);
        }
        if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new RolloutRefusal(`the weight for ${key} must be a whole percentage from 0 to 100`);
        total += pct;
      }
      if (total > 100) throw new RolloutRefusal(`the weights add up to ${total}%, more than 100%`);
      body["multivariate_feature_state_values"] = feature.options.map((o) => {
        const existing = (fs.multivariate_feature_state_values ?? []).find((w) => w.multivariate_feature_option === o.id) as
          | { id?: number; multivariate_feature_option: number; percentage_allocation: number }
          | undefined;
        const pct = o.key !== null && o.key in input.weights! ? input.weights![o.key]! : (existing?.percentage_allocation ?? 0);
        after.weights[o.key ?? `option ${o.id}`] = pct;
        return { ...(existing?.id !== undefined ? { id: existing.id } : {}), multivariate_feature_option: o.id, percentage_allocation: pct };
      });
    }
    if (sameView(before, after)) throw new RolloutRefusal(`${feature.name} already reads ${describe(before)}; there is nothing to change`);
    const isProtected = this.isProtected(env.name);
    const path = `environments/${this.opts.environment}/featurestates/${fs.id}/`;
    const summary = [
      `CHANGE ${feature.name} in environment ${env.name}${isProtected ? " (protected)" : ""}: ${describe(before)} -> ${describe(after)}.`,
      ...(input.reason ? [`Why: ${input.reason}`] : []),
      `Every identity without an override then gets: ${after.enabled ? "the flag on" : "the flag off"}${
        Object.values(after.weights).some((w) => w > 0) ? `, split ${JSON.stringify(after.weights)} with the rest on the flag's own value` : `, value ${shownValue(after.value)}`
      }.`,
      isProtected
        ? `Nothing has been sent to Flagsmith. ${env.name} is a protected environment: approving needs the word approve and then the environment's name.`
        : "Nothing has been sent to Flagsmith. It changes only when a person approves this proposal.",
    ].join("\n");
    const proposal: FlagChangeProposal = {
      forkbill_flag_change: 1,
      created_at: this.opts.now().toISOString(),
      environment: { ref: this.ref, name: env.name, protected: isProtected, admin_api: this.opts.admin.base },
      feature: { id: feature.id, name: feature.name, type: feature.type },
      feature_state_id: fs.id,
      before,
      after,
      request: { method: "PATCH", url: this.shown(path), body },
      reason: input.reason ?? null,
      summary,
    };
    const { id, sha256 } = flagChangeId(proposal);
    const stored: StoredFlagChange = { proposal_id: id, proposal_sha256: sha256, proposal };
    const file = this.opts.state.path("proposals", `${id}.json`);
    this.opts.state.saveProposal(stored);
    const rec = this.opts.state.log("flag_change_proposed", {
      proposal_id: id,
      proposal_sha256: sha256,
      environment_ref: this.ref,
      environment_protected: isProtected,
      feature: feature.name,
      before,
      after,
      request: proposal.request,
    });
    return { stored, file, audit: { seq: rec.seq, hash: rec.hash } };
  }

  /** Send the approved change, read the flag back and log a receipt. */
  async apply(
    id: string,
    secret: string | null,
    sdkCheck?: (flag: string) => Promise<Array<{ identity: string; enabled: boolean; value: string | null }>>,
  ): Promise<Record<string, unknown> & { verified: boolean; summary: string }> {
    const stored = loadFlagChange(this.opts.state, id);
    const p = stored.proposal;
    const refuse = (reason: string): never => {
      this.opts.state.log("apply_refused", { proposal_id: id, reason });
      throw new RolloutRefusal(reason);
    };
    const done = this.opts.state.events("flag_change_applied").find((r) => r.payload["proposal_id"] === id);
    if (done) refuse(`proposal ${id} was already applied (audit seq ${done.seq}); an approval is good for one apply`);
    if (p.environment.ref !== this.ref) refuse(`proposal ${id} is for environment ${p.environment.ref}, but this server is configured for ${this.ref}`);
    const chain = verifyLedger(this.opts.state.ledger.path);
    if (!chain.ok) refuse(`the audit log does not verify (${chain.errors[0]}); nothing is applied from a log that was edited`);
    const approval = this.opts.state.loadApproval(id);
    if (approval === null) refuse(`nobody has approved proposal ${id} yet`);
    if (secret === null) refuse("this server has no approval secret (FORKBILL_APPROVAL_SECRET), so it cannot check the approval file");
    const problem = approvalProblem(stored, approval, secret!, this.opts.now());
    if (problem !== null) refuse(problem);
    const env = await this.environmentInfo();
    if (!p.environment.protected && this.isProtected(env.name)) {
      refuse(`environment ${env.name} became protected after proposal ${id} was written; propose the change again so that approving it asks for the environment's name`);
    }
    const feature = await this.feature(env.project, p.feature.name);
    const { fs, view: now } = await this.state(feature);
    if (fs.id !== p.feature_state_id || !sameView(now, p.before)) {
      refuse(`${p.feature.name} changed after the proposal was written: it now reads ${describe(now)}, not ${describe(p.before)}; nothing was sent, propose again`);
    }
    const path = `environments/${this.opts.environment}/featurestates/${fs.id}/`;
    try {
      await this.opts.admin.request("PATCH", path, p.request.body);
    } catch (err) {
      this.opts.state.log("apply_failed", { proposal_id: id, error: (err as Error).message });
      throw err;
    }
    const { view: readBack } = await this.state(feature);
    const checks: Record<string, boolean> = {
      enabled_matches: readBack.enabled === p.after.enabled,
      value_matches: canonicalJson(readBack.value) === canonicalJson(p.after.value),
      weights_match: canonicalJson(readBack.weights) === canonicalJson(p.after.weights),
    };
    let sdk: unknown = null;
    if (sdkCheck) {
      try {
        const reads = await sdkCheck(p.feature.name);
        sdk = reads;
        if (Object.values(p.after.weights).every((w) => w === 0)) {
          checks["new_identities_get_change"] = reads.length > 0 && reads.every((r) => r.enabled === p.after.enabled);
        }
      } catch (err) {
        sdk = { error: (err as Error).message };
      }
    }
    const verified = Object.values(checks).every(Boolean);
    const a = approval as { approver: string; approved_at: string; expires_at: string };
    const summary = [
      `${verified ? "APPLIED" : "SENT, BUT FLAGSMITH DOES NOT READ BACK AS PROPOSED"}: ${p.feature.name} in ${p.environment.name} now reads ${describe(readBack)}. Approved by ${a.approver} (tty) at ${a.approved_at}.`,
      `Sent: ${p.request.method} ${p.request.url} ${JSON.stringify(p.request.body)}`,
      `Checks: ${Object.entries(checks)
        .map(([k, v]) => `${k} ${v ? "yes" : "NO"}`)
        .join(", ")}.`,
    ].join("\n");
    const receipt = {
      proposal_id: id,
      proposal_sha256: stored.proposal_sha256,
      summary,
      approval: { approver: a.approver, via: "tty", approved_at: a.approved_at, expires_at: a.expires_at, evidence: `sha256:${sha256Hex(canonicalJson(approval))}` },
      sent: p.request,
      before: p.before,
      flag_after: readBack,
      sdk_check: sdk,
      checks,
      verified,
    };
    const rec: LedgerRecord = this.opts.state.log("flag_change_applied", receipt);
    return { ...receipt, audit: { seq: rec.seq, hash: rec.hash, log: this.opts.state.ledger.path } };
  }
}

/** A flag-change proposal, checked against its own id and hash and the audit log. */
export function loadFlagChange(state: RolloutState, id: string): StoredFlagChange {
  if (!FLAG_CHANGE_ID.test(id)) throw new RolloutRefusal(`${id} is not a flag-change proposal id (fc- and 16 hex digits)`);
  const file = join(state.dir, "proposals", `${id}.json`);
  if (!existsSync(file)) throw new RolloutRefusal(`no proposal ${id} in ${join(state.dir, "proposals")}`);
  const stored = JSON.parse(readFileSync(file, "utf8")) as StoredFlagChange;
  const check = flagChangeId(stored.proposal);
  if (check.id !== id || check.sha256 !== stored.proposal_sha256 || stored.proposal_id !== id) {
    throw new RolloutRefusal(`proposal ${id} was changed after it was written: its content hashes to ${check.sha256}`);
  }
  const logged = state.events("flag_change_proposed").find((r) => r.payload["proposal_id"] === id);
  if (!logged || logged.payload["proposal_sha256"] !== check.sha256) throw new RolloutRefusal(`proposal ${id} is not in the audit log with this content`);
  return stored;
}

/** The flag-change proposal as a person reads it before approving. */
export function renderFlagChange(stored: StoredFlagChange): string {
  const p = stored.proposal;
  return [
    `Flag change proposal ${stored.proposal_id}`,
    "",
    p.summary,
    "",
    "Details",
    `  proposal     sha256 ${stored.proposal_sha256}, written ${p.created_at}`,
    `  feature      ${p.feature.name} (id ${p.feature.id}${p.feature.type ? `, ${p.feature.type}` : ""}), environment state ${p.feature_state_id}`,
    `  environment  ${p.environment.name}${p.environment.protected ? " (PROTECTED)" : ""} at ${p.environment.admin_api} (${p.environment.ref})`,
    `  before       ${describe(p.before)}`,
    `  after        ${describe(p.after)}`,
    `  request      ${p.request.method} ${p.request.url}`,
    `               ${JSON.stringify(p.request.body)}`,
  ].join("\n");
}
