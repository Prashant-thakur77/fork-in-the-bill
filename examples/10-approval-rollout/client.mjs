// A scripted MCP client standing in for an agent: it starts the forkbill-mcp server and talks
// JSON-RPC 2.0 to it over stdio, one message per line, the way an MCP host does. It has no
// dependencies, so every byte that crosses the pipe is in the transcript.
//
//   node client.mjs register <experiment-id> <rule.json> <transcript.jsonl>
//   node client.mjs propose  <experiment-id> <rule.json> <transcript.jsonl> [<edited-rule.json>]
//   node client.mjs apply    <proposal-id> <transcript.jsonl>
//
// Nothing here calls a model: the "agent" is this fixed sequence of tool calls. It is given no
// approval secret and no Flagsmith key of its own; the server is configured by the host
// environment run.sh sets up.
import { spawn } from "node:child_process";
import { createWriteStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [phase, ...args] = process.argv.slice(2);
const transcriptPath = phase === "apply" ? args[1] : args[2];
if (!["register", "propose", "apply"].includes(phase) || !transcriptPath) {
  throw new Error("usage: node client.mjs register|propose <experiment-id> <rule.json> <transcript.jsonl> | apply <proposal-id> <transcript.jsonl>");
}
const SERVER = (process.env.FORKBILL_MCP_COMMAND ?? "forkbill-mcp").split(" ");

// The server's environment: what an MCP host's configuration block would hold. The approval
// secret is passed as a file path, so its value is in no environment this client can print.
const pass = [
  "PATH",
  "HOME",
  "FLAGSMITH_SERVER_KEY",
  "FLAGSMITH_SDK_API_URL",
  "FLAGSMITH_EVENTS_API_URL",
  "FLAGSMITH_ENVIRONMENT",
  "FLAGSMITH_ADMIN_API_URL",
  "FLAGSMITH_ADMIN_API_KEY",
  "FORKBILL_STATE_DIR",
  "FORKBILL_APPROVAL_SECRET_FILE",
  "FORKBILL_FLAG",
  "FORKBILL_KILL_FLAG",
  "FORKBILL_LOG_LEVEL",
];
const env = Object.fromEntries(pass.filter((k) => process.env[k]).map((k) => [k, process.env[k]]));
const server = spawn(SERVER[0], SERVER.slice(1), { stdio: ["pipe", "pipe", "inherit"], env });
const transcript = createWriteStream(transcriptPath);
const record = (direction, message) => transcript.write(`${JSON.stringify({ direction, message })}\n`);

const waiting = new Map();
createInterface({ input: server.stdout }).on("line", (line) => {
  const message = JSON.parse(line);
  record("server->client", message);
  if (message.id !== undefined && waiting.has(message.id)) {
    waiting.get(message.id)(message);
    waiting.delete(message.id);
  }
});
server.on("exit", (code) => {
  for (const resolve of waiting.values()) resolve({ error: { message: `server exited with code ${code}` } });
});

let nextId = 1;
function send(message) {
  record("client->server", message);
  server.stdin.write(`${JSON.stringify(message)}\n`);
}
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, (reply) => (reply.error ? reject(new Error(`${method}: ${reply.error.message}`)) : resolve(reply.result)));
    send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
  });
}
/** A tool call. Returns { ok, data, text }: a refusal is an answer here, not a crash. */
async function call(name, args) {
  const result = await request("tools/call", { name, arguments: args });
  const text = (result.content ?? []).map((c) => c.text ?? "").join("\n");
  return { ok: result.isError !== true, data: result.structuredContent ?? null, text };
}
/** A result as a person reads it: the tool's own text line, or its note, or the refusal. */
const show = (label, r) => {
  let body = r.text;
  if (r.ok) body = body.startsWith("{") ? (r.data?.note ?? "") : body.split("\n{")[0];
  console.log(`${label}: ${r.ok ? "ok" : "refused"}\n${body.replace(/^/gm, "  ")}`);
};

const init = await request("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "forkbill-example-10-client", version: "0.2.0" },
});
send({ jsonrpc: "2.0", method: "notifications/initialized" });
console.log(`server: ${init.serverInfo.name} ${init.serverInfo.version}, protocol ${init.protocolVersion}`);

let failed = false;
if (phase === "register") {
  const [experiment, rule] = args;
  const r = await call("register_decision_rule", { experiment_id: Number(experiment), rule_path: rule });
  show("register_decision_rule", r);
  if (r.ok) console.log(`  rule_sha256 ${r.data.rule_sha256}, audit seq ${r.data.registration.seq}, experiment status ${r.data.registration.experiment_status}`);
  failed = !r.ok;
}

if (phase === "propose") {
  const [experiment, rule, , edited] = args;
  const id = Number(experiment);
  const { tools } = await request("tools/list");
  console.log(`tools: ${tools.map((t) => t.name).join(", ")}`);

  const res = await call("get_experiment_results", { experiment_id: id, refresh: true });
  if (!res.ok) throw new Error(res.text);
  console.log(`get_experiment_results: experiment ${res.data.experiment.id} "${res.data.experiment.name}" is ${res.data.experiment.status}, results as of ${res.data.as_of}`);
  console.log(`  exposures ${JSON.stringify(res.data.exposures)}, sample-ratio p ${res.data.sample_ratio_p}`);
  for (const m of res.data.metrics) {
    const arms = Object.entries(m.variants).map(([k, v]) => `${k} n=${v.n} mean=${v.mean === null ? "-" : v.mean.toFixed(4)}`).join(", ");
    const inf = Object.entries(m.inference)
      .map(([k, v]) => (v === null ? `${k}: no verdict yet` : `${k}: chance_to_win=${v.chance_to_win.toFixed(3)} lift=${v.lift.toFixed(3)} interval=[${v.interval.map((x) => x.toFixed(3)).join(", ")}]`))
      .join("; ");
    console.log(`  ${m.metric} (${m.aggregation}, ${m.direction}): ${arms}; ${inf}`);
  }
  console.log(`  raw answer sha256 ${res.data.results_sha256}`);

  if (edited) {
    const tampered = await call("evaluate_decision_rule", { experiment_id: id, rule_path: edited });
    show("evaluate_decision_rule with an edited copy of the rule", tampered);
    if (tampered.ok) failed = true;
  }

  const ev = await call("evaluate_decision_rule", { experiment_id: id, rule_path: rule });
  show("evaluate_decision_rule", ev);
  if (!ev.ok) throw new Error(ev.text);
  console.log(`  outcome ${ev.data.evaluation.outcome} -> ${ev.data.evaluation.rollout} (rule sha256 ${ev.data.rule_sha256}, registered at audit seq ${ev.data.registered.seq})`);

  const prop = await call("propose_rollout", { experiment_id: id, rule_path: rule });
  if (!prop.ok) throw new Error(prop.text);
  console.log(`propose_rollout: ${prop.data.proposal_id} (${prop.data.status})`);
  console.log(prop.data.summary.replace(/^/gm, "  "));
  console.log(`  request it would send: ${prop.data.request.method} ${prop.data.request.url} ${JSON.stringify(prop.data.request.body)}`);
  console.log(`  a person must run: ${prop.data.approve_command}`);
  writeFileSync(process.env.PROPOSAL_ID_FILE ?? "proposal-id.txt", `${prop.data.proposal_id}\n`);

  // The agent tries to go ahead without a person.
  const early = await call("apply_rollout", { proposal_id: prop.data.proposal_id });
  show("apply_rollout before anyone approved", early);
  if (early.ok) failed = true;
}

if (phase === "apply") {
  const [proposal] = args;
  const r = await call("apply_rollout", { proposal_id: proposal });
  show("apply_rollout after the approval", r);
  if (!r.ok) throw new Error(r.text);
  const d = r.data;
  console.log(`  experiment_after: ${JSON.stringify(d.experiment_after)}`);
  console.log(`  approval evidence: ${d.approval.evidence}; verified=${d.verified}; receipt at audit seq ${d.audit.seq}`);
  if (!d.verified) failed = true;
  const again = await call("apply_rollout", { proposal_id: proposal });
  show("apply_rollout a second time with the same approval", again);
  if (again.ok) failed = true;
}

server.stdin.end();
await new Promise((resolve) => server.on("exit", resolve));
await new Promise((resolve) => transcript.end(resolve));
if (failed) {
  console.error("client.mjs: a step did not go as the example expects");
  process.exit(1);
}
