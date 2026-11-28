/**
 * The repository's hash-chained ledger, in TypeScript: the same records `integrity/ledger.py`
 * writes and `integrity/verify_ledger.py` checks.
 *
 * Each line is one record `{seq, ts, kind, payload, prev_hash, hash}`, with
 * `hash = sha256(prev_hash_hex + canonical_json(payload))` and `prev_hash = "0" * 64` for the
 * first record. `canonical_json` is Python's
 * `json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False)` encoded as UTF-8,
 * and `canonicalJson` here reproduces it byte for byte: keys sorted by code point, strings
 * escaped as Python escapes them, integers as digits and other numbers the way Python's `repr`
 * prints a float (`1e-07`, `100000.0`).
 *
 * A JSON number read back from a file keeps its spelling (`parseJsonExact`), because Python
 * hashes `1.0` and `1` differently and `JSON.parse` cannot tell them apart.
 */

import { createHash } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, statSync, unlinkSync, writeSync } from "node:fs";
import { dirname } from "node:path";

export const GENESIS = "0".repeat(64);

/** The record kinds `harness.schema.LedgerKind` accepts; the Python verifier rejects any other. */
export const LEDGER_KINDS = ["task_done", "event_sent", "env_snapshot", "exclusion", "config", "kill_switch"] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export interface LedgerRecord {
  seq: number;
  ts: string;
  kind: LedgerKind;
  payload: Record<string, unknown>;
  prev_hash: string;
  hash: string;
}

export class CanonicalJsonError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CanonicalJsonError";
  }
}

/** A number as it was spelled in a JSON text, so that `1.0` stays a float as it does in Python. */
export class JsonNumber {
  constructor(readonly lexeme: string) {}
  get isInteger(): boolean {
    return !/[.eE]/.test(this.lexeme);
  }
  valueOf(): number {
    return Number(this.lexeme);
  }
  toJSON(): number {
    return Number(this.lexeme);
  }
}

export function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Python's `repr(float)`: the shortest round-trip digits, in exponent form below 1e-4 and from 1e16. */
export function pythonFloatRepr(x: number): string {
  if (!Number.isFinite(x)) throw new CanonicalJsonError(`${x} has no JSON form`);
  if (x === 0) return Object.is(x, -0) ? "-0.0" : "0.0";
  const sign = x < 0 ? "-" : "";
  // toExponential() with no argument gives as many digits as needed to round-trip, as repr does.
  const [mantissa, exp] = Math.abs(x).toExponential().split("e") as [string, string];
  const digits = mantissa.replace(".", "");
  const e = Number(exp);
  if (e < -4 || e >= 16) {
    const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${m}e${e < 0 ? "-" : "+"}${String(Math.abs(e)).padStart(2, "0")}`;
  }
  if (e < 0) return `${sign}0.${"0".repeat(-e - 1)}${digits}`;
  const whole = digits.slice(0, e + 1).padEnd(e + 1, "0");
  const frac = digits.slice(e + 1) || "0";
  return `${sign}${whole}.${frac}`;
}

/**
 * A JavaScript number as Python's json.dumps prints the value Python reads back from
 * `JSON.stringify`: an integer below 1e21 is written as digits and read as an int, anything else
 * is read as a float.
 */
function numberText(x: number): string {
  if (!Number.isFinite(x)) throw new CanonicalJsonError(`${x} has no JSON form`);
  if (Number.isInteger(x) && Math.abs(x) < 1e21) return Object.is(x, -0) ? "0" : String(x);
  return pythonFloatRepr(x);
}

function lexemeText(n: JsonNumber): string {
  if (n.isInteger) return BigInt(n.lexeme).toString();
  return pythonFloatRepr(Number(n.lexeme));
}

/** Code point order, which is how Python sorts str keys (UTF-16 order differs above U+E000). */
function compareKeys(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    let x = a.charCodeAt(i);
    let y = b.charCodeAt(i);
    if (x === y) continue;
    if (x >= 0xd800) x += x >= 0xe000 ? -0x800 : 0x2000;
    if (y >= 0xd800) y += y >= 0xe000 ? -0x800 : 0x2000;
    return x - y;
  }
  return a.length - b.length;
}

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function stringText(s: string): string {
  // Python cannot UTF-8 encode a lone surrogate, so its verifier could never hash one.
  if (LONE_SURROGATE.test(s)) throw new CanonicalJsonError("a string holds a lone surrogate");
  // JSON.stringify escapes exactly what ensure_ascii=False escapes: " \ and U+0000 to U+001F.
  return JSON.stringify(s);
}

/** `json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)` as a string. */
export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (value === true) return "true";
  if (value === false) return "false";
  if (typeof value === "number") return numberText(value);
  if (value instanceof JsonNumber) return lexemeText(value);
  if (typeof value === "string") return stringText(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v)).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    entries.sort(([a], [b]) => compareKeys(a, b));
    return `{${entries.map(([k, v]) => `${stringText(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  throw new CanonicalJsonError(`a ${typeof value} has no JSON form`);
}

/** `sha256(prev_hash_hex + canonical_json(payload))` as lowercase hex. */
export function recordHash(prevHash: string, payload: unknown): string {
  return sha256Hex(Buffer.concat([Buffer.from(prevHash, "ascii"), Buffer.from(canonicalJson(payload), "utf8")]));
}

/**
 * Parse JSON, keeping every number as a `JsonNumber` with its original spelling. Strict RFC 8259:
 * no comments, no trailing commas, no NaN. A repeated key keeps its last value, as Python does.
 */
export function parseJsonExact(text: string): unknown {
  let i = 0;
  const fail = (what: string): never => {
    throw new SyntaxError(`${what} at position ${i}`);
  };
  const ws = (): void => {
    while (i < text.length && " \t\n\r".includes(text[i]!)) i++;
  };
  const value = (): unknown => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      const obj: Record<string, unknown> = {};
      ws();
      if (text[i] === "}") {
        i++;
        return obj;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail("expected a key");
        const key = string();
        ws();
        if (text[i] !== ":") fail("expected ':'");
        i++;
        Object.defineProperty(obj, key, { value: value(), enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return obj;
        }
        fail("expected ',' or '}'");
      }
    }
    if (c === "[") {
      i++;
      const arr: unknown[] = [];
      ws();
      if (text[i] === "]") {
        i++;
        return arr;
      }
      for (;;) {
        arr.push(value());
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") {
          i++;
          return arr;
        }
        fail("expected ',' or ']'");
      }
    }
    if (c === '"') return string();
    for (const [word, v] of [["true", true], ["false", false], ["null", null]] as const) {
      if (text.startsWith(word, i)) {
        i += word.length;
        return v;
      }
    }
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i, i + 400));
    if (!m) fail("unexpected character");
    i += m![0].length;
    return new JsonNumber(m![0]);
  };
  const string = (): string => {
    const start = i;
    i++;
    while (i < text.length && text[i] !== '"') {
      if (text[i] === "\\") i++;
      else if (text.charCodeAt(i) < 0x20) fail("control character in a string");
      i++;
    }
    if (i >= text.length) fail("unterminated string");
    i++;
    return JSON.parse(text.slice(start, i)) as string;
  };
  const out = value();
  ws();
  if (i !== text.length) fail("trailing characters");
  return out;
}

/** Python's `datetime.now(UTC).isoformat(timespec="milliseconds")`. */
export function ledgerTimestamp(d: Date): string {
  return d.toISOString().replace(/Z$/, "+00:00");
}

export interface LedgerOptions {
  /** The clock for `ts`. Tests pass a fixed one. */
  now?: () => Date;
  /** How long to wait for another writer's lock, in milliseconds. */
  lockTimeoutMs?: number;
}

const sleep = (ms: number): void => {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
};

function lines(text: string): string[] {
  // Split on "\n" only, as the Python writer does: JSON keeps U+2028 raw inside strings.
  return text.split("\n").filter((x) => x.trim() !== "");
}

/**
 * An append-only ledger file. Appends from this class are serialised with a lock file next to the
 * ledger (`<path>.lock`); the Python writer uses `flock` instead, so do not run the two at the
 * same moment on one file.
 */
export class Ledger {
  private readonly now: () => Date;
  private readonly lockTimeoutMs: number;

  constructor(
    readonly path: string,
    options: LedgerOptions = {},
  ) {
    this.now = options.now ?? (() => new Date());
    this.lockTimeoutMs = options.lockTimeoutMs ?? 10_000;
  }

  private withLock<T>(fn: () => T): T {
    mkdirSync(dirname(this.path), { recursive: true });
    const lock = `${this.path}.lock`;
    const deadline = Date.now() + this.lockTimeoutMs;
    let fd: number | null = null;
    while (fd === null) {
      try {
        fd = openSync(lock, "wx", 0o600);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
        try {
          // A lock left by a writer that died is removed after a minute.
          if (Date.now() - statSync(lock).mtimeMs > 60_000) unlinkSync(lock);
        } catch {
          // it went away in between
        }
        if (Date.now() > deadline) throw new Error(`${lock} is held by another writer`);
        sleep(20);
      }
    }
    try {
      return fn();
    } finally {
      closeSync(fd);
      unlinkSync(lock);
    }
  }

  /** Append one record and return it. */
  append(kind: LedgerKind, payload: Record<string, unknown>): LedgerRecord {
    if (!(LEDGER_KINDS as readonly string[]).includes(kind)) throw new Error(`unknown ledger kind ${kind}`);
    return this.withLock(() => {
      const existing = existsSync(this.path) ? lines(readFileSync(this.path, "utf8")) : [];
      let seq = 0;
      let prev = GENESIS;
      const last = existing.at(-1);
      if (last !== undefined) {
        const rec = JSON.parse(last) as { seq: number; hash: string };
        seq = Number(rec.seq) + 1;
        prev = String(rec.hash);
      }
      const body = canonicalJson(payload);
      const hash = sha256Hex(Buffer.concat([Buffer.from(prev, "ascii"), Buffer.from(body, "utf8")]));
      const ts = ledgerTimestamp(this.now());
      // The payload is written in its canonical form, so what Python reads back hashes the same.
      const line = `{"seq":${seq},"ts":${JSON.stringify(ts)},"kind":${JSON.stringify(kind)},"payload":${body},"prev_hash":"${prev}","hash":"${hash}"}\n`;
      const fd = openSync(this.path, "a", 0o600);
      try {
        writeSync(fd, line);
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      return { seq, ts, kind, payload: JSON.parse(body) as Record<string, unknown>, prev_hash: prev, hash };
    });
  }

  /** Every record, payloads parsed with `JSON.parse`. An absent file has none. */
  records(): LedgerRecord[] {
    if (!existsSync(this.path)) return [];
    return lines(readFileSync(this.path, "utf8")).map((l) => JSON.parse(l) as LedgerRecord);
  }
}

export interface LedgerVerification {
  path: string;
  ok: boolean;
  records: number;
  lastHash: string;
  errors: string[];
}

const RECORD_KEYS = ["hash", "kind", "payload", "prev_hash", "seq", "ts"];

/** Recompute the chain the way `integrity/verify_ledger.py` does, record by record. */
export function verifyLedger(path: string): LedgerVerification {
  const report: LedgerVerification = { path, ok: false, records: 0, lastHash: GENESIS, errors: [] };
  if (!existsSync(path)) {
    report.errors.push(`${path}: not found`);
    return report;
  }
  let prev = GENESIS;
  let expectedSeq: number | null = null;
  const raw = readFileSync(path, "utf8").split("\n");
  raw.forEach((line, index) => {
    if (!line.trim()) return;
    const lineno = index + 1;
    let rec: Record<string, unknown>;
    try {
      rec = parseJsonExact(line) as Record<string, unknown>;
      const keys = Object.keys(rec).sort();
      if (keys.join() !== RECORD_KEYS.join()) throw new Error("fields");
      if (!(LEDGER_KINDS as readonly unknown[]).includes(rec["kind"])) throw new Error("kind");
      if (!(rec["seq"] instanceof JsonNumber) || !rec["seq"].isInteger) throw new Error("seq");
      if (typeof rec["payload"] !== "object" || rec["payload"] === null || Array.isArray(rec["payload"])) throw new Error("payload");
    } catch {
      report.errors.push(`line ${lineno}: unreadable record`);
      return;
    }
    report.records += 1;
    const seq = Number((rec["seq"] as JsonNumber).lexeme);
    if (expectedSeq !== null && seq !== expectedSeq) report.errors.push(`line ${lineno}: seq ${seq}, expected ${expectedSeq}`);
    expectedSeq = seq + 1;
    if (rec["prev_hash"] !== prev) report.errors.push(`line ${lineno}: prev_hash does not match previous hash`);
    if (recordHash(String(rec["prev_hash"]), rec["payload"]) !== rec["hash"]) {
      report.errors.push(`line ${lineno}: hash mismatch (seq ${seq})`);
    }
    prev = String(rec["hash"]);
  });
  report.lastHash = prev;
  report.ok = report.errors.length === 0;
  return report;
}
