// The two flags the site itself reads from Flagsmith: `site_notice` (the text of a notice sign)
// and `agent_routing` (which policy the flag's own value is, and the model in each lane).
// Read with the environment's client-side key, which is public by design; nothing else about
// the environment leaves this module, and nothing is written to Flagsmith.

export const SITE_FLAGS_URL = "https://edge.api.flagsmith.com/api/v1/flags/";
export const SITE_FLAG_FEATURES = ["site_notice", "agent_routing"];
/** How long one read of the flags is reused. */
export const SITE_FLAGS_TTL_MS = 30_000;
/** After a webhook reports a change, reads this fresh are still reused (several open streams share one). */
export const SITE_FLAGS_FRESH_MS = 2_000;
export const NOTICE_MAX_CHARS = 160;
const FETCH_TIMEOUT_MS = 4_000;

export interface SiteFlags {
  /** False when Flagsmith could not be read and nothing earlier is held. */
  available: boolean;
  /** Unix seconds of the read these values come from. */
  fetched_at: number | null;
  site_notice: { enabled: boolean; value: string } | null;
  /** The flag's own (environment) value: its policy label and the model in each lane. */
  agent_routing: { enabled: boolean; policy: string | null; main: string | null; delegate: string | null } | null;
}

export const NO_SITE_FLAGS: SiteFlags = { available: false, fetched_at: null, site_notice: null, agent_routing: null };

const LABEL = /^[a-z0-9_]{1,40}$/;
const MODEL = /^[a-z0-9.-]{1,80}$/;

/** One line of plain text: control characters and runs of space collapsed, cut to a sign's length. */
export function cleanNotice(v: unknown): string {
  if (typeof v !== "string") return "";
  // eslint-disable-next-line no-control-regex
  const flat = v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  return [...flat].slice(0, NOTICE_MAX_CHARS).join("");
}

function routingOf(enabled: boolean, value: unknown): SiteFlags["agent_routing"] {
  let policy: string | null = null;
  let main: string | null = null;
  let delegate: string | null = null;
  if (typeof value === "string" && value.length <= 8192) {
    try {
      const p = JSON.parse(value) as { policy?: unknown; main?: { model?: unknown }; delegate?: { model?: unknown } } | null;
      if (p && typeof p === "object") {
        if (typeof p.policy === "string" && LABEL.test(p.policy)) policy = p.policy;
        if (typeof p.main?.model === "string" && MODEL.test(p.main.model)) main = p.main.model;
        if (typeof p.delegate?.model === "string" && MODEL.test(p.delegate.model)) delegate = p.delegate.model;
      }
    } catch {
      // not JSON: the label stays unknown
    }
  }
  return { enabled, policy, main, delegate };
}

/** Picks the two flags out of Flagsmith's flags response; null when the body is not that response. */
export function parseSiteFlags(body: unknown, nowSeconds: number): SiteFlags | null {
  if (!Array.isArray(body)) return null;
  const out: SiteFlags = { available: true, fetched_at: nowSeconds, site_notice: null, agent_routing: null };
  for (const row of body) {
    if (!row || typeof row !== "object") continue;
    const r = row as { feature?: { name?: unknown }; enabled?: unknown; feature_state_value?: unknown };
    const name = r.feature?.name;
    const enabled = r.enabled === true;
    if (name === "site_notice") out.site_notice = { enabled, value: cleanNotice(r.feature_state_value) };
    else if (name === "agent_routing") out.agent_routing = routingOf(enabled, r.feature_state_value);
  }
  return out;
}

/** What a page compares to decide whether anything changed: everything but the read time. */
export function siteFlagsKey(f: SiteFlags): string {
  return JSON.stringify([f.available, f.site_notice, f.agent_routing]);
}

/** Holds the last read. One per isolate (see index.ts), so requests and streams share it. */
export interface SiteFlagsCache {
  value: SiteFlags | null;
  /** Milliseconds, from the reader's clock. */
  at: number;
  pending: Promise<SiteFlags> | null;
}

export const newSiteFlagsCache = (): SiteFlagsCache => ({ value: null, at: 0, pending: null });

export interface SiteFlagsReader {
  /** The flags, read again when the held copy is older than maxAgeMs (default: the TTL). */
  get(maxAgeMs?: number): Promise<SiteFlags>;
  /** Forget the held copy's age, so the next get reads Flagsmith again. */
  drop(): void;
}

export function createSiteFlagsReader(opts: {
  /** The environment's client-side key. Without it nothing is fetched. */
  clientKey: string;
  cache: SiteFlagsCache;
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  nowMs?: () => number;
}): SiteFlagsReader {
  const nowMs = opts.nowMs ?? (() => Date.now());
  const fetcher = opts.fetcher ?? ((url, init) => fetch(url, init));
  const { cache } = opts;

  async function read(): Promise<SiteFlags> {
    try {
      const res = await fetcher(SITE_FLAGS_URL, {
        headers: { "X-Environment-Key": opts.clientKey, Accept: "application/json" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`flagsmith answered ${res.status}`);
      const parsed = parseSiteFlags(await res.json(), Math.floor(nowMs() / 1000));
      if (!parsed) throw new Error("unexpected flags response");
      cache.value = parsed;
    } catch {
      // Keep serving the last good read; with none, say the flags are not available.
    }
    cache.at = nowMs();
    return cache.value ?? NO_SITE_FLAGS;
  }

  return {
    async get(maxAgeMs = SITE_FLAGS_TTL_MS) {
      if (!opts.clientKey) return NO_SITE_FLAGS;
      if (cache.at > 0 && nowMs() - cache.at < maxAgeMs) return cache.value ?? NO_SITE_FLAGS;
      // Concurrent callers share one request.
      cache.pending ??= read().finally(() => {
        cache.pending = null;
      });
      return cache.pending;
    },
    drop() {
      cache.at = 0;
    },
  };
}

/** shields.io endpoint badge for the routing flag: https://shields.io/badges/endpoint-badge */
export function routingBadge(f: SiteFlags): { schemaVersion: 1; label: string; message: string; color: string; cacheSeconds: number } {
  const r = f.agent_routing;
  const known = !!r && r.policy !== null;
  return {
    schemaVersion: 1,
    label: "routing (Flagsmith)",
    message: !f.available ? "unavailable" : !r ? "no flag" : !r.enabled ? "flag off" : (r.policy ?? "unknown"),
    color: f.available && known && r.enabled ? "0e6b46" : "9a9f9b",
    cacheSeconds: 300,
  };
}
