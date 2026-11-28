import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { NOT_FOUND, ROUTES, normalize, routeFor } from "../src/site/routes";
import { PAGES } from "../src/site/Shell";
import { render } from "../src/entry-server";
import { resultsReady } from "../src/pages/Results";
import { signalOf } from "../src/pages/Timeline";
import { PY_QUICKSTART } from "../src/site/quickstart";
// @ts-expect-error plain ESM build script without types
import { figuresFrom, loadRepoData, merkleRoot, sections, blocks } from "../scripts/repo-data.mjs";
import keys from "../src/data/keys.json";
import { asSiteFlags, signLines, signPages } from "../src/site/siteFlags";
import { WANTS } from "../src/site/offer";
import { FMT_TEXT, keysOfValue, rawAt } from "../src/site/sources";

const REPO = resolve(__dirname, "../../..");

describe("routes", () => {
  it("normalises paths for deep links and reloads", () => {
    expect(normalize("/live/")).toBe("/live");
    expect(normalize("/live?demo=replay")).toBe("/live");
    expect(normalize("/method#power")).toBe("/method");
    expect(normalize("")).toBe("/");
    expect(routeFor("/verify/").path).toBe("/verify");
    expect(routeFor("/proof")).toBe(NOT_FOUND); // folded into /verify; the old address redirects
  });

  it("sends unknown paths to the wrong-exit page", () => {
    expect(routeFor("/nope")).toBe(NOT_FOUND);
    expect(routeFor("/live/extra")).toBe(NOT_FOUND);
  });

  it("has a page component for every route, unique paths and exits", () => {
    for (const r of [...ROUTES, NOT_FOUND]) expect(PAGES[r.path], r.path).toBeTypeOf("function");
    expect(new Set(ROUTES.map((r) => r.path)).size).toBe(ROUTES.length);
    expect(new Set(ROUTES.map((r) => r.exit)).size).toBe(ROUTES.length);
  });

  it("keeps the top navigation short", () => {
    expect(ROUTES.filter((r) => r.group === "main").length).toBeLessThanOrEqual(5);
  });
});

describe("prerender", () => {
  for (const r of [...ROUTES, NOT_FOUND]) {
    it(`renders ${r.path} with one h1, the header and the footer`, () => {
      const html = render(r.path);
      expect(html.match(/<h1[\s>]/g)?.length, r.path).toBe(1);
      expect(html).toContain('id="main"');
      expect(html).toContain("site-footer");
      expect(html).toMatch(/aria-current="page"|Wrong exit|Can a small model/);
    });
  }

  it("renders the 404 as a wrong exit with links to every page", () => {
    const html = render("/404");
    expect(html).toContain("Wrong exit");
    for (const r of ROUTES.filter((x) => x.path !== "/")) expect(html).toContain(`href="${r.path}"`);
  });

  it("writes no credits or tool mentions into any page", () => {
    for (const r of [...ROUTES, NOT_FOUND]) {
      const text = render(r.path).replace(/<[^>]+>/g, " ");
      expect(text, r.path).not.toMatch(/built with|thanks to|inspired by|generated with|co-authored|powered by/i);
    }
  });
});

describe("results empty state", () => {
  it("is not ready without numbers.json figures and a decision", () => {
    expect(resultsReady({}, {})).toBe(false);
    expect(resultsReady({ "exp1.arms.control.cost_mean": "$1.00" }, {})).toBe(false);
    expect(resultsReady({ "exp1.arms.control.cost_mean": "$1.00" }, { "exp1.decision.ship": "control" })).toBe(true);
  });

  it("shows the in-progress state and no dollar figures while numbers.json is missing", () => {
    const data = loadRepoData(REPO);
    if (data.hasNumbers) return; // the run has finished; the verdict test below covers it
    const html = render("/results");
    expect(html).toContain("Run in progress");
    expect(html).toContain("Results post here when the analysis script runs");
    const main = html.slice(html.indexOf('id="main"'), html.indexOf("site-footer"));
    // The live panel renders dashes until the API answers; no figure is typed into the page.
    expect(main).not.toMatch(/\$\d/);
  });

  it("fills itself from numbers.json when the analysis has run", () => {
    const fake = {
      exp1: { arms: { control: { cost_mean: 0.1234, solve_rate: 0.5 } }, delta: { cost_mean_pct: -31.24 }, decision: { ship: "lanes_v1" } },
    };
    const f = figuresFrom(fake, keys);
    expect(f["exp1.arms.control.cost_mean"]).toBe("$0.1234");
    expect(f["exp1.arms.control.solve_rate"]).toBe("50.0%");
    expect(f["exp1.delta.cost_mean_pct"]).toBe("−31.2%");
    expect(Object.keys(f)).toHaveLength(3);
  });

  it("fails the build loudly when a quoted source file is missing", () => {
    const root = mkdtempSync(join(tmpdir(), "fib-"));
    mkdirSync(join(root, "board/web/src/data"), { recursive: true });
    writeFileSync(join(root, "board/web/src/data/keys.json"), JSON.stringify(keys));
    for (const f of ["harness/policy.py"]) {
      mkdirSync(join(root, f, ".."), { recursive: true });
    }
    expect(() => loadRepoData(root)).toThrow(/snippet/); // missing source files fail the build loudly
  });
});

describe("repo data", () => {
  const data = loadRepoData(REPO);

  it("recomputes the pilot Merkle roots recorded in PROGRESS.md", () => {
    const progress = readFileSync(join(REPO, "PROGRESS.md"), "utf8");
    for (const l of data.ledgers) expect(progress).toContain(l.merkleRoot.slice(0, 8));
    expect(merkleRoot([])).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });

  it("reads the prereg hashes, the decision rule and every decision", () => {
    expect(data.hashes.length).toBeGreaterThanOrEqual(2);
    for (const h of data.hashes) expect(h.sha256).toMatch(/^[0-9a-f]{64}$/);
    const rule = data.prereg.decisionRule.find((b: { type: string }) => b.type === "list");
    expect(rule.items).toHaveLength(3);
    expect(data.decisionsLog.length).toBeGreaterThan(10);
    expect(data.decisionsLog[0].id).toBe("D1");
  });

  it("parses markdown sections and blocks", () => {
    const s = sections("# T\nintro\n## A\none\n\n- x\n- y\n## B\n| a | b |\n|---|---|\n| 1 | 2 |");
    expect(Object.keys(s)).toEqual(["_intro", "A", "B"]);
    expect(blocks(s.A)).toEqual([
      { type: "p", text: "one" },
      { type: "list", ordered: false, items: ["x", "y"] },
    ]);
    expect(blocks(s.B)[0]).toEqual({ type: "table", head: ["a", "b"], rows: [["1", "2"]] });
  });

  it("quotes the Python quickstart only from names the kit exports", () => {
    const init = readFileSync(join(REPO, "kit/forkbill/__init__.py"), "utf8");
    const names = /from forkbill import (.*)/.exec(PY_QUICKSTART)![1]!.split(",").map((s) => s.trim());
    for (const n of names) expect(init, n).toContain(`"${n}"`);
  });

  it("maps PROGRESS.md status words to lane signals", () => {
    expect(signalOf("done")).toBe("done");
    expect(signalOf("running")).toBe("live");
    expect(signalOf("in progress (code)")).toBe("work");
    expect(signalOf("blocked on 7")).toBe("wait");
  });
});

describe("the notice sign's text", () => {
  it("cuts a notice into sign lines on word boundaries, in the sign's own characters", () => {
    expect(signLines("Both experiments are decided. The registered rule kept lanes_v1 on the routing flag.", 30)).toEqual([
      "BOTH EXPERIMENTS ARE DECIDED.",
      "THE REGISTERED RULE KEPT",
      "LANES_V1 ON THE ROUTING FLAG.",
    ]);
    expect(signLines("it's 50% done — \u{1F6A7} ok", 20)).toEqual(["IT S 50% DONE OK"]);
    expect(signLines("supercalifragilistic", 8)).toEqual(["SUPERCAL", "IFRAGILI", "STIC"]);
    expect(signLines("   ", 10)).toEqual([]);
    for (const line of signLines("a much longer notice than any one line of the sign could ever hold at once", 17)) expect(line.length).toBeLessThanOrEqual(17);
  });

  it("pages the lines two at a time, like a message sign", () => {
    expect(signPages(["A", "B", "C"], 2)).toEqual([["A", "B"], ["C"]]);
    expect(signPages([], 2)).toEqual([]);
  });

  it("accepts only the worker's shape for the site's flags", () => {
    expect(asSiteFlags({ available: true, fetched_at: 1, site_notice: null, agent_routing: null })).not.toBeNull();
    expect(asSiteFlags({ error: "not found" })).toBeNull();
    expect(asSiteFlags(null)).toBeNull();
  });

  it("is on the home page and in the footer, labelled as a flag, before any flag has been read", () => {
    const html = render("/");
    expect(html.match(/Notice sign, set in Flagsmith/g)?.length).toBe(2);
    expect(html).toContain("Set in Flagsmith");
    expect(render("/method")).toContain("Notice sign, set in Flagsmith");
  });
});

describe("where a number comes from", () => {
  const data = loadRepoData();

  it("finds the key of a stored value, and gives none when a whole number could be several keys", () => {
    const exp1 = data.numbers?.exp1;
    if (!exp1) return;
    expect(keysOfValue(exp1.delta.cost_mean_pct)[0]).toBe("exp1.delta.cost_mean_pct");
    // an arm's mean cost is in its experiment and again in the frontier table: the experiment key leads
    expect(keysOfValue(exp1.arms.control.cost_mean)[0]).toBe("exp1.arms.control.cost_mean");
    expect(rawAt("exp1.arms.lanes_v1.cost_per_solve")).toBe(exp1.arms.lanes_v1.cost_per_solve);
    expect(rawAt("exp1.no.such.key")).toBeUndefined();
    expect(keysOfValue(123456.789)).toEqual([]);
    const counts = new Map<number, number>();
    const walk = (o: unknown) => {
      if (typeof o === "number" && Number.isInteger(o)) counts.set(o, (counts.get(o) ?? 0) + 1);
      else if (o && typeof o === "object") Object.values(o).forEach(walk);
    };
    walk(data.numbers.exp1);
    walk(data.numbers.integrity);
    const shared = [...counts].find(([, n]) => n > 1)?.[0];
    if (shared !== undefined) expect(keysOfValue(shared)).toEqual([]);
  });

  it("marks figures with their keys, and every marked key exists in numbers.json", () => {
    if (!data.numbers?.exp1) return;
    const seen = new Set<string>();
    for (const path of ["/", "/results", "/experiment-2", "/research", "/scale", "/live"]) {
      const html = render(path);
      for (const m of html.matchAll(/data-num="([^"]+)"/g)) seen.add(m[1]!);
    }
    expect(seen.size).toBeGreaterThan(30);
    for (const k of seen) expect(rawAt(k), k).not.toBeUndefined();
    for (const k of ["exp1.delta.cost_mean_pct", "exp1.arms.lanes_v1.cost_per_solve", "exp1.arms.control.solves", "exp1.flagsmith.chance_to_beat_control_cost"]) expect(seen, k).toContain(k);
    // the figure a key marks is that key's value, formatted as keys.json says
    const html = render("/results");
    const m = /data-num="exp1\.delta\.cost_mean_pct"[^>]*>([^<]+)</.exec(html);
    expect(m?.[1]).toBe(data.figures["exp1.delta.cost_mean_pct"]);
  });

  it("has the switch in the footer of every page, off until asked", () => {
    for (const path of ["/", "/results", "/method"]) {
      const html = render(path);
      expect(html).toContain("Where does this number come from?");
      expect(html).toContain('role="switch" aria-checked="false"');
      expect(html).not.toContain("src-chip");
    }
    for (const k of keys as { fmt: string }[]) expect(FMT_TEXT[k.fmt], k.fmt).toBeTruthy();
  });
});

describe("four tracks, current versions and the sign-up offer", () => {
  const data = loadRepoData();
  const plain = (path: string) =>
    render(path)
      .replace(/<!-- -->/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x27;/g, "'")
      .replace(/\s+/g, " ");

  it("shows all four tracks on the home page and the use-it page, and the footer names them", () => {
    for (const path of ["/", "/use-it"]) {
      const html = plain(path);
      expect(html).toContain("One project, four tracks");
      for (const no of ["01", "02", "03", "04"]) expect(html).toContain(`Track ${no}`);
      for (const name of ["Test Something Real", "AI Agents and Feature Flags", "Build on Open Source Flagsmith", "Flagsmith Agent Skills"]) expect(html).toContain(name);
      expect(html).toContain("Toggle Wars · Tracks 01–04");
      expect(html).not.toContain("Track 01: Test Something Real.");
    }
    const home = render("/");
    expect(home).toMatch(/\/blob\/[0-9a-z]+\/skills\/README\.md"/);
    expect(home).toMatch(/\/blob\/[0-9a-z]+\/docs\/self-hosted-starter\.md"/);
    if (data.tracks.approvalExample) expect(home).toContain("examples/10-approval-rollout");
    if (data.numbers?.skill) {
      expect(plain("/")).toContain(`${data.numbers.skill.whole_job.toLocaleString("en-US")} tokens for the whole job`);
      expect(home).toContain('data-num="skill.whole_job"');
    }
  });

  it("prints package versions from the package files, never a remembered one", () => {
    const ts = data.kit.ts;
    const mcp = data.kit.mcp;
    if (!ts || !mcp) return;
    const updates = plain("/updates");
    expect(updates).toContain(`Version ${ts.version} of ${ts.name}`);
    expect(updates).toContain(`${mcp.version} of ${mcp.name}`);
    expect(plain("/")).toContain(`${mcp.name} ${mcp.version}`);
    expect(plain("/use-it")).toContain(`${mcp.name} ${mcp.version}`);
    // a version other than the packages' own would be a stale copy
    for (const path of ["/", "/use-it", "/scale", "/updates"]) {
      const html = plain(path);
      for (const m of html.matchAll(/\b(forkbill(?:-mcp)?)(?:@| )(\d+\.\d+\.\d+)\b/g)) expect(m[2], `${m[0]} on ${path}`).toBe(m[1] === ts.name ? ts.version : mcp.version);
    }
  });

  it("offers the replication result and the next kit version at every sign-up, not the experiment 2 write-up", () => {
    for (const path of ["/", "/updates", "/method"]) {
      const html = plain(path);
      expect(html).toContain("experiment 3's replication result is published");
      expect(html).not.toMatch(/experiment 2 write-up/i);
      expect(html).not.toContain("the kit is on npm");
    }
    expect(WANTS.map((w) => w.key)).toEqual(["replication", "release", "all"]);
    expect(render("/updates")).toContain('name="wants" value="replication"');
  });

  it("takes the test count from numbers.json, so it matches the README", () => {
    const total = (data.numbers?.scale as { unit_tests?: number } | null)?.unit_tests;
    if (typeof total !== "number") return;
    expect(data.scale.tests.total).toBe(total);
    expect(data.scale.tests.python + data.scale.tests.typescript).toBe(total);
    expect(plain("/scale")).toContain(`${total.toLocaleString("en-US")} test functions`);
    expect(plain("/")).toContain(`${total.toLocaleString("en-US")} test functions in the repository`);
    const readme = readFileSync(resolve(__dirname, "../../../README.md"), "utf8");
    const printed = /<!--n:scale\.unit_tests:int-->([\d,]+)<!--\/n-->/.exec(readme)?.[1];
    if (printed) expect(printed).toBe(total.toLocaleString("en-US"));
  });

  it("puts the approve command on the use-it page and the proposal step on the Flagsmith page", () => {
    if (!data.kit.mcp?.tools.some((t: { name: string }) => t.name === "propose_rollout")) return;
    const use = plain("/use-it");
    expect(use).toContain("the agent proposes, a person approves");
    expect(use).toContain("forkbill-mcp approve");
    expect(plain("/flagsmith")).toContain("An agent proposes, a person approves, Flagsmith rolls out");
  });
});

