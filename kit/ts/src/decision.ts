/**
 * A written decision rule applied to a Flagsmith experiment's results.
 *
 * The rule is a JSON file fixed before the experiment starts. Its SHA-256 is what gets registered,
 * so the bytes of the file are the rule: `parseDecisionRule` reads them and `ruleSha256` hashes
 * them. Three conditions, all of which must hold to ship the treatment:
 *
 * 1. primary: Flagsmith's chance to beat control on the primary metric is at least a bar;
 * 2. guardrail: the posterior probability that the guardrail metric got no worse than a margin is
 *    at least a bar (Beta posteriors for an occurrence metric, a normal approximation for a mean);
 * 3. no guardrail loss: Flagsmith's chance to beat control on the guardrail metric is not below
 *    the "losing" line.
 *
 * Otherwise the rule keeps control. Nothing here talks to Flagsmith.
 */

import { sha256Hex } from "./ledger.js";

export class DecisionRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecisionRuleError";
  }
}

export interface DecisionRule {
  forkbill_rule: 1;
  name: string | null;
  control: string;
  treatment: string;
  primary: { metric: string; min_chance_to_win: number };
  guardrail: { metric: string; margin: number; min_probability: number; prior: [number, number] };
  no_guardrail_loss: { metric: string; losing_below: number };
}

const RULE_FORMAT = `{
  "forkbill_rule": 1,
  "name": "optional label",
  "control": "control",
  "treatment": "<variant key that may ship>",
  "primary": { "metric": "task_cost", "min_chance_to_win": 0.95 },
  "guardrail": { "metric": "task_solved", "margin": 0.2, "min_probability": 0.9, "prior": [1, 1] },
  "no_guardrail_loss": { "metric": "task_solved", "losing_below": 0.05 }
}`;

export const DECISION_RULE_FORMAT = RULE_FORMAT;

type Obj = Record<string, unknown>;

function object(v: unknown, where: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new DecisionRuleError(`${where} must be an object`);
  return v as Obj;
}

function only(o: Obj, where: string, allowed: string[]): void {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) throw new DecisionRuleError(`${where}.${k} is not a field of a decision rule`);
  }
}

function text(o: Obj, key: string, where: string): string {
  const v = o[key];
  if (typeof v !== "string" || v.trim() === "") throw new DecisionRuleError(`${where}.${key} must be a non-empty string`);
  return v;
}

function probability(o: Obj, key: string, where: string): number {
  const v = o[key];
  if (typeof v !== "number" || !(v > 0 && v < 1)) throw new DecisionRuleError(`${where}.${key} must be a number between 0 and 1`);
  return v;
}

/** Read a rule file's text. Unknown fields are refused, so a typo cannot silently drop a condition. */
export function parseDecisionRule(source: string): DecisionRule {
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch (err) {
    throw new DecisionRuleError(`the rule is not JSON: ${(err as Error).message}`);
  }
  const r = object(raw, "rule");
  only(r, "rule", ["forkbill_rule", "name", "control", "treatment", "primary", "guardrail", "no_guardrail_loss", "$comment"]);
  if (r["forkbill_rule"] !== 1) throw new DecisionRuleError("rule.forkbill_rule must be 1");
  const name = r["name"] === undefined ? null : text(r, "name", "rule");
  const control = r["control"] === undefined ? "control" : text(r, "control", "rule");
  const treatment = text(r, "treatment", "rule");
  if (treatment === control) throw new DecisionRuleError("rule.treatment must differ from rule.control");

  const p = object(r["primary"], "rule.primary");
  only(p, "rule.primary", ["metric", "min_chance_to_win"]);
  const g = object(r["guardrail"], "rule.guardrail");
  only(g, "rule.guardrail", ["metric", "margin", "min_probability", "prior"]);
  const margin = g["margin"];
  if (typeof margin !== "number" || !(margin >= 0) || !Number.isFinite(margin)) {
    throw new DecisionRuleError("rule.guardrail.margin must be a number of at least 0");
  }
  let prior: [number, number] = [1, 1];
  if (g["prior"] !== undefined) {
    const pr = g["prior"];
    if (!Array.isArray(pr) || pr.length !== 2 || !pr.every((x) => typeof x === "number" && x > 0 && Number.isFinite(x))) {
      throw new DecisionRuleError("rule.guardrail.prior must be [alpha, beta], two positive numbers");
    }
    prior = [pr[0] as number, pr[1] as number];
  }
  const l = object(r["no_guardrail_loss"], "rule.no_guardrail_loss");
  only(l, "rule.no_guardrail_loss", ["metric", "losing_below"]);
  return {
    forkbill_rule: 1,
    name,
    control,
    treatment,
    primary: { metric: text(p, "metric", "rule.primary"), min_chance_to_win: probability(p, "min_chance_to_win", "rule.primary") },
    guardrail: {
      metric: text(g, "metric", "rule.guardrail"),
      margin,
      min_probability: probability(g, "min_probability", "rule.guardrail"),
      prior,
    },
    no_guardrail_loss: {
      metric: l["metric"] === undefined ? text(g, "metric", "rule.guardrail") : text(l, "metric", "rule.no_guardrail_loss"),
      losing_below: probability(l, "losing_below", "rule.no_guardrail_loss"),
    },
  };
}

/** The SHA-256 of the rule file's bytes: the value that is registered and checked. */
export function ruleSha256(bytes: string | Uint8Array): string {
  return sha256Hex(bytes);
}

// Results -------------------------------------------------------------------------------------

export interface MetricInfo {
  name: string;
  aggregation: string | null;
  direction: string | null;
}

export interface VariantStats {
  n: number;
  sum: number;
  mean: number | null;
  sd: number | null;
}

export interface Inference {
  chance_to_win: number;
  lift: number;
  ci_low: number;
  ci_high: number;
}

export interface MetricSummary {
  metric_id: number;
  name: string | null;
  aggregation: string | null;
  direction: string | null;
  variants: Record<string, VariantStats>;
  /** Flagsmith's inference for each variant against control; null where it gave none. */
  inference: Record<string, Inference | null>;
}

export interface ResultsSummary {
  as_of: string | null;
  refresh_requested_at: string | null;
  is_final: boolean | null;
  srm_p_value: number | null;
  /** New identities per variant, summed over the exposures time series. */
  exposures: Record<string, number>;
  metrics: MetricSummary[];
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/**
 * The compact form of a results response (`GET .../experiments/<id>/results/`):
 * `results.payload.metrics[] = {metric_id, variants: {key: {n, sum, sum_squares}}, inference:
 * {key: {lift, ci_low, ci_high, chance_to_win}}}` and `results.payload.srm_p_value`. The response
 * names metrics by id only, so `metrics` maps ids to names (the experiment's own `metrics` list
 * has both).
 */
export function summarizeResults(raw: unknown, metrics: Record<number, MetricInfo>): ResultsSummary {
  const results = (raw as { results?: unknown } | null)?.results;
  if (results === null || results === undefined) {
    throw new DecisionRuleError("Flagsmith has no results for this experiment yet (results is null): refresh them first");
  }
  const r = results as Obj;
  const payload = r["payload"] as Obj | undefined;
  if (typeof payload !== "object" || payload === null || !Array.isArray(payload["metrics"])) {
    throw new DecisionRuleError("the results response has no payload.metrics list");
  }
  const exposures: Record<string, number> = {};
  const points = ((payload["exposures_timeseries"] as Obj | undefined)?.["points"] ?? []) as Obj[];
  for (const p of points) {
    for (const [k, v] of Object.entries((p["new_identities"] ?? {}) as Obj)) exposures[k] = (exposures[k] ?? 0) + (num(v) ?? 0);
  }
  const out: MetricSummary[] = [];
  for (const m of payload["metrics"] as Obj[]) {
    const id = Number(m["metric_id"]);
    const info = metrics[id];
    const variants: Record<string, VariantStats> = {};
    for (const [key, v] of Object.entries((m["variants"] ?? {}) as Record<string, Obj>)) {
      const n = num(v["n"]) ?? 0;
      const sum = num(v["sum"]) ?? 0;
      const sq = num(v["sum_squares"]);
      const mean = n > 0 ? sum / n : null;
      const variance = n > 1 && sq !== null && mean !== null ? Math.max(0, (sq - n * mean * mean) / (n - 1)) : null;
      variants[key] = { n, sum, mean, sd: variance === null ? null : Math.sqrt(variance) };
    }
    const inference: Record<string, Inference | null> = {};
    for (const [key, v] of Object.entries((m["inference"] ?? {}) as Record<string, Obj | null>)) {
      const ctw = num(v?.["chance_to_win"]);
      inference[key] =
        v && ctw !== null
          ? { chance_to_win: ctw, lift: num(v["lift"]) ?? NaN, ci_low: num(v["ci_low"]) ?? NaN, ci_high: num(v["ci_high"]) ?? NaN }
          : null;
    }
    out.push({
      metric_id: id,
      name: info?.name ?? null,
      aggregation: info?.aggregation ?? null,
      direction: info?.direction ?? null,
      variants,
      inference,
    });
  }
  return {
    as_of: typeof r["as_of"] === "string" ? r["as_of"] : null,
    refresh_requested_at: typeof r["refresh_requested_at"] === "string" ? r["refresh_requested_at"] : null,
    is_final: typeof r["is_final"] === "boolean" ? r["is_final"] : null,
    srm_p_value: num(payload["srm_p_value"]),
    exposures,
    metrics: out,
  };
}

// Posterior probabilities -----------------------------------------------------------------------

const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059,
  12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
];

function lnGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - lnGamma(1 - x);
  x -= 1;
  let a = LANCZOS[0]!;
  const t = x + 7.5;
  for (let i = 1; i < 9; i++) a += LANCZOS[i]! / (x + i);
  return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(a);
}

function betacf(a: number, b: number, x: number): number {
  const TINY = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < TINY) d = TINY;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= 500; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a + m2 - 1) * (a + m2));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + m2 + 1));
    d = 1 + aa * d;
    if (Math.abs(d) < TINY) d = TINY;
    c = 1 + aa / c;
    if (Math.abs(c) < TINY) c = TINY;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < 1e-14) break;
  }
  return h;
}

/** The regularised incomplete beta function I_x(a, b): the Beta(a, b) CDF at x. */
export function betaCdf(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  return x < (a + 1) / (a + b + 2) ? (front * betacf(a, b, x)) / a : 1 - (front * betacf(b, a, 1 - x)) / b;
}

function betaPdf(x: number, a: number, b: number): number {
  if (x <= 0 || x >= 1) return 0;
  return Math.exp(lnGamma(a + b) - lnGamma(a) - lnGamma(b) + (a - 1) * Math.log(x) + (b - 1) * Math.log(1 - x));
}

/**
 * P(p_t - p_c > -margin) for independent p_c ~ Beta(ac, bc) and p_t ~ Beta(at, bt), by Simpson's
 * rule over p_c: the integral of f_c(x) * (1 - F_t(x - margin)). Deterministic, to about 1e-6.
 */
export function probDeltaAbove(ac: number, bc: number, at: number, bt: number, margin: number): number {
  const mean = ac / (ac + bc);
  const sd = Math.sqrt((ac * bc) / ((ac + bc) ** 2 * (ac + bc + 1)));
  const lo = Math.max(0, mean - 14 * sd);
  const hi = Math.min(1, mean + 14 * sd);
  const steps = 4000;
  const h = (hi - lo) / steps;
  let total = 0;
  for (let i = 0; i <= steps; i++) {
    const x = lo + i * h;
    const w = i === 0 || i === steps ? 1 : i % 2 === 1 ? 4 : 2;
    total += w * betaPdf(x, ac, bc) * (1 - betaCdf(x - margin, at, bt));
  }
  return Math.min(1, Math.max(0, (total * h) / 3));
}

function normalCdf(z: number): number {
  // Abramowitz and Stegun 7.1.26 on erf, enough for a decision bar.
  const t = 1 / (1 + 0.3275911 * (Math.abs(z) / Math.SQRT2));
  const y =
    1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(z * z) / 2);
  return z >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

// Evaluation ----------------------------------------------------------------------------------

export type ConditionId = "primary" | "guardrail" | "no_guardrail_loss";

export interface ConditionResult {
  id: ConditionId;
  metric: string;
  passed: boolean;
  value: number | null;
  bar: number;
  /** "at_least" for the primary and guardrail bars, "not_below" for the losing line. */
  comparison: "at_least" | "not_below";
  reason: string;
}

export interface RuleEvaluation {
  /** ship: every condition holds and the treatment is rolled out. keep: control stays. */
  outcome: "ship" | "keep";
  /** The variant key the rule rolls out: the treatment, or the control key. */
  rollout: string;
  conditions: ConditionResult[];
  reason: string;
}

const f3 = (x: number): string => x.toFixed(3);

function findMetric(summary: ResultsSummary, name: string): MetricSummary {
  const m = summary.metrics.find((x) => x.name === name);
  if (!m) {
    const known = summary.metrics.map((x) => x.name ?? `id ${x.metric_id}`).join(", ");
    throw new DecisionRuleError(`the results have no metric named ${name} (they have ${known})`);
  }
  return m;
}

function chanceCondition(
  id: ConditionId,
  m: MetricSummary,
  rule: DecisionRule,
  bar: number,
  comparison: "at_least" | "not_below",
): ConditionResult {
  const inf = m.inference[rule.treatment] ?? null;
  const name = m.name ?? String(m.metric_id);
  if (inf === null) {
    return {
      id,
      metric: name,
      passed: false,
      value: null,
      bar,
      comparison,
      reason: `Flagsmith gave no chance to win for ${rule.treatment} on ${name} (not enough data yet), so the condition cannot hold`,
    };
  }
  const v = inf.chance_to_win;
  const passed = v >= bar;
  const words =
    comparison === "at_least"
      ? passed
        ? `is at least the bar ${bar}`
        : `is below the bar ${bar}`
      : passed
        ? `is not below the losing line ${bar}`
        : `is below the losing line ${bar}: Flagsmith reports ${rule.treatment} as losing`;
  return { id, metric: name, passed, value: v, bar, comparison, reason: `chance to beat control on ${name} ${f3(v)} ${words}` };
}

function guardrailCondition(m: MetricSummary, rule: DecisionRule): ConditionResult {
  const g = rule.guardrail;
  const name = m.name ?? String(m.metric_id);
  const c = m.variants[rule.control];
  const t = m.variants[rule.treatment];
  const base = { id: "guardrail" as const, metric: name, bar: g.min_probability, comparison: "at_least" as const };
  if (!c || !t || c.n === 0 || t.n === 0) {
    return { ...base, passed: false, value: null, reason: `no identities in ${!c || c.n === 0 ? rule.control : rule.treatment} on ${name} yet` };
  }
  let p: number;
  let how: string;
  if (m.aggregation === "occurrence") {
    const [a0, b0] = g.prior;
    const sc = Math.min(c.sum, c.n);
    const st = Math.min(t.sum, t.n);
    p = probDeltaAbove(a0 + sc, b0 + c.n - sc, a0 + st, b0 + t.n - st, g.margin);
    how = `P(${rule.treatment} rate - ${rule.control} rate > -${g.margin}) under Beta(${a0},${b0}) priors, from ${st}/${t.n} and ${sc}/${c.n}`;
  } else {
    if (c.sd === null || t.sd === null || c.mean === null || t.mean === null) {
      return { ...base, passed: false, value: null, reason: `${name} needs at least two identities per arm for a variance` };
    }
    const se = Math.sqrt((c.sd * c.sd) / c.n + (t.sd * t.sd) / t.n);
    const diff = t.mean - c.mean;
    const lowerIsBetter = m.direction === "down";
    // For a metric where lower is better, "no worse than the margin" is diff < +margin.
    p = se === 0 ? (lowerIsBetter ? Number(diff < g.margin) : Number(diff > -g.margin)) : lowerIsBetter ? normalCdf((g.margin - diff) / se) : normalCdf((diff + g.margin) / se);
    how = lowerIsBetter
      ? `P(${rule.treatment} mean - ${rule.control} mean < ${g.margin}), normal approximation`
      : `P(${rule.treatment} mean - ${rule.control} mean > -${g.margin}), normal approximation`;
  }
  const passed = p >= g.min_probability;
  return { ...base, passed, value: p, reason: `${how} = ${f3(p)}, ${passed ? "at least" : "below"} the bar ${g.min_probability}` };
}

/** Apply the rule to a results summary. Throws only when a metric the rule names is missing. */
export function evaluateDecisionRule(rule: DecisionRule, summary: ResultsSummary): RuleEvaluation {
  const conditions = [
    chanceCondition("primary", findMetric(summary, rule.primary.metric), rule, rule.primary.min_chance_to_win, "at_least"),
    guardrailCondition(findMetric(summary, rule.guardrail.metric), rule),
    chanceCondition("no_guardrail_loss", findMetric(summary, rule.no_guardrail_loss.metric), rule, rule.no_guardrail_loss.losing_below, "not_below"),
  ];
  const failed = conditions.filter((c) => !c.passed);
  const outcome = failed.length === 0 ? "ship" : "keep";
  const reason =
    outcome === "ship"
      ? `all three conditions hold, so the rule ships ${rule.treatment}`
      : `${failed.length} of 3 conditions fail (${failed.map((c) => c.id).join(", ")}), so the rule keeps ${rule.control}`;
  return { outcome, rollout: outcome === "ship" ? rule.treatment : rule.control, conditions, reason };
}
