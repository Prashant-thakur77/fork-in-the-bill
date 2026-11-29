import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { canonicalJson, sha256Hex, verifyLedger } from "forkbill";

import { approvalProblem, CliAdminApi, createForkbillServer, runApprove, signApproval, type StoredProposal } from "../src/index.js";
import { ADMIN_KEY, ENV_KEY, EXPERIMENT_ID, FakeAdmin, LANES_V1_OPTION, SECRET } from "./fake-admin.js";
import { REPO_ROOT } from "./fake-flagsmith.js";

// dist/test/ -> dist/src/cli.js, the file the package's `bin` points at
const CLI = join(dirname(fileURLToPath(import.meta.url)), "..", "src", "cli.js");
const RULE_TEXT = readFileSync(join(REPO_ROOT, "examples", "10-approval-rollout", "rule.json"), "utf8");
const T0 = Date.parse("2026-11-28T20:00:00.000Z");

interface Called {
  isError: boolean;
  data: Record<string, any>;
  text: string;
}

interface Harness {
  fake: FakeAdmin;
  dir: string;
  rule: string;
  clock: { now: number };
  outputs: string[];
  call(name: string, args?: Record<string, unknown>): Promise<Called>;
  proposal(id: string): StoredProposal;
  stop(): Promise<void>;
}

async function start(extraEnv: Record<string, string> = {}): Promise<Harness> {
  const fake = new FakeAdmin();
  const http = await fake.listen();
  const dir = mkdtempSync(join(tmpdir(), "forkbill-rollout-"));
  const rule = join(dir, "rule.json");
  writeFileSync(rule, RULE_TEXT);
  const clock = { now: T0 };
  const app = createForkbillServer({
    env: {
      FLAGSMITH_ENVIRONMENT: ENV_KEY,
      FLAGSMITH_ADMIN_API_URL: `${http.origin}/api/v1/`,
      FLAGSMITH_ADMIN_API_KEY: ADMIN_KEY,
      FORKBILL_STATE_DIR: join(dir, "state"),
      FORKBILL_APPROVAL_SECRET: SECRET,
      FORKBILL_LOG_LEVEL: "silent",
      ...extraEnv,
    },
    now: () => new Date(clock.now),
    pollMs: 5,
  });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "forkbill-rollout-tests", version: "0.0.0" });
  await Promise.all([app.server.connect(serverSide), client.connect(clientSide)]);
  const outputs: string[] = [];
  return {
    fake,
    dir,
    rule,
    clock,
    outputs,
    async call(name, args = {}) {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as Array<{ text?: string }>).map((c) => c.text ?? "").join("\n");
      outputs.push(text, JSON.stringify(result.structuredContent ?? null));
      return { isError: result.isError === true, data: (result.structuredContent ?? {}) as Record<string, any>, text };
    },
    proposal(id) {
      return JSON.parse(readFileSync(join(dir, "state", "proposals", `${id}.json`), "utf8")) as StoredProposal;
    },
    async stop() {
      await client.close();
      await app.close();
      await http.close();
      // No output of any call may carry a key or the approval secret.
      for (const text of outputs) {
        for (const secret of [ADMIN_KEY, ENV_KEY, SECRET]) assert.ok(!text.includes(secret), "a secret reached a tool result");
      }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Register the rule, start the experiment and propose; returns the proposal id. */
async function proposed(h: Harness): Promise<string> {
  assert.equal((await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule })).isError, false);
  h.fake.start();
  const p = await h.call("propose_rollout", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  assert.equal(p.isError, false, p.text);
  h.clock.now += 60_000;
  return p.data["proposal_id"] as string;
}

function writeApproval(h: Harness, approval: unknown, id: string): void {
  mkdirSync(join(h.dir, "state", "approvals"), { recursive: true });
  writeFileSync(join(h.dir, "state", "approvals", `${id}.json`), JSON.stringify(approval));
}

function approvalFor(h: Harness, id: string, over: Partial<{ approved_at: string; expires_at: string; proposal_sha256: string }> = {}, secret = SECRET) {
  const stored = h.proposal(id);
  return signApproval(
    {
      forkbill_approval: 1,
      proposal_id: id,
      proposal_sha256: over.proposal_sha256 ?? stored.proposal_sha256,
      decision: "approve",
      approver: "tester",
      via: "tty",
      approved_at: over.approved_at ?? new Date(h.clock.now).toISOString(),
      expires_at: over.expires_at ?? new Date(h.clock.now + 30 * 60_000).toISOString(),
    },
    secret,
  );
}

const events = (h: Harness): string[] =>
  readFileSync(join(h.dir, "state", "audit.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => String((JSON.parse(l) as { payload: { event: string } }).payload.event));

test("the rollout tools are listed, and the ones that change nothing say so", async () => {
  const app = createForkbillServer({ env: { FORKBILL_LOG_LEVEL: "silent" } });
  const [s, c] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([app.server.connect(s), client.connect(c)]);
  const tools = (await client.listTools()).tools;
  const byName = new Map(tools.map((t) => [t.name, t]));
  for (const name of ["register_decision_rule", "get_experiment_results", "evaluate_decision_rule", "propose_rollout", "apply_rollout"]) {
    assert.ok(byName.has(name), name);
    assert.equal(byName.get(name)?.outputSchema?.type, "object", name);
  }
  assert.match(byName.get("propose_rollout")?.description ?? "", /sends nothing to Flagsmith/);
  assert.match(byName.get("propose_rollout")?.description ?? "", /do not try to approve it yourself/);
  assert.equal(byName.get("apply_rollout")?.annotations?.destructiveHint, true);
  assert.equal(byName.get("evaluate_decision_rule")?.annotations?.readOnlyHint, true);
  assert.match(client.getInstructions() ?? "", /Never try to approve a proposal yourself/);
  // Without the Admin API settings the rollout tools say which variable is missing.
  const r = await client.callTool({ name: "get_experiment_results", arguments: { experiment_id: 1 } });
  assert.equal(r.isError, true);
  assert.match(JSON.stringify(r.content), /FLAGSMITH_ENVIRONMENT/);
  await client.close();
  await app.close();
});

test("register_decision_rule: only before the experiment starts, and only once", async () => {
  const h = await start();
  h.fake.start();
  const running = await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  assert.equal(running.isError, true);
  assert.match(running.text, /is running: a rule can only be registered before the experiment starts/);

  h.fake.experiment["status"] = "created";
  const ok = await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  assert.equal(ok.isError, false, ok.text);
  assert.equal(ok.data["rule_sha256"], sha256Hex(RULE_TEXT));
  assert.equal(ok.data["already_registered"], false);
  assert.equal(ok.data["registration"].experiment_status, "created");

  const again = await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  assert.equal(again.data["already_registered"], true);
  const other = join(h.dir, "other.json");
  writeFileSync(other, RULE_TEXT.replace("0.95", "0.5"));
  const replaced = await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: other });
  assert.equal(replaced.isError, true);
  assert.match(replaced.text, /already has a registered rule .* cannot be replaced/);

  const wrongVariant = join(h.dir, "wrong.json");
  writeFileSync(wrongVariant, RULE_TEXT.replace('"treatment": "lanes_v1"', '"treatment": "lanes_v9"'));
  const h2 = await start();
  const bad = await h2.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: wrongVariant });
  assert.match(bad.text, /lanes_v9 is not a variant of agent_routing/);
  await h2.stop();
  await h.stop();
});

test("get_experiment_results and evaluate_decision_rule: a compact summary, and the registered rule only", async () => {
  const h = await start();
  const unregistered = await h.call("evaluate_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  assert.match(unregistered.text, /has no registered rule/);
  await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  h.fake.start();

  const res = await h.call("get_experiment_results", { experiment_id: EXPERIMENT_ID });
  assert.equal(res.isError, false, res.text);
  assert.equal(res.data["as_of"], "2026-11-28T20:00:00.500000Z");
  assert.ok(h.fake.requests.some((r) => r.method === "POST" && r.path.endsWith("/results/refresh/")));
  const cost = res.data["metrics"].find((m: any) => m.metric === "task_cost");
  assert.equal(cost.variants.control.n, 114);
  assert.ok(Math.abs(cost.variants.control.mean - 0.5032) < 1e-4);
  assert.equal(cost.inference.lanes_v1.chance_to_win, 1);
  assert.equal(cost.inference.lanes_v1.interval.length, 2);
  assert.equal(res.data["results_sha256"].length, 64);
  assert.ok(existsSync(res.data["saved_to"]));

  const edited = join(h.dir, "edited.json");
  writeFileSync(edited, RULE_TEXT.replace('"min_probability": 0.9', '"min_probability": 0.5'));
  const tampered = await h.call("evaluate_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: edited });
  assert.equal(tampered.isError, true);
  assert.match(tampered.text, /hashes to [0-9a-f]{64}, but the rule registered for experiment 7 .* is [0-9a-f]{64}: the rule was changed after registration/);

  const ev = await h.call("evaluate_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
  assert.equal(ev.isError, false, ev.text);
  assert.equal(ev.data["evaluation"].outcome, "ship");
  assert.deepEqual(ev.data["evaluation"].conditions.map((c: any) => c.passed), [true, true, true]);
  assert.equal(h.fake.completes().length, 0);
  await h.stop();
});

test("propose_rollout: the exact End Experiment request, what the flag serves after, and nothing sent", async () => {
  const h = await start();
  const id = await proposed(h);
  assert.match(id, /^rp-[0-9a-f]{16}$/);
  const stored = h.proposal(id);
  assert.equal(stored.proposal_sha256, sha256Hex(canonicalJson(stored.proposal)));
  assert.equal(id, `rp-${stored.proposal_sha256.slice(0, 16)}`);
  const p = stored.proposal;
  assert.equal(p.experiment.id, EXPERIMENT_ID);
  assert.equal(p.evaluation.outcome, "ship");
  assert.deepEqual(p.request.body, { rollout_decision: "variant", rollout_variant: LANES_V1_OPTION });
  assert.match(p.request.url, /^http:\/\/127\.0\.0\.1:\d+\/api\/v1\/environments\/\{environment\}\/experiments\/7\/complete\/$/);
  assert.equal(p.after.rollout, "lanes_v1");
  assert.equal(p.after.value, "policy lanes_v1");
  assert.match(p.after.serves, /^every identity gets lanes_v1/);
  const lines = p.summary.split("\n");
  assert.equal(lines[0], 'SHIP lanes_v1: end experiment 7 ("fake experiment (tests)") on flag agent_routing with {"rollout_decision":"variant","rollout_variant":11}.');
  // propose_rollout reads the last computed results (example 03's saved answer) without a refresh.
  assert.match(lines[1]!, /^Why: every condition of the rule registered before the experiment started \(rule\.json, sha256 [0-9a-f]{12}\) holds on Flagsmith's results as of 2026-11-27T14:57:32\.144131Z:$/);
  assert.match(lines[2]!, /^ {2}\[pass\] primary: chance to beat control on task_cost 1\.000 is at least the bar 0\.95$/);
  assert.match(lines[3]!, /^ {2}\[pass\] guardrail: .* = 1\.000, at least the bar 0\.9$/);
  assert.match(lines[4]!, /^ {2}\[pass\] no_guardrail_loss: chance to beat control on task_solved 0\.997 is not below the losing line 0\.05$/);
  assert.equal(lines[5], "After: every identity gets lanes_v1 (policy lanes_v1).");
  assert.equal(p.rule.sha256, sha256Hex(RULE_TEXT));
  assert.equal(p.rule.registered.experiment_status, "created");
  assert.equal(h.fake.completes().length, 0, "a proposal sends nothing to Flagsmith");
  assert.deepEqual(events(h), ["rule_registered", "rule_evaluated", "rollout_proposed"]);

  // A losing treatment: the proposal ends the experiment with control.
  const k = await start();
  await k.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: k.rule });
  k.fake.start();
  k.fake.loseOnCost();
  const keep = await k.call("propose_rollout", { experiment_id: EXPERIMENT_ID, rule_path: k.rule });
  assert.equal(keep.isError, false, keep.text);
  assert.equal(keep.data["outcome"], "keep");
  assert.deepEqual(keep.data["request"].body, { rollout_decision: "control" });
  assert.match(keep.data["after"].serves, /every identity gets the flag's own value \(control\)/);
  assert.match(keep.data["summary"], /^KEEP control: end experiment 7 .* with \{"rollout_decision":"control"\}\.\nWhy: primary fails under the rule/);
  assert.match(keep.data["summary"], /\[FAIL\] primary: chance to beat control on task_cost 0\.400 is below the bar 0\.95/);
  assert.equal(keep.data["approve_command"], `FORKBILL_STATE_DIR=${join(k.dir, "state")} forkbill-mcp approve ${keep.data["proposal_id"]}`);
  await k.stop();
  await h.stop();
});

test("apply_rollout refuses with no approval, a wrong or edited signature, an expired approval or another proposal's", async () => {
  const h = await start();
  const id = await proposed(h);
  const refused = async (pattern: RegExp): Promise<void> => {
    const r = await h.call("apply_rollout", { proposal_id: id });
    assert.equal(r.isError, true, r.text);
    assert.match(r.text, pattern);
    assert.match(r.text, /Nothing was sent to Flagsmith/);
  };
  await refused(/nobody has approved proposal rp-[0-9a-f]{16}/);

  writeApproval(h, approvalFor(h, id, {}, "a-different-secret-0123456789abcdef"), id);
  await refused(/signature does not verify/);

  writeApproval(h, { ...approvalFor(h, id), approver: "someone else" }, id);
  await refused(/signature does not verify/);

  writeApproval(h, approvalFor(h, id, { proposal_sha256: "0".repeat(64) }), id);
  await refused(/the approval is for proposal .* not for rp-/);

  const expired = approvalFor(h, id, { approved_at: new Date(h.clock.now).toISOString(), expires_at: new Date(h.clock.now + 60_000).toISOString() });
  writeApproval(h, expired, id);
  h.clock.now += 2 * 60_000;
  await refused(/the approval expired at/);

  assert.equal(h.fake.completes().length, 0, "no refused apply reached End Experiment");
  assert.equal(h.fake.experiment["status"], "running");
  assert.deepEqual(events(h).filter((e) => e === "apply_refused").length, 5);

  // A proposal edited after it was written no longer matches its id.
  const file = join(h.dir, "state", "proposals", `${id}.json`);
  const edited = JSON.parse(readFileSync(file, "utf8")) as StoredProposal;
  (edited.proposal.request.body as { rollout_variant: number }).rollout_variant = 99;
  writeFileSync(file, JSON.stringify(edited));
  const r = await h.call("apply_rollout", { proposal_id: id });
  assert.match(r.text, /was changed after it was written/);
  await h.stop();
});

test("apply_rollout with a valid approval: one End Experiment, read back, a receipt, and no second use", async () => {
  const h = await start();
  const id = await proposed(h);
  writeApproval(h, approvalFor(h, id), id);
  const r = await h.call("apply_rollout", { proposal_id: id });
  assert.equal(r.isError, false, r.text);
  assert.match(r.text, /^APPLIED: experiment 7 is completed with rollout variant \(lanes_v1\)\. Approved by tester \(tty\) at /);
  assert.match(r.data["summary"], /\nChecks: experiment_completed yes, rollout_decision_matches yes, rollout_variant_matches yes, variant_weight_100 yes\.$/);
  assert.equal(r.data["verified"], true);
  assert.deepEqual(r.data["checks"], { experiment_completed: true, rollout_decision_matches: true, rollout_variant_matches: true, variant_weight_100: true });
  assert.equal(r.data["experiment_after"].rollout_variant_key, "lanes_v1");
  assert.deepEqual(r.data["flag_after"].variant_weights, { lanes_v1: 100 });
  assert.equal(r.data["approval"].approver, "tester");
  assert.equal(r.data["sdk_check"], null, "no SDK key configured, so no SDK read");
  const completes = h.fake.completes();
  assert.equal(completes.length, 1);
  assert.deepEqual(completes[0]?.body, { rollout_decision: "variant", rollout_variant: LANES_V1_OPTION });
  assert.equal(completes[0]?.path, `/api/v1/environments/${ENV_KEY}/experiments/7/complete/`);

  const again = await h.call("apply_rollout", { proposal_id: id });
  assert.equal(again.isError, true);
  assert.match(again.text, /already applied/);
  assert.equal(h.fake.completes().length, 1);

  const log = join(h.dir, "state", "audit.jsonl");
  const report = verifyLedger(log);
  assert.equal(report.ok, true, report.errors.join("; "));
  assert.deepEqual(events(h), ["rule_registered", "rule_evaluated", "rollout_proposed", "rollout_applied", "apply_refused"]);
  // The log never holds the environment key or the admin key.
  const text = readFileSync(log, "utf8");
  assert.ok(!text.includes(ENV_KEY) && !text.includes(ADMIN_KEY) && !text.includes(SECRET));
  // The repository's Python verifier accepts it too, when a Python with its packages is around.
  const py = [process.env["FORKBILL_PYTHON"], join(REPO_ROOT, ".venv", "bin", "python")].find(
    (p) => p && spawnSync(p, ["-c", "import integrity.verify_ledger"], { cwd: REPO_ROOT, env: { ...process.env, PYTHONPATH: REPO_ROOT } }).status === 0,
  );
  if (py) {
    const run = spawnSync(py, ["-m", "integrity.verify_ledger", log], { cwd: REPO_ROOT, env: { ...process.env, PYTHONPATH: REPO_ROOT }, encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  }
  await h.stop();
});

test("a Flagsmith error on End Experiment is reported and logged, and the experiment is left as it was", async () => {
  const h = await start();
  const id = await proposed(h);
  writeApproval(h, approvalFor(h, id), id);
  h.fake.completeStatus = 503;
  const r = await h.call("apply_rollout", { proposal_id: id });
  assert.equal(r.isError, true);
  // The environment key in the URL is replaced before the message leaves the server.
  assert.match(r.text, /Flagsmith answered HTTP 503 to POST .*\/environments\/<environment>\/experiments\/7\/complete\/: \{"detail":"refused by the fake"\}/);
  assert.equal(events(h).at(-1), "apply_failed");
  await h.stop();
});

test("forkbill-mcp approve refuses when stdin is not a terminal, before reading anything", () => {
  const dir = mkdtempSync(join(tmpdir(), "forkbill-approve-"));
  try {
    const run = spawnSync(process.execPath, [CLI, "approve", "rp-0123456789abcdef"], {
      input: "approve\n",
      env: { PATH: process.env["PATH"] ?? "", FORKBILL_STATE_DIR: dir, FORKBILL_APPROVAL_SECRET: SECRET },
      encoding: "utf8",
    });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /refused: stdin is not a terminal/);
    assert.equal(run.stdout, "");
    assert.ok(!existsSync(join(dir, "approvals")));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

/** runApprove with a stand-in terminal: a stream that says it is a TTY and types `answer`. */
async function approveAt(
  h: Harness,
  id: string,
  answer: string,
  env: Record<string, string> = {},
  opts: { args?: string[]; login?: string | null } = {},
): Promise<{ code: number; out: string }> {
  const input = new PassThrough() as PassThrough & { isTTY?: boolean };
  input.isTTY = true;
  const output = new PassThrough();
  let out = "";
  output.on("data", (c: Buffer) => (out += c.toString("utf8")));
  const login = opts.login === undefined ? "tester" : opts.login;
  const pending = runApprove([id, "--valid-minutes", "15", ...(opts.args ?? [])], {
    stdin: input,
    stdout: output,
    stderr: output,
    env: { FORKBILL_STATE_DIR: join(h.dir, "state"), FORKBILL_APPROVAL_SECRET: SECRET, ...env },
    home: h.dir,
    now: () => new Date(h.clock.now),
    // A stand-in for `gh api user --jq .login`: the GitHub CLI signed in as `login`, or not signed in.
    run: async (cmd, args) => {
      assert.deepEqual([cmd, ...args], ["gh", "api", "user", "--jq", ".login"]);
      if (login === null) throw new Error("gh: not logged in");
      return `${login}\n`;
    },
  });
  setTimeout(() => input.write(`${answer}\r`), 20);
  const code = await pending;
  return { code, out };
}

test("approve reads the approver from the machine: GitHub login, else the OS account, never a typed name", async () => {
  const h = await start();
  const id = await proposed(h);

  const typed = await approveAt(h, id, "approve", {}, { args: ["--as", "someone"] });
  assert.equal(typed.code, 2);
  assert.match(typed.out, /--as was removed in 0\.2\.1/);

  const notListed = await approveAt(h, id, "approve", { FORKBILL_APPROVERS: "alice,bob" });
  assert.equal(notListed.code, 2);
  assert.match(notListed.out, /refused: github:tester is not one of FORKBILL_APPROVERS \(alice, bob\)/);

  const ghRequired = await approveAt(h, id, "approve", {}, { args: ["--identity", "github"], login: null });
  assert.equal(ghRequired.code, 2);
  assert.match(ghRequired.out, /sign in with `gh auth login`/);

  const fromOs = await approveAt(h, id, "approve", {}, { login: null });
  assert.equal(fromOs.code, 0, fromOs.out);
  assert.match(fromOs.out, /You are approving as os:[^ ]+@[^ ]+ \(this machine's operating-system account\)/);
  const approval = JSON.parse(readFileSync(join(h.dir, "state", "approvals", `${id}.json`), "utf8"));
  assert.match(approval.approver, /^os:.+@.+$/);
  assert.equal(approvalProblem(h.proposal(id), approval, SECRET, new Date(h.clock.now)), null);
  await h.stop();
});

test("forkbill-mcp approve at a terminal: shows the proposal, signs on 'approve' only, and apply accepts it", async () => {
  const h = await start();
  const id = await proposed(h);

  const noSecret = await approveAt(h, id, "approve", { FORKBILL_APPROVAL_SECRET: "" });
  assert.equal(noSecret.code, 2);
  assert.match(noSecret.out, /set FORKBILL_APPROVAL_SECRET/);

  const declined = await approveAt(h, id, "yes");
  assert.equal(declined.code, 1);
  assert.match(declined.out, /Not approved/);
  assert.ok(!existsSync(join(h.dir, "state", "approvals", `${id}.json`)));

  const approved = await approveAt(h, id, "approve");
  assert.equal(approved.code, 0, approved.out);
  assert.match(approved.out, new RegExp(`Rollout proposal ${id}`));
  assert.match(approved.out, /SHIP lanes_v1: end experiment 7/);
  assert.match(approved.out, /\[pass\] guardrail: /);
  assert.match(approved.out, /request +POST .*\/experiments\/7\/complete\//);
  assert.match(approved.out, /\{"rollout_decision":"variant","rollout_variant":11\}/);
  assert.match(approved.out, /You are approving as github:tester \(the GitHub CLI's signed-in account/);
  assert.match(approved.out, /Approved by github:tester until 2026-11-28T20:16:00\.000Z/);
  assert.ok(!approved.out.includes(SECRET));
  const approval = JSON.parse(readFileSync(join(h.dir, "state", "approvals", `${id}.json`), "utf8"));
  assert.equal(approvalProblem(h.proposal(id), approval, SECRET, new Date(h.clock.now)), null);
  assert.deepEqual(events(h).slice(-2), ["rollout_declined", "rollout_approved"]);

  const r = await h.call("apply_rollout", { proposal_id: id });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.data["approval"].via, "tty");
  assert.equal(r.data["verified"], true);

  const after = await approveAt(h, id, "approve");
  assert.equal(after.code, 2);
  assert.match(after.out, /already applied/);
  await h.stop();
});

test("approval by GitHub comment: an issue per proposal, and only an allowed, unedited /approve counts", async () => {
  const ghDir = mkdtempSync(join(tmpdir(), "forkbill-gh-"));
  const gh = join(ghDir, "gh");
  writeFileSync(
    gh,
    [
      `#!${process.execPath}`,
      'const fs = require("node:fs"); const path = require("node:path"); const dir = process.env.FAKE_GH_DIR;',
      "const args = process.argv.slice(2);",
      'if (args[0] === "issue" && args[1] === "create") {',
      '  fs.writeFileSync(path.join(dir, "issue.json"), JSON.stringify({ args, body: fs.readFileSync(0, "utf8") }));',
      '  process.stdout.write("https://github.com/acme/widgets/issues/5\\n");',
      '} else if (args[0] === "api" && args[1] === "repos/acme/widgets/issues/5/comments?per_page=100") {',
      '  const f = path.join(dir, "comments.json"); process.stdout.write(fs.existsSync(f) ? fs.readFileSync(f, "utf8") : "[]");',
      '} else { process.stderr.write("fake gh: unexpected " + args.join(" ")); process.exit(1); }',
      "",
    ].join("\n"),
  );
  chmodSync(gh, 0o755);
  const h = await start({
    FORKBILL_GITHUB_REPO: "acme/widgets",
    FORKBILL_APPROVERS: "alice, @bob",
    FORKBILL_GH_BIN: gh,
    FORKBILL_GITHUB_APPROVAL_MINUTES: "120",
    FAKE_GH_DIR: ghDir,
  });
  try {
    await h.call("register_decision_rule", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
    h.fake.start();
    const p = await h.call("propose_rollout", { experiment_id: EXPERIMENT_ID, rule_path: h.rule });
    assert.equal(p.isError, false, p.text);
    const id = p.data["proposal_id"] as string;
    assert.deepEqual(p.data["github_issue"], { url: "https://github.com/acme/widgets/issues/5", number: 5 });
    assert.match(p.data["note"], new RegExp(`alice, bob comments \`/approve ${id}\` on https://github.com/acme/widgets/issues/5`));
    const opened = JSON.parse(readFileSync(join(ghDir, "issue.json"), "utf8")) as { args: string[]; body: string };
    assert.deepEqual(opened.args.slice(0, 4), ["issue", "create", "--repo", "acme/widgets"]);
    assert.ok(opened.body.includes(`/approve ${id}`) && opened.body.includes("Nothing has been sent to Flagsmith"));
    assert.ok(opened.body.includes('{"rollout_decision":"variant","rollout_variant":11}'));
    h.clock.now += 60_000;

    const comment = (login: string, body: string, edited = false) => ({
      user: { login },
      body,
      created_at: "2026-11-28T20:00:30Z",
      updated_at: edited ? "2026-11-28T20:00:50Z" : "2026-11-28T20:00:30Z",
      html_url: `https://github.com/acme/widgets/issues/5#issuecomment-${login}`,
    });
    const refusedWith = async (comments: unknown[], pattern: RegExp): Promise<void> => {
      writeFileSync(join(ghDir, "comments.json"), JSON.stringify(comments));
      const r = await h.call("apply_rollout", { proposal_id: id });
      assert.equal(r.isError, true, r.text);
      assert.match(r.text, pattern);
    };
    await refusedWith([], new RegExp(`no "/approve ${id}" comment on the issue yet`));
    await refusedWith([comment("mallory", `/approve ${id}`)], /mallory is not in FORKBILL_APPROVERS/);
    await refusedWith([comment("alice", `/approve ${id}`, true)], /the comment by alice was edited/);
    await refusedWith([comment("bob", "/approve rp-0000000000000000"), comment("bob", `please /approve ${id}`)], /no "\/approve rp-/);
    assert.equal(h.fake.completes().length, 0);

    writeFileSync(join(ghDir, "comments.json"), JSON.stringify([comment("mallory", `/approve ${id}`), comment("Alice", ` /approve ${id}\n`)]));
    const r = await h.call("apply_rollout", { proposal_id: id });
    assert.equal(r.isError, false, r.text);
    assert.deepEqual(r.data["approval"], {
      approver: "github:Alice",
      via: "github",
      approved_at: "2026-11-28T20:00:30Z",
      expires_at: "2026-11-28T22:00:30.000Z",
      evidence: "https://github.com/acme/widgets/issues/5#issuecomment-Alice",
    });
    assert.equal(h.fake.completes().length, 1);
    assert.ok(events(h).includes("rollout_issue_opened"));
  } finally {
    await h.stop();
    rmSync(ghDir, { recursive: true, force: true });
  }
});

test("the Admin API through the Flagsmith CLI: `flagsmith api <path> -X <method> --input -`", async () => {
  const dir = mkdtempSync(join(tmpdir(), "forkbill-cli-"));
  try {
    const bin = join(dir, "flagsmith");
    writeFileSync(
      bin,
      `#!${process.execPath}\nconst input = require("node:fs").readFileSync(0, "utf8");\nif (process.argv.some((a) => a.endsWith("/fail"))) { process.stderr.write("not found: ${ENV_KEY}"); process.exit(3); }\nprocess.stdout.write(JSON.stringify({ argv: process.argv.slice(2), input, noInput: process.env.FLAGSMITH_NO_INPUT }));\n`,
    );
    chmodSync(bin, 0o755);
    const scrub = (t: string): string => t.split(ENV_KEY).join("<environment>");
    const api = new CliAdminApi(bin, scrub, { PATH: process.env["PATH"] ?? "" });
    const out = (await api.request("POST", "environments/e/experiments/1/complete/", { rollout_decision: "control" })) as Record<string, unknown>;
    assert.deepEqual(out["argv"], ["api", "api/v1/environments/e/experiments/1/complete/", "-X", "POST", "--input", "-"]);
    assert.equal(out["input"], '{"rollout_decision":"control"}');
    assert.equal(out["noInput"], "1");
    await assert.rejects(api.request("GET", "fail"), (err: Error) => /exited 3: not found: <environment>/.test(err.message));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
