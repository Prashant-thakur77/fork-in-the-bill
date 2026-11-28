import { useEffect, useState } from "react";
import { DocPage } from "../site/DocPage";
import { Md, Section } from "../site/ui";
import { Link } from "../site/router";
import { ghFile, repo } from "../site/data";
import { utcStamp } from "../site/batches";
import { resolveApi } from "../data/useBoard";
import type { FlagChange } from "../data/flags";
import { FlagHistory } from "../components/FlagHistory";

// Read from PROGRESS.md: the phase table becomes milestone signs along one road, the log
// becomes mileposts. Status words map to lane-use signals.

export function signalOf(status: string): "done" | "live" | "work" | "wait" {
  const s = status.toLowerCase();
  if (s.startsWith("done")) return "done";
  if (s.startsWith("running")) return "live";
  if (s.startsWith("in progress")) return "work";
  return "wait";
}

const SIGNAL_LABEL = { done: "Done", live: "Running now", work: "In progress", wait: "Not started" };

function Signal({ kind }: { kind: ReturnType<typeof signalOf> }) {
  return (
    <span className={`tl-signal is-${kind}`} aria-hidden="true">
      <svg viewBox="0 0 40 40">
        {kind === "work" ? <path d="M10 30 L30 10 M16 10 H30 V24" /> : <path d="M20 6 V30 M10 21 L20 32 L30 21" />}
      </svg>
    </span>
  );
}

/** The board's flag history, read once from its API: every change Flagsmith has reported. */
function useFlagChanges(): FlagChange[] | null {
  const [flags, setFlags] = useState<FlagChange[] | null>(null);
  useEffect(() => {
    let cancelled = false;
    void resolveApi().then((base) => {
      if (!base || cancelled) return;
      fetch(`${base}/flags/history`, { cache: "no-store" })
        .then((res) => res.json())
        .then((body: unknown) => {
          const list = (body as { changes?: unknown } | null)?.changes;
          if (!cancelled && Array.isArray(list)) setFlags(list as FlagChange[]);
        })
        .catch(() => {
          // the list stays in its waiting state
        });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return flags;
}

export default function Timeline() {
  const { phases, log } = repo.progress;
  const marks = repo.milestones;
  const flags = useFlagChanges();
  return (
    <DocPage
      path="/timeline"
      lead={
        <>
          The study, phase by phase, from the first Flagsmith smoke test to the second experiment. Read from{" "}
          <a href={ghFile("PROGRESS.md")}>PROGRESS.md</a> when this site was built. A phase counts as done only when its gate passes.
        </>
      }
    >
      <Section id="phases" title="Phases" kicker="Each sign is one phase. The signal shows its state; the evidence is what passed the gate.">
        <ol className="tl-road" data-reveal="row">
          {phases.map((p) => {
            const kind = signalOf(p.status);
            return (
              <li key={p.n} className={`tl-stop is-${kind}`}>
                <span className="tl-km" aria-hidden="true">
                  {p.n}
                </span>
                <div className="tl-sign">
                  <div className="tl-sign-top">
                    <Signal kind={kind} />
                    <span className="tl-status">
                      {kind === "wait" && p.status !== "not started" ? `Waiting · ${p.status}` : SIGNAL_LABEL[kind]}
                    </span>
                  </div>
                  <h3>
                    <span className="sr-only">Phase {p.n}: </span>
                    {p.phase}
                  </h3>
                  {p.evidence && (
                    <details className="tl-evidence">
                      <summary>Gate evidence</summary>
                      <p>
                        <Md text={p.evidence} />
                      </p>
                    </details>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </Section>
      {marks.length > 0 && (
        <Section id="milestones" title="Milestones" kicker="Timed to the second, each read from a file or a tag in the repository when this site was built.">
          <ol className="flaglog-list tl-log tl-marks">
            {marks.map((m) => (
              <li key={`${m.at}-${m.label}`} className={`flaglog-row${m.decision ? " is-rollout" : ""}`}>
                <time className="flaglog-time" dateTime={m.at}>
                  {utcStamp(m.at, true, true)}
                </time>
                <span className="flaglog-mark" aria-hidden="true" />
                <span className="flaglog-what">
                  <b>{m.label}</b>
                  <small>
                    {m.file ? <a href={ghFile(m.file)}>{m.source}</a> : m.source}
                    {m.decision && (
                      <>
                        {" · "}
                        <Link to={`/method#${m.decision.toLowerCase()}`}>Decision {m.decision}</Link>
                      </>
                    )}
                  </small>
                </span>
              </li>
            ))}
          </ol>
        </Section>
      )}
      <div className="tl-flags" id="flag-history">
        <FlagHistory flags={flags} heading="h2" />
      </div>
      <Section id="log" title="Log" kicker="Dated notes from the run, oldest first.">
        <ol className="flaglog-list tl-log">
          {log.map((l, i) => (
            <li key={i} className="flaglog-row">
              <span className="flaglog-time">{l.date}</span>
              <span className="flaglog-mark" aria-hidden="true" />
              <span className="flaglog-what">
                <span>
                  <Md text={l.text} />
                </span>
              </span>
            </li>
          ))}
        </ol>
      </Section>
    </DocPage>
  );
}
