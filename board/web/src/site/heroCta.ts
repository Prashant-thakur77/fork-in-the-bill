// Site experiment 1 (prereg/experiment-site-1.md): the main button of the home page hero, on
// real visitors. The Worker asks Flagsmith for the visitor's arm of `site_home_cta` and serves
// the copy of the home page prerendered for that arm (dist/ab/home-<arm>.html), with the arm on
// <html data-cta-arm>. So the button is right in the HTML: no flash, and it works without
// JavaScript. The page reports that it was seen and the first click on the button; the Worker
// turns those into Flagsmith's exposure and metric events. A page served without the attribute
// (Flagsmith slow or down, or any page reached by in-site navigation) shows control and sends
// nothing.

export type CtaArm = "control" | "use_it";
export const CTA_ARMS: CtaArm[] = ["control", "use_it"];

/** What each arm's button says and where it goes. Control's label is the page's own. */
export const CTA = {
  use_it: { label: "Use it on your agent", to: "/use-it" },
  control: { to: "/live" },
} as const;

export const ARM_NAMES: Record<CtaArm, string> = {
  control: "Open the board",
  use_it: "Use it on your agent",
};

export const PREREG_FILE = "prereg/experiment-site-1.md";

const isArm = (v: unknown): v is CtaArm => v === "control" || v === "use_it";

/** Set only while prerendering a per-arm copy of the home page. */
let ssrArm: CtaArm | null = null;
export function setPrerenderArm(arm: CtaArm | null) {
  ssrArm = arm;
}

/** The arm the served page was built for, or null when it was not served for one. */
export function servedArm(): CtaArm | null {
  if (typeof document === "undefined") return ssrArm;
  const v = document.documentElement.dataset.ctaArm;
  return isArm(v) ? v : null;
}

/** Posts a small JSON body that survives the page navigating away. Never throws. */
function beacon(path: string, arm: CtaArm) {
  try {
    const body = JSON.stringify({ arm });
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      if (navigator.sendBeacon(path, new Blob([body], { type: "application/json" }))) return;
    }
    void fetch(path, { method: "POST", body, headers: { "Content-Type": "application/json" }, keepalive: true, credentials: "same-origin" }).catch(() => {});
  } catch {
    // measuring must never break the page
  }
}

let seenSent = false;
/** Once per page load: the hero rendered with this arm. */
export function reportSeen(arm: CtaArm) {
  if (seenSent) return;
  seenSent = true;
  beacon("/site/ab/seen", arm);
}

let clickSent = false;
/** The first click on the hero's main button in this page load (the Worker keeps one per visitor). */
export function reportClick(arm: CtaArm) {
  if (clickSent) return;
  clickSent = true;
  beacon("/site/ab/click", arm);
}

export interface ArmCounts {
  exposed: number;
  clicked: number;
}
export interface CtaStats {
  arms: Record<CtaArm, ArmCounts>;
  as_of: number;
}

export function asCtaStats(v: unknown): CtaStats | null {
  if (!v || typeof v !== "object") return null;
  const arms = (v as { arms?: unknown }).arms as Record<string, unknown> | undefined;
  if (!arms || typeof arms !== "object") return null;
  for (const a of CTA_ARMS) {
    const c = arms[a] as Partial<ArmCounts> | undefined;
    if (!c || !Number.isInteger(c.exposed) || !Number.isInteger(c.clicked)) return null;
  }
  return v as CtaStats;
}
