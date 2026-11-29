// Part (b): one experiment on self-hosted Flagsmith, driven through both MCP servers.
// Each phase is one agent session. Flagsmith's official MCP server reads the project, the flag, its
// variants and the experiment (before, during and after); forkbill-mcp registers the rule, evaluates it,
// proposes the rollout and applies it only after a person has approved. run.sh calls the phases in order.
//
//   node flow.mjs <inspect|register|decide|apply|verify> <ids.json> <out-dir> [rule.json]
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { call, flagsmithMcp, forkbillMcp } from "./mcp.mjs";

const [phase, idsPath, out, rule] = process.argv.slice(2);
const ids = JSON.parse(readFileSync(idsPath, "utf8"));
const EXP = Number(ids.experiment.id);
const FLAG = process.env.FORKBILL_FLAG;
const FEATURE = Number(ids.ids.features[FLAG]);
const PROJECT = Number(process.env.PROJECT_ID);
const ENV = process.env.FLAGSMITH_ENVIRONMENT;
const fsLog = join(out, `transcript-flagsmith-mcp-${phase}.jsonl`);
const fbLog = join(out, `transcript-forkbill-mcp-${phase}.jsonl`);

async function flagsmithReads(label) {
  const fs = await flagsmithMcp(fsLog);
  const v = fs.getServerVersion();
  console.log(`Flagsmith's MCP server (${v.name} ${v.version}), ${label}:`);
  await call(fs, "get_project", { id: PROJECT }, (d) => `project ${d.id} "${d.name}"`);
  await call(fs, "get_feature_flag", { id: FEATURE, project_pk: PROJECT }, (d) => `${d.name} (type ${d.type})`);
  const opts = await call(fs, "list_feature_multivariate_options", { feature_pk: FEATURE, project_pk: String(PROJECT) }, (d) =>
    (d.results ?? d).map((o) => `option ${o.id} weight ${o.default_percentage_allocation}%`).join(", "),
  );
  const exp = await call(fs, "get_experiment", { environment_api_key: ENV, experiment_id: EXP }, (d) =>
    `experiment ${d.id} ${d.status}, rollout ${d.rollout_decision ?? "-"}${d.rollout_variant ? ` (option ${d.rollout_variant})` : ""}`,
  );
  await fs.close();
  return { options: opts.data, experiment: exp.data };
}

if (phase === "inspect") {
  const r = await flagsmithReads("before anything is decided");
  if (r.experiment.status !== "created") throw new Error(`expected a created experiment, got ${r.experiment.status}`);
} else if (phase === "register") {
  const fb = await forkbillMcp(fbLog);
  const r = await call(fb, "register_decision_rule", { experiment_id: EXP, rule_path: rule }, (d) => `rule sha256 ${d.rule_sha256}, audit seq ${d.registration.seq}`);
  await fb.close();
  if (r.isError) process.exit(1);
} else if (phase === "decide") {
  const fs = await flagsmithMcp(fsLog);
  console.log("Flagsmith's MCP server, while the experiment runs:");
  await call(fs, "get_experiment", { environment_api_key: ENV, experiment_id: EXP }, (d) => `experiment ${d.id} ${d.status}`);
  await call(fs, "get_experiment_results", { environment_api_key: ENV, experiment_id: EXP }, (d) => `${JSON.stringify(d).length} bytes of results`);
  await fs.close();
  const fb = await forkbillMcp(fbLog);
  console.log("forkbill-mcp: the registered rule, the proposal, an apply nobody has approved:");
  await call(fb, "evaluate_decision_rule", { experiment_id: EXP, rule_path: rule, refresh: true }, (d) => `${d.evaluation.outcome} -> ${d.evaluation.rollout}`);
  const p = await call(fb, "propose_rollout", { experiment_id: EXP, rule_path: rule }, (d) => `proposal ${d.proposal_id} (${d.status ?? "awaiting approval"})`);
  writeFileSync(join(out, "proposal-id.txt"), `${p.data.proposal_id}\n`);
  const refused = await call(fb, "apply_rollout", { proposal_id: p.data.proposal_id }, (d) => (typeof d === "string" ? d.split("\n")[0] : JSON.stringify(d).slice(0, 160)));
  await fb.close();
  if (!refused.isError) throw new Error("apply_rollout went through before anyone approved");
} else if (phase === "apply") {
  const id = readFileSync(join(out, "proposal-id.txt"), "utf8").trim();
  const fb = await forkbillMcp(fbLog);
  const r = await call(fb, "apply_rollout", { proposal_id: id }, (d) => (typeof d === "string" ? d.split("\n")[0] : `${d.experiment_after?.status} ${d.experiment_after?.rollout_variant_key ?? ""}`));
  const again = await call(fb, "apply_rollout", { proposal_id: id }, (d) => (typeof d === "string" ? d.split("\n")[0] : "applied twice"));
  await fb.close();
  if (r.isError) throw new Error("apply_rollout failed after the approval");
  if (!again.isError) throw new Error("a second apply with the same approval went through");
} else if (phase === "verify") {
  const r = await flagsmithReads("read back after the approved rollout");
  writeFileSync(join(out, "flagsmith-readback.json"), JSON.stringify(r, null, 2) + "\n");
  if (r.experiment.status !== "completed" || r.experiment.rollout_decision !== "variant") throw new Error("Flagsmith does not show the rollout");
} else {
  throw new Error(`unknown phase ${phase}`);
}
