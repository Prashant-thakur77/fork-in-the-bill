/**
 * Flagsmith's Admin API, which the rollout tools need and the SDK does not cover: experiments,
 * their results, End Experiment and feature states.
 *
 * Two ways in, chosen with FORKBILL_ADMIN_VIA:
 *
 * - `http` (default): HTTPS or HTTP to FLAGSMITH_ADMIN_API_URL with an organisation API key in
 *   FLAGSMITH_ADMIN_API_KEY, sent as `Authorization: Api-Key <key>`;
 * - `cli`: the Flagsmith CLI v2 (`flagsmith api <path>`), with whatever credentials it is logged
 *   in with. This server then never sees a key.
 *
 * Paths are relative to `/api/v1/`. Every error carries Flagsmith's own answer, with the
 * environment key and the admin key replaced by placeholders.
 */

import { spawn } from "node:child_process";

import type { Fetch } from "./delivery.js";

export class AdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = "AdminApiError";
  }
}

export interface AdminApi {
  /** Send one request and return the parsed JSON answer (null for an empty body). */
  request(method: string, path: string, body?: unknown): Promise<unknown>;
  /** Where requests go, for display. Never contains a key. */
  readonly base: string;
  readonly via: "http" | "cli";
}

type Scrub = (text: string) => string;

export class HttpAdminApi implements AdminApi {
  readonly via = "http" as const;
  readonly base: string;

  constructor(
    baseUrl: string,
    private readonly key: string,
    private readonly scrub: Scrub,
    private readonly fetchImpl: Fetch = fetch,
    private readonly timeoutMs = 30_000,
  ) {
    this.base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  }

  async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const url = new URL(path.replace(/^\//, ""), this.base).href;
    const headers: Record<string, string> = { Authorization: `Api-Key ${this.key}`, Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers,
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const cause = err instanceof Error && err.cause instanceof Error ? `: ${err.cause.message}` : "";
      throw new AdminApiError(this.scrub(`${method} ${url} could not reach Flagsmith (${(err as Error).message}${cause})`));
    }
    const text = await response.text();
    if (!response.ok) {
      throw new AdminApiError(this.scrub(`Flagsmith answered HTTP ${response.status} to ${method} ${url}: ${text.slice(0, 600)}`), response.status);
    }
    if (!text.trim()) return null;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new AdminApiError(this.scrub(`Flagsmith's answer to ${method} ${url} is not JSON: ${text.slice(0, 200)}`), response.status);
    }
  }
}

export class CliAdminApi implements AdminApi {
  readonly via = "cli" as const;
  readonly base: string;

  constructor(
    private readonly bin: string,
    private readonly scrub: Scrub,
    private readonly env: Record<string, string | undefined>,
    private readonly timeoutMs = 120_000,
  ) {
    this.base = `${bin} api api/v1/`;
  }

  request(method: string, path: string, body?: unknown): Promise<unknown> {
    const args = ["api", `api/v1/${path.replace(/^\//, "")}`, "-X", method];
    if (body !== undefined) args.push("--input", "-");
    return new Promise((resolve, reject) => {
      const child = spawn(this.bin, args, {
        env: { ...this.env, FLAGSMITH_NO_INPUT: "1" },
        stdio: ["pipe", "pipe", "pipe"],
        timeout: this.timeoutMs,
      });
      let out = "";
      let err = "";
      child.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
      child.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
      child.on("error", (e) => reject(new AdminApiError(this.scrub(`could not run ${this.bin}: ${e.message}`))));
      child.on("close", (code) => {
        const shown = `${this.bin} ${args.join(" ")}`;
        if (code !== 0) {
          reject(new AdminApiError(this.scrub(`${shown} exited ${code}: ${(err || out).trim().slice(0, 600)}`)));
          return;
        }
        if (!out.trim()) return resolve(null);
        try {
          resolve(JSON.parse(out) as unknown);
        } catch {
          reject(new AdminApiError(this.scrub(`${shown} printed something that is not JSON: ${out.slice(0, 200)}`)));
        }
      });
      child.stdin.end(body === undefined ? "" : JSON.stringify(body));
    });
  }
}

// The parts of Flagsmith's answers the tools read -------------------------------------------------

export interface MultivariateOption {
  id: number;
  key: string | null;
  string_value: string | null;
  integer_value: number | null;
  boolean_value: boolean | null;
  default_percentage_allocation: number | null;
}

export interface ExperimentMetric {
  id: number;
  metric: number;
  metric_name: string;
  aggregation: string | null;
  direction: string | null;
  expected_direction: string | null;
}

export interface Experiment {
  id: number;
  name: string;
  status: string;
  hypothesis: string | null;
  feature: { id: number; name: string; initial_value: unknown; multivariate_options: MultivariateOption[] };
  metrics: ExperimentMetric[];
  experiment_rollout: {
    rollout_percentage?: number;
    multivariate_feature_state_values?: Array<{ multivariate_feature_option: number; percentage_allocation: number }>;
  } | null;
  created_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  rollout_decision: string | null;
  rollout_variant: number | null;
}

export interface FeatureState {
  id: number;
  enabled: boolean;
  feature_state_value: unknown;
  feature_segment: unknown;
  identity: unknown;
  multivariate_feature_state_values: Array<{ multivariate_feature_option: number; percentage_allocation: number }>;
}

export const paths = {
  experiment: (env: string, id: number) => `environments/${env}/experiments/${id}/`,
  results: (env: string, id: number) => `environments/${env}/experiments/${id}/results/`,
  refresh: (env: string, id: number) => `environments/${env}/experiments/${id}/results/refresh/`,
  complete: (env: string, id: number) => `environments/${env}/experiments/${id}/complete/`,
  featureStates: (env: string, feature: number) => `environments/${env}/featurestates/?feature=${feature}`,
};

export function asExperiment(raw: unknown): Experiment {
  const e = raw as Partial<Experiment> | null;
  if (!e || typeof e.id !== "number" || typeof e.status !== "string" || typeof e.feature !== "object" || e.feature === null) {
    throw new AdminApiError("Flagsmith's experiment answer does not have id, status and feature");
  }
  return {
    id: e.id,
    name: String(e.name ?? ""),
    status: e.status,
    hypothesis: e.hypothesis ?? null,
    feature: {
      id: Number(e.feature.id),
      name: String(e.feature.name),
      initial_value: e.feature.initial_value ?? null,
      multivariate_options: Array.isArray(e.feature.multivariate_options) ? e.feature.multivariate_options : [],
    },
    metrics: Array.isArray(e.metrics) ? e.metrics : [],
    experiment_rollout: e.experiment_rollout ?? null,
    created_at: e.created_at ?? null,
    started_at: e.started_at ?? null,
    ended_at: e.ended_at ?? null,
    rollout_decision: e.rollout_decision ?? null,
    rollout_variant: e.rollout_variant ?? null,
  };
}

/** The environment's own feature state for a feature (not a segment or identity override). */
export function environmentDefault(raw: unknown): FeatureState | null {
  const list = Array.isArray(raw) ? raw : ((raw as { results?: unknown[] } | null)?.results ?? []);
  const found = (list as FeatureState[]).find((fs) => fs.feature_segment == null && fs.identity == null);
  return found ?? null;
}
