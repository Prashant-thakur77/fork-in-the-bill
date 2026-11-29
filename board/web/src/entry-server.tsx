import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { Site } from "./site/Shell";
import { ROUTES, NOT_FOUND, docTitle, slugOf } from "./site/routes";
import { repo } from "./site/data";
import { markSvg } from "./site/Logo";
import { rasterize, GLYPH_ROWS } from "./led/font";
import { CTA_ARMS, setPrerenderArm, type CtaArm } from "./site/heroCta";

export { ROUTES, NOT_FOUND, docTitle, slugOf, repo, markSvg, rasterize, GLYPH_ROWS, CTA_ARMS };

export function render(path: string): string {
  return renderToString(
    <StrictMode>
      <Site path={path} />
    </StrictMode>,
  );
}

/** The home page as served to one arm of site experiment 1 (src/site/heroCta.ts). */
export function renderArm(path: string, arm: CtaArm): string {
  setPrerenderArm(arm);
  try {
    return render(path);
  } finally {
    setPrerenderArm(null);
  }
}
