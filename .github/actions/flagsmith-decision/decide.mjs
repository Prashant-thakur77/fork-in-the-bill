// Read a Flagsmith experiment's results, apply a pre-registered decision rule, report the outcome.
// Read-only: it sends GET requests to Flagsmith's Admin API and never changes anything there.
//
// Run by action.yml from a temp folder where `forkbill` (the rule engine) is installed. The pure part,
// decide(), takes the forkbill module as an argument so the unit test can pass the repo's own build.
import { appendFileSync, readFileSync } from "node:fs";

/** Metric ids to names, from the experiment object Flagsmith returns. */
export function metricMap(experiment) {
  const out = {};
  for (const m of experiment?.metrics ?? []) {
    out[m.metric] = { name: m.metric_name, aggregation: m.aggregation, direction: m.direction };
  }
  return out;
}

/** Apply the rule to the results. Returns { outcome, rollout, reason, conditions, ruleSha256, asOf }. */
export function decide(fk, { experiment, results, ruleText, expectedRuleSha256 }) {
  const sha = fk.ruleSha256(ruleText);
  if (expectedRuleSha256 && expectedRuleSha256.trim().toLowerCase() !== sha) {
    throw new Error(`the rule file's sha256 is ${sha}, not the registered ${expectedRuleSha256.trim()}: refusing to apply a changed rule`);
  }
  const rule = fk.parseDecisionRule(ruleText);
  const summary = fk.summarizeResults(results, metricMap(experiment));
  const ev = fk.evaluateDecisionRule(rule, summary);
  return { outcome: ev.outcome, rollout: ev.rollout, reason: ev.reason, conditions: ev.conditions, ruleSha256: sha, asOf: summary.as_of ?? null };
}

const fmt = (v) => (typeof v === "number" ? (Math.abs(v) < 10 ? v.toFixed(3) : String(v)) : v ?? "n/a");

/** The GitHub job summary: one row per condition, then the outcome. */
export function summaryMarkdown(d, { experimentId, experimentName }) {
  const rows = d.conditions.map(
    (c) => `| ${c.passed ? "✅" : "❌"} ${c.id} | ${c.metric ?? ""} | ${fmt(c.value)} | ${c.comparison === "not_below" ? "not below" : "at least"} ${fmt(c.bar)} | ${c.reason.replace(/\|/g, "\\|")} |`,
  );
  return [
    `### Flagsmith experiment ${experimentId}${experimentName ? `: ${experimentName}` : ""}`,
    "",
    `**Outcome: ${d.outcome === "ship" ? `ship \`${d.rollout}\`` : `keep \`${d.rollout}\``}.** ${d.reason}`,
    "",
    "| Condition | Metric | Value | Bar | Why |",
    "|---|---|---|---|---|",
    ...rows,
    "",
    `Rule sha256 \`${d.ruleSha256}\`; Flagsmith results as of ${d.asOf ?? "unknown"}. Read-only: nothing was changed in Flagsmith.`,
    "",
  ].join("\n");
}

async function main() {
  const env = (k, req = true) => {
    const v = process.env[k]?.trim() ?? "";
    if (req && !v) throw new Error(`input ${k.replace(/^INPUT_/, "").toLowerCase().replace(/_/g, "-")} is required`);
    return v;
  };
  let base = env("INPUT_API_URL").replace(/\/+$/, "");
  if (!/\/api\/v1$/.test(base)) base += "/api/v1";
  const key = env("INPUT_ADMIN_KEY");
  const envKey = env("INPUT_ENVIRONMENT_KEY");
  const id = Number(env("INPUT_EXPERIMENT_ID"));
  if (!Number.isInteger(id)) throw new Error("input experiment-id must be a whole number");
  const ruleText = readFileSync(env("INPUT_RULE_FILE"), "utf8");
  const get = async (path) => {
    const res = await fetch(`${base}/${path}`, { headers: { Authorization: `Api-Key ${key}`, Accept: "application/json" } });
    if (!res.ok) throw new Error(`GET ${path.replace(envKey, "{environment}")} returned HTTP ${res.status}`);
    return res.json();
  };
  const experiment = await get(`environments/${envKey}/experiments/${id}/`);
  const results = await get(`environments/${envKey}/experiments/${id}/results/`);
  const fk = await import("forkbill");
  const d = decide(fk, { experiment, results, ruleText, expectedRuleSha256: process.env.INPUT_EXPECTED_RULE_SHA256 });
  const md = summaryMarkdown(d, { experimentId: id, experimentName: experiment?.name });
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `outcome=${d.outcome}\nrollout=${d.rollout}\nrule-sha256=${d.ruleSha256}\n`);
  }
  if (d.outcome !== "ship" && /^(true|1|yes)$/i.test(process.env.INPUT_FAIL_ON_KEEP ?? "")) {
    console.error(`::error::the registered rule keeps ${d.rollout} (fail-on-keep is set)`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((err) => {
    console.error(`::error::${err.message}`);
    process.exit(1);
  });
}
