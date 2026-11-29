import { createApp } from "./app";
import { createSiteFlagsReader, newSiteFlagsCache } from "./siteflags";
import { D1Store } from "./store";

// One held copy of the site's two flags per isolate, shared by requests and open streams.
const siteFlagsCache = newSiteFlagsCache();

export interface Env {
  DB: D1Database;
  BOARD_INGEST_SECRET: string;
  FLAGSMITH_WEBHOOK_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  /** The Flagsmith environment's client-side key (public by design), for the flags the site shows. */
  FLAGSMITH_CLIENT_KEY?: string;
  /** The built site (board/web/dist). */
  ASSETS?: Fetcher;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const app = createApp({
      store: new D1Store(env.DB),
      secret: env.BOARD_INGEST_SECRET ?? "",
      flagsmithSecret: env.FLAGSMITH_WEBHOOK_SECRET ?? "",
      siteFlags: createSiteFlagsReader({ clientKey: env.FLAGSMITH_CLIENT_KEY ?? "", cache: siteFlagsCache }),
      assets: env.ASSETS,
      ctaClientKey: env.FLAGSMITH_CLIENT_KEY ?? "",
      allowedOrigins: (env.ALLOWED_ORIGINS ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    });
    return app.fetch(request, ctx);
  },
} satisfies ExportedHandler<Env>;
