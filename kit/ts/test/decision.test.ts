import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  betaCdf,
  DecisionRuleError,
  evaluateDecisionRule,
  parseDecisionRule,
  probDeltaAbove,
  ruleSha256,
  summarizeResults,
  type MetricInfo,
} from "../src/index.js";

// dist/test/ -> kit/ts/test/fixtures and the repository root
const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "..", "..", "test", "fixtures");
const ROOT = join(HERE, "..", "..", "..", "..");

const read = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));

/** Metric ids to names, as the study's Flagsmith project numbered them (flagsmith/ids.json). */
function studyMetrics(): Record<number, MetricInfo> {
  const ids = (read(join(ROOT, "flagsmith", "ids.json")) as { metrics: Record<string, number> }).metrics;
  const defs = (read(join(ROOT, "flagsmith", "metrics.json")) as { metrics: Array<{ name: string; aggregation: string; direction: string }> }).metrics;
  const out: Record<number, MetricInfo> = {};
  for (const d of defs) out[ids[d.name]!] = { name: d.name, aggregation: d.aggregation, direction: d.direction };
  return out;
}

test("experiment 2's registered rule on Flagsmith's saved answer keeps control, failing the cost bar and the guardrail", () => {
  const ruleText = readFileSync(join(FIXTURES, "exp2-rule.json"), "utf8");
  const rule = parseDecisionRule(ruleText);
  const raw = read(join(ROOT, "analysis", "flagsmith", "exp2", "results-20261128T184054Z.json"));
  const summary = summarizeResults(raw, studyMetrics());
  assert.equal(summary.as_of, "2026-11-28T18:39:35.850037Z");
  assert.equal(summary.srm_p_value, null);
  assert.deepEqual(summary.exposures, { control: 68, lanes_v2: 77 });
  const cost = summary.metrics.find((m) => m.name === "task_cost")!;
  assert.equal(cost.variants["control"]?.n, 68);
  assert.ok(Math.abs(cost.variants["control"]!.mean! - 0.04075047058823529) < 1e-15);

  const ev = evaluateDecisionRule(rule, summary);
  assert.equal(ev.outcome, "keep");
  assert.equal(ev.rollout, "control");
  const [primary, guardrail, loss] = ev.conditions;
  assert.equal(primary?.id, "primary");
  assert.equal(primary?.passed, false);
  assert.equal(primary?.value, 0.7258691070451737);
  assert.match(primary!.reason, /task_cost 0\.726 is below the bar 0\.95/);
  assert.equal(guardrail?.id, "guardrail");
  assert.equal(guardrail?.passed, false);
  // Beta(43, 27) for control (42 of 68 solved) against Beta(40, 39) for lanes_v2 (39 of 77):
  // scipy.integrate.quad gives 0.8737330543025618.
  assert.ok(Math.abs(guardrail!.value! - 0.8737330543025618) < 1e-6, String(guardrail?.value));
  assert.match(guardrail!.reason, /from 39\/77 and 42\/68 = 0\.874, below the bar 0\.9/);
  assert.equal(loss?.id, "no_guardrail_loss");
  assert.equal(loss?.passed, true);
  assert.equal(loss?.value, 0.06976220382791398);
  assert.equal(ev.reason, "2 of 3 conditions fail (primary, guardrail), so the rule keeps control");
  // The same decision analysis/decide.py applied in Flagsmith on 2026-11-28 (runs/exp2/ledger.jsonl).
  const applied = readFileSync(join(ROOT, "runs", "exp2", "ledger.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { payload: Record<string, unknown> })
    .find((r) => r.payload["event"] === "decision_applied");
  assert.equal(applied?.payload["ship"], ev.rollout);
  assert.equal(ruleSha256(ruleText), ruleSha256(Buffer.from(ruleText, "utf8")));
});

test("experiment 3's rule (experiment 1's, unchanged) on Flagsmith's saved answer ships lanes_v1, the decision that was applied", () => {
  const rule = parseDecisionRule(readFileSync(join(FIXTURES, "exp2-rule.json"), "utf8").replace('"lanes_v2"', '"lanes_v1"'));
  const raw = read(join(ROOT, "analysis", "flagsmith", "exp3", "results-20261129T042504Z.json"));
  const summary = summarizeResults(raw, studyMetrics());
  const ev = evaluateDecisionRule(rule, summary);
  // Flagsmith counts every identity that sent events, including the two tasks the registered rule excludes.
  assert.deepEqual(summary.exposures, { control: 63, lanes_v1: 60 });
  assert.equal(ev.outcome, "ship");
  assert.equal(ev.reason, "all three conditions hold, so the rule ships lanes_v1");
  assert.match(ev.conditions[1]!.reason, /from 31\/60 and 33\/63 = 0\.986, at least the bar 0\.9/);
  assert.equal(ev.rollout, "lanes_v1");
  assert.ok(ev.conditions.every((c) => c.passed));
  const applied = readFileSync(join(ROOT, "runs", "exp3", "ledger.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as { payload: Record<string, unknown> })
    .find((r) => r.payload["event"] === "decision_applied");
  assert.equal(applied?.payload["ship"], ev.rollout);
});

test("example 03's saved answer from self-hosted Flagsmith ships lanes_v1 under the same thresholds", () => {
  const rule = parseDecisionRule(readFileSync(join(FIXTURES, "exp2-rule.json"), "utf8").replace('"lanes_v2"', '"lanes_v1"'));
  const raw = read(join(ROOT, "examples", "03-full-experiment-selfhosted", "output", "flagsmith-results.json"));
  const names: Record<number, MetricInfo> = {
    1: { name: "task_cost", aggregation: "mean", direction: "down" },
    2: { name: "task_solved", aggregation: "occurrence", direction: "up" },
    3: { name: "task_turns", aggregation: "mean", direction: "informational" },
    4: { name: "task_seconds", aggregation: "mean", direction: "informational" },
  };
  const ev = evaluateDecisionRule(rule, summarizeResults(raw, names));
  assert.equal(ev.outcome, "ship");
  assert.equal(ev.rollout, "lanes_v1");
  assert.deepEqual(ev.conditions.map((c) => c.passed), [true, true, true]);
});

test("a metric with no verdict yet fails its condition instead of passing by default", () => {
  const rule = parseDecisionRule(readFileSync(join(FIXTURES, "exp2-rule.json"), "utf8"));
  const raw = {
    results: {
      as_of: "2026-11-28T19:32:50Z",
      payload: {
        metrics: [
          { metric_id: 1, variants: {}, inference: {} },
          { metric_id: 2, variants: {}, inference: {} },
        ],
        srm_p_value: null,
      },
    },
  };
  const ev = evaluateDecisionRule(rule, summarizeResults(raw, { 1: { name: "task_cost", aggregation: "mean", direction: "down" }, 2: { name: "task_solved", aggregation: "occurrence", direction: "up" } }));
  assert.equal(ev.outcome, "keep");
  assert.deepEqual(ev.conditions.map((c) => [c.id, c.passed, c.value]), [
    ["primary", false, null],
    ["guardrail", false, null],
    ["no_guardrail_loss", false, null],
  ]);
  assert.throws(() => summarizeResults({ results: null }, {}), /no results for this experiment yet/);
  assert.throws(() => evaluateDecisionRule(rule, summarizeResults(raw, {})), /no metric named task_cost/);
});

test("a rule file with a typo, a missing condition or a bar out of range is refused", () => {
  const good = JSON.parse(readFileSync(join(FIXTURES, "exp2-rule.json"), "utf8")) as Record<string, any>;
  const bad = (change: (r: Record<string, any>) => void, message: RegExp): void => {
    const r = structuredClone(good);
    change(r);
    assert.throws(() => parseDecisionRule(JSON.stringify(r)), (err: unknown) => err instanceof DecisionRuleError && message.test(err.message));
  };
  bad((r) => (r["primary"].min_chance = 0.9), /rule\.primary\.min_chance is not a field/);
  bad((r) => delete r["guardrail"], /rule\.guardrail must be an object/);
  bad((r) => (r["primary"].min_chance_to_win = 95), /between 0 and 1/);
  bad((r) => (r["guardrail"].margin = -0.1), /margin must be a number of at least 0/);
  bad((r) => (r["forkbill_rule"] = 2), /forkbill_rule must be 1/);
  bad((r) => (r["treatment"] = "control"), /must differ/);
  assert.throws(() => parseDecisionRule("{not json"), /not JSON/);
  const parsed = parseDecisionRule(JSON.stringify({ ...good, no_guardrail_loss: { losing_below: 0.05 } }));
  assert.equal(parsed.no_guardrail_loss.metric, "task_solved");
});

test("the posterior helpers match reference values", () => {
  assert.ok(Math.abs(betaCdf(0.3, 2, 5) - 0.579825) < 1e-12);
  assert.ok(Math.abs(probDeltaAbove(43, 27, 40, 39, 0.2) - 0.8737330543025618) < 1e-6);
  // Two identical posteriors: the difference is symmetric around 0.
  assert.ok(Math.abs(probDeltaAbove(30, 30, 30, 30, 0) - 0.5) < 1e-6);
  // 50% against 40% with a 20-point margin: about 4.5 standard deviations inside it.
  const wide = probDeltaAbove(500, 500, 400, 600, 0.2);
  assert.ok(wide > 0.99999 && wide < 1, String(wide));
});
