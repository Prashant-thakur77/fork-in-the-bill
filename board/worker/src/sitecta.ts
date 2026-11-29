// Site experiment 1 (prereg/experiment-site-1.md): the home page hero's main button, on real
// visitors. Each browser gets a random id in a first-party cookie; Flagsmith buckets the identity
// `site:<id>` on the flag `site_home_cta`; the Worker serves the home page prerendered for that
// arm. Exposures and first clicks go to Flagsmith's events API with the same public client-side
// key the site already reads its flags with. Nothing about a person is stored or sent.

export const CTA_FLAG = "site_home_cta";
export const CTA_ARMS = ["control", "use_it"] as const;
export type CtaArm = (typeof CTA_ARMS)[number];
/** The flag value each arm is served with. */
export const CTA_VALUES: Record<CtaArm, string> = { control: "board", use_it: "use_it" };
export const CLICK_EVENT = "site_hero_click";
/** Sent for a check click from an excluded client: not a metric of any experiment. */
export const CHECK_EVENT = "site_hero_click_check";
export const EXPOSURE_EVENT = "$flag_exposure";

export const VISITOR_COOKIE = "fb_vid";
export const VISITOR_MAX_AGE_SECONDS = 90 * 24 * 3600;
export const IDENTITY_URL = "https://edge.api.flagsmith.com/api/v1/identities/";
export const EVENTS_URL = "https://events.api.flagsmith.com/v1/events";
/** The home page waits at most this long for Flagsmith before serving control. */
export const PAGE_TIMEOUT_MS = 1_500;
/** Beacons are answered after the page has gone on, so they can wait longer. */
export const BEACON_TIMEOUT_MS = 4_000;
/** Prerendered home page per arm, in the static assets. */
export const armPagePath = (arm: CtaArm) => `/ab/home-${arm}`;

const VID = /^[0-9a-f]{32}$/;
export const identityOf = (vid: string) => `site:${vid}`;
export const isArm = (v: unknown): v is CtaArm => typeof v === "string" && (CTA_ARMS as readonly string[]).includes(v);

/** A new visitor id: 128 random bits as hex. */
export function newVisitorId(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** The visitor id in a Cookie header, or null when there is none or it is not one we issued. */
export function visitorFrom(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== VISITOR_COOKIE) continue;
    const v = part.slice(eq + 1).trim();
    return VID.test(v) ? v : null;
  }
  return null;
}

export function visitorCookie(vid: string): string {
  return `${VISITOR_COOKIE}=${vid}; Path=/; Max-Age=${VISITOR_MAX_AGE_SECONDS}; SameSite=Lax; Secure; HttpOnly`;
}

/** The registered exclusion: crawlers, link previews, scripts and automated browsers. */
const AUTOMATED =
  /bot|crawl|spider|slurp|preview|curl|wget|python|httpx|go-http|node|axios|java\/|headless|lighthouse|playwright|puppeteer|phantom|selenium|facebookexternalhit/i;
export function isAutomated(userAgent: string | null): boolean {
  return !userAgent || !userAgent.trim() || AUTOMATED.test(userAgent);
}

export interface Assignment {
  arm: CtaArm;
  /** Flagsmith's variant key for the identity (control is "control"). */
  variant: string;
  /** The running experiment on the flag, when Flagsmith reports the identity enrolled in one. */
  experimentId: number | null;
}

/** Reads the flag out of Flagsmith's identity answer; null when the answer is not usable. */
export function assignmentFrom(body: unknown): Assignment | null {
  if (!body || typeof body !== "object") return null;
  const flags = (body as { flags?: unknown }).flags;
  if (!Array.isArray(flags)) return null;
  const row = flags.find((f) => f && typeof f === "object" && (f as { feature?: { name?: unknown } }).feature?.name === CTA_FLAG) as
    | { enabled?: unknown; feature_state_value?: unknown; variant?: unknown; metadata?: { experiment?: { id?: unknown; in_experiment?: unknown } } }
    | undefined;
  if (!row) return null;
  // A disabled flag serves control, as the page had before the experiment.
  if (row.enabled !== true) return { arm: "control", variant: "control", experimentId: null };
  const arm = (Object.keys(CTA_VALUES) as CtaArm[]).find((a) => CTA_VALUES[a] === row.feature_state_value);
  if (!arm) return null;
  const variant = typeof row.variant === "string" && /^[a-z0-9_]{1,40}$/.test(row.variant) ? row.variant : arm;
  const exp = row.metadata?.experiment;
  const experimentId = exp && exp.in_experiment === true && typeof exp.id === "number" ? exp.id : null;
  return { arm, variant, experimentId };
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

/** Flagsmith's answer for one visitor, or null on any error, odd answer or timeout. */
export async function evaluateVisitor(opts: { clientKey: string; vid: string; timeoutMs: number; fetcher?: Fetcher }): Promise<Assignment | null> {
  if (!opts.clientKey) return null;
  const fetcher = opts.fetcher ?? ((url, init) => fetch(url, init));
  try {
    const res = await fetcher(IDENTITY_URL, {
      method: "POST",
      headers: { "X-Environment-Key": opts.clientKey, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ identifier: identityOf(opts.vid) }),
      signal: AbortSignal.timeout(opts.timeoutMs),
    });
    if (!res.ok) return null;
    return assignmentFrom(await res.json());
  } catch {
    return null;
  }
}

export interface SiteEvent {
  event: string;
  vid: string;
  featureName?: string | null;
  value?: string | null;
  experimentId?: number | null;
}

/** Posts one event to Flagsmith's events API. Returns the HTTP status, or 0 when it could not be sent. */
export async function sendEvent(opts: { clientKey: string; event: SiteEvent; nowMs: number; fetcher?: Fetcher }): Promise<number> {
  if (!opts.clientKey) return 0;
  const fetcher = opts.fetcher ?? ((url, init) => fetch(url, init));
  const e = opts.event;
  const body = {
    events: [
      {
        event: e.event,
        feature_name: e.featureName ?? null,
        identifier: identityOf(e.vid),
        value: e.value ?? null,
        traits: null,
        metadata: { source: "forkbill-site", ...(e.experimentId ? { experiment_id: e.experimentId } : {}) },
        timestamp: opts.nowMs,
      },
    ],
  };
  try {
    const res = await fetcher(EVENTS_URL, {
      method: "POST",
      headers: { "X-Environment-Key": opts.clientKey, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(BEACON_TIMEOUT_MS),
    });
    return res.status;
  } catch {
    return 0;
  }
}

/** The beacon body: which arm the page showed. */
export function armFromBody(raw: string): CtaArm | null {
  try {
    const v = JSON.parse(raw) as { arm?: unknown } | null;
    return v && isArm(v.arm) ? v.arm : null;
  } catch {
    return null;
  }
}

export interface ArmCounts {
  exposed: number;
  clicked: number;
}
export type CtaCounts = Record<CtaArm, ArmCounts>;
export const emptyCounts = (): CtaCounts => ({ control: { exposed: 0, clicked: 0 }, use_it: { exposed: 0, clicked: 0 } });
