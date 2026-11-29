import { useRef, type ReactNode } from "react";
import { fig, figk } from "../site/sources";
import { Blocks, Kinetic, Md, PageHead, useReveals } from "../site/ui";
import { Link } from "../site/router";
import { pageMeta } from "../site/routes";
import { ghFile, repo } from "../site/data";
import { batchOf, batchStatus, gapBetween, utcStamp } from "../site/batches";
import { LivePanel } from "../site/LivePanel";
import { useLiveState } from "../site/live";
import { PolicyDiff } from "../art/PriceBoard";
import { ResultPair } from "../site/ResultPair";
import { Shot } from "../site/Shot";
import { format } from "../data/format";

// Experiment 2. Once numbers.json holds its decision the page opens on the result, how the rule
// read it and how the decision was applied; then the question, the two roles, the registration
// and the run. Before that, no figure from the analysis appears and totals are labelled running.

const B2 = batchOf("exp2")!;
const B1 = batchOf("exp1")!;
const B3 = batchOf("exp3");
const B4 = batchOf("exp4");
const B5 = batchOf("exp5");
const N2 = repo.numbers?.exp2 ?? null;
const SHIP2 = repo.decisions["exp2.decision.ship"];
const rule = repo.prereg2.decisionRule;
const ruleItems = (rule.find((b) => b.type === "list") as { items: string[] } | undefined)?.items ?? [];
const ruleElse = rule.filter((b) => b.type === "p").slice(1);
const main = repo.policies.lanes_v2?.mainShort ?? "the frontier model";
const small = repo.policies.lanes_v2?.delegateShort ?? "the small model";

/* ---------- the two roles, drawn as two lanes with one hand-off each ---------- */

function Glyph({ kind }: { kind: "read" | "write" | "review" | "test" }) {
  return (
    <svg viewBox="0 0 48 48" className="role-glyph" aria-hidden="true">
      {kind === "read" && (
        <>
          <path d="M4 24 C12 12 36 12 44 24 C36 36 12 36 4 24 Z" />
          <circle cx="24" cy="24" r="6" />
        </>
      )}
      {kind === "write" && <path d="M8 40 L10 30 L32 8 L40 16 L18 38 Z M28 12 L36 20" />}
      {kind === "review" && (
        <>
          <rect x="8" y="6" width="26" height="34" rx="3" />
          <path d="M14 16 H28 M14 24 H24" />
          <path className="is-accent" d="M22 34 L29 41 L42 26" />
        </>
      )}
      {kind === "test" && <path d="M10 8 H38 M18 8 V22 L8 40 H40 L30 22 V8 M14 30 H34" />}
    </svg>
  );
}

function RoleLane({ arm, legend, steps, note }: { arm: string; legend: string; steps: { who: string; model: string; does: string; glyph: "read" | "write" | "review" | "test"; small?: boolean }[]; note: string }) {
  return (
    <article className="role-lane" aria-label={`${arm}: ${legend}`}>
      <div className="role-sign">
        <span className="sign-tab">{arm}</span>
        <div className="role-sign-face">
          <h3>{legend}</h3>
          <p>{note}</p>
        </div>
      </div>
      <ol className="role-road">
        {steps.map((s, i) => (
          <li key={i} className={s.small ? "is-small" : "is-main"}>
            <Glyph kind={s.glyph} />
            <span className="role-who">
              {s.who} <small>{s.model}</small>
            </span>
            <span className="role-does">{s.does}</span>
          </li>
        ))}
      </ol>
    </article>
  );
}

function Roles() {
  return (
    <div className="roles" data-reveal="row">
      <RoleLane
        arm="control"
        legend="Small model reads"
        note="The lanes_v1 policy, rolled out after experiment 1."
        steps={[
          { who: "Worker lane", model: small, does: "Explores the repository, reads files, runs the tests and reports back.", glyph: "read", small: true },
          { who: "Planner lane", model: main, does: "Writes every edit itself.", glyph: "write" },
          { who: "Worker lane", model: small, does: "Runs the tests again when asked.", glyph: "test", small: true },
        ]}
      />
      <RoleLane
        arm="lanes_v2"
        legend="Small model drafts"
        note="One switch changes the division of work."
        steps={[
          { who: "Worker lane", model: small, does: "Explores, then writes a first draft of the fix. It can edit files in this arm.", glyph: "write", small: true },
          { who: "Planner lane", model: main, does: "Reviews the draft and corrects it.", glyph: "review" },
          { who: "Worker lane", model: small, does: "Runs the tests again when asked.", glyph: "test", small: true },
        ]}
      />
    </div>
  );
}

/* ---------- registration: two mileposts on one line, registered then started ---------- */

function RegLine({ label, tag, sha, registeredAt, startedAt, file }: { label: string; tag: string | null; sha: string | null; registeredAt: string | null; startedAt: string | null; file: string | null }) {
  const gap = gapBetween(registeredAt, startedAt);
  return (
    <div className="regline">
      <p className="regline-name">{label}</p>
      <ol className="regline-road">
        <li className="is-reg">
          <i aria-hidden="true" />
          <b>Registered</b>
          <time dateTime={registeredAt ?? undefined}>{registeredAt ? utcStamp(registeredAt, true, true) : "tag time not available in this build"}</time>
          <span>
            tag <code>{tag}</code>
          </span>
        </li>
        <li className="is-gap" aria-hidden={!gap}>
          {gap ? `${gap} later` : ""}
        </li>
        <li className={`is-start ${startedAt ? "" : "is-open"}`}>
          <i aria-hidden="true" />
          <b>First worker started</b>
          {startedAt ? <time dateTime={startedAt}>{utcStamp(startedAt, true, true)}</time> : <span>posts here when the run's records are committed</span>}
          <span>{startedAt ? "from the run's meta.json" : "not in this build"}</span>
        </li>
      </ol>
      {sha && file && (
        <p className="regline-hash">
          sha256 of <a href={ghFile(file)}>{file}</a>
          <code className="hash-full">{sha}</code>
        </p>
      )}
    </div>
  );
}

function LiveLine() {
  const live = useLiveState("exp2");
  const st = batchStatus(B2, live.kind === "ok" ? live.snapshot : null);
  return (
    <span className={`batch-chip is-${st.key}`}>
      <i aria-hidden="true" />
      {st.label}
    </span>
  );
}

/* ---------- the decided result: two signs, the table, the three conditions, how it was applied ---------- */

const CHECKS: [string, ReactNode, string | undefined][] = N2
  ? [
      ["Flagsmith: chance lanes_v2 is cheaper", fig("exp2.flagsmith.chance_to_beat_control_cost"), `bar ${format(N2.decision.bars.flagsmith_chance, "prob1")}`],
      ["Our posterior: solve-rate drop within the margin", fig("exp2.delta.p_solve_drop_within_m"), `bar ${format(N2.decision.bars.guardrail_posterior, "prob1")}`],
      ["Flagsmith: no loss on the solve-rate guardrail", undefined, undefined],
    ]
  : [];
const CHECK_KEYS = ["flagsmith_95", "guardrail_90", "no_guardrail_loss"];
const UNMET = CHECK_KEYS.filter((k) => repo.decisions[`exp2.decision.rule_met.${k}`] !== "true").length;
// The sentences about a cheaper task and a dearer solved bug are written only when the numbers say so.
const CHEAPER_BUT_WORSE = !!N2 && SHIP2 === "control" && N2.delta.cost_mean_pct < 0 && N2.delta.solve_rate_pp < 0 && N2.delta.cost_per_solve_pct > 0;

function Decided() {
  if (!N2 || !SHIP2) return null;
  const f = repo.figures;
  const kept = SHIP2 === "control";
  const c = N2.arms.control!;
  const t = N2.arms.lanes_v2!;
  const applied = B2.applied;
  const d30 = repo.decisionsLog.some((x) => x.id === "D30");
  const rows: [string, ReactNode, ReactNode, ReactNode][] = [
    ["Tasks analysed", fig("exp2.arms.control.n_analysed"), fig("exp2.arms.lanes_v2.n_analysed"), undefined],
    ["Solved", figk("exp2.arms.control.solves", c.solves), figk("exp2.arms.lanes_v2.solves", t.solves), undefined],
    ["Solve rate", fig("exp2.arms.control.solve_rate"), fig("exp2.arms.lanes_v2.solve_rate"), fig("exp2.delta.solve_rate_pp")],
    ["Mean cost per task", fig("exp2.arms.control.cost_mean"), fig("exp2.arms.lanes_v2.cost_mean"), fig("exp2.delta.cost_mean_pct")],
    ["Cost per solved task", fig("exp2.arms.control.cost_per_solve"), fig("exp2.arms.lanes_v2.cost_per_solve"), fig("exp2.delta.cost_per_solve_pct")],
  ];
  return (
    <section className="x2-sec x2-verdict" aria-labelledby="x2-result">
      <div className="x2-copy wide">
        <p className="eyebrow-sign">The result</p>
        <Kinetic id="x2-result" text={kept ? "lanes_v1 stays" : `${SHIP2} ships`} />
        {CHEAPER_BUT_WORSE ? (
          <p>
            Letting the small model write the first draft made a task cheaper, {fig("exp2.delta.cost_mean_pct")} on the mean, and solved fewer of them: the solve
            rate went from {fig("exp2.arms.control.solve_rate")} to {fig("exp2.arms.lanes_v2.solve_rate")}. Cost per solved task came out at{" "}
            {fig("exp2.delta.cost_per_solve_pct")}. The rule registered before the first task kept the rolled-out winner.
          </p>
        ) : (
          <p>
            Letting the small model write the first draft changed the mean cost of a task by {fig("exp2.delta.cost_mean_pct")} and the solve rate by{" "}
            {fig("exp2.delta.solve_rate_pp")}. The rule registered before the first task {kept ? "kept the rolled-out winner" : "shipped it"}.
          </p>
        )}
      </div>
      <ResultPair exp="exp2" treatment="lanes_v2" n={N2} />
      <div className="table-wrap x2-table" tabIndex={0} role="region" aria-label="Experiment 2 results by arm">
        <table className="data-table">
          <caption className="sr-only">Experiment 2 results by arm, from analysis/out/numbers.json</caption>
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col" className="num">
                control
              </th>
              <th scope="col" className="num">
                lanes_v2
              </th>
              <th scope="col" className="num">
                change
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, ...vals]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {vals.map((v, i) => (
                  <td key={i} className="num">
                    {v ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ol className="result-checks x2-checks" aria-label="The three registered conditions" data-reveal="row">
        {CHECKS.map(([text, fig, bar], i) => {
          const met = repo.decisions[`exp2.decision.rule_met.${CHECK_KEYS[i]}`] === "true";
          return (
            <li key={i} className={met ? "is-met" : "is-not-met"}>
              <span className="rule-n" aria-hidden="true">
                <b>{i + 1}</b>
              </span>
              <span className="rc-text">
                {text}
                {bar ? <small> · {bar}</small> : null}
              </span>
              {fig && <span className="rc-fig">{fig}</span>}
              <span className="rule-state">{met ? "met" : "not met"}</span>
            </li>
          );
        })}
      </ol>
      <div className="x2-after">
        {kept && (
          <div className="x2-neg" data-reveal="hang">
            <span className="x2-neg-tab">A negative result</span>
            <p>
              {CHEAPER_BUT_WORSE
                ? "Read on cost per task alone, lanes_v2 looks like a win. It is not one: the saving came with fewer solved bugs, and the number that pays the bill, cost per solved task, went up. "
                : ""}
              {UNMET} of the three registered conditions {UNMET === 1 ? "was" : "were"} not met, so nothing shipped. The result is published as it came out, with
              the same tables and the same checks as experiment 1.
            </p>
          </div>
        )}
        {(applied || repo.decideScript) && (
          <div className="x2-applied" data-reveal="hang">
            <span className="x2-neg-tab">Applied by code</span>
            <p>
              The registered rule ended this experiment, not a person. <code>analysis/decide.py</code> reads the decision the analysis computed, refuses to act if
              the registration file no longer has its registered hash or the Flagsmith experiment is not running, sends End Experiment with the rollout decision
              the rule chose, and appends a <code>decision_applied</code> record to the run's hash-chained ledger.
              {applied?.at && (
                <>
                  {" "}
                  Experiment {applied.flagsmithId ?? B2.flagsmithId} was ended this way at <time dateTime={applied.at}>{utcStamp(applied.at, true, true)}</time>,
                  with <code>{applied.rollout ?? SHIP2}</code> as the rollout decision.
                </>
              )}
            </p>
            <p className="x2-applied-links">
              <a href={ghFile("analysis/decide.py")}>analysis/decide.py</a>
              {d30 && (
                <>
                  {" · "}
                  <Link to="/method#d30">Decision D30</Link>
                </>
              )}
              {applied && (
                <>
                  {" · "}
                  <a href={ghFile("runs/exp2")}>the run's ledger</a>
                </>
              )}
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

export default function Experiment2() {
  const root = useRef<HTMLDivElement>(null);
  useReveals(root);
  const decided = !!SHIP2 && !!N2;
  return (
    <div className="page-wrap x2-page" ref={root}>
      <PageHead
        route={pageMeta("/experiment-2")}
        lead={
          decided ? (
            <>
              Experiment 1 moved the reading to a small model. Experiment 2 asked whether it can also write the first draft. The run is finished and decided by the
              rule registered before its first task: {CHEAPER_BUT_WORSE ? "it cannot, not at this price per solved bug" : SHIP2 === "control" ? "the winner stays" : "it can"}. Every figure is read from the
              analysis output.
            </>
          ) : (
            <>
              Experiment 1 moved the reading to a small model. Experiment 2 asks whether it can also write the first draft. It is running now, and nothing here is a
              verdict.
            </>
          )
        }
      />

      {decided && <Decided />}

      <section className="x2-sec x2-question" aria-labelledby="x2-q">
        <div className="x2-copy">
          <p className="eyebrow-sign">The question</p>
          <Kinetic id="x2-q" text="Can the small model write the first draft?" />
          <Blocks blocks={repo.prereg2.question} base="prereg/" />
        </div>
        <figure className="x2-hyp" data-reveal="hang">
          <figcaption>Hypothesis, as registered and as sent to Flagsmith</figcaption>
          <blockquote>
            <Md text={repo.hypothesis2} />
          </blockquote>
        </figure>
      </section>

      <section className="x2-sec" aria-labelledby="x2-roles">
        <div className="x2-copy wide">
          <p className="eyebrow-sign">The two arms</p>
          <Kinetic id="x2-roles" text="Same models, different jobs" />
          <p>
            Both arms run {main} in the planner lane and {small} in the worker lane, with the same caps. What changes is who writes the patch first. The flag values
            differ in one line.
          </p>
        </div>
        <Roles />
        <div className="x2-diff">
          <PolicyDiff from="lanes_v1" to="lanes_v2" />
          <div className="prose">
            <p>
              That one switch moves three things together: the planner's prompt, the worker's prompt and the worker's tools, which gain the ability to edit files.
              This is the treatment as one unit. The experiment cannot say which of the three matters.
            </p>
            <p>
              Control is not the old control. After experiment 1, Flagsmith serves the lanes_v1 policy to every task, so that policy is what lanes_v2 has to beat.{" "}
              <Link to="/results#end-experiment">What ending experiment 1 did to the flag</Link>.
            </p>
          </div>
        </div>
      </section>

      <section className="x2-sec x2-reg" aria-labelledby="x2-reg">
        <div className="x2-copy wide">
          <p className="eyebrow-sign">The registration</p>
          <Kinetic id="x2-reg" text="Written down before the first task" />
          <p>
            The question, the arms, the pool, the metrics, the margin and the rule were hashed and tagged before any task of the run started. The file is never edited
            after the tag; a change would go in a separate amendment with its own hash.
          </p>
        </div>
        <div className="reglines" data-reveal="row">
          <RegLine label="Experiment 2" tag={B2.preregTag} sha={B2.preregSha} registeredAt={B2.registeredAt} startedAt={B2.startedAt} file={B2.preregFile} />
          <RegLine label="Experiment 1, for comparison" tag={B1.preregTag} sha={null} registeredAt={B1.registeredAt} startedAt={B1.startedAt} file={null} />
        </div>
        <Shot
          name="experiment-2-running"
          caption="Experiment 2 in the Flagsmith dashboard while it ran: on agent_routing with the registered hypothesis, 50% control, 50% lanes_v2, lanes_v1 at 0%, results still collecting at that point."
        />
        <div className="x2-pool prose">
          <Blocks blocks={repo.prereg2.units} base="prereg/" className="x2-pool-list" />
        </div>
      </section>

      <section className="x2-sec x2-live live-sec" aria-labelledby="x2-live">
        <div className="live-sec-inner">
          <div className="hsec-copy">
            <p className="eyebrow-sign is-dark">{decided ? "The run" : "Running totals"}</p>
            <Kinetic id="x2-live" text={decided ? "What each lane spent" : "Where the run is now"} />
            <p>
              <LiveLine />{" "}
              {decided
                ? "The board's own totals for the run, as its API holds them. The analysed figures above come from the ledger, after the registered exclusions."
                : "Read from the board's API. These totals move as tasks finish. They are not the result, and no decision is read from them."}
            </p>
          </div>
          <LivePanel experiment="exp2" />
        </div>
      </section>

      <section className="x2-sec" aria-labelledby="x2-rule">
        <div className="x2-copy wide">
          <p className="eyebrow-sign">{decided ? "The rule, as registered" : "Ship or keep"}</p>
          <Kinetic id="x2-rule" text={decided ? "What counted as a win" : "What will count as a win"} />
        </div>
        <div className="x2-fork">
          <div className="x2-out is-ship" data-reveal="hang">
            <span className="x2-out-tab">Ship lanes_v2</span>
            <p className="x2-out-if">only if all three hold</p>
            <ol>
              {ruleItems.map((t, i) => {
                const met = repo.decisions[`exp2.decision.rule_met.${["flagsmith_95", "guardrail_90", "no_guardrail_loss"][i]}`];
                return (
                  <li key={i}>
                    <span className="rule-n" aria-hidden="true">
                      <b>{i + 1}</b>
                    </span>
                    <span>
                      <Md text={t} />
                    </span>
                    <span className={`x2-state ${met === "true" ? "is-met" : met === "false" ? "is-not" : ""}`}>{met === "true" ? "met" : met === "false" ? "not met" : "pending"}</span>
                  </li>
                );
              })}
            </ol>
          </div>
          <div className="x2-out is-keep" data-reveal="hang">
            <span className="x2-out-tab">Keep lanes_v1</span>
            <p className="x2-out-if">otherwise</p>
            {ruleElse.map((b, i) => (b.type === "p" ? <p key={i}>{<Md text={b.text} />}</p> : null))}
            <Blocks blocks={repo.prereg2.stopping} className="x2-stop" />
          </div>
        </div>
        <div className="x2-power">
          <h3>What this run can and cannot detect</h3>
          <Blocks blocks={repo.prereg2.power} base="" />
        </div>
        {B3 && B3.state !== "planned" && (
          <div className="x2-next" id="experiment-3" data-reveal="hang">
            <span className="x2-neg-tab">{B3.state === "open" ? "Experiment 3: replication, running" : "Experiment 3: replication"}</span>
            <p>
              After this result the flag's own value was set back to the all-frontier control policy and experiment 1 was registered again as experiment 3: the
              same arms, metrics, margin and rule, on tasks no earlier run has touched.{" "}
              {B3.state === "open"
                ? "It is running now and has no verdict."
                : B3.ship === "control"
                  ? "It is decided: it did not replicate."
                  : `It is decided: ${B3.ship} ships again.`}{" "}
              {B3.registeredAt && (
                <>
                  Registered at <time dateTime={B3.registeredAt}>{utcStamp(B3.registeredAt, true, true)}</time>, tag <code>{B3.preregTag}</code>.{" "}
                </>
              )}
              <Link to="/results#exp3">Experiment 3 on the results page</Link> · <a href={ghFile("prereg/experiment-3.md")}>the registration file</a>
            </p>
            {(B4?.state === "final" || B5?.state === "final") && (
              <p>
                Then two more ran side by side.{" "}
                {B4?.state === "final" && <>Experiment 4 asked experiment 1's question on bigger fixes: {B4.ship === "control" ? "control stayed" : `${B4.ship} shipped there too`}. </>}
                {B5?.state === "final" && (
                  <>
                    Experiment 5 put the small model on the planner lane as well, on its own flag and on tasks reused from experiment 3:{" "}
                    {B5.ship === "control" ? "the frontier planner stayed" : `${B5.ship} shipped, by a narrow margin`}.{" "}
                  </>
                )}
                <Link to="/results#exp4">Experiments 4 and 5 on the results page</Link>
              </p>
            )}
          </div>
        )}
        <p className="doc-next">
          <Link to="/live" className="text-link">
            {decided ? "See both lanes on the board" : "Watch both lanes on the live board"} <span aria-hidden="true">→</span>
          </Link>{" "}
          <a className="text-link" href={ghFile("prereg/experiment-2.md")}>
            Read the registration file <span aria-hidden="true">↗</span>
          </a>
        </p>
      </section>
    </div>
  );
}
