import { useId, useMemo, useState } from "react";
import { Led } from "../led/Led";
import { textColumns } from "../led/font";
import { format } from "../data/format";
import { Link } from "./router";
import { ghFile, repo } from "./data";
import { basisFrom, defaultInput, project, type SavingsBasis } from "./savings";

// A projection, labelled as one: what experiment 1's measured lane costs and solve rates come to
// for a visitor's own volume and prices. The arithmetic is in ./savings.ts and is written out on
// the page under the full calculator.

export const SAVINGS_BASIS: SavingsBasis | null = basisFrom(repo.numbers, repo.pricing, repo.scale.tokensByKind);
export const SAVINGS_LABEL = "Projection from experiment 1's measured costs and solve rates; your agent and tasks will differ.";

const N2 = repo.numbers?.exp2 ?? null;
const num = (s: string) => (s.trim() === "" ? NaN : Number(s));
const usd = (v: number) => format(v, "usd2");
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const short = (id: string) => {
  const m = /claude-([a-z]+)-(\d+)-(\d+)/.exec(id);
  return m ? `${m[1]![0]!.toUpperCase()}${m[1]!.slice(1)} ${m[2]}.${m[3]}` : id;
};

/** Why a cheaper lane is not automatically a saving: experiment 2's own figures, when it is decided. */
export function Exp2Caveat() {
  if (!N2 || repo.decisions["exp2.decision.ship"] !== "control" || !(N2.delta.cost_mean_pct < 0 && N2.delta.cost_per_solve_pct > 0)) return null;
  return (
    <p className="calc-caveat">
      <b>A cheaper lane is not always a saving.</b> In experiment 2 a cheaper drafting role cut the cost of a task by{" "}
      {format(Math.abs(N2.delta.cost_mean_pct), "pct1").replace("+", "")} and solved fewer bugs, so each solved bug cost{" "}
      {format(N2.delta.cost_per_solve_pct, "pct1").replace("+", "")} more. <Link to="/experiment-2">Experiment 2</Link>. Measure your own before you ship it.
    </p>
  );
}

function Field({ id, label, unit, value, onChange, step = "any", min = 0 }: { id: string; label: string; unit?: string; value: string; onChange(v: string): void; step?: string; min?: number }) {
  return (
    <label className="calc-field" htmlFor={id}>
      <span className="calc-k">{label}</span>
      <span className="calc-in">
        <input id={id} type="number" inputMode="decimal" min={min} step={step} value={value} onChange={(e) => onChange(e.target.value)} />
        {unit && <small>{unit}</small>}
      </span>
    </label>
  );
}

export function SavingsCalc({ compact = false }: { compact?: boolean }) {
  const b = SAVINGS_BASIS;
  const uid = useId();
  const d = b ? defaultInput(b) : null;
  const [bugs, setBugs] = useState(d ? String(d.bugs) : "");
  const [fin, setFin] = useState(d ? String(d.frontier.input) : "");
  const [fout, setFout] = useState(d ? String(d.frontier.output) : "");
  const [sin, setSin] = useState(d ? String(d.small.input) : "");
  const [sout, setSout] = useState(d ? String(d.small.output) : "");
  const measuredShare = b ? b.control.worker / (b.control.planner + b.control.worker) : 0;
  const [share, setShare] = useState<number | null>(null);

  const r = useMemo(
    () =>
      b
        ? project(b, {
            bugs: num(bugs),
            frontier: { input: num(fin), output: num(fout) },
            small: { input: num(sin), output: num(sout) },
            workerShare: share,
          })
        : null,
    [b, bugs, fin, fout, sin, sout, share],
  );
  if (!b || !r || !d) return null;

  const reset = () => {
    setBugs(String(d.bugs));
    setFin(String(d.frontier.input));
    setFout(String(d.frontier.output));
    setSin(String(d.small.input));
    setSout(String(d.small.output));
    setShare(null);
  };
  const changed = fin !== String(d.frontier.input) || fout !== String(d.frontier.output) || sin !== String(d.small.input) || sout !== String(d.small.output) || share !== null;
  const saving = r.savedMonthly >= 0;
  const signs: [string, string, number, number][] = [
    ["control", "Frontier everywhere", r.control.monthly, r.control.perSolved],
    ["lanes_v1", "Small worker lane", r.lanes.monthly, r.lanes.perSolved],
  ];

  return (
    <div className={`calc ${compact ? "is-compact" : ""}`}>
      <form className="calc-form" onSubmit={(e) => e.preventDefault()} aria-label="Savings calculator inputs">
        <Field id={`${uid}-bugs`} label="Bugs fixed per month" value={bugs} onChange={setBugs} step="1" />
        {!compact && (
          <>
            <fieldset className="calc-set">
              <legend>Your frontier model, $ per million tokens</legend>
              <Field id={`${uid}-fin`} label="Input" value={fin} onChange={setFin} />
              <Field id={`${uid}-fout`} label="Output" value={fout} onChange={setFout} />
            </fieldset>
            <fieldset className="calc-set">
              <legend>Your small model, $ per million tokens</legend>
              <Field id={`${uid}-sin`} label="Input" value={sin} onChange={setSin} />
              <Field id={`${uid}-sout`} label="Output" value={sout} onChange={setSout} />
            </fieldset>
            <label className="calc-field calc-share" htmlFor={`${uid}-share`}>
              <span className="calc-k">
                Share of your agent's spend that is grunt work <small>searching, reading, running tests</small>
              </span>
              <span className="calc-in">
                <input
                  id={`${uid}-share`}
                  type="range"
                  min={5}
                  max={95}
                  step={1}
                  value={Math.round((share ?? measuredShare) * 100)}
                  onChange={(e) => setShare(Number(e.target.value) / 100)}
                  aria-valuetext={`${Math.round((share ?? measuredShare) * 100)} percent`}
                />
                <output htmlFor={`${uid}-share`}>
                  {share === null ? `${pct(measuredShare)}, as measured` : pct(share)}
                </output>
              </span>
            </label>
            <button type="button" className="calc-reset" onClick={reset} disabled={!changed && bugs === String(d.bugs)}>
              Back to the measured values
            </button>
          </>
        )}
      </form>

      <div className="calc-out" aria-live="polite">
        <div className="calc-signs">
          {signs.map(([arm, legend, monthly, perSolved]) => {
            const text = usd(monthly);
            return (
              <div className="money-sign calc-sign" key={arm}>
                <span className="lp-tab">{arm}</span>
                <div className="led-housing">
                  <span className="led-caption">{legend} · per month</span>
                  <Led text={text} cols={Math.max(46, textColumns(text) + 6)} label={`${text} per month`} />
                </div>
                <p className="calc-per">
                  {format(perSolved, "usd4")} per solved bug · {usd(monthly * 12)} per year
                </p>
              </div>
            );
          })}
        </div>
        <p className="money-saved calc-saved">
          <b>{usd(Math.abs(r.savedMonthly))}</b>
          <span>
            {saving ? "less" : "more"} per month, {usd(Math.abs(r.savedYearly))} per year, with the small model on the worker lane (
            {format(r.changePct, "pct1")} per solved bug)
          </span>
        </p>
        <p className="money-label calc-label">{SAVINGS_LABEL}</p>
        {compact ? (
          <p className="calc-more">
            <Link to="/scale#calculator">Put in your own prices, and see the formula</Link>
          </p>
        ) : (
          <Exp2Caveat />
        )}
      </div>
    </div>
  );
}

/** The arithmetic, written out with the measured figures it uses. */
export function SavingsFormula() {
  const b = SAVINGS_BASIS;
  if (!b) return null;
  const total = b.control.planner + b.control.worker;
  const u = (v: number) => format(v, "usd4");
  const inShare = (b.mix.inputSide * b.prices.frontier.input) / (b.mix.inputSide * b.prices.frontier.input + b.mix.output * b.prices.frontier.output);
  return (
    <div className="calc-formula">
      <h3>The formula</h3>
      <ol>
        <li>
          <b>Measured, per task, in experiment 1.</b> With the frontier model everywhere ({short(b.models.frontier)}): planner lane {u(b.control.planner)}, worker lane{" "}
          {u(b.control.worker)}, {pct(b.control.solveRate)} of tasks solved. With {short(b.models.small)} on the worker lane: planner lane {u(b.lanes.planner)}, worker
          lane {u(b.lanes.worker)}, {pct(b.lanes.solveRate)} solved. Keys <code>exp1.arms.&lt;arm&gt;.main_cost_mean</code>, <code>delegate_cost_mean</code> and{" "}
          <code>solve_rate</code> in <a href={ghFile("analysis/out/numbers.json")}>numbers.json</a>.
        </li>
        <li>
          <b>Your prices.</b> A model's lane cost is multiplied by (I × your input price + O × your output price) ÷ (I × list input + O × list output). I and O are
          the study's own token mix: at the frontier list prices {pct(inShare)} of the dollars are input-side tokens (input, cache writes and cache reads, at their
          list ratios to the input price) and {pct(1 - inShare)} are output tokens. At the list prices the factor is 1.
        </li>
        <li>
          <b>Your split.</b> The all-frontier cost per task ({u(total)}) is divided into planner and worker by your share ({pct(b.control.worker / total)} was
          measured). Moving the worker lane to the small model multiplies the worker part by {(b.lanes.worker / b.control.worker).toFixed(3)} and the planner part
          by {(b.lanes.planner / b.control.planner).toFixed(3)}, the ratios measured in experiment 1.
        </li>
        <li>
          <b>Per solved bug, per month, per year.</b> Cost per solved bug = cost per task ÷ solve rate. Monthly cost = bugs fixed per month × cost per solved bug.
          The year is twelve months. The saving is the difference between the two arms.
        </li>
      </ol>
      <p>
        With nothing changed this is experiment 1's own cost per solved task. It assumes your agent splits its work, and solves bugs, the way this one did, which
        yours will not exactly. Solve rates carry the intervals on <Link to="/results">the results page</Link>, and the projection is exactly as uncertain as they
        are.
      </p>
    </div>
  );
}
