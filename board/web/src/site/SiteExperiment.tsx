import { useEffect, useState } from "react";
import { Kinetic } from "./ui";
import { Link } from "./router";
import { repo } from "./data";
import { ARM_NAMES, asCtaStats, CTA, CTA_ARMS, PREREG_FILE, type CtaArm, type CtaStats } from "./heroCta";

// Site experiment 1 on the page about Flagsmith: which arm this visitor is in, and the Worker's own
// counts per arm, read live. Nothing here is a fixed number. Without JavaScript the section still
// says what is being tested and links to the registration.

const PREREG_URL = `${repo.site.repo}/blob/prereg-site1/${PREREG_FILE}`;
const DESTINATION: Record<CtaArm, string> = { control: CTA.control.to, use_it: CTA.use_it.to };

type Me = { kind: "loading" } | { kind: "none"; why: string } | { kind: "ok"; arm: CtaArm; enrolled: boolean };
type Stats = { kind: "loading" } | { kind: "none" } | { kind: "ok"; stats: CtaStats };

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export function SiteExperiment() {
  const [me, setMe] = useState<Me>({ kind: "loading" });
  const [stats, setStats] = useState<Stats>({ kind: "loading" });

  useEffect(() => {
    let live = true;
    getJson("/site/ab/me")
      .then((v) => {
        if (!live) return;
        const r = v as { arm?: unknown; enrolled?: unknown; reason?: unknown };
        if (r.arm === "control" || r.arm === "use_it") setMe({ kind: "ok", arm: r.arm, enrolled: r.enrolled === true });
        else setMe({ kind: "none", why: typeof r.reason === "string" ? r.reason : "" });
      })
      .catch(() => live && setMe({ kind: "none", why: "the site's Worker did not answer" }));
    const load = () =>
      getJson("/site/ab/stats")
        .then((v) => {
          const s = asCtaStats(v);
          if (live) setStats(s ? { kind: "ok", stats: s } : { kind: "none" });
        })
        .catch(() => live && setStats({ kind: "none" }));
    void load();
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 30_000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, []);

  const mine = me.kind === "ok" ? me.arm : null;

  return (
    <section id="on-this-site" className="doc-section site-exp" aria-labelledby="on-this-site-h">
      <Kinetic id="on-this-site-h" text="A live experiment on this site, and you are in it" />
      <p className="doc-kicker">
        The home page's main button is a Flagsmith experiment on real visitors. Flagsmith gives your browser an arm, the site's Worker serves the home page built for it, and
        the first click on that button is the metric. It was registered and tagged <code>prereg-site1</code> before it started.
      </p>

      <p className="routing-now site-exp-you" aria-live="polite">
        <span className="routing-k">Your arm</span>
        <b>{me.kind === "ok" ? me.arm : me.kind === "loading" ? "asking Flagsmith" : "none yet"}</b>
        <span className="routing-v">
          {me.kind === "ok"
            ? `Flagsmith put this browser in ${me.arm}: your home page's main button reads "${ARM_NAMES[me.arm]}".${me.enrolled ? "" : " The experiment is not running for you now, so nothing is counted."}`
            : me.kind === "loading"
              ? "Reading your arm from Flagsmith through the site's Worker."
              : `No arm yet${me.why ? ` (${me.why})` : ""}. Open the home page and Flagsmith assigns one.`}
        </span>
      </p>

      <ol className="role-grid site-exp-arms" aria-label="The two arms and their counts so far">
        {CTA_ARMS.map((arm) => {
          const c = stats.kind === "ok" ? stats.stats.arms[arm] : null;
          return (
            <li key={arm} className={`role site-exp-arm${mine === arm ? " is-mine" : ""}`}>
              <h3>
                <code>{arm}</code>
                {mine === arm && <span className="site-exp-badge">you</span>}
              </h3>
              <p>
                The button reads <b>{ARM_NAMES[arm]} →</b> and opens <Link to={DESTINATION[arm]}>{DESTINATION[arm]}</Link>.
              </p>
              <dl className="site-exp-counts">
                <div>
                  <dt>Visitors exposed</dt>
                  <dd>{c ? c.exposed : "–"}</dd>
                </div>
                <div>
                  <dt>First clicks</dt>
                  <dd>{c ? c.clicked : "–"}</dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ol>
      <p className="site-exp-note">
        {stats.kind === "ok"
          ? `Counted by the site's Worker as they happen, last read at ${new Date(stats.stats.as_of * 1000).toISOString().slice(11, 16)} UTC. `
          : stats.kind === "loading"
            ? "Reading the counts from the site's Worker. "
            : "The counts could not be read just now. "}
        Crawlers, scripts and browsers without JavaScript are served an arm but not counted. These counts only describe; the decision uses Flagsmith's results, read once on 6
        December 2026 at 18:00 UTC. Fewer than 100 visitors in an arm means "not enough data" and the current button stays, which is a likely outcome. <code>use_it</code>{" "}
        ships only if Flagsmith puts its chance to beat control at 95% or more.
      </p>
      <p className="doc-next">
        <a href={PREREG_URL} className="text-link" rel="noopener">
          The registration: hypothesis, rule and stopping <span aria-hidden="true">→</span>
        </a>
      </p>
    </section>
  );
}
