import { useEffect, useState } from "react";
import { Led } from "../led/Led";
import { prefersReducedMotion } from "../motion";
import { CURRENT, batchOf } from "./batches";
import { signLines, signPages, useSiteFlags, type SiteFlags } from "./siteFlags";

// A message sign whose text is a Flagsmith flag. The worker reads `site_notice` from Flagsmith
// and this sign shows it, paging like a motorway sign when the text is longer than the panel.
// Beside it, which policy `agent_routing` holds as its own value, read the same way.

const PAGE_MS = 3800;

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 700px)");
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

function modelShort(id: string | null): string {
  const m = /claude-([a-z]+)-(\d+)-(\d+)/.exec(id ?? "");
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}.${m[3]}` : (id ?? "");
}

const utc = (unixSeconds: number) => {
  const d = new Date(unixSeconds * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} UTC`;
};

/** "Routing now: control", from the flag's own value in Flagsmith. Nothing while it is unknown. */
export function RoutingNow({ flags }: { flags: SiteFlags | null }) {
  const r = flags?.agent_routing;
  if (!flags?.available || !r) return null;
  const running = batchOf(CURRENT);
  const split = running?.state === "open" && running.arms.length === 2 ? running : null;
  return (
    <p className="routing-now">
      <span className="routing-k">Routing now</span>
      <b className={r.enabled && r.policy ? "" : "is-off"}>{!r.enabled ? "flag off" : (r.policy ?? "unknown")}</b>
      <span className="routing-v">
        from Flagsmith: the own value of <code>agent_routing</code>
        {r.main && r.delegate ? `, planner ${modelShort(r.main)}, worker ${modelShort(r.delegate)}` : ""}.
        {split ? ` ${split.label} is running, so Flagsmith splits tasks between this value and ${split.arms.find((a) => a !== "control") ?? "a variant"}.` : ""}
      </span>
    </p>
  );
}

export function NoticeSign({ compact = false }: { compact?: boolean }) {
  const s = useSiteFlags();
  const narrow = useNarrow();
  const chars = narrow ? 17 : compact ? 34 : 30;
  const perPage = compact ? 1 : 2;
  const flags = s.kind === "ok" ? s.flags : null;
  const notice = flags?.site_notice ?? null;
  const lit = !!flags?.available && !!notice?.enabled && notice.value.trim() !== "";
  const lines = lit ? signLines(notice!.value, chars) : [];
  const pages = signPages(lines, perPage);

  const [page, setPage] = useState(0);
  const [still, setStill] = useState(false);
  useEffect(() => setStill(prefersReducedMotion()), []);
  const count = pages.length;
  useEffect(() => {
    setPage(0);
    if (count < 2 || still) return;
    const id = window.setInterval(() => setPage((p) => (p + 1) % count), PAGE_MS);
    return () => window.clearInterval(id);
  }, [count, still, notice?.value]);

  // No board API in this build: there is no flag to show.
  if (s.kind === "none") return null;

  // With reduced motion the whole message stands still, every line at once.
  const shown = still ? lines : (pages[Math.min(page, Math.max(0, count - 1))] ?? []);
  const rows = still ? Math.max(shown.length, perPage) : perPage;
  const cols = chars * 6 + 3;
  let status = "Reading Flagsmith…";
  if (flags && !flags.available) status = "Flagsmith could not be read just now, so the sign is dark.";
  else if (flags && !notice) status = "This environment has no site_notice flag, so the sign is dark.";
  else if (flags && !lit) status = "The site_notice flag is switched off in Flagsmith, so the sign is dark.";

  return (
    <aside className={`notice ${compact ? "is-compact" : ""} ${lit ? "is-lit" : "is-dark"}`} aria-label="Notice sign, set in Flagsmith">
      <div className="notice-sign">
        {!compact && (
          <div className="notice-hang" aria-hidden="true">
            <i />
            <i />
          </div>
        )}
        <div className="notice-panel">
          <div className="notice-leds" aria-hidden="true">
            {Array.from({ length: rows }, (_, i) => (
              <Led key={i} text={shown[i] ?? ""} cols={cols} align="center" scan label="" />
            ))}
          </div>
          {lit && <p className="sr-only">{notice!.value}</p>}
        </div>
      </div>
      <div className="notice-meta">
        <p className="notice-line">
          <span className="notice-tag">Set in Flagsmith</span>
          {lit ? (
            <span>
              This text is a flag: the value of <code>site_notice</code>. Change it in Flagsmith and the sign follows within seconds
              {flags?.fetched_at ? `; last read ${utc(flags.fetched_at)}` : ""}.{count > 1 && !still ? ` Page ${page + 1} of ${count}.` : ""}
            </span>
          ) : (
            <span>{status}</span>
          )}
        </p>
        <RoutingNow flags={flags} />
      </div>
    </aside>
  );
}
