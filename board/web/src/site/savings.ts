import type { Numbers } from "./data";

// The savings calculator's arithmetic. Everything measured comes from experiment 1's block of
// analysis/out/numbers.json (dollars per task in each lane of each arm, and each arm's solve
// rate); the list prices and the cache price ratios come from harness/pricing.json; the token
// mix comes from the study's own call records. With the default inputs the result is exactly
// experiment 1's cost per solved task. It is a projection, never a measurement.

export interface Price {
  /** USD per million input tokens. */
  input: number;
  /** USD per million output tokens. */
  output: number;
}

export interface SavingsBasis {
  /** Mean dollars per analysed task, by lane, frontier model everywhere. */
  control: { planner: number; worker: number; solveRate: number };
  /** The same with the worker lane on the small model. */
  lanes: { planner: number; worker: number; solveRate: number };
  prices: { frontier: Price; small: Price };
  models: { frontier: string; small: string };
  /**
   * The study's token mix, as two weights: input-side tokens counted in input-price units
   * (cache writes and reads at their list ratio to the input price) and output tokens.
   */
  mix: { inputSide: number; output: number };
}

export interface SavingsInput {
  /** Bugs fixed (solved tasks) per month. */
  bugs: number;
  frontier: Price;
  small: Price;
  /** Share of the all-frontier agent's spend that is worker-lane work, 0 to 1; null uses the measured share. */
  workerShare: number | null;
}

export interface SavingsResult {
  factor: { frontier: number; small: number };
  workerShare: number;
  control: { perTask: number; perSolved: number; monthly: number; tasks: number };
  lanes: { perTask: number; perSolved: number; monthly: number; tasks: number };
  savedMonthly: number;
  savedYearly: number;
  /** Change in cost per solved bug, in percent (negative is cheaper). */
  changePct: number;
}

type PricingFile = { models: Record<string, { input: number; output: number; cache_read?: number; cache_write_5m?: number; cache_write_1h?: number }> } | null;

/** The measured figures the projection stands on; null while any of them is missing. */
export function basisFrom(numbers: Numbers | null, pricing: PricingFile, tokensByKind: Record<string, number> | null): SavingsBasis | null {
  const c = numbers?.exp1?.arms.control;
  const v = numbers?.exp1?.arms.lanes_v1;
  const p = numbers?.pricing;
  if (!c || !v || !p || !tokensByKind) return null;
  if (c.main_cost_mean == null || c.delegate_cost_mean == null || v.main_cost_mean == null || v.delegate_cost_mean == null) return null;
  const list = pricing?.models[p.frontier_model];
  if (!list || !(list.input > 0)) return null;
  const ratio = (x: number | undefined) => (x ?? 0) / list.input;
  const t = (k: string) => tokensByKind[k] ?? 0;
  const inputSide = t("input") + t("cache_write_5m") * ratio(list.cache_write_5m) + t("cache_write_1h") * ratio(list.cache_write_1h) + t("cache_read") * ratio(list.cache_read);
  const output = t("output");
  if (!(inputSide + output > 0)) return null;
  return {
    control: { planner: c.main_cost_mean, worker: c.delegate_cost_mean, solveRate: c.solve_rate },
    lanes: { planner: v.main_cost_mean, worker: v.delegate_cost_mean, solveRate: v.solve_rate },
    prices: {
      frontier: { input: p.frontier_input_per_mtok, output: p.frontier_output_per_mtok },
      small: { input: p.small_input_per_mtok, output: p.small_output_per_mtok },
    },
    models: { frontier: p.frontier_model, small: p.small_model },
    mix: { inputSide, output },
  };
}

/** How much a lane's dollars change when a model's prices change, at the study's token mix. 1 at list prices. */
export function priceFactor(mix: SavingsBasis["mix"], list: Price, mine: Price): number {
  const at = (p: Price) => mix.inputSide * p.input + mix.output * p.output;
  const base = at(list);
  return base > 0 ? at(mine) / base : 1;
}

const clamp = (v: number, lo: number, hi: number, otherwise: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : otherwise);

export function defaultInput(b: SavingsBasis): SavingsInput {
  return { bugs: 1000, frontier: { ...b.prices.frontier }, small: { ...b.prices.small }, workerShare: null };
}

export function project(b: SavingsBasis, raw: SavingsInput): SavingsResult {
  const bugs = clamp(raw.bugs, 0, 1e9, 0);
  const price = (p: Price, d: Price): Price => ({ input: clamp(p.input, 0, 1e4, d.input), output: clamp(p.output, 0, 1e4, d.output) });
  const factor = {
    frontier: priceFactor(b.mix, b.prices.frontier, price(raw.frontier, b.prices.frontier)),
    small: priceFactor(b.mix, b.prices.small, price(raw.small, b.prices.small)),
  };
  const total = b.control.planner + b.control.worker;
  const measuredShare = b.control.worker / total;
  const workerShare = raw.workerShare === null ? measuredShare : clamp(raw.workerShare, 0, 1, measuredShare);
  // The all-frontier agent, split the visitor's way; each lane then moves as it did in experiment 1.
  const planner = (1 - workerShare) * total;
  const worker = workerShare * total;
  const plannerRatio = b.lanes.planner / b.control.planner;
  const workerRatio = b.lanes.worker / b.control.worker;
  const controlTask = (planner + worker) * factor.frontier;
  const lanesTask = planner * plannerRatio * factor.frontier + worker * workerRatio * factor.small;
  const arm = (perTask: number, solveRate: number) => {
    const perSolved = perTask / solveRate;
    return { perTask, perSolved, monthly: bugs * perSolved, tasks: bugs / solveRate };
  };
  const control = arm(controlTask, b.control.solveRate);
  const lanes = arm(lanesTask, b.lanes.solveRate);
  const savedMonthly = control.monthly - lanes.monthly;
  return {
    factor,
    workerShare,
    control,
    lanes,
    savedMonthly,
    savedYearly: savedMonthly * 12,
    changePct: control.perSolved > 0 ? (lanes.perSolved / control.perSolved - 1) * 100 : 0,
  };
}
