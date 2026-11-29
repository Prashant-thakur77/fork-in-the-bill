import type { ReactNode } from "react";
import { Kinetic } from "./ui";
import { Link } from "./router";
import { ghFile, repo } from "./data";
import { batchOf } from "./batches";
import { fig, figk } from "./sources";

// One project, entered in four tracks. Four exit signs on one beam: what each entry is, one
// figure or version read from the repository, and where to start. Every version comes from a
// package.json and every count from numbers.json; an entry that is still being built says so.

const K = repo.kit;
const V = repo.versions;
const SKILL = repo.numbers?.skill ?? null;
const n = (v: number) => v.toLocaleString("en-US");

function experimentsLine(): string {
  const b1 = batchOf("exp1");
  const b2 = batchOf("exp2");
  const b3 = batchOf("exp3");
  const out: string[] = [];
  if (b1) out.push(b1.state !== "final" ? "Experiment 1 is running." : b1.ship === "control" ? "Experiment 1 kept control." : `Experiment 1 shipped ${b1.ship}.`);
  if (b2 && b2.state !== "planned")
    out.push(b2.state !== "final" ? "Experiment 2, a follow-up, is running." : b2.ship === "control" ? "Experiment 2, a follow-up, lost and is published as run." : `Experiment 2, a follow-up, shipped ${b2.ship}.`);
  if (b3 && b3.state !== "planned")
    out.push(
      b3.state !== "final"
        ? "Experiment 3 runs experiment 1 again on unused tasks, and is running now."
        : b3.ship === "control"
          ? "Experiment 3 ran experiment 1 again on unused tasks, and it did not replicate."
          : "Experiment 3 ran experiment 1 again on unused tasks, and it replicated.",
    );
  const b4 = batchOf("exp4");
  if (b4 && b4.state !== "planned")
    out.push(b4.state !== "final" ? "Experiment 4 asks it on bigger fixes, and is running." : b4.ship === "control" ? "On bigger fixes, experiment 4 kept control." : `Experiment 4 asked it on bigger fixes, and ${b4.ship} shipped there too.`);
  const b5 = batchOf("exp5");
  if (b5 && b5.state !== "planned")
    out.push(
      b5.state !== "final"
        ? "Experiment 5 tries the small model as planner too, on its own flag, and is running."
        : b5.ship === "control"
          ? "Experiment 5 tried the small model as planner too, on its own flag, and the frontier planner stayed."
          : `Experiment 5 tried the small model as planner too, on its own flag, and ${b5.ship} shipped by a narrow margin on reused tasks.`,
    );
  return out.join(" ");
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** How many of the study's experiments are registered, in words: the batches other than the rollout. */
function experimentCount(): string {
  const k = ["exp1", "exp2", "exp3", "exp4", "exp5"].filter((id) => {
    const b = batchOf(id);
    return b && b.state !== "planned";
  }).length;
  return WORDS[k] ?? String(k);
}

function Art({ kind }: { kind: "test" | "agent" | "host" | "skill" }) {
  return (
    <svg viewBox="0 0 64 64" className="track-art" aria-hidden="true">
      {kind === "test" && (
        <>
          <path d="M32 58 V36 M32 36 C32 24 14 26 14 8 M32 36 C32 24 50 26 50 8" />
          <path className="is-accent" d="M8 14 L14 6 L20 14 M44 14 L50 6 L56 14" />
        </>
      )}
      {kind === "agent" && (
        <>
          <rect x="8" y="12" width="34" height="26" rx="4" />
          <path d="M16 22 H34 M16 29 H28" />
          <path className="is-accent" d="M38 50 L46 58 L60 40" />
          <path d="M25 38 V46 H34" />
        </>
      )}
      {kind === "host" && (
        <>
          <rect x="10" y="10" width="44" height="14" rx="3" />
          <rect x="10" y="30" width="44" height="14" rx="3" />
          <path className="is-accent" d="M18 17 H22 M18 37 H22" />
          <path d="M32 44 V56 M20 56 H44" />
        </>
      )}
      {kind === "skill" && (
        <>
          <rect x="8" y="10" width="48" height="40" rx="4" />
          <path className="is-accent" d="M16 24 L24 30 L16 36" />
          <path d="M30 37 H46" />
        </>
      )}
    </svg>
  );
}

interface Track {
  no: string;
  kind: "test" | "agent" | "host" | "skill";
  name: string;
  title: ReactNode;
  body: ReactNode;
  figure: ReactNode;
  links: ReactNode;
  /** Still being built: the sign carries a work-zone tab. */
  building?: boolean;
}

function tracks(): Track[] {
  const rollout = K.mcp?.tools.filter((t) => /rule|results|rollout/.test(t.name)).length ?? 0;
  return [
    {
      no: "01",
      kind: "test",
      name: "Test Something Real",
      title: `${experimentCount()} pre-registered experiments, decided in Flagsmith by code`,
      body: experimentsLine(),
      figure: fig("exp1.delta.cost_mean_pct") ? <>{fig("exp1.delta.cost_mean_pct")} mean cost per task in experiment 1</> : "each registered before its first task",
      links: <Link to="/results">The results</Link>,
    },
    {
      no: "02",
      kind: "agent",
      name: "AI Agents and Feature Flags",
      title: K.mcp ? (
        <>
          <code>{K.mcp.name}</code> {K.mcp.version}
        </>
      ) : (
        "Tools for an agent"
      ),
      body: "An agent reads Flagsmith's results, applies the registered rule and proposes the rollout. Then it waits: nothing changes in Flagsmith until a person approves that exact proposal. In the recorded run a person read it at their own terminal and typed approve; the rollout followed seconds later. Flagsmith's own MCP server works alongside it to inspect the project and read the rollout back.",
      figure: K.mcp ? `${K.mcp.tools.length} tools${rollout ? `, ${rollout} of them for the rule and the rollout` : ""}` : "an MCP server for any agent",
      links: (
        <>
          {repo.tracks.approvalExample && <a href={ghFile("examples/10-approval-rollout")}>The approval example</a>}
          <a href="/flagsmith-features#mcp">Flagsmith's MCP server, with ours</a>
          {repo.tracks.approvalExample && <a href={ghFile("examples/10-approval-rollout/output-person/approve-tty.typescript")}>The person's approval, recorded</a>}
          <a href={ghFile("kit/mcp/README.md")}>kit/mcp/README.md</a>
        </>
      ),
    },
    {
      no: "03",
      kind: "host",
      name: "Build on Open Source Flagsmith",
      title: "A one-command self-hosted starter",
      body: "One command brings up open-source Flagsmith with Experimentation on your own machine, a sample app whose button is a flag, a pre-registered experiment on simulated visitors, and a results dashboard that applies the rule and shows flag changes from the webhook. From a fresh clone, with the images already pulled, it was ready in about three minutes.",
      figure: V.flagsmithImage ? `Flagsmith ${V.flagsmithImage}, in Docker Compose` : "in Docker Compose",
      links: <a href={ghFile("docs/self-hosted-starter.md")}>docs/self-hosted-starter.md</a>,
    },
    {
      no: "04",
      kind: "skill",
      name: "Flagsmith Agent Skills",
      title: "A skill for the Flagsmith CLI",
      body: "Takes a coding agent through one whole job with the Flagsmith CLI: set up an experiment, register the rule, read the result, and roll out the winner after a person agrees.",
      figure: SKILL ? (
        <>
          {figk("skill.whole_job", n(SKILL.whole_job))} tokens for the whole job, {figk("skill.naive_whole_job", n(SKILL.naive_whole_job))} with the plain CLI
        </>
      ) : (
        "with its token count"
      ),
      links: <a href={ghFile(repo.tracks.skillsReadme ? "skills/README.md" : "skills")}>skills/README.md</a>,
    },
  ];
}

export function FourTracks({ id = "tracks", lead }: { id?: string; lead?: ReactNode }) {
  const list = tracks();
  return (
    <section className="hsec more-sec tracks-sec" id={id} aria-labelledby={`${id}-h`}>
      <div className="more-head is-center">
        <p className="eyebrow-sign">Toggle Wars</p>
        <Kinetic id={`${id}-h`} text="One project, four tracks" />
        <p>{lead ?? "The same flag, the same kit and the same evidence, entered in all four tracks. Each sign is one entry."}</p>
      </div>
      <div className="tracks-gantry">
        <span className="tracks-beam" aria-hidden="true" />
        <ol className="tracks" data-reveal="row">
          {list.map((t) => (
            <li key={t.no} className={`track ${t.building ? "is-building" : ""}`}>
              <span className="track-exit">
                Track <b>{t.no}</b>
              </span>
              {t.building && <span className="track-works">Being finished</span>}
              <div className="track-face">
                <Art kind={t.kind} />
                <p className="track-name">{t.name}</p>
                <h3>{t.title}</h3>
                <p className="track-body">{t.body}</p>
                <p className="track-fig">{t.figure}</p>
                <p className="track-links">{t.links}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
