import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { canonicalJson, GENESIS, JsonNumber, Ledger, parseJsonExact, pythonFloatRepr, recordHash, verifyLedger } from "../src/index.js";

// dist/test/ -> kit/ts/test/fixtures and the repository root
const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, "..", "..", "test", "fixtures");
const ROOT = join(HERE, "..", "..", "..", "..");
const FIXTURE_LEDGER = join(FIXTURES, "ledger-ts.jsonl");

/** Payloads chosen where Python's json.dumps and a naive JSON.stringify disagree. */
const PAYLOADS: Array<Record<string, unknown>> = [
  { event: "rule_registered", experiment_id: 7, rule_sha256: "ab".repeat(32) },
  { event: "floats", tiny: 1e-7, small: 0.00001, edge: 0.0001, half: 0.5, big: 2 ** 70, neg: -0.00012, whole: 3, zero: -0 },
  { event: "strings", text: 'quote " backslash \\ newline \n tab \t nul \u0000 bell \u0007 del \u007f', ls: "a b", accents: "é ü ñ", emoji: "😀" },
  { event: "keys", "￿": 1, "😀": 2, B: 3, a: 4, "": 5, nested: { z: [1, { y: null, x: true }], a: false } },
  { event: "decision", conditions: { primary: { passed: false, value: 0.7258691070451737, bar: 0.95 } }, outcome: "keep" },
];

function writeLedger(path: string): Ledger {
  let tick = Date.parse("2026-11-28T20:00:00.000Z");
  const ledger = new Ledger(path, { now: () => new Date((tick += 1234)) });
  for (const p of PAYLOADS) ledger.append("config", p);
  return ledger;
}

/** A Python that can import the repository's integrity package, or null to skip. */
function python(): string | null {
  const candidates = [process.env["FORKBILL_PYTHON"], join(ROOT, ".venv", "bin", "python")].filter(Boolean) as string[];
  for (const py of candidates) {
    const r = spawnSync(py, ["-c", "import integrity.verify_ledger"], { cwd: ROOT, env: { ...process.env, PYTHONPATH: ROOT }, encoding: "utf8" });
    if (r.status === 0) return py;
  }
  return null;
}

test("canonicalJson prints what Python's json.dumps(sort_keys, compact, ensure_ascii=False) prints", () => {
  // Expected strings were printed by CPython 3.12.
  assert.equal(
    canonicalJson({ b: 1, a: [1.5, 'x \n"é😀', null, true], "￿": 1, "😀": 2, z: 1e-7, big: 2 ** 70 }),
    '{"a":[1.5,"x \\n\\"é😀",null,true],"b":1,"big":1.1805916207174113e+21,"z":1e-07,"￿":1,"😀":2}',
  );
  const cases: Array<[number, string]> = [
    [0.5, "0.5"],
    [1e-5, "1e-05"],
    [1e-7, "1e-07"],
    [1.5e-7, "1.5e-07"],
    [123.456, "123.456"],
    [1e16, "1e+16"],
    [1e22, "1e+22"],
    [0.0001, "0.0001"],
    [1234567890123.25, "1234567890123.25"],
    [5e-324, "5e-324"],
    [1.7976931348623157e308, "1.7976931348623157e+308"],
    [-0.00012, "-0.00012"],
    [100000, "100000.0"],
    [0, "0.0"],
  ];
  for (const [x, repr] of cases) assert.equal(pythonFloatRepr(x), repr, String(x));
  // A float read from a file keeps being a float, as in Python; a JS number with no fraction is an int.
  assert.equal(canonicalJson(parseJsonExact('{"a": 50.0, "b": 50, "c": 1E5, "d": -0}')), '{"a":50.0,"b":50,"c":100000.0,"d":0}');
  assert.equal(canonicalJson({ n: 50, m: 1e21, z: -0 }), '{"m":1e+21,"n":50,"z":0}');
  assert.throws(() => canonicalJson({ x: Number.NaN }));
  assert.throws(() => canonicalJson({ x: "\ud800" }), /lone surrogate/);
});

test("parseJsonExact keeps number spellings and refuses what JSON refuses", () => {
  const v = parseJsonExact('{"x": [1, 2.50, -3e2], "__proto__": {"y": "z"}}') as Record<string, unknown>;
  const x = v["x"] as JsonNumber[];
  assert.deepEqual(x.map((n) => n.lexeme), ["1", "2.50", "-3e2"]);
  assert.ok(Object.hasOwn(v, "__proto__"));
  for (const bad of ["{", "[1,]", "{'a':1}", "NaN", "01", '"\t"', "1 2"]) assert.throws(() => parseJsonExact(bad), SyntaxError, bad);
});

test("a ledger written here matches the committed fixture byte for byte and verifies", () => {
  const dir = mkdtempSync(join(tmpdir(), "forkbill-ledger-"));
  try {
    const path = join(dir, "ledger.jsonl");
    const ledger = writeLedger(path);
    if (process.env["FORKBILL_WRITE_FIXTURES"] === "1") writeFileSync(FIXTURE_LEDGER, readFileSync(path));
    assert.equal(readFileSync(path, "utf8"), readFileSync(FIXTURE_LEDGER, "utf8"));
    const records = ledger.records();
    assert.equal(records.length, PAYLOADS.length);
    assert.equal(records[0]?.prev_hash, GENESIS);
    assert.equal(records[0]?.ts, "2026-11-28T20:00:01.234+00:00");
    records.forEach((r, i) => {
      assert.equal(r.seq, i);
      assert.equal(r.hash, recordHash(r.prev_hash, r.payload));
      if (i > 0) assert.equal(r.prev_hash, records[i - 1]?.hash);
    });
    const report = verifyLedger(path);
    assert.equal(report.ok, true, report.errors.join("; "));
    assert.equal(report.records, PAYLOADS.length);

    // One edited character anywhere in a payload breaks the chain at that record.
    const lines = readFileSync(path, "utf8").split("\n");
    lines[2] = lines[2]!.replace("backslash", "backslosh");
    writeFileSync(path, lines.join("\n"));
    const broken = verifyLedger(path);
    assert.equal(broken.ok, false);
    assert.match(broken.errors.join("\n"), /line 3: hash mismatch/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the study's own ledgers, written by integrity/ledger.py, verify here", () => {
  for (const run of ["exp1", "exp2"]) {
    const path = join(ROOT, "runs", run, "ledger.jsonl");
    if (!existsSync(path)) continue;
    const report = verifyLedger(path);
    assert.equal(report.ok, true, `${run}: ${report.errors.slice(0, 3).join("; ")}`);
    assert.ok(report.records > 100, run);
  }
});

test("integrity/verify_ledger.py accepts a ledger written here, and appends to it", (t) => {
  const py = python();
  if (py === null) {
    t.skip("no Python with the repository's packages (set FORKBILL_PYTHON or create .venv); tests/unit/test_ts_ledger.py covers the fixture");
    return;
  }
  const dir = mkdtempSync(join(tmpdir(), "forkbill-ledger-py-"));
  try {
    const path = join(dir, "ledger.jsonl");
    writeLedger(path);
    const env = { ...process.env, PYTHONPATH: ROOT };
    const run = spawnSync(py, ["-m", "integrity.verify_ledger", path, "--json"], { cwd: ROOT, env, encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const report = JSON.parse(run.stdout) as { ok: boolean; records: number; errors: string[] };
    assert.equal(report.ok, true);
    assert.equal(report.records, PAYLOADS.length);
    // The Python writer continues the chain, and this verifier accepts its record.
    const append = spawnSync(
      py,
      ["-c", "import sys; from pathlib import Path; from integrity.ledger import Ledger; from harness.schema import LedgerKind; Ledger(Path(sys.argv[1])).append(LedgerKind.config, {'event': 'from_python', 'share': 50.0, 'p': 1e-07})", path],
      { cwd: ROOT, env, encoding: "utf8" },
    );
    assert.equal(append.status, 0, append.stderr);
    const both = verifyLedger(path);
    assert.equal(both.ok, true, both.errors.join("; "));
    assert.equal(both.records, PAYLOADS.length + 1);
    new Ledger(path).append("config", { event: "after_python" });
    assert.equal(verifyLedger(path).ok, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
