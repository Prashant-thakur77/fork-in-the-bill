import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import keys from "../data/keys.json";
import { format } from "../data/format";
import type { Fmt } from "../data/types";
import { ghFile, repo } from "./data";

// "Where does this number come from?" Every figure the site takes from analysis/out/numbers.json
// is rendered through <Num>, which knows the figure's key. A switch in the footer outlines them
// all; hovering, focusing or tapping one shows its key, its format, the value as stored and a
// link to the file. Off by default, remembered for the visit (sessionStorage).

const FILE = "analysis/out/numbers.json";
const FMT_OF = new Map<string, Fmt>((keys as { key: string; fmt: string }[]).map((k) => [k.key, k.fmt as Fmt]));

export const FMT_TEXT: Record<string, string> = {
  usd2: "US dollars, two decimals",
  usd4: "US dollars, four decimals",
  pct1: "a change in percent, one decimal",
  pp1: "a change in percentage points, one decimal",
  prob1: "a share between 0 and 1, shown as a percent with one decimal",
  int: "a whole number",
  f3: "three decimals",
  p3: "a p-value, three decimals",
  hash12: "the first 12 characters of a hash",
};

/** The blocks of numbers.json this build carries, under the file's own top-level names. */
const RAW: Record<string, unknown> = repo.numbers
  ? {
      exp1: repo.numbers.exp1,
      exp2: repo.numbers.exp2,
      exp3: repo.numbers.exp3,
      exp4: repo.numbers.exp4,
      exp5: repo.numbers.exp5,
      rollout: repo.numbers.rollout,
      spend: repo.numbers.spend,
      integrity: repo.numbers.integrity,
      frontier: repo.numbers.frontier,
      projection: repo.numbers.projection,
      pricing: repo.numbers.pricing,
      scale: repo.numbers.scale,
      skill: repo.numbers.skill,
    }
  : {};

export function rawAt(key: string): unknown {
  return key.split(".").reduce<unknown>((o, k) => (o !== null && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), RAW);
}

/** Every numeric leaf's key, by its stored value: how a figure formatted from a raw value finds its key. */
const BY_VALUE = new Map<string, string[]>();
(function walk(node: unknown, path: string) {
  if (typeof node === "number") {
    const list = BY_VALUE.get(String(node)) ?? [];
    list.push(path);
    BY_VALUE.set(String(node), list);
  } else if (node !== null && typeof node === "object") {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) walk(v, path ? `${path}.${k}` : k);
  }
})(RAW, "");

/**
 * The keys that hold exactly this value. A value with one key is that key's figure. A fraction
 * that several keys hold is the same measurement repeated in the file (an arm's cost in its
 * experiment and again in the frontier table), so the shortest experiment key leads. A whole
 * number or a round setting that several keys hold could be any of them, so it gets no key at all.
 */
export function keysOfValue(value: number): string[] {
  const list = BY_VALUE.get(String(value)) ?? [];
  if (list.length < 2) return list;
  // whole numbers and round settings (a 0.9 bar, a 0.2 margin) recur without being the same figure
  if (Number.isInteger(value) || String(value).length < 8) return [];
  return [...list].sort((a, b) => Number(/^exp\d\./.test(b)) - Number(/^exp\d\./.test(a)) || a.length - b.length || a.localeCompare(b));
}

/* ---------- the switch ---------- */

const STORE_KEY = "fib-sources";
let on = false;
const subs = new Set<(v: boolean) => void>();

function setOn(v: boolean) {
  on = v;
  if (typeof document !== "undefined") {
    if (v) document.documentElement.dataset.sources = "on";
    else delete document.documentElement.dataset.sources;
    try {
      if (v) window.sessionStorage.setItem(STORE_KEY, "1");
      else window.sessionStorage.removeItem(STORE_KEY);
    } catch {
      // storage can be refused; the switch still works for this page
    }
  }
  if (!v) hideCard();
  subs.forEach((f) => f(v));
}

export function useSources(): boolean {
  const [v, setV] = useState(false);
  useEffect(() => {
    subs.add(setV);
    // the first reader restores the visit's choice
    if (!on) {
      try {
        if (window.sessionStorage.getItem(STORE_KEY) === "1") setOn(true);
      } catch {
        // no storage: stays off
      }
    }
    setV(on);
    return () => {
      subs.delete(setV);
    };
  }, []);
  return v;
}

/* ---------- the card: one for the page, shown beside the figure in question ---------- */

interface CardInfo {
  key: string;
  also: string[];
  fmt: Fmt | null;
  text: string;
  anchor: HTMLElement;
  /** Opened by keyboard or tap: it stays until closed, and focus goes to its link. */
  pinned: boolean;
}
let card: CardInfo | null = null;
const cardSubs = new Set<(c: CardInfo | null) => void>();
let hideTimer = 0;

function showCard(c: CardInfo) {
  window.clearTimeout(hideTimer);
  card = c;
  cardSubs.forEach((f) => f(c));
}
function hideCard(delay = 0) {
  if (typeof window === "undefined") return;
  window.clearTimeout(hideTimer);
  const go = () => {
    card = null;
    cardSubs.forEach((f) => f(null));
  };
  if (delay) hideTimer = window.setTimeout(go, delay);
  else go();
}

function rawText(key: string): string | null {
  const v = rawAt(key);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "string") return v.length > 80 ? `${v.slice(0, 80)}…` : v;
  return null;
}

export function SourceCard() {
  const [c, setC] = useState<CardInfo | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const box = useRef<HTMLDivElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    cardSubs.add(setC);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || !card) return;
      const back = card.pinned ? card.anchor : null;
      hideCard();
      back?.focus();
    };
    const onScroll = () => {
      if (card && !card.pinned) hideCard();
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cardSubs.delete(setC);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);
  useEffect(() => {
    if (!c || !box.current) return;
    const r = c.anchor.getBoundingClientRect();
    const w = box.current.offsetWidth;
    const h = box.current.offsetHeight;
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const below = r.bottom + 8;
    const top = below + h > window.innerHeight - 8 && r.top - h - 8 > 8 ? r.top - h - 8 : below;
    setPos({ left, top });
    if (c.pinned) link.current?.focus();
  }, [c]);
  if (!c) return null;
  const raw = rawText(c.key);
  return (
    <div
      className="src-card"
      id="src-card"
      ref={box}
      role="dialog"
      aria-label={`Where ${c.text} comes from`}
      style={{ left: pos.left, top: pos.top }}
      onMouseEnter={() => window.clearTimeout(hideTimer)}
      onMouseLeave={() => !c.pinned && hideCard(180)}
    >
      <p className="src-card-k">Key in numbers.json</p>
      <p className="src-card-key">
        <code>{c.key}</code>
      </p>
      {raw !== null && (
        <p className="src-card-row">
          <span>Stored as</span> <code>{raw}</code>
        </p>
      )}
      <p className="src-card-row">
        <span>Shown as</span> {c.text}
        {c.fmt ? ` (${c.fmt}: ${FMT_TEXT[c.fmt] ?? "as stored"})` : ""}
      </p>
      {c.also.length > 0 && (
        <p className="src-card-row">
          <span>Same value at</span> <code>{c.also.slice(0, 3).join(", ")}</code>
        </p>
      )}
      <p className="src-card-go">
        <a ref={link} href={ghFile(FILE)} target="_blank" rel="noopener noreferrer">
          {FILE} on GitHub <span aria-hidden="true">↗</span>
        </a>
        <button type="button" onClick={() => hideCard()} aria-label="Close">
          Close
        </button>
      </p>
    </div>
  );
}

/* ---------- a figure ---------- */

interface NumProps {
  /** The figure's key in numbers.json. */
  k: string;
  text: string;
  fmt?: Fmt | null;
  /** Other keys that hold the same value. */
  also?: string[];
  /** For a figure drawn on a sign's LED panel: the panel itself, which carries no text node. */
  children?: ReactNode;
}

/** One figure from numbers.json. With the switch off it is plain text in a span. */
export function Num({ k, text, fmt = null, also = [], children }: NumProps) {
  const sources = useSources();
  const ref = useRef<HTMLSpanElement>(null);
  const info = (pinned: boolean): CardInfo => ({ key: k, also, fmt, text, anchor: ref.current!, pinned });
  const act = sources
    ? {
        tabIndex: 0,
        role: "button" as const,
        "aria-label": `${text}: where this number comes from`,
        "aria-describedby": "src-card",
        onMouseEnter: () => showCard(info(false)),
        onMouseLeave: () => hideCard(180),
        onFocus: () => showCard(info(false)),
        onBlur: () => !card?.pinned && hideCard(180),
        onClick: (e: { preventDefault(): void; stopPropagation(): void }) => {
          // a figure inside a link shows its source instead of following the link while the switch is on
          e.preventDefault();
          e.stopPropagation();
          showCard(info(true));
        },
        onKeyDown: (e: KeyboardEvent) => {
          if (e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          e.stopPropagation();
          showCard(info(true));
        },
      }
    : {};
  return (
    <span className={`fnum${children ? " is-panel" : ""}`} data-num={k} ref={ref} {...act}>
      {children ?? text}
    </span>
  );
}

/** The figure at a key, as the site formats it; undefined when the analysis has not produced it. */
export function fig(key: string): ReactNode {
  const text = repo.figures[key];
  if (text === undefined) return undefined;
  // seed figures (a build without numbers.json) have no stored value behind them
  if (rawAt(key) === undefined) return text;
  return <Num k={key} text={text} fmt={FMT_OF.get(key) ?? null} />;
}

/** A raw value from numbers.json, formatted; it carries its key when the value identifies one. */
export function figv(value: number, fmt: Fmt): ReactNode {
  const text = format(value, fmt);
  const [key, ...also] = keysOfValue(value);
  return key ? <Num k={key} text={text} fmt={fmt} also={also} /> : text;
}

/** A raw value whose key the caller knows (a count such as an arm's solves, which other keys may equal). */
export function figk(key: string, value: number | string, fmt: Fmt | null = null): ReactNode {
  const text = fmt ? format(value, fmt) : String(value);
  return rawAt(key) === undefined ? text : <Num k={key} text={text} fmt={fmt} />;
}

/** An LED panel that shows the figure at `k`: the panel gets the outline and the card. */
export function NumPanel({ k, text, children }: { k: string | undefined; text: string; children: ReactNode }) {
  if (!k || rawAt(k) === undefined) return <>{children}</>;
  return (
    <Num k={k} text={text} fmt={FMT_OF.get(k) ?? null}>
      {children}
    </Num>
  );
}

/* ---------- the switch itself ---------- */

export function SourceToggle() {
  const sources = useSources();
  return (
    <button type="button" className={`src-toggle ${sources ? "is-on" : ""}`} role="switch" aria-checked={sources} onClick={() => setOn(!sources)}>
      <span className="src-toggle-lamp" aria-hidden="true" />
      <span>Where does this number come from?</span>
      <small>{sources ? "On: figures from numbers.json are outlined. Point at one, or tab to it." : "Outline every figure that comes from numbers.json"}</small>
    </button>
  );
}

/** A small plate that stays in the corner while the switch is on, so it can be turned off from anywhere. */
export function SourceChip() {
  const sources = useSources();
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!sources) return;
    const tally = () => setCount(document.querySelectorAll("[data-num]").length);
    tally();
    const mo = new MutationObserver(tally);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [sources]);
  if (!sources) return null;
  return (
    <div className="src-chip" role="status">
      <span>
        <b>{count}</b> {count === 1 ? "figure" : "figures"} on this page from <code>numbers.json</code>
      </span>
      <button type="button" onClick={() => setOn(false)}>
        Turn off
      </button>
    </div>
  );
}
