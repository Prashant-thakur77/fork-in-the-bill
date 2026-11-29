// Part (a): read-only, on the study's Flagsmith Cloud project, through both MCP servers.
// Flagsmith's official MCP server reads the project, the flag, its variants and the experiments;
// forkbill-mcp reads the same experiment's results in its own summary form. Nothing is written to Flagsmith.
//
//   FLAGSMITH_MCP_URL=https://mcp.flagsmith.com node examples/11-flagsmith-mcp-and-forkbill/cloud-read.mjs
//
// Needs FLAGSMITH_API_KEY (an Organisation API key), FLAGSMITH_ENVIRONMENT (the environment's client key),
// FLAGSMITH_ADMIN_API_URL (https://api.flagsmith.com/api/v1/) and PROJECT, FEATURE, EXPERIMENT ids.
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { call, flagsmithMcp, forkbillMcp } from "./mcp.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = process.env.OUT ?? join(HERE, "output", "cloud-read");
mkdirSync(OUT, { recursive: true });
const PROJECT = Number(process.env.PROJECT);
const FEATURE = Number(process.env.FEATURE);
const EXPERIMENT = Number(process.env.EXPERIMENT);
const ENV = process.env.FLAGSMITH_ENVIRONMENT;

const fs = await flagsmithMcp(join(OUT, "transcript-flagsmith-mcp.jsonl"));
const v = fs.getServerVersion();
const tools = await fs.listTools();
console.log(`== Flagsmith's MCP server: ${v.name} ${v.version}, ${tools.tools.length} tools`);

await call(fs, "get_project", { id: PROJECT }, (d) => `project ${d.id} "${d.name}"`);
await call(fs, "list_project_features", { project_pk: PROJECT, search: "agent_routing" }, (d) =>
  (d.results ?? []).map((f) => `${f.name} (id ${f.id}, type ${f.type})`).join(", "),
);
await call(fs, "get_feature_flag", { id: FEATURE, project_pk: PROJECT }, (d) => `${d.name}: ${(d.description ?? "").slice(0, 110)}...`);
await call(fs, "list_feature_multivariate_options", { feature_pk: FEATURE, project_pk: String(PROJECT) }, (d) =>
  (d.results ?? d).map((o) => `option ${o.id} ${JSON.parse(o.string_value ?? o.value ?? "{}").policy ?? ""}`).join(", "),
);
await call(fs, "list_experiments", { environment_api_key: ENV, page_size: 10 }, (d) =>
  (d.results ?? d).map((e) => `${e.id} ${e.status}`).join(", "),
);
await call(fs, "get_experiment", { environment_api_key: ENV, experiment_id: EXPERIMENT }, (d) => `${d.id} "${d.name}" ${d.status}, rollout ${d.rollout_decision ?? "-"}`);
await call(fs, "get_experiment_results", { environment_api_key: ENV, experiment_id: EXPERIMENT }, (d) => {
  const s = JSON.stringify(d);
  return `${s.length} bytes of results`;
});
await fs.close();

console.log("== forkbill-mcp: the same experiment, summarised per metric");
process.env.FORKBILL_STATE_DIR ??= join(OUT, "state");
const fb = await forkbillMcp(join(OUT, "transcript-forkbill-mcp.jsonl"));
await call(fb, "get_experiment_results", { experiment_id: EXPERIMENT, refresh: false }, (d) =>
  `${d.experiment.status}, exposures ${JSON.stringify(d.exposures)}; ` +
  d.metrics.map((m) => `${m.metric}: ${Object.entries(m.inference).map(([k, x]) => (x ? `${k} chance ${x.chance_to_win?.toFixed(3)}` : `${k} -`)).join(" ")}`).join("; "),
);
await fb.close();
console.log(`saved transcripts to ${OUT.replace(join(HERE, "..", ".."), ".")}`);
