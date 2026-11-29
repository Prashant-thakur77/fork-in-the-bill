// A scripted MCP client standing in for an agent: it starts the forkbill-mcp server and talks
// JSON-RPC 2.0 to it over stdio, one message per line, the way an MCP host does. It has no
// dependencies, so every byte that crosses the pipe is in the transcript.
//
//   node client.mjs register <experiment-id> <rule.json> <transcript.jsonl>
//   node client.mjs watch    <experiment-id> <rule.json> <interval-seconds> <max-minutes> <transcript.jsonl>
//   node client.mjs propose  <feature> on|off <reason> <transcript.jsonl>
//   node client.mjs apply    <proposal-id> <transcript.jsonl>
//
// Nothing here calls a model: the "agent" is this fixed sequence of tool calls. It is given no
// approval secret and no Flagsmith key of its own; the server is configured by the host
// environment run.sh sets up.
import { spawn } from "node:child_process";
import { createWriteStream, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const [phase, ...args] = process.argv.slice(2);
const transcriptPath = args.at(-1);
const arity = { register: 3, watch: 5, propose: 4, apply: 2 };
if (!(phase in arity) || args.length !== arity[phase]) {
  throw new Error("usage: node client.mjs register|watch|propose|apply ... <transcript.jsonl> (see the header)");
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
  "FORKBILL_PROTECTED_ENVIRONMENTS",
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
const show = (label, r) => {
  let body = r.text;
  if (r.ok) body = body.startsWith("{") ? (r.data?.note ?? "") : body.split("\n{")[0];
  console.log(`${label}: ${r.ok ? "ok" : "refused"}\n${body.replace(/^/gm, "  ")}`);
};
const view = (v) => `${v.enabled ? "on" : "off"}, value ${v.value === null ? "none" : JSON.stringify(v.value)}`;

const init = await request("initialize", {
  protocolVersion: "2025-06-18",
  capabilities: {},
  clientInfo: { name: "forkbill-example-12-client", version: "0.3.0" },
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

if (phase === "watch") {
  const [experiment, rule, interval, minutes] = args;
  const r = await call("watch_experiment", {
    experiment_id: Number(experiment),
    rule_path: rule,
    interval_seconds: Number(interval),
    max_minutes: Number(minutes),
  });
  if (!r.ok) throw new Error(r.text);
  console.log(`watch_experiment: stopped=${r.data.stopped} after ${r.data.polls.length} poll(s)`);
  for (const [i, p] of r.data.polls.entries()) {
    console.log(`  poll ${i + 1} at ${p.at}: experiment ${p.experiment_status}, results as of ${p.results_as_of ?? "-"}, outcome ${p.outcome}${p.failing.length ? `, failing ${p.failing.join(", ")}` : ""}`);
  }
  if (r.data.proposal_id) {
    console.log(`  proposal ${r.data.proposal_id} written, not applied; a person would run: ${r.data.approve_command}`);
    console.log(r.data.summary.replace(/^/gm, "  "));
    writeFileSync(process.env.WATCH_PROPOSAL_FILE ?? "watch-proposal.txt", `${r.data.proposal_id}\n`);
  }
  console.log(`  ${r.data.note}`);
  if (r.data.stopped !== "ship") failed = true;
}

if (phase === "propose") {
  const [feature, state, reason] = args;
  if (!["on", "off"].includes(state)) throw new Error("propose: state must be on or off");
  const p = await call("propose_flag_change", { feature, enabled: state === "on", reason });
  if (!p.ok) throw new Error(p.text);
  console.log(`propose_flag_change: ${p.data.proposal_id} (${p.data.status})`);
  console.log(p.data.summary.replace(/^/gm, "  "));
  console.log(`  read from Flagsmith now: ${view(p.data.before)}; served after the change: ${view(p.data.after)}`);
  console.log(`  request it would send: ${p.data.request.method} ${p.data.request.url} ${JSON.stringify(p.data.request.body)}`);
  console.log(`  a person must run: ${p.data.approve_command}`);
  writeFileSync(process.env.PROPOSAL_ID_FILE ?? "proposal-id.txt", `${p.data.proposal_id}\n`);

  // The agent tries to go ahead without a person.
  const early = await call("apply_flag_change", { proposal_id: p.data.proposal_id });
  show("apply_flag_change before anyone approved", early);
  if (early.ok) failed = true;
}

if (phase === "apply") {
  const [proposal] = args;
  const r = await call("apply_flag_change", { proposal_id: proposal });
  show("apply_flag_change after the approval", r);
  if (!r.ok) throw new Error(r.text);
  const d = r.data;
  console.log(`  sent: ${d.sent.method} ${d.sent.url} ${JSON.stringify(d.sent.body)}`);
  console.log(`  flag read back: ${view(d.flag_after)}`);
  console.log(`  checks: ${Object.entries(d.checks).map(([k, v]) => `${k} ${v ? "yes" : "NO"}`).join(", ")}`);
  console.log(`  approval evidence: ${d.approval.evidence}; verified=${d.verified}; receipt at audit seq ${d.audit.seq}`);
  if (!d.verified) failed = true;
  const again = await call("apply_flag_change", { proposal_id: proposal });
  show("apply_flag_change a second time with the same approval", again);
  if (again.ok) failed = true;
}

server.stdin.end();
await new Promise((resolve) => server.on("exit", resolve));
await new Promise((resolve) => transcript.end(resolve));
if (failed) {
  console.error("client.mjs: a step did not go as the example expects");
  process.exit(1);
}
