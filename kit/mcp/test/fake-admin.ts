/**
 * A stand-in for the parts of Flagsmith's Admin API the rollout tools call, served on 127.0.0.1
 * for tests: one experiment, its results, End Experiment and the environment's feature state.
 * The results it serves are a real answer from a self-hosted Flagsmith (example 03's saved
 * response, in which lanes_v1 wins). Every request is written down.
 */

import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

import { REPO_ROOT } from "./fake-flagsmith.js";

export const ADMIN_KEY = "admin-key-0123456789abcdef0123";
export const ENV_KEY = "EnvKeyClientSide1234567";
export const SECRET = "s3cret-for-tests-only-0123456789abcdef";
export const EXPERIMENT_ID = 7;
export const LANES_V1_OPTION = 11;

const policy = (name: string): string =>
  JSON.stringify(JSON.parse(readFileSync(join(REPO_ROOT, "flagsmith", "policies", `${name}.json`), "utf8")));

export const SAVED_RESULTS = JSON.parse(
  readFileSync(join(REPO_ROOT, "examples", "03-full-experiment-selfhosted", "output", "flagsmith-results.json"), "utf8"),
);

export interface AdminRequest {
  method: string;
  path: string;
  auth: string | null;
  body: any;
}

export class FakeAdmin {
  readonly requests: AdminRequest[] = [];
  experiment: Record<string, any>;
  results: Record<string, any> | null;
  featureState: Record<string, any>;
  /** HTTP status for End Experiment instead of 200. */
  completeStatus = 200;
  /** The environment as GET environments/<key>/ returns it. */
  environment: Record<string, any> = { id: 3, name: "Demo", project: 5, api_key: ENV_KEY, use_v2_feature_versioning: false };
  /** The kill switch: a second feature, with its own environment state. */
  killState: Record<string, any> = { id: 2, enabled: false, feature_state_value: null, feature_segment: null, identity: null, multivariate_feature_state_values: [] };

  constructor() {
    this.experiment = {
      id: EXPERIMENT_ID,
      name: "fake experiment (tests)",
      status: "created",
      hypothesis: "lanes_v1 lowers task_cost without lowering task_solved",
      feature: {
        id: 1,
        name: "agent_routing",
        type: "MULTIVARIATE",
        initial_value: policy("control"),
        multivariate_options: [
          { id: LANES_V1_OPTION, key: "lanes_v1", type: "unicode", string_value: policy("lanes_v1"), integer_value: null, boolean_value: null, default_percentage_allocation: 0 },
        ],
      },
      metrics: [
        { id: 1, metric: 1, metric_name: "task_cost", aggregation: "mean", direction: "down", expected_direction: "decrease" },
        { id: 2, metric: 2, metric_name: "task_solved", aggregation: "occurrence", direction: "up", expected_direction: "not_decrease" },
        { id: 3, metric: 3, metric_name: "task_turns", aggregation: "mean", direction: "informational", expected_direction: "not_increase" },
        { id: 4, metric: 4, metric_name: "task_seconds", aggregation: "mean", direction: "informational", expected_direction: "not_increase" },
      ],
      experiment_rollout: { rollout_percentage: 100, multivariate_feature_state_values: [{ multivariate_feature_option: LANES_V1_OPTION, percentage_allocation: 50 }] },
      created_at: "2026-11-28T19:00:00.000000Z",
      started_at: null,
      ended_at: null,
      rollout_decision: null,
      rollout_variant: null,
    };
    this.results = structuredClone(SAVED_RESULTS.results);
    this.featureState = {
      id: 1,
      enabled: true,
      feature_state_value: policy("control"),
      feature_segment: null,
      identity: null,
      multivariate_feature_state_values: [{ id: 1, multivariate_feature_option: LANES_V1_OPTION, percentage_allocation: 0 }],
    };
  }

  start(): void {
    this.experiment["status"] = "running";
    this.experiment["started_at"] = "2026-11-28T19:01:00.000000Z";
  }

  /** Make lanes_v1 lose on cost, so the rule keeps control. */
  loseOnCost(): void {
    const cost = this.results!["payload"].metrics.find((m: any) => m.metric_id === 1);
    cost.inference.lanes_v1.chance_to_win = 0.4;
  }

  patches(): AdminRequest[] {
    return this.requests.filter((r) => r.method === "PATCH");
  }

  completes(): AdminRequest[] {
    return this.requests.filter((r) => r.method === "POST" && r.path.endsWith("/complete/"));
  }

  private handle(method: string, url: URL, auth: string | null, body: any): { status: number; body: unknown } {
    this.requests.push({ method, path: url.pathname, auth, body });
    if (auth !== `Api-Key ${ADMIN_KEY}`) return { status: 401, body: { detail: "Authentication credentials were not provided." } };
    const exp = `/api/v1/environments/${ENV_KEY}/experiments/${EXPERIMENT_ID}/`;
    if (method === "GET" && url.pathname === exp) return { status: 200, body: this.experiment };
    if (method === "POST" && url.pathname === `${exp}results/refresh/`) {
      if (this.results) {
        this.results["refresh_requested_at"] = "2026-11-28T20:00:00.000000Z";
        this.results["as_of"] = "2026-11-28T20:00:00.500000Z";
      }
      return { status: 202, body: null };
    }
    if (method === "GET" && url.pathname === `${exp}results/`) return { status: 200, body: { results: this.results } };
    if (method === "POST" && url.pathname === `${exp}complete/`) {
      if (this.completeStatus !== 200) return { status: this.completeStatus, body: { detail: "refused by the fake" } };
      if (this.experiment["status"] !== "running") return { status: 400, body: { detail: "Experiment is not running." } };
      const decision = body?.rollout_decision;
      if (!["control", "variant", "disable"].includes(decision)) return { status: 400, body: { rollout_decision: [`"${decision}" is not a valid choice.`] } };
      this.experiment["status"] = "completed";
      this.experiment["ended_at"] = "2026-11-28T20:05:00.000000Z";
      this.experiment["rollout_decision"] = decision;
      this.experiment["rollout_variant"] = decision === "variant" ? body.rollout_variant : null;
      if (decision === "variant") {
        for (const w of this.featureState["multivariate_feature_state_values"]) {
          w.percentage_allocation = w.multivariate_feature_option === body.rollout_variant ? 100 : 0;
        }
      }
      return { status: 200, body: this.experiment };
    }
    if (method === "GET" && url.pathname === `/api/v1/environments/${ENV_KEY}/featurestates/` && url.searchParams.get("feature") === "1") {
      return { status: 200, body: { count: 1, next: null, previous: null, results: [this.featureState] } };
    }
    if (method === "GET" && url.pathname === `/api/v1/environments/${ENV_KEY}/featurestates/` && url.searchParams.get("feature") === "2") {
      return { status: 200, body: { count: 1, next: null, previous: null, results: [this.killState] } };
    }
    if (method === "GET" && url.pathname === `/api/v1/environments/${ENV_KEY}/`) return { status: 200, body: this.environment };
    if (method === "GET" && url.pathname === `/api/v1/projects/${this.environment["project"]}/features/`) {
      const all = [
        { id: 1, name: "agent_routing", type: "MULTIVARIATE", multivariate_options: this.experiment["feature"].multivariate_options },
        { id: 2, name: "routing_kill", type: "STANDARD", multivariate_options: [] },
      ];
      const q = url.searchParams.get("search") ?? "";
      return { status: 200, body: { count: 2, next: null, previous: null, results: all.filter((f) => f.name.includes(q)) } };
    }
    const fsMatch = url.pathname.match(new RegExp(`^/api/v1/environments/${ENV_KEY}/featurestates/(\\d+)/$`));
    if (method === "PATCH" && fsMatch) {
      const target = Number(fsMatch[1]) === 1 ? this.featureState : Number(fsMatch[1]) === 2 ? this.killState : null;
      if (!target) return { status: 404, body: { detail: "Not found." } };
      if (body?.enabled !== undefined) target["enabled"] = body.enabled;
      if (body?.feature_state_value !== undefined) target["feature_state_value"] = body.feature_state_value;
      if (Array.isArray(body?.multivariate_feature_state_values)) {
        for (const w of body.multivariate_feature_state_values) {
          const existing = target["multivariate_feature_state_values"].find((x: any) => x.multivariate_feature_option === w.multivariate_feature_option);
          if (existing) existing.percentage_allocation = w.percentage_allocation;
          else target["multivariate_feature_state_values"].push({ ...w });
        }
      }
      return { status: 200, body: target };
    }
    return { status: 404, body: { detail: `the fake has no ${method} ${url.pathname}` } };
  }

  async listen(): Promise<{ origin: string; close(): Promise<void> }> {
    const server: Server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        const auth = req.headers["authorization"];
        const reply = this.handle(
          req.method ?? "GET",
          new URL(req.url ?? "/", "http://127.0.0.1"),
          typeof auth === "string" ? auth : null,
          text ? JSON.parse(text) : undefined,
        );
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(reply.body === null ? "" : JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    // A test that fails before closing it must not keep the run alive.
    server.unref();
    const { port } = server.address() as AddressInfo;
    return {
      origin: `http://127.0.0.1:${port}`,
      close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    };
  }
}
