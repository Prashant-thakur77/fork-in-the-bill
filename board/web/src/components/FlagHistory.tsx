import { EXPERIMENT_FLAG, isExperimentFlag, timeline, utcMinute, type FlagChange } from "../data/flags";

const SHOW = 12;

/** Changes Flagsmith reported for the environment's flags, read as mileposts along one line. */
export function FlagHistory({ flags, replay = false, heading = "h2" }: { flags: FlagChange[] | null; replay?: boolean; heading?: "h2" | "h3" }) {
  const t = timeline(flags);
  const ownRows = t.rows.filter((r) => isExperimentFlag(r.change)).length;
  const state = t.during > 0 ? "changed" : t.start && t.end ? "unchanged" : t.start ? "watching" : t.rows.length && !ownRows ? "connected" : flags === null ? "reading" : "pending";
  const rows = t.rows.slice(-SHOW);
  // Connected and nothing reported: say so, instead of an empty list.
  const waiting = !replay && flags !== null && t.rows.length === 0;
  const hidden = t.rows.length - rows.length;
  const H = heading;
  return (
    <section className="block flags" aria-labelledby="flags-title">
      <div className="block-head">
        <H id="flags-title">Flag history</H>
        <p>
          Every change Flagsmith reported for this environment's flags, through a signed webhook. Who made a change is never stored, and flag values only as
          hashes.
        </p>
      </div>
      <div className={`flaglog is-${state}`} data-reveal="hang">
        <p className="flaglog-summary" aria-live="polite">
          <span className="flaglog-tag">{waiting ? "connected" : state}</span>
          <span>{waiting ? "The webhook is connected and has reported no change yet." : t.summary}</span>
        </p>
        {rows.length > 0 && (
          <ol className="flaglog-list">
            {hidden > 0 && <li className="flaglog-more">{hidden} earlier not shown</li>}
            {rows.map(({ change: c, d, during }) => (
              <li key={c.id} className={`flaglog-row is-${d.kind}${during ? " is-during" : ""}`}>
                <time className="flaglog-time" dateTime={new Date(c.at * 1000).toISOString()}>
                  {utcMinute(c.at)}
                </time>
                <span className="flaglog-mark" aria-hidden="true" />
                <span className="flaglog-what">
                  <b>
                    {d.label}
                    {c.feature && c.feature !== EXPERIMENT_FLAG ? (
                      <>
                        {": "}
                        <code>{c.feature}</code>
                      </>
                    ) : null}
                  </b>
                  {d.detail && <small>{d.detail}</small>}
                </span>
                {during && <span className="flaglog-state">during run</span>}
              </li>
            ))}
          </ol>
        )}
        {!replay && (
          <p className="flaglog-note">
            The webhook was connected after experiment 2 ended, because nothing about the flag is touched while an experiment runs. For the runs themselves, the
            state of <code>{EXPERIMENT_FLAG}</code> is in each run's ledger, as hashed environment snapshots taken at the start, every 15 minutes and at the end.
          </p>
        )}
      </div>
    </section>
  );
}
