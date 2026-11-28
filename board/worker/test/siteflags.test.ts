import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { signFlagsmith } from "../src/hmac";
import {
  cleanNotice,
  createSiteFlagsReader,
  newSiteFlagsCache,
  NOTICE_MAX_CHARS,
  parseSiteFlags,
  routingBadge,
  SITE_FLAGS_TTL_MS,
  SITE_FLAGS_URL,
  type SiteFlags,
} from "../src/siteflags";
import { MemoryStore } from "../src/store";

const SECRET = "fs-webhook-secret";
const ORIGIN = "https://board.example.dev";
const KEY = "client-side-key";
const NOW = 1_800_000_000;

const LANES = '{"policy":"lanes_v1","schema":1,"main":{"model":"m-large","max_tokens":8000},"delegate":{"model":"m-small"},"caps":{"usd_per_task":0.6}}';
const CONTROL = '{"policy":"control","schema":1,"main":{"model":"m-large"},"delegate":{"model":"m-large"}}';

/** Flagsmith's flags response for an environment, as its edge API returns it. */
function flagsBody(notice = "Both experiments are decided.", routing = LANES) {
  return [
    { feature: { id: 1, name: "fib_smoke", type: "MULTIVARIATE" }, enabled: false, feature_state_value: "control", reason: "DEFAULT" },
    { feature: { id: 2, name: "agent_routing", type: "MULTIVARIATE" }, enabled: true, feature_state_value: routing, reason: "DEFAULT" },
    { feature: { id: 3, name: "routing_kill", type: "STANDARD" }, enabled: false, feature_state_value: null, reason: "DEFAULT" },
    { feature: { id: 4, name: "site_notice", type: "STANDARD" }, enabled: true, feature_state_value: notice, reason: "DEFAULT" },
  ];
}

/** A stand-in for Flagsmith: answers with whatever `body` holds now and counts the calls. */
function fakeFlagsmith(initial: unknown = flagsBody()) {
  const f = {
    body: initial,
    status: 200,
    calls: [] as { url: string; key: string | null }[],
    fetcher: async (url: string, init: RequestInit) => {
      f.calls.push({ url, key: new Headers(init.headers).get("X-Environment-Key") });
      return new Response(JSON.stringify(f.body), { status: f.status, headers: { "Content-Type": "application/json" } });
    },
  };
  return f;
}

function makeApp(over: { clientKey?: string } = {}) {
  const store = new MemoryStore();
  const flagsmith = fakeFlagsmith();
  const clock = { ms: NOW * 1000 };
  const reader = createSiteFlagsReader({ clientKey: over.clientKey ?? KEY, cache: newSiteFlagsCache(), fetcher: flagsmith.fetcher, nowMs: () => clock.ms });
  const app = createApp({
    store,
    secret: "ingest-secret",
    flagsmithSecret: SECRET,
    allowedOrigins: [ORIGIN],
    siteFlags: reader,
    siteFlagsSettleMs: 40,
    now: () => NOW,
    pollMs: 5,
    heartbeatMs: 1000,
    maxStreamMs: 80,
  });
  return { app, store, flagsmith, clock, reader };
}

async function webhook(feature: string, value: string, at = "2027-01-15T08:00:00.123456Z") {
  const state = (v: string) => ({
    enabled: true,
    environment: { id: 11, name: "Production" },
    feature: { id: 9, name: feature, type: "STANDARD" },
    feature_segment: null,
    feature_state_value: v,
    identity: null,
    identity_identifier: null,
    multivariate_feature_state_values: [],
  });
  const body = JSON.stringify({ event_type: "FLAG_UPDATED", data: { changed_by: "someone", timestamp: at, new_state: state(value), previous_state: state("before") } });
  return new Request("https://board.test/flagsmith/webhook", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Flagsmith-Signature": await signFlagsmith(SECRET, body) },
    body,
  });
}

const get = (app: ReturnType<typeof makeApp>["app"], path: string) => app.fetch(new Request(`https://board.test${path}`, { headers: { Origin: ORIGIN } }));

describe("parseSiteFlags", () => {
  it("keeps only the notice and the routing flag's label and models", () => {
    const f = parseSiteFlags(flagsBody(), NOW)!;
    expect(f).toEqual({
      available: true,
      fetched_at: NOW,
      site_notice: { enabled: true, value: "Both experiments are decided." },
      agent_routing: { enabled: true, policy: "lanes_v1", main: "m-large", delegate: "m-small" },
    });
    const text = JSON.stringify(f);
    for (const other of ["fib_smoke", "routing_kill", "max_tokens", "usd_per_task", "caps"]) expect(text).not.toContain(other);
  });

  it("flattens a notice to one line of plain text and cuts it to the sign's length", () => {
    expect(cleanNotice("  Lane\topen\r\n ahead\u0000 \u2028now ")).toBe("Lane open ahead now");
    expect(cleanNotice("x".repeat(500))).toHaveLength(NOTICE_MAX_CHARS);
    expect(cleanNotice(42)).toBe("");
    expect(cleanNotice(null)).toBe("");
  });

  it("leaves the routing label unknown when the value is not a policy", () => {
    expect(parseSiteFlags(flagsBody("n", "not json"), NOW)!.agent_routing).toEqual({ enabled: true, policy: null, main: null, delegate: null });
    expect(parseSiteFlags(flagsBody("n", '{"policy":"<script>","main":{"model":7}}'), NOW)!.agent_routing).toEqual({ enabled: true, policy: null, main: null, delegate: null });
    expect(parseSiteFlags({ detail: "Invalid environment key" }, NOW)).toBeNull();
    expect(parseSiteFlags([], NOW)).toMatchObject({ available: true, site_notice: null, agent_routing: null });
  });
});

describe("the reader's held copy", () => {
  it("asks Flagsmith once, with the client-side key, and reuses the answer for the TTL", async () => {
    const { reader, flagsmith, clock } = makeApp();
    const first = await reader.get();
    flagsmith.body = flagsBody("A new notice.");
    clock.ms += SITE_FLAGS_TTL_MS - 1;
    expect(await reader.get()).toEqual(first);
    expect(flagsmith.calls).toEqual([{ url: SITE_FLAGS_URL, key: KEY }]);
    clock.ms += 2;
    expect((await reader.get()).site_notice?.value).toBe("A new notice.");
    expect(flagsmith.calls).toHaveLength(2);
  });

  it("shares one request between concurrent callers", async () => {
    const { reader, flagsmith } = makeApp();
    await Promise.all([reader.get(), reader.get(), reader.get()]);
    expect(flagsmith.calls).toHaveLength(1);
  });

  it("keeps the last good answer when Flagsmith fails, and says so when it never answered", async () => {
    const { reader, flagsmith, clock } = makeApp();
    const good = await reader.get();
    flagsmith.status = 503;
    clock.ms += SITE_FLAGS_TTL_MS + 1;
    expect(await reader.get()).toEqual(good);

    const cold = makeApp();
    cold.flagsmith.status = 500;
    expect(await cold.reader.get()).toEqual({ available: false, fetched_at: null, site_notice: null, agent_routing: null });
  });

  it("fetches nothing without a key", async () => {
    const { reader, flagsmith } = makeApp({ clientKey: "" });
    expect((await reader.get()).available).toBe(false);
    expect(flagsmith.calls).toHaveLength(0);
  });
});

describe("GET /site/flags", () => {
  it("serves the two flags and nothing else, to an allowed origin", async () => {
    const { app } = makeApp();
    const res = await get(app, "/site/flags");
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe(ORIGIN);
    const body = (await res.json()) as SiteFlags;
    expect(Object.keys(body).sort()).toEqual(["agent_routing", "available", "fetched_at", "site_notice"]);
    expect(body.site_notice).toEqual({ enabled: true, value: "Both experiments are decided." });
    expect(body.agent_routing).toMatchObject({ policy: "lanes_v1", delegate: "m-small" });
    expect(JSON.stringify(body)).not.toContain(KEY);
  });

  it("drops its held copy when the webhook reports a change to a flag the site shows", async () => {
    const { app, flagsmith } = makeApp();
    expect(((await (await get(app, "/site/flags")).json()) as SiteFlags).site_notice?.value).toBe("Both experiments are decided.");
    flagsmith.body = flagsBody("Experiment 3 is on the road.", CONTROL);
    // still inside the TTL: the held copy is served
    expect(((await (await get(app, "/site/flags")).json()) as SiteFlags).site_notice?.value).toBe("Both experiments are decided.");
    // a change to another flag does not touch it
    expect((await app.fetch(await webhook("fib_smoke", "off"))).status).toBe(200);
    expect(((await (await get(app, "/site/flags")).json()) as SiteFlags).site_notice?.value).toBe("Both experiments are decided.");
    expect(flagsmith.calls).toHaveLength(1);
    // a change to the notice does
    expect((await app.fetch(await webhook("site_notice", "Experiment 3 is on the road."))).status).toBe(200);
    const after = (await (await get(app, "/site/flags")).json()) as SiteFlags;
    expect(after.site_notice?.value).toBe("Experiment 3 is on the road.");
    expect(after.agent_routing?.policy).toBe("control");
    expect(flagsmith.calls).toHaveLength(2);
  });

  it("answers not available when no reader is configured", async () => {
    const app = createApp({ store: new MemoryStore(), secret: "s", allowedOrigins: [ORIGIN] });
    expect(await (await get(app, "/site/flags")).json()).toEqual({ available: false, fetched_at: null, site_notice: null, agent_routing: null });
  });
});

describe("GET /stream site_flags event", () => {
  it("sends the flags on connect and again, within the stream, after a webhook changes one", async () => {
    const { app, flagsmith } = makeApp();
    const res = await app.fetch(new Request("https://board.test/stream"));
    const textP = res.text();
    await new Promise((r) => setTimeout(r, 15));
    flagsmith.body = flagsBody("Lane closed for works.");
    await app.fetch(await webhook("site_notice", "Lane closed for works."));
    const events = (await textP).split("\n\n").filter((e) => e.startsWith("event: site_flags"));
    expect(events).toHaveLength(2);
    expect(events[0]).toContain('"value":"Both experiments are decided."');
    expect(events[1]).toContain('"value":"Lane closed for works."');
  });

  it("stays quiet while nothing changes", async () => {
    const { app } = makeApp();
    const res = await app.fetch(new Request("https://board.test/stream"));
    const events = (await res.text()).split("\n\n").filter((e) => e.startsWith("event: site_flags"));
    expect(events).toHaveLength(1);
  });
});

describe("GET /badge/routing.json", () => {
  it("is a shields.io endpoint badge carrying the routing flag's policy label", async () => {
    const { app, flagsmith } = makeApp();
    const res = await app.fetch(new Request("https://board.test/badge/routing.json"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await res.json()).toEqual({ schemaVersion: 1, label: "routing (Flagsmith)", message: "lanes_v1", color: "0e6b46", cacheSeconds: 300 });
    expect(flagsmith.calls).toHaveLength(1);
  });

  it("says so, in grey, when the flag is off, unreadable or Flagsmith cannot be reached", () => {
    const base: SiteFlags = { available: true, fetched_at: NOW, site_notice: null, agent_routing: { enabled: true, policy: "control", main: "m", delegate: "m" } };
    expect(routingBadge(base)).toMatchObject({ message: "control", color: "0e6b46" });
    expect(routingBadge({ ...base, agent_routing: { ...base.agent_routing!, enabled: false } })).toMatchObject({ message: "flag off", color: "9a9f9b" });
    expect(routingBadge({ ...base, agent_routing: { ...base.agent_routing!, policy: null } })).toMatchObject({ message: "unknown", color: "9a9f9b" });
    expect(routingBadge({ ...base, agent_routing: null })).toMatchObject({ message: "no flag" });
    expect(routingBadge({ available: false, fetched_at: null, site_notice: null, agent_routing: null })).toMatchObject({ message: "unavailable", color: "9a9f9b" });
  });
});
