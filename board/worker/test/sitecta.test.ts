import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import {
  assignmentFrom,
  CHECK_EVENT,
  CLICK_EVENT,
  evaluateVisitor,
  EVENTS_URL,
  EXPOSURE_EVENT,
  IDENTITY_URL,
  isAutomated,
  visitorCookie,
  visitorFrom,
} from "../src/sitecta";
import { MemoryStore } from "../src/store";

const SITE = "https://forkbill.test";
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0 Safari/537.36";
const VID = "0123456789abcdef0123456789abcdef";

function flagRow(value: string, variant: string, opts: { enabled?: boolean; experiment?: number | null } = {}) {
  const exp = opts.experiment === undefined ? 41 : opts.experiment;
  return {
    feature: { id: 1, name: "site_home_cta", type: "MULTIVARIATE" },
    enabled: opts.enabled ?? true,
    feature_state_value: value,
    variant,
    metadata: exp === null ? {} : { experiment: { id: exp, name: "site1", in_experiment: true } },
  };
}

/** A stand-in for Flagsmith's identity and events APIs that writes down what it was sent. */
function fakeFlagsmith(answer: () => unknown | Promise<unknown>, eventsStatus = 202) {
  const events: Array<Record<string, unknown>> = [];
  const identities: string[] = [];
  const fetcher = async (url: string, init: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init.body));
    if (url === IDENTITY_URL) {
      identities.push(body.identifier);
      // Like fetch, give up when the caller's signal aborts.
      const a = await new Promise<unknown>((resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("timed out", "TimeoutError")));
        Promise.resolve(answer()).then(resolve, reject);
      });
      if (a instanceof Response) return a;
      return new Response(JSON.stringify({ identifier: body.identifier, traits: [], flags: [a] }), { status: 200 });
    }
    if (url === EVENTS_URL) {
      events.push(...body.events);
      return new Response("{}", { status: eventsStatus });
    }
    throw new Error(`unexpected ${url}`);
  };
  return { fetcher, events, identities };
}

/** Static assets: the plain page and the two per-arm copies. */
const assets = (missing: string[] = []) => ({
  async fetch(req: Request) {
    const path = new URL(req.url).pathname;
    if (missing.includes(path)) return new Response("not found", { status: 404 });
    const name = path === "/" ? "plain" : path.replace("/ab/home-", "");
    return new Response(`<html data-page="${name}"></html>`, { status: 200, headers: { "Content-Type": "text/html", ETag: '"x"', "Cache-Control": "public, max-age=0" } });
  },
});

function make(answer: () => unknown | Promise<unknown>, o: { eventsStatus?: number; missing?: string[] } = {}) {
  const fs = fakeFlagsmith(answer, o.eventsStatus);
  const store = new MemoryStore();
  const app = createApp({
    store,
    secret: "s",
    allowedOrigins: [],
    assets: assets(o.missing),
    ctaClientKey: "client-key",
    ctaFetcher: fs.fetcher,
    ctaPageTimeoutMs: 50,
    now: () => 1_800_000_000,
  });
  return { app, store, fs };
}

const home = (cookie?: string, ua = BROWSER) => new Request(`${SITE}/`, { headers: { "User-Agent": ua, ...(cookie ? { Cookie: cookie } : {}) } });
const beacon = (path: string, arm: string, o: { ua?: string; origin?: string | null; cookie?: string | null } = {}) =>
  new Request(`${SITE}${path}`, {
    method: "POST",
    headers: {
      "User-Agent": o.ua ?? BROWSER,
      "Content-Type": "application/json",
      ...(o.origin === null ? {} : { Origin: o.origin ?? SITE }),
      ...(o.cookie === null ? {} : { Cookie: o.cookie ?? `fb_vid=${VID}` }),
    },
    body: JSON.stringify({ arm }),
  });

describe("visitor id", () => {
  it("reads only a well-formed id from its own cookie", () => {
    expect(visitorFrom(`a=1; fb_vid=${VID}; b=2`)).toBe(VID);
    expect(visitorFrom("fb_vid=nothex")).toBeNull();
    expect(visitorFrom(`other_fb_vid=${VID}`)).toBeNull();
    expect(visitorFrom(null)).toBeNull();
  });

  it("is a first-party, HttpOnly cookie that carries nothing but the id", () => {
    const c = visitorCookie(VID);
    expect(c).toMatch(/^fb_vid=[0-9a-f]{32}; Path=\/; Max-Age=7776000; SameSite=Lax; Secure; HttpOnly$/);
  });
});

describe("the registered exclusion", () => {
  it("treats crawlers, scripts and automated browsers as not measured", () => {
    for (const ua of ["curl/8.5.0", "Googlebot/2.1", "python-requests/2.32", "Mozilla/5.0 HeadlessChrome/150.0", "facebookexternalhit/1.1", "", null]) {
      expect(isAutomated(ua)).toBe(true);
    }
    expect(isAutomated(BROWSER)).toBe(false);
  });
});

describe("reading Flagsmith's answer", () => {
  it("maps the flag value to an arm and keeps the variant and experiment", () => {
    expect(assignmentFrom({ flags: [flagRow("use_it", "use_it")] })).toEqual({ arm: "use_it", variant: "use_it", experimentId: 41 });
    expect(assignmentFrom({ flags: [flagRow("board", "control", { experiment: null })] })).toEqual({ arm: "control", variant: "control", experimentId: null });
  });

  it("serves control for a disabled flag and refuses anything it does not know", () => {
    expect(assignmentFrom({ flags: [flagRow("use_it", "use_it", { enabled: false })] })?.arm).toBe("control");
    expect(assignmentFrom({ flags: [flagRow("something_else", "x")] })).toBeNull();
    expect(assignmentFrom({ flags: [] })).toBeNull();
    expect(assignmentFrom(null)).toBeNull();
  });

  it("gives up on an error status, a network error or a slow answer", async () => {
    const at = (f: (url: string, init: RequestInit) => Promise<Response>) => evaluateVisitor({ clientKey: "k", vid: VID, timeoutMs: 30, fetcher: f });
    expect(await at(async () => new Response("no", { status: 503 }))).toBeNull();
    expect(await at(async () => Promise.reject(new TypeError("fetch failed")))).toBeNull();
    const slow = (_u: string, init: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        const t = setTimeout(() => resolve(new Response("{}")), 1000);
        init.signal?.addEventListener("abort", () => {
          clearTimeout(t);
          reject(new DOMException("timed out", "TimeoutError"));
        });
      });
    expect(await at(slow)).toBeNull();
    expect(await evaluateVisitor({ clientKey: "", vid: VID, timeoutMs: 30 })).toBeNull();
  });
});

describe("GET / serves the visitor's arm", () => {
  it("serves the prerendered page for the arm, sets the cookie once and is never cached", async () => {
    const { app, fs } = make(() => flagRow("use_it", "use_it"));
    const res = await app.fetch(home());
    expect(await res.text()).toBe('<html data-page="use_it"></html>');
    expect(res.headers.get("X-Site-Arm")).toBe("use_it");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect(res.headers.get("ETag")).toBeNull();
    const cookie = res.headers.get("Set-Cookie") ?? "";
    expect(cookie).toMatch(/^fb_vid=[0-9a-f]{32};/);
    expect(fs.identities[0]).toBe(`site:${cookie.slice(7, 39)}`);
    const again = await app.fetch(home(`fb_vid=${VID}`));
    expect(again.headers.get("Set-Cookie")).toBeNull();
    expect(fs.identities[1]).toBe(`site:${VID}`);
  });

  it("serves control for the control arm", async () => {
    const { app } = make(() => flagRow("board", "control"));
    expect(await (await app.fetch(home())).text()).toBe('<html data-page="control"></html>');
  });

  it("falls back to the plain page when Flagsmith fails, is slow or the arm's file is missing", async () => {
    const cases = [
      make(() => new Response("down", { status: 500 })),
      make(() => new Promise((r) => setTimeout(() => r(flagRow("use_it", "use_it")), 500))),
      make(() => ({ feature: { name: "site_home_cta" }, enabled: true, feature_state_value: 7 })),
      make(() => flagRow("use_it", "use_it"), { missing: ["/ab/home-use_it"] }),
    ];
    for (const { app } of cases) {
      const res = await app.fetch(home());
      expect(await res.text()).toBe('<html data-page="plain"></html>');
      expect(res.headers.get("X-Site-Arm")).toBe("fallback");
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    }
  });

  it("does not serve the per-arm copies at their own paths", async () => {
    const { app } = make(() => flagRow("use_it", "use_it"));
    const res = await app.fetch(new Request(`${SITE}/ab/home-use_it`));
    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/");
  });
});

describe("exposure and the click metric", () => {
  it("records one exposure per visitor with Flagsmith's variant and experiment, then counts the first click", async () => {
    const { app, fs, store } = make(() => flagRow("use_it", "use_it"));
    const seen = await (await app.fetch(beacon("/site/ab/seen", "use_it"))).json();
    expect(seen).toEqual({ recorded: true, arm: "use_it", flagsmith: 202 });
    expect(await (await app.fetch(beacon("/site/ab/seen", "use_it"))).json()).toMatchObject({ recorded: false, reason: "already exposed" });
    expect(fs.events).toHaveLength(1);
    expect(fs.events[0]).toMatchObject({ event: EXPOSURE_EVENT, feature_name: "site_home_cta", identifier: `site:${VID}`, value: "use_it", metadata: { experiment_id: 41 } });

    expect(await (await app.fetch(beacon("/site/ab/click", "use_it"))).json()).toEqual({ counted: true, event: CLICK_EVENT, flagsmith: 202 });
    expect(await (await app.fetch(beacon("/site/ab/click", "use_it"))).json()).toMatchObject({ counted: false });
    expect(fs.events.map((e) => e.event)).toEqual([EXPOSURE_EVENT, CLICK_EVENT]);
    expect(fs.events[1]).toMatchObject({ identifier: `site:${VID}`, feature_name: null });

    const stats = (await (await app.fetch(new Request(`${SITE}/site/ab/stats`))).json()) as { arms: unknown };
    expect(stats.arms).toEqual({ control: { exposed: 0, clicked: 0 }, use_it: { exposed: 1, clicked: 1 } });
    expect(store.siteAb.get(VID)).toMatchObject({ arm: "use_it" });
  });

  it("does not expose when the page and Flagsmith disagree, when no experiment runs, or for automated clients", async () => {
    const disagree = make(() => flagRow("use_it", "use_it"));
    expect(await (await disagree.app.fetch(beacon("/site/ab/seen", "control"))).json()).toMatchObject({ recorded: false });
    const notRunning = make(() => flagRow("use_it", "use_it", { experiment: null }));
    expect(await (await notRunning.app.fetch(beacon("/site/ab/seen", "use_it"))).json()).toMatchObject({ recorded: false });
    const bot = make(() => flagRow("use_it", "use_it"));
    expect(await (await bot.app.fetch(beacon("/site/ab/seen", "use_it", { ua: "curl/8.5.0" }))).json()).toMatchObject({ recorded: false });
    const down = make(() => new Response("down", { status: 502 }));
    expect(await (await down.app.fetch(beacon("/site/ab/seen", "use_it"))).json()).toMatchObject({ recorded: false });
    for (const m of [disagree, notRunning, bot, down]) {
      expect(m.fs.events).toHaveLength(0);
      expect(m.store.siteAb.size).toBe(0);
    }
  });

  it("forgets an exposure Flagsmith did not accept, so the next view sends it again", async () => {
    const { app, store } = make(() => flagRow("board", "control"), { eventsStatus: 503 });
    expect(await (await app.fetch(beacon("/site/ab/seen", "control"))).json()).toMatchObject({ recorded: false, flagsmith: 503 });
    expect(store.siteAb.size).toBe(0);
  });

  it("does not count a click without an exposure to that arm", async () => {
    const { app, fs } = make(() => flagRow("board", "control"));
    expect(await (await app.fetch(beacon("/site/ab/click", "control"))).json()).toMatchObject({ counted: false });
    await app.fetch(beacon("/site/ab/seen", "control"));
    expect(await (await app.fetch(beacon("/site/ab/click", "use_it"))).json()).toMatchObject({ counted: false });
    expect(fs.events.map((e) => e.event)).toEqual([EXPOSURE_EVENT]);
  });

  it("sends a check click from an automated client as an event no experiment measures", async () => {
    const { app, fs, store } = make(() => flagRow("board", "control"));
    const res = await (await app.fetch(beacon("/site/ab/click", "control", { ua: "curl/8.5.0" }))).json();
    expect(res).toEqual({ counted: false, check: true, event: CHECK_EVENT, flagsmith: 202 });
    expect(fs.events).toHaveLength(1);
    expect(fs.events[0]).toMatchObject({ event: CHECK_EVENT, identifier: `site:${VID}` });
    expect(store.siteAb.size).toBe(0);
  });

  it("refuses beacons from another origin, without a cookie or without an arm", async () => {
    const { app, fs } = make(() => flagRow("board", "control"));
    expect((await app.fetch(beacon("/site/ab/seen", "control", { origin: "https://elsewhere.test" }))).status).toBe(403);
    expect((await app.fetch(beacon("/site/ab/seen", "control", { origin: null }))).status).toBe(403);
    expect((await app.fetch(beacon("/site/ab/click", "control", { cookie: null }))).status).toBe(400);
    expect((await app.fetch(beacon("/site/ab/click", "b"))).status).toBe(400);
    expect(fs.events).toHaveLength(0);
  });

  it("tells a visitor which arm they are in", async () => {
    const { app } = make(() => flagRow("use_it", "use_it"));
    const me = await (await app.fetch(new Request(`${SITE}/site/ab/me`, { headers: { Cookie: `fb_vid=${VID}` } }))).json();
    expect(me).toEqual({ arm: "use_it", enrolled: true, reason: null });
    const none = await (await app.fetch(new Request(`${SITE}/site/ab/me`))).json();
    expect(none).toEqual({ arm: null, enrolled: false, reason: "no visitor id yet" });
  });
});
