// Shared helpers for example 11: connect to Flagsmith's official MCP server (HTTP, or stdio when
// FLAGSMITH_MCP_COMMAND is set) and to forkbill-mcp (stdio), and record every JSON-RPC message.
import { appendFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const SDK = join(HERE, "..", "..", "kit", "node_modules", "@modelcontextprotocol", "sdk", "dist", "esm");
const { Client } = await import(join(SDK, "client", "index.js"));
const { StdioClientTransport } = await import(join(SDK, "client", "stdio.js"));
const { StreamableHTTPClientTransport } = await import(join(SDK, "client", "streamableHttp.js"));

/** Values that must never reach a transcript. */
const SECRETS = () =>
  ["FLAGSMITH_API_KEY", "FLAGSMITH_ADMIN_API_KEY", "FLAGSMITH_ENVIRONMENT_KEY", "FLAGSMITH_ENVIRONMENT", "FLAGSMITH_ENVIRONMENT_API_KEY", "FLAGSMITH_SERVER_KEY", "FORKBILL_APPROVAL_SECRET", "FLAGSMITH_API_TOKEN"]
    .map((k) => process.env[k])
    .filter((v) => v && v.length >= 8);

export function scrub(text) {
  let out = text;
  for (const s of SECRETS()) out = out.split(s).join("[redacted]");
  return out;
}

function record(transport, file, label) {
  writeFileSync(file, "");
  const send = transport.send.bind(transport);
  transport.send = async (msg, opts) => {
    appendFileSync(file, scrub(JSON.stringify({ dir: "client->server", server: label, msg })) + "\n");
    return send(msg, opts);
  };
  const wrap = () => {
    const inner = transport.onmessage;
    transport.onmessage = (msg, extra) => {
      appendFileSync(file, scrub(JSON.stringify({ dir: "server->client", server: label, msg })) + "\n");
      inner?.(msg, extra);
    };
  };
  return wrap;
}

async function connect(transport, file, label) {
  const client = new Client({ name: "example-11", version: "1.0.0" });
  const wrap = record(transport, file, label);
  const start = transport.start.bind(transport);
  transport.start = async () => {
    wrap();
    return start();
  };
  await client.connect(transport);
  return client;
}

/** Flagsmith's official MCP server: hosted over HTTP with an Organisation API key, or a local stdio process. */
export async function flagsmithMcp(file) {
  if (process.env.FLAGSMITH_MCP_URL) {
    const t = new StreamableHTTPClientTransport(new URL(process.env.FLAGSMITH_MCP_URL), {
      requestInit: { headers: { Authorization: `Api-Key ${process.env.FLAGSMITH_API_KEY}` } },
    });
    return connect(t, file, "flagsmith-mcp");
  }
  const [cmd, ...args] = (process.env.FLAGSMITH_MCP_COMMAND ?? "").split(" ").filter(Boolean);
  const t = new StdioClientTransport({ command: cmd, args, env: { ...process.env, TRANSPORT: "stdio" }, stderr: "ignore" });
  return connect(t, file, "flagsmith-mcp");
}

/** forkbill-mcp over stdio, built from kit/mcp unless FORKBILL_MCP_COMMAND says otherwise. */
export async function forkbillMcp(file) {
  const [cmd, ...args] = (process.env.FORKBILL_MCP_COMMAND ?? `node ${join(HERE, "..", "..", "kit", "mcp", "dist", "src", "cli.js")}`).split(" ");
  const t = new StdioClientTransport({ command: cmd, args, env: { ...process.env, FORKBILL_LOG_LEVEL: "error" }, stderr: "ignore" });
  return connect(t, file, "forkbill-mcp");
}

/** Call a tool and return its structured content (or parsed text), printing a one-line summary. */
export async function call(client, name, args, show = (r) => "") {
  const r = await client.callTool({ name, arguments: args });
  let data = r.structuredContent;
  if (!data) {
    const text = (r.content ?? []).map((c) => c.text ?? "").join("");
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  console.log(scrub(`${r.isError ? "ERROR " : ""}${name}: ${show(data)}`));
  return { data, isError: r.isError === true };
}
