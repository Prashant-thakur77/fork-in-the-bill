import { dedupeKey, parseFlagWebhook, type StoredFlagChange } from "./flags";
import { verifyFlagsmithSignature, verifySignature } from "./hmac";
import { parseSnapshot } from "./payload";
import { routingBadge, SITE_FLAG_FEATURES, SITE_FLAGS_FRESH_MS, siteFlagsKey, type SiteFlags, type SiteFlagsReader } from "./siteflags";
import {
  armFromBody,
  armPagePath,
  BEACON_TIMEOUT_MS,
  CHECK_EVENT,
  CLICK_EVENT,
  CTA_FLAG,
  evaluateVisitor,
  EXPOSURE_EVENT,
  isAutomated,
  newVisitorId,
  PAGE_TIMEOUT_MS,
  sendEvent,
  visitorCookie,
  visitorFrom,
  type Fetcher,
} from "./sitecta";
import type { Store, StoredSnapshot } from "./store";
import {
  attemptKey,
  cleanEmail,
  cleanSource,
  cleanStack,
  cleanWants,
  JOIN_COPY,
  joinPage,
  parseJoinBody,
  WAITLIST_ATTEMPT_TTL_SECONDS,
  WAITLIST_MAX_ATTEMPTS,
  WAITLIST_MAX_BODY_BYTES,
  WAITLIST_MIN_PUBLIC_COUNT,
  WAITLIST_WINDOW_SECONDS,
  type JoinState,
} from "./waitlist";

export interface AppOptions {
  store: Store;
  secret: string;
  /** FLAGSMITH_WEBHOOK_SECRET; the webhook route fails closed without it. */
  flagsmithSecret?: string;
  allowedOrigins: string[];
  /** Reads the two flags the site shows from Flagsmith; without it /site/flags answers "not available". */
  siteFlags?: SiteFlagsReader;
  /** How long after a reported change the streams keep re-reading Flagsmith for the new value. */
  siteFlagsSettleMs?: number;
  /** Salt for the hashed address key used to rate-limit sign-ups; falls back to `secret`. */
  waitlistSalt?: string;
  /** The static assets (the built site). With it, GET / serves the home page for the visitor's arm. */
  assets?: { fetch(request: Request): Promise<Response> };
  /** The client-side key site experiment 1 evaluates visitors and sends events with; none disables it. */
  ctaClientKey?: string;
  /** Replaces fetch for Flagsmith's identity and events APIs (tests). */
  ctaFetcher?: Fetcher;
  /** Milliseconds the home page waits for Flagsmith before serving control. */
  ctaPageTimeoutMs?: number;
  now?: () => number; // unix seconds
  pollMs?: number;
  heartbeatMs?: number;
  maxStreamMs?: number;
}

const MAX_BODY_BYTES = 16 * 1024;
// Flagsmith payloads carry full feature objects (description, tags), so allow more than /ingest.
export const MAX_WEBHOOK_BYTES = 64 * 1024;
const FEATURE_PARAM = /^[A-Za-z0-9_.-]{1,150}$/;

/** Reads a body as text, giving up (null) once it passes maxBytes, whatever Content-Length says. */
async function readCapped(request: Request, maxBytes: number): Promise<string | null> {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (length > maxBytes) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  return new TextDecoder().decode(buf);
}

function corsHeaders(request: Request, allowed: string[]): Record<string, string> {
  const origin = request.headers.get("Origin");
  if (!origin || !(allowed.includes(origin) || allowed.includes("*"))) return {};
  return {
    "Access-Control-Allow-Origin": allowed.includes("*") ? "*" : origin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, Last-Event-ID",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra },
  });
}

function sseEvent(s: StoredSnapshot | null): string {
  const id = s ? `id: ${s.version}\n` : "";
  return `event: snapshot\n${id}data: ${JSON.stringify(s ? s.snapshot : null)}\n\n`;
}

function flagsEvent(changes: StoredFlagChange[]): string {
  return `event: flags\ndata: ${JSON.stringify({ changes })}\n\n`;
}

function siteFlagsEvent(f: SiteFlags): string {
  return `event: site_flags\ndata: ${JSON.stringify(f)}\n\n`;
}

const lastId = (changes: StoredFlagChange[]) => changes.reduce((m, c) => Math.max(m, c.id), 0);
const isSiteFlag = (feature: string | null) => !!feature && SITE_FLAG_FEATURES.includes(feature);
/** The newest stored change to a flag the site shows. */
const lastSiteFlagId = (changes: StoredFlagChange[]) => lastId(changes.filter((c) => isSiteFlag(c.feature)));
const NOT_CONFIGURED: SiteFlags = { available: false, fetched_at: null, site_notice: null, agent_routing: null };

export function createApp(opts: AppOptions) {
  const now = opts.now ?? (() => Math.floor(Date.now() / 1000));
  const pollMs = opts.pollMs ?? 2000;
  const heartbeatMs = opts.heartbeatMs ?? 15000;
  const maxStreamMs = opts.maxStreamMs ?? 10 * 60 * 1000;
  const settleMs = opts.siteFlagsSettleMs ?? 20_000;
  const { store } = opts;
  const siteFlags = (maxAgeMs?: number): Promise<SiteFlags> => (opts.siteFlags ? opts.siteFlags.get(maxAgeMs) : Promise.resolve(NOT_CONFIGURED));

  async function ingest(request: Request): Promise<Response> {
    const length = Number(request.headers.get("Content-Length") ?? "0");
    if (length > MAX_BODY_BYTES) return json({ error: "body too large" }, 413);
    const rawBody = await request.text();
    if (rawBody.length > MAX_BODY_BYTES) return json({ error: "body too large" }, 413);

    const nowS = now();
    const verdict = await verifySignature({
      secret: opts.secret,
      timestampHeader: request.headers.get("X-FB-Timestamp"),
      signatureHeader: request.headers.get("X-FB-Signature"),
      rawBody,
      nowSeconds: nowS,
    });
    if (!verdict.ok) return json({ error: verdict.reason }, verdict.status);

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return json({ error: "body is not JSON" }, 400);
    }
    const snap = parseSnapshot(parsed);
    if (!snap.ok) return json({ error: snap.error }, 400);

    // Claim the signature only after the body is known good, so a rejected body can be fixed and resent.
    if (!(await store.claimSignature(verdict.signature, verdict.ts, nowS))) {
      return json({ error: "replayed signature" }, 409);
    }
    const version = await store.putSnapshot(snap.value, nowS);
    return json({ ok: true, version }, 200);
  }

  async function flagWebhook(request: Request): Promise<Response> {
    const rawBody = await readCapped(request, MAX_WEBHOOK_BYTES);
    if (rawBody === null) return json({ error: "body too large" }, 413);
    const verdict = await verifyFlagsmithSignature({
      secret: opts.flagsmithSecret ?? "",
      signatureHeader: request.headers.get("X-Flagsmith-Signature"),
      rawBody,
    });
    if (!verdict.ok) return json({ error: verdict.reason }, verdict.status);
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      return json({ error: "body is not JSON" }, 400);
    }
    const nowS = now();
    const change = await parseFlagWebhook(parsed, nowS);
    if (!change.ok) return json({ error: change.error }, 400);
    const stored = await store.addFlagChange(change.value, await dedupeKey(change.value), nowS);
    // A change to a flag the site shows: forget the held copy so the next read asks Flagsmith.
    if (isSiteFlag(change.value.feature)) opts.siteFlags?.drop();
    // A duplicate is answered 200 so Flagsmith does not keep retrying a delivery we already hold.
    return json({ ok: true, stored }, 200);
  }

  /**
   * Adds one address to the updates list. Same-origin only: the request must carry an Origin, and
   * it must be this Worker's own origin or one the site is served from. Answers JSON to a script
   * and a small page to a plain form post.
   */
  async function joinWaitlist(request: Request, cors: Record<string, string>): Promise<Response> {
    const wantsJson = (request.headers.get("Content-Type") ?? "").includes("application/json") || (request.headers.get("Accept") ?? "").includes("application/json");
    let said: { wants: ReturnType<typeof cleanWants>; stack: string } = { wants: "", stack: "" };
    const answer = (state: JoinState, extra: Record<string, string> = {}): Response => {
      const c = JOIN_COPY[state];
      if (wantsJson) return json({ ok: state === "joined" || state === "already", state, message: `${c.title} ${c.text}` }, c.status, { ...cors, ...extra });
      return new Response(joinPage(state, said), { status: c.status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...extra } });
    };
    const origin = request.headers.get("Origin");
    const own = new URL(request.url).origin;
    if (!origin || !(origin === own || opts.allowedOrigins.includes(origin))) return json({ error: "origin not allowed" }, 403);

    const rawBody = await readCapped(request, WAITLIST_MAX_BODY_BYTES);
    if (rawBody === null) return json({ error: "body too large" }, 413, cors);
    const body = parseJoinBody(request.headers.get("Content-Type") ?? "", rawBody);
    if (!body) return json({ error: "send JSON or a form" }, 415, cors);

    const nowS = now();
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const key = await attemptKey(opts.waitlistSalt || opts.secret, ip, nowS);
      const attempts = await store.waitlistAttempt(key, nowS, nowS - WAITLIST_WINDOW_SECONDS, nowS - WAITLIST_ATTEMPT_TTL_SECONDS);
      if (attempts > WAITLIST_MAX_ATTEMPTS) return answer("slow", { "Retry-After": String(WAITLIST_WINDOW_SECONDS) });
      // A filled trap field means a script: answer as if it worked and store nothing.
      if (typeof body.trap === "string" && body.trap.trim() !== "") return answer("joined");
      const email = cleanEmail(body.email);
      if (!email) return answer("invalid");
      said = { wants: cleanWants(body.wants), stack: cleanStack(body.stack) };
      const added = await store.joinWaitlist({ email, wants: said.wants, stack: said.stack, source: cleanSource(body.source) }, nowS);
      return answer(added ? "joined" : "already");
    } catch {
      return answer("error");
    }
  }

  /* ---------- site experiment 1 (prereg/experiment-site-1.md) ---------- */

  const ctaKey = opts.ctaClientKey ?? "";
  const evaluate = (vid: string, timeoutMs: number) => evaluateVisitor({ clientKey: ctaKey, vid, timeoutMs, fetcher: opts.ctaFetcher });
  const emit = (event: Parameters<typeof sendEvent>[0]["event"]) => sendEvent({ clientKey: ctaKey, event, nowMs: now() * 1000, fetcher: opts.ctaFetcher });

  /**
   * The home page, prerendered for the visitor's arm. Any failure (no key, Flagsmith slow or down,
   * an odd answer, a missing file) serves the plain page, which is control and is not measured.
   */
  async function homePage(request: Request, assets: NonNullable<AppOptions["assets"]>): Promise<Response> {
    const url = new URL(request.url);
    const plain = () => assets.fetch(new Request(url, { method: request.method }));
    try {
      const had = visitorFrom(request.headers.get("Cookie"));
      const vid = had ?? newVisitorId();
      const a = await evaluate(vid, opts.ctaPageTimeoutMs ?? PAGE_TIMEOUT_MS);
      let page: Response | null = null;
      if (a) {
        const r = await assets.fetch(new Request(new URL(armPagePath(a.arm), url), { method: request.method }));
        if (r.status === 200) page = r;
      }
      const served = page ?? (await plain());
      const res = new Response(served.body, served);
      res.headers.delete("ETag");
      res.headers.set("Cache-Control", "private, no-store");
      res.headers.set("Vary", "Cookie");
      res.headers.set("X-Site-Arm", page && a ? a.arm : "fallback");
      if (!had) res.headers.append("Set-Cookie", visitorCookie(vid));
      return res;
    } catch {
      return plain();
    }
  }

  /** The visitor id of a beacon from the site's own pages, or the response refusing it. */
  function beaconVisitor(request: Request, cors: Record<string, string>): string | Response {
    const origin = request.headers.get("Origin");
    const own = new URL(request.url).origin;
    if (!origin || !(origin === own || opts.allowedOrigins.includes(origin))) return json({ error: "origin not allowed" }, 403);
    return visitorFrom(request.headers.get("Cookie")) ?? json({ error: "no visitor id" }, 400, cors);
  }

  /** The home page has rendered with an arm: record the exposure, once, if Flagsmith agrees. */
  async function ctaSeen(request: Request, cors: Record<string, string>): Promise<Response> {
    const vid = beaconVisitor(request, cors);
    if (vid instanceof Response) return vid;
    const arm = armFromBody((await readCapped(request, 256)) ?? "");
    if (!arm) return json({ error: "send {arm}" }, 400, cors);
    const no = (reason: string) => json({ recorded: false, reason }, 200, cors);
    if (isAutomated(request.headers.get("User-Agent"))) return no("automated client: not measured");
    const a = await evaluate(vid, BEACON_TIMEOUT_MS);
    if (!a) return no("Flagsmith did not answer");
    if (a.experimentId === null) return no("not enrolled in a running experiment");
    if (a.arm !== arm) return no("the page showed another arm than Flagsmith assigned");
    try {
      if (!(await store.siteAbExpose(vid, arm, now()))) return no("already exposed");
      const status = await emit({ event: EXPOSURE_EVENT, vid, featureName: CTA_FLAG, value: a.variant, experimentId: a.experimentId });
      // Not accepted: forget it, so the next view sends it again.
      if (status < 200 || status >= 300) await store.siteAbForget(vid);
      return json({ recorded: status >= 200 && status < 300, arm, flagsmith: status }, 200, cors);
    } catch {
      return json({ error: "store unavailable" }, 503, cors);
    }
  }

  /** A click on the hero's main button: the metric event, for an exposed visitor's first click. */
  async function ctaClick(request: Request, cors: Record<string, string>): Promise<Response> {
    const vid = beaconVisitor(request, cors);
    if (vid instanceof Response) return vid;
    const arm = armFromBody((await readCapped(request, 256)) ?? "");
    if (!arm) return json({ error: "send {arm}" }, 400, cors);
    if (isAutomated(request.headers.get("User-Agent"))) {
      // A check from curl or a headless browser: an event that is no experiment's metric.
      const status = await emit({ event: CHECK_EVENT, vid, value: arm });
      return json({ counted: false, check: true, event: CHECK_EVENT, flagsmith: status }, 200, cors);
    }
    try {
      if (!(await store.siteAbClick(vid, arm, now()))) return json({ counted: false, reason: "not exposed to this arm, or not the first click" }, 200, cors);
    } catch {
      return json({ error: "store unavailable" }, 503, cors);
    }
    const status = await emit({ event: CLICK_EVENT, vid, value: "1" });
    return json({ counted: true, event: CLICK_EVENT, flagsmith: status }, 200, cors);
  }

  function stream(request: Request, cors: Record<string, string>, experiment?: string, feature?: string): Response {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const enc = new TextEncoder();
    let closed = false;
    request.signal?.addEventListener("abort", () => {
      closed = true;
    });

    const write = async (text: string) => {
      try {
        await writer.write(enc.encode(text));
      } catch {
        closed = true;
      }
    };
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    const run = async () => {
      const started = Date.now();
      await write("retry: 3000\n\n");
      let current = await store.latest(experiment);
      await write(sseEvent(current));
      let flags = await store.flagHistory({ feature });
      await write(flagsEvent(flags));
      // The flags the site itself shows: sent on connect, and again whenever their values change.
      let siteKey = "";
      let siteChangeId = opts.siteFlags ? lastSiteFlagId(feature ? await store.flagHistory({}) : flags) : 0;
      let settleUntil = 0;
      const sendSiteFlags = async () => {
        if (!opts.siteFlags) return;
        const next = await siteFlags(Date.now() < settleUntil ? SITE_FLAGS_FRESH_MS : undefined);
        const key = siteFlagsKey(next);
        if (key === siteKey) return;
        siteKey = key;
        await write(siteFlagsEvent(next));
      };
      await sendSiteFlags();
      let lastVersion = await store.version();
      let lastBeat = Date.now();
      while (!closed && Date.now() - started < maxStreamMs) {
        await sleep(pollMs);
        if (closed) break;
        try {
          const v = await store.version();
          if (v !== lastVersion) {
            lastVersion = v;
            const next = await store.latest(experiment);
            if (next && (!current || next.version !== current.version)) {
              current = next;
              await write(sseEvent(current));
              lastBeat = Date.now();
            }
            const nextFlags = await store.flagHistory({ feature });
            if (lastId(nextFlags) !== lastId(flags)) {
              flags = nextFlags;
              await write(flagsEvent(flags));
              lastBeat = Date.now();
            }
            if (opts.siteFlags) {
              // The webhook may have arrived in another isolate, so the change is read from the store;
              // Flagsmith's edge can take a moment to serve the new value, so keep asking for a while.
              const id = lastSiteFlagId(feature ? await store.flagHistory({}) : nextFlags);
              if (id !== siteChangeId) {
                siteChangeId = id;
                settleUntil = Date.now() + settleMs;
                opts.siteFlags.drop();
              }
            }
          }
          await sendSiteFlags();
        } catch {
          // A transient D1 error should not end the stream; try again on the next poll.
        }
        if (Date.now() - lastBeat >= heartbeatMs) {
          await write(`: heartbeat ${now()}\n\n`);
          lastBeat = Date.now();
        }
      }
      try {
        await writer.close();
      } catch {
        // already closed by the client
      }
    };
    const done = run();

    return Object.assign(
      new Response(readable, {
        status: 200,
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-store",
          Connection: "keep-alive",
          ...cors,
        },
      }),
      { done },
    );
  }

  return {
    async fetch(request: Request, ctx?: { waitUntil(p: Promise<unknown>): void }): Promise<Response> {
      const url = new URL(request.url);
      const cors = corsHeaders(request, opts.allowedOrigins);
      const experimentParam = url.searchParams.get("experiment") ?? undefined;
      const experiment = experimentParam && /^[a-z0-9_-]{1,32}$/.test(experimentParam) ? experimentParam : undefined;
      const featureParam = url.searchParams.get("feature") ?? undefined;
      const feature = featureParam && FEATURE_PARAM.test(featureParam) ? featureParam : undefined;

      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: cors });
      }
      if (url.pathname === "/ingest") {
        if (request.method !== "POST") return json({ error: "method not allowed" }, 405, { Allow: "POST" });
        return ingest(request);
      }
      if (url.pathname === "/flagsmith/webhook") {
        if (request.method !== "POST") return json({ error: "method not allowed" }, 405, { Allow: "POST" });
        return flagWebhook(request);
      }
      if (url.pathname === "/waitlist") {
        if (request.method === "POST") return joinWaitlist(request, cors);
        // The form lives on the updates page; nothing is ever listed here.
        if (request.method === "GET" || request.method === "HEAD") return new Response(null, { status: 303, headers: { Location: "/updates" } });
        return json({ error: "method not allowed" }, 405, { Allow: "GET, POST" });
      }
      if (url.pathname === "/waitlist/count" && request.method === "GET") {
        const n = await store.waitlistCount();
        return json({ count: n >= WAITLIST_MIN_PUBLIC_COUNT ? n : null }, 200, cors);
      }
      if (url.pathname === "/flags/history" && request.method === "GET") {
        const limitParam = Number(url.searchParams.get("limit") ?? "");
        const limit = Number.isInteger(limitParam) && limitParam > 0 ? limitParam : undefined;
        return json({ changes: await store.flagHistory({ feature, limit }) }, 200, cors);
      }
      if (url.pathname === "/site/flags" && request.method === "GET") {
        return json(await siteFlags(), 200, cors);
      }
      if (url.pathname === "/site/ab/seen" || url.pathname === "/site/ab/click") {
        if (request.method !== "POST") return json({ error: "method not allowed" }, 405, { Allow: "POST" });
        return url.pathname === "/site/ab/seen" ? ctaSeen(request, cors) : ctaClick(request, cors);
      }
      if (url.pathname === "/site/ab/me" && request.method === "GET") {
        // Which arm this browser is in, for the page that explains the experiment.
        const vid = visitorFrom(request.headers.get("Cookie"));
        const a = vid ? await evaluate(vid, BEACON_TIMEOUT_MS) : null;
        return json({ arm: a?.arm ?? null, enrolled: !!a && a.experimentId !== null, reason: vid ? (a ? null : "Flagsmith did not answer") : "no visitor id yet" }, 200, cors);
      }
      if (url.pathname === "/site/ab/stats" && request.method === "GET") {
        try {
          return json({ flag: CTA_FLAG, metric: CLICK_EVENT, arms: await store.siteAbCounts(), as_of: now() }, 200, cors);
        } catch {
          return json({ error: "store unavailable" }, 503, cors);
        }
      }
      if (url.pathname.startsWith("/ab/")) {
        // The per-arm copies of the home page are served only through /.
        return new Response(null, { status: 302, headers: { Location: "/" } });
      }
      if (url.pathname === "/" && opts.assets && (request.method === "GET" || request.method === "HEAD")) {
        return homePage(request, opts.assets);
      }
      if (url.pathname === "/badge/routing.json" && request.method === "GET") {
        // Read by shields.io, which keeps its own copy for cacheSeconds.
        return json(routingBadge(await siteFlags()), 200, { ...cors, "Cache-Control": "public, max-age=60", "Access-Control-Allow-Origin": "*" });
      }
      if (url.pathname === "/state" && request.method === "GET") {
        const s = await store.latest(experiment);
        return json(s ? s.snapshot : null, 200, {
          ...cors,
          ...(s ? { "X-Board-Version": String(s.version) } : {}),
        });
      }
      if (url.pathname === "/stream" && request.method === "GET") {
        const res = stream(request, cors, experiment, feature);
        ctx?.waitUntil((res as Response & { done: Promise<void> }).done);
        return res;
      }
      if (url.pathname === "/" && request.method === "GET") {
        return json({ ok: true, endpoints: ["POST /ingest", "POST /flagsmith/webhook", "GET /state", "GET /flags/history", "GET /stream", "GET /site/flags", "GET /badge/routing.json", "POST /waitlist", "GET /waitlist/count", "POST /site/ab/seen", "POST /site/ab/click", "GET /site/ab/me", "GET /site/ab/stats"] }, 200, cors);
      }
      return json({ error: "not found" }, 404, cors);
    },
  };
}
