import { useEffect, useState } from "react";
import { resolveApi } from "../data/useBoard";

// The two Flagsmith flags the site itself shows: `site_notice` (the text of a notice sign) and
// `agent_routing` (which policy the flag's own value is). The worker reads them from Flagsmith
// and serves them at GET /site/flags; it pushes a `site_flags` event on /stream when a webhook
// reports a change, so an open page follows the flag within seconds. GET only.

export interface SiteFlags {
  available: boolean;
  fetched_at: number | null;
  site_notice: { enabled: boolean; value: string } | null;
  agent_routing: { enabled: boolean; policy: string | null; main: string | null; delegate: string | null } | null;
}

export type SiteFlagsState =
  | { kind: "loading" }
  | { kind: "none" } // no API configured, or the API has no such route
  | { kind: "ok"; flags: SiteFlags; at: number };

export function asSiteFlags(v: unknown): SiteFlags | null {
  if (!v || typeof v !== "object" || !("available" in v) || !("site_notice" in v) || !("agent_routing" in v)) return null;
  return v as SiteFlags;
}

let state: SiteFlagsState = { kind: "loading" };
const subs = new Set<(s: SiteFlagsState) => void>();
let started = false;
let base = "";
let own: EventSource | null = null;
/** Streams opened elsewhere (the live board's) that already carry site_flags events. */
let feeds = 0;

function set(s: SiteFlagsState) {
  state = s;
  subs.forEach((f) => f(s));
}

/** Called by any stream reader that receives a `site_flags` event. */
export function pushSiteFlags(v: unknown) {
  const flags = asSiteFlags(v);
  if (flags) set({ kind: "ok", flags, at: Date.now() });
}

function closeOwn() {
  own?.close();
  own = null;
}

/** One stream is enough: this module opens its own only while no other reader has one, and only while the page is visible. */
function sync() {
  if (!base || typeof window === "undefined" || typeof EventSource === "undefined") return;
  const want = feeds === 0 && subs.size > 0 && document.visibilityState === "visible" && state.kind !== "none";
  if (!want) return closeOwn();
  if (own) return;
  own = new EventSource(`${base}/stream`);
  own.addEventListener("site_flags", (ev) => {
    try {
      pushSiteFlags(JSON.parse((ev as MessageEvent<string>).data));
    } catch {
      // ignore a malformed frame
    }
  });
}

/** The live board's stream carries the same events; while it is open this module's own is closed. */
export function attachSiteFlagsFeed(): () => void {
  feeds += 1;
  sync();
  return () => {
    feeds = Math.max(0, feeds - 1);
    sync();
  };
}

function start() {
  if (started) return;
  started = true;
  void resolveApi().then(async (api) => {
    if (!api) return set({ kind: "none" });
    base = api;
    try {
      const res = await fetch(`${api}/site/flags`, { cache: "no-store" });
      const flags = res.ok ? asSiteFlags(await res.json()) : null;
      if (!flags) return set({ kind: "none" });
      if (state.kind !== "ok") set({ kind: "ok", flags, at: Date.now() });
    } catch {
      return set({ kind: "none" });
    }
    document.addEventListener("visibilitychange", sync);
    sync();
  });
}

/** What Flagsmith serves for the site's two flags, kept current while the page is open. */
export function useSiteFlags(): SiteFlagsState {
  const [s, setS] = useState<SiteFlagsState>({ kind: "loading" });
  useEffect(() => {
    subs.add(setS);
    setS(state);
    start();
    sync();
    return () => {
      subs.delete(setS);
      sync();
    };
  }, []);
  return s;
}

/**
 * A notice cut into sign lines of at most `chars` characters, on word boundaries. A word longer
 * than a line is split. The sign's font has capitals, digits and a little punctuation; anything
 * else becomes a space.
 */
export function signLines(text: string, chars: number): string[] {
  const clean = text
    .toUpperCase()
    .replace(/[^A-Z0-9.,:%\-+/_·×() ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const lines: string[] = [];
  let line = "";
  for (let word of clean.split(" ")) {
    while (word.length > chars) {
      if (line) lines.push(line);
      line = "";
      lines.push(word.slice(0, chars));
      word = word.slice(chars);
    }
    if (!word) continue;
    if (!line) line = word;
    else if (line.length + 1 + word.length <= chars) line += ` ${word}`;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Sign lines grouped into the pages a message sign alternates between. */
export function signPages(lines: string[], perPage: number): string[][] {
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  return pages;
}
