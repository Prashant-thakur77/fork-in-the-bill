// The action's decision on Flagsmith's saved answer for experiment 3 must be the decision the study applied.
// Uses the repo's own build of the rule engine (kit/ts/dist), the same code the action installs from npm.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { decide, metricMap, summaryMarkdown } from "../decide.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..");
const fk = await import(join(ROOT, "kit", "ts", "dist", "src", "index.js"));
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");

// The experiment object as Flagsmith's Admin API returns it, reduced to the metrics the action reads.
function experiment() {
  const ids = JSON.parse(read("flagsmith", "ids.json")).metrics;
  const defs = JSON.parse(read("flagsmith", "metrics.json")).metrics;
  return { name: "exp3", metrics: defs.map((d) => ({ metric: ids[d.name], metric_name: d.name, aggregation: d.aggregation, direction: d.direction })) };
}

const ruleText = read("kit", "ts", "test", "fixtures", "exp2-rule.json").replace('"lanes_v2"', '"lanes_v1"');
const results = JSON.parse(read("analysis", "flagsmith", "exp3", "results-20261129T042504Z.json"));

test("experiment 3's saved results ship lanes_v1, the decision applied in the study", () => {
  const d = decide(fk, { experiment: experiment(), results, ruleText });
  assert.equal(d.outcome, "ship");
  assert.equal(d.rollout, "lanes_v1");
  assert.ok(d.conditions.every((c) => c.passed));
  const applied = read("runs", "exp3", "ledger.jsonl").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((r) => r.payload.event === "decision_applied");
  assert.equal(applied.payload.ship, d.rollout);
  const md = summaryMarkdown(d, { experimentId: 1774, experimentName: "exp3" });
  assert.match(md, /Outcome: ship `lanes_v1`/);
  assert.match(md, /Read-only: nothing was changed in Flagsmith/);
});

test("a rule file that no longer matches its registered sha256 is refused", () => {
  assert.throws(() => decide(fk, { experiment: experiment(), results, ruleText, expectedRuleSha256: "0".repeat(64) }), /refusing to apply a changed rule/);
  const sha = fk.ruleSha256(ruleText);
  assert.equal(decide(fk, { experiment: experiment(), results, ruleText, expectedRuleSha256: sha }).ruleSha256, sha);
});

test("metric ids map to names from the experiment object", () => {
  assert.deepEqual(metricMap({ metrics: [{ metric: 7, metric_name: "signup", aggregation: "occurrence", direction: "up" }] }), {
    7: { name: "signup", aggregation: "occurrence", direction: "up" },
  });
});
