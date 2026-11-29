import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { verifyLedger } from "forkbill";

import { createForkbillServer, HttpAdminApi, Rollout, runApprove } from "../src/index.js";
import { ADMIN_KEY, ENV_KEY, EXPERIMENT_ID, FakeAdmin, LANES_V1_OPTION, SECRET } from "./fake-admin.js";
import { REPO_ROOT } from "./fake-flagsmith.js";

const RULE_TEXT = readFileSync(join(REPO_ROOT, "examples", "10-approval-rollout", "rule.json"), "utf8");
const T0 = Date.parse("2026-11-29T15:00:00.000Z");

interface Called {
  isError: boolean;
  data: Record<string, any>;
  text: string;
}

async function start(extraEnv: Record<string, string> = {}, reuse?: { dir: string; fake: FakeAdmin }) {
  const fake = reuse?.fake ?? new FakeAdmin();
  const http = await fake.listen();
  const dir = reuse?.dir ?? mkdtempSync(join(tmpdir(), "forkbill-flagchange-"));
  const rule = join(dir, "rule.json");
  writeFileSync(rule, RULE_TEXT);
  const clock = { now: T0 };
  const env = {
    FLAGSMITH_ENVIRONMENT: ENV_KEY,
    FLAGSMITH_ADMIN_API_URL: `${http.origin}/api/v1/`,
    FLAGSMITH_ADMIN_API_KEY: ADMIN_KEY,
    FORKBILL_STATE_DIR: join(dir, "state"),
    FORKBILL_APPROVAL_SECRET: SECRET,
    FORKBILL_LOG_LEVEL: "silent",
    ...extraEnv,
  };
  const app = createForkbillServer({ env, now: () => new Date(clock.now), pollMs: 5 });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "forkbill-flagchange-tests", version: "0.0.0" });
  await Promise.all([app.server.connect(serverSide), client.connect(clientSide)]);
  const outputs: string[] = [];
  return {
    fake,
    dir,
    rule,
    clock,
    http,
    env,
    async call(name: string, args: Record<string, unknown> = {}): Promise<Called> {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
      outputs.push(text, JSON.stringify(result.structuredContent ?? null));
      return { isError: result.isError === true, data: (result.structuredContent ?? {}) as Record<string, any>, text };
    },
    async stop(keep = false) {
      await client.close();
      await app.close();
      await http.close();
      for (const text of outputs) for (const secret of [ADMIN_KEY, ENV_KEY, SECRET]) assert.ok(!text.includes(secret), "a secret reached a tool result");
      if (!keep) rmSync(dir, { recursive: true, force: true });
    },
  };
}
type Harness = Awaited<ReturnType<typeof start>>;

/** runApprove at a stand-in terminal that types each line in `answers`, one after another. */
async function approveAt(h: Harness, id: string, answers: string[]): Promise<{ code: number; out: string }> {
  const input = new PassThrough() as PassThrough & { isTTY?: boolean };
  input.isTTY = true;
  const output = new PassThrough();
  let out = "";
  output.on("data", (c: Buffer) => (out += c.toString("utf8")));
  const pending = runApprove([id, "--valid-minutes", "15"], {
    stdin: input,
    stdout: output,
    stderr: output,
    env: { FORKBILL_STATE_DIR: join(h.dir, "state"), FORKBILL_APPROVAL_SECRET: SECRET },
    home: h.dir,
    now: () => new Date(h.clock.now),
    run: async () => "tester\n",
  });
  answers.forEach((a, i) => setTimeout(() => input.write(`${a}\r`), 20 + i * 30));
  const code = await pending;
  return { code, out };
}

const events = (h: Harness): string[] =>
  readFileSync(join(h.dir, "state", "audit.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l).payload.event as string);

test("propose_flag_change: reads the state now, writes the exact request, sends nothing", async () => {
  const h = await start();
  const p = await h.call("propose_flag_change", { feature: "routing_kill", enabled: true, reason: "stop the experiment's traffic while the grader is down" });
  assert.equal(p.isError, false, p.text);
  assert.match(p.data["proposal_id"], /^fc-[0-9a-f]{16}$/);
  assert.equal(p.data["status"], "awaiting_approval");
  assert.deepEqual(p.data["before"], { enabled: false, value: null, weights: {} });
  assert.deepEqual(p.data["after"], { enabled: true, value: null, weights: {} });
  assert.deepEqual(p.data["request"].body, { enabled: true });
  assert.match(p.data["request"].url, /\/api\/v1\/environments\/\{environment\}\/featurestates\/2\/$/);
  assert.match(p.data["summary"], /^CHANGE routing_kill in environment Demo: off, value none -> on, value none\./);
  assert.match(p.data["summary"], /Why: stop the experiment's traffic/);
  assert.match(p.data["approve_command"], /forkbill-mcp approve fc-[0-9a-f]{16}$/);
  assert.equal(h.fake.patches().length, 0);
  assert.deepEqual(events(h), ["flag_change_proposed"]);

  const nothing = await h.call("propose_flag_change", { feature: "routing_kill", enabled: false });
  assert.match(nothing.text, /already reads off, value none; there is nothing to change/);
  const missing = await h.call("propose_flag_change", { feature: "no_such_flag", enabled: true });
  assert.match(missing.text, /the project has no feature named no_such_flag/);
  const empty = await h.call("propose_flag_change", { feature: "routing_kill" });
  assert.match(empty.text, /say what to change/);
  await h.stop();
});

test("apply_flag_change: refused until a person approves, then sent once and read back", async () => {
  const h = await start();
  const p = await h.call("propose_flag_change", { feature: "routing_kill", enabled: true });
  const id = p.data["proposal_id"] as string;
  h.clock.now += 30_000;

  const early = await h.call("apply_flag_change", { proposal_id: id });
  assert.equal(early.isError, true);
  assert.match(early.text, /Refused: nobody has approved proposal fc-[0-9a-f]{16} yet\. Nothing was sent to Flagsmith/);
  assert.equal(h.fake.patches().length, 0);

  const declined = await approveAt(h, id, ["no"]);
  assert.equal(declined.code, 1);
  const approved = await approveAt(h, id, ["approve"]);
  assert.equal(approved.code, 0, approved.out);
  assert.match(approved.out, /Flag change proposal fc-[0-9a-f]{16}/);
  assert.match(approved.out, /CHANGE routing_kill in environment Demo/);
  assert.match(approved.out, /call apply_flag_change with proposal_id/);

  const applied = await h.call("apply_flag_change", { proposal_id: id });
  assert.equal(applied.isError, false, applied.text);
  assert.equal(applied.data["verified"], true);
  assert.deepEqual(applied.data["checks"], { enabled_matches: true, value_matches: true, weights_match: true });
  assert.deepEqual(applied.data["flag_after"], { enabled: true, value: null, weights: {} });
  assert.equal(applied.data["approval"].approver, "github:tester");
  assert.equal(h.fake.patches().length, 1);
  assert.deepEqual(h.fake.patches()[0]!.body, { enabled: true });
  assert.equal(h.fake.killState["enabled"], true);

  const again = await h.call("apply_flag_change", { proposal_id: id });
  assert.match(again.text, /was already applied .* an approval is good for one apply/);
  assert.equal(h.fake.patches().length, 1);
  assert.deepEqual(events(h), ["flag_change_proposed", "apply_refused", "rollout_declined", "rollout_approved", "flag_change_applied", "apply_refused"]);
  assert.equal(verifyLedger(join(h.dir, "state", "audit.jsonl")).ok, true);
  await h.stop();
});

test("apply_flag_change: refused when the flag changed after the proposal, or the proposal was edited", async () => {
  const h = await start();
  const p = await h.call("propose_flag_change", { feature: "routing_kill", enabled: true });
  const id = p.data["proposal_id"] as string;
  h.clock.now += 30_000;
  assert.equal((await approveAt(h, id, ["approve"])).code, 0);
  h.fake.killState["feature_state_value"] = "changed by someone else";
  const drift = await h.call("apply_flag_change", { proposal_id: id });
  assert.equal(drift.isError, true);
  assert.match(drift.text, /routing_kill changed after the proposal was written: it now reads off, value changed by someone else/);
  assert.equal(h.fake.patches().length, 0);

  const file = join(h.dir, "state", "proposals", `${id}.json`);
  const stored = JSON.parse(readFileSync(file, "utf8"));
  stored.proposal.request.body = { enabled: false };
  writeFileSync(file, JSON.stringify(stored));
  const edited = await h.call("apply_flag_change", { proposal_id: id });
  assert.match(edited.text, /was changed after it was written/);
  assert.equal(h.fake.patches().length, 0);
  await h.stop();
});

test("a protected environment needs its name typed at approval", async () => {
  const h = await start({ FORKBILL_PROTECTED_ENVIRONMENTS: "Production, Demo" });
  const p = await h.call("propose_flag_change", { feature: "routing_kill", enabled: true });
  assert.equal(p.data["environment"].protected, true);
  assert.match(p.data["summary"], /\(protected\)/);
  assert.match(p.data["note"], /type the environment's name \(Demo\)/);
  const id = p.data["proposal_id"] as string;
  h.clock.now += 30_000;

  const wrong = await approveAt(h, id, ["approve", "demo"]);
  assert.equal(wrong.code, 1);
  assert.match(wrong.out, /Not approved: the name typed was not Demo/);
  const refused = await h.call("apply_flag_change", { proposal_id: id });
  assert.match(refused.text, /nobody has approved/);

  const right = await approveAt(h, id, ["approve", "Demo"]);
  assert.equal(right.code, 0, right.out);
  const audit = readFileSync(join(h.dir, "state", "audit.jsonl"), "utf8");
  assert.match(audit, /"protected_environment_confirmed":"Demo"/);
  const applied = await h.call("apply_flag_change", { proposal_id: id });
  assert.equal(applied.data["verified"], true, applied.text);
  await h.stop();
});

test("an environment that becomes protected after the proposal refuses the apply", async () => {
  const h = await start();
  const p = await h.call("propose_flag_change", { feature: "routing_kill", enabled: true });
  const id = p.data["proposal_id"] as string;
  h.clock.now += 30_000;
  assert.equal((await approveAt(h, id, ["approve"])).code, 0);
  await h.stop(true);
  // Same state directory and Flagsmith, a server restarted with Demo now protected.
  const h2 = await start({ FORKBILL_PROTECTED_ENVIRONMENTS: "Demo" }, { dir: h.dir, fake: h.fake });
  h2.clock.now = h.clock.now + 30_000;
  const refused = await h2.call("apply_flag_change", { proposal_id: id });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /became protected after/);
  assert.equal(h2.fake.patches().length, 0);
  await h2.stop();
});

test("weights: a multivariate flag's split, checked against its variants", async () => {
  const h = await start();
  const bad = await h.call("propose_flag_change", { feature: "agent_routing", weights: { lanes_v9: 10 } });
  assert.match(bad.text, /lanes_v9 is not a variant of agent_routing/);
  const kill = await h.call("propose_flag_change", { feature: "routing_kill", weights: { x: 10 } });
  assert.match(kill.text, /routing_kill has no variants/);
  const p = await h.call("propose_flag_change", { feature: "agent_routing", weights: { lanes_v1: 25 } });
  assert.equal(p.isError, false, p.text);
  assert.deepEqual(p.data["before"].weights, { lanes_v1: 0 });
  assert.deepEqual(p.data["after"].weights, { lanes_v1: 25 });
  assert.deepEqual(p.data["request"].body, { multivariate_feature_state_values: [{ id: 1, multivariate_feature_option: LANES_V1_OPTION, percentage_allocation: 25 }] });
  const id = p.data["proposal_id"] as string;
  h.clock.now += 30_000;
  assert.equal((await approveAt(h, id, ["approve"])).code, 0);
  const applied = await h.call("apply_flag_change", { proposal_id: id });
  assert.equal(applied.data["verified"], true, applied.text);
  assert.equal(h.fake.featureState["multivariate_feature_state_values"][0].percentage_allocation, 25);
  await h.stop();
});

test("an environment on feature versioning v2 is refused before anything is written", async () => {
  const h = await start();
  h.fake.environment["use_v2_feature_versioning"] = true;
  const p = await h.call("propose_flag_change", { feature: "routing_kill", enabled: true });
  assert.equal(p.isError, true);
  assert.match(p.text, /uses Flagsmith's feature versioning \(v2\)/);
  await h.stop();
});

test("watch_experiment: proposes the first time the rule says ship, never applies", async () => {
  const h = await start();
  await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  h.fake.start();
  const tooFast = await h.call("watch_experiment", { experiment_id: EXPERIMENT_ID, rule_path: h.rule, interval_seconds: 60 });
  assert.match(tooFast.text, /interval_seconds must be at least 300/);
  const w = await h.call("watch_experiment", { experiment_id: EXPERIMENT_ID, rule_path: h.rule, interval_seconds: 360, max_minutes: 30 });
  assert.equal(w.isError, false, w.text);
  assert.equal(w.data["stopped"], "ship");
  assert.equal(w.data["polls"].length, 1);
  assert.equal(w.data["polls"][0].outcome, "ship");
  assert.match(w.data["proposal_id"], /^rp-[0-9a-f]{16}$/);
  assert.match(w.data["approve_command"], /forkbill-mcp approve rp-/);
  assert.equal(h.fake.completes().length, 0);
  await h.stop();
});

test("watch: polls on its interval until ship, with fake time; stops at the limit or when the experiment ends", async () => {
  const fake = new FakeAdmin();
  const http = await fake.listen();
  const dir = mkdtempSync(join(tmpdir(), "forkbill-watch-"));
  const rule = join(dir, "rule.json");
  writeFileSync(rule, RULE_TEXT);
  const clock = { now: T0 };
  const rollout = new Rollout({
    admin: new HttpAdminApi(`${http.origin}/api/v1/`, ADMIN_KEY, (s) => s),
    environment: ENV_KEY,
    stateDir: join(dir, "state"),
    now: () => new Date(clock.now),
    pollMs: 5,
  });
  await rollout.registerRule(EXPERIMENT_ID, rule);
  fake.start();
  fake.loseOnCost();
  let slept = 0;
  const sleep = async (ms: number) => {
    slept += 1;
    clock.now += ms;
    // After two waits, lanes_v1 wins on cost: the third poll proposes.
    if (slept === 2) fake.results!["payload"].metrics.find((m: any) => m.metric_id === 1).inference.lanes_v1.chance_to_win = 0.99;
  };
  const w = await rollout.watch(EXPERIMENT_ID, rule, { intervalMs: 360_000, maxMs: 3_600_000, refresh: false, sleep });
  assert.equal(w.stopped, "ship");
  assert.deepEqual(
    w.polls.map((p) => p.outcome),
    ["keep", "keep", "ship"],
  );
  assert.deepEqual(w.polls[0]!.failing, ["primary"]);
  assert.equal(new Date(w.polls[2]!.at).getTime() - T0, 720_000);
  assert.ok(w.proposal);
  assert.equal(fake.completes().length, 0);

  // A short limit with a rule that never passes: stops at the limit.
  const fake2 = new FakeAdmin();
  const http2 = await fake2.listen();
  const r2 = new Rollout({
    admin: new HttpAdminApi(`${http2.origin}/api/v1/`, ADMIN_KEY, (s) => s),
    environment: ENV_KEY,
    stateDir: join(dir, "state2"),
    now: () => new Date(clock.now),
  });
  await r2.registerRule(EXPERIMENT_ID, rule);
  fake2.start();
  fake2.loseOnCost();
  const limited = await r2.watch(EXPERIMENT_ID, rule, {
    intervalMs: 360_000,
    maxMs: 1_000_000,
    refresh: false,
    sleep: async (ms) => {
      clock.now += ms;
    },
  });
  assert.equal(limited.stopped, "time_limit");
  assert.equal(limited.polls.length, 3); // at 0, 6 and 12 minutes; the next would pass 16.7
  assert.equal(limited.proposal, null);

  // Started before Flagsmith has results: those polls are "no_results", and the watch keeps going.
  const saved = fake2.results;
  fake2.results = null;
  let waits = 0;
  const early = await r2.watch(EXPERIMENT_ID, rule, {
    intervalMs: 360_000,
    maxMs: 3_600_000,
    refresh: false,
    sleep: async (ms) => {
      clock.now += ms;
      waits += 1;
      if (waits === 1) fake2.results = saved;
      if (waits === 2) fake2.results!["payload"].metrics.find((m: any) => m.metric_id === 1).inference.lanes_v1.chance_to_win = 0.99;
    },
  });
  assert.deepEqual(
    early.polls.map((p) => p.outcome),
    ["no_results", "keep", "ship"],
  );
  assert.equal(early.stopped, "ship");

  // An experiment that is no longer running: stops at once, proposes nothing.
  fake2.experiment["status"] = "completed";
  const ended = await r2.watch(EXPERIMENT_ID, rule, { intervalMs: 360_000, maxMs: 3_600_000, refresh: false, sleep: async () => {} });
  assert.equal(ended.stopped, "not_running");
  assert.equal(ended.proposal, null);
  await http.close();
  await http2.close();
  rmSync(dir, { recursive: true, force: true });
});
