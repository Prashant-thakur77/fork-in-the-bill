// Screenshots of the experimentation starter (selfhost/quickstart.sh) for docs/self-hosted-starter.md.
//
//   STARTER_URL=http://localhost:8080 FLAGSMITH_DASHBOARD_URL=http://localhost:8000 \
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... node starter.mjs <output directory> [phase]
//
// phase "run" (default): the sample app, the results dashboard and the experiment in Flagsmith.
// phase "banner": switches show_banner on in the Flagsmith dashboard, then shows the webhook
//   arriving on the results page and the banner on the sample app.
// phase "decided": the results page after `selfhost/quickstart.sh --decide`.
// The admin email and password are in selfhost/.state/credentials.env. When the stack runs on
// another machine, forward its ports first: ssh -N -L 8000:127.0.0.1:8000 -L 8080:127.0.0.1:8080 <host>.
import { chromium } from "playwright";

const [outDir, phase = "run"] = process.argv.slice(2);
if (!outDir) throw new Error("usage: node starter.mjs <output directory> [run|banner|decided]");
const need = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};
const app = need("STARTER_URL").replace(/\/$/, "");
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();

async function results(file) {
  await page.goto(`${app}/results`, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.getElementById("decision")?.textContent !== "…", null, { timeout: 30000 });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${outDir}/${file}`, fullPage: true });
  console.log(`${file}: ${await page.locator("#decision").textContent()}`);
}

async function sample(file) {
  await page.goto(`${app}/`, { waitUntil: "domcontentloaded" });
  await page.locator("#cta").waitFor();
  await page.screenshot({ path: `${outDir}/${file}` });
  console.log(`${file}: button "${await page.locator("#cta").textContent()}", arm ${await page.locator("body").getAttribute("data-variant")}`);
}

async function flagsmithLogin() {
  const base = need("FLAGSMITH_DASHBOARD_URL").replace(/\/$/, "");
  await page.goto(`${base}/login`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('input[name="email"]', { timeout: 30000 });
  await page.fill('input[name="email"]', need("ADMIN_EMAIL"));
  await page.fill('input[name="password"]', need("ADMIN_PASSWORD"));
  await page.keyboard.press("Enter");
  await page.waitForURL(/organisation|project/, { timeout: 30000 });
}

// The results page links to the experiment in Flagsmith; follow that link.
async function experimentUrl() {
  const state = await (await page.request.get(`${app}/api/state`)).json();
  if (!state.links.experiment) throw new Error("no experiment link in /api/state");
  return state.links.experiment;
}

if (phase === "run") {
  await sample("sample-app.png");
  await results("results-dashboard.png");
  const exp = await experimentUrl();
  await flagsmithLogin();
  await page.goto(exp, { waitUntil: "domcontentloaded" });
  await page.getByText("signup").first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(4000); // charts render after the first paint
  await page.screenshot({ path: `${outDir}/flagsmith-experiment.png`, fullPage: true });
  console.log("flagsmith-experiment.png: experiment page");
  await page.goto(exp.replace(/\/experiments\/\d+$/, "/experiments"), { waitUntil: "domcontentloaded" });
  await page.getByText("signup_button").first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: `${outDir}/flagsmith-experiments.png` });
  console.log("flagsmith-experiments.png: experiments list");
} else if (phase === "banner") {
  const exp = await experimentUrl();
  await flagsmithLogin();
  await page.goto(exp.replace(/\/experiments\/\d+$/, "/features"), { waitUntil: "domcontentloaded" });
  const row = page.locator('[data-test^="feature-item"]', { hasText: "show_banner" }).first();
  await row.waitFor({ timeout: 30000 });
  await row.locator('[role="switch"], .rc-switch, button[class*="switch"]').first().click();
  const confirm = page.getByRole("button", { name: /confirm/i });
  if (await confirm.isVisible({ timeout: 5000 }).catch(() => false)) await confirm.click();
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${outDir}/flagsmith-toggle-banner.png` });
  console.log("flagsmith-toggle-banner.png: show_banner switched on in the dashboard");
  const t0 = Date.now();
  await page.goto(`${app}/results`, { waitUntil: "domcontentloaded" });
  await page.locator("#hooks li", { hasText: "show_banner" }).first().waitFor({ timeout: 30000 });
  console.log(`webhook shown on the results page ${((Date.now() - t0) / 1000).toFixed(1)} s after the toggle`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${outDir}/results-webhook.png`, fullPage: true });
  await sample("sample-app-banner.png");
} else if (phase === "decided") {
  await results("results-decided.png");
  await sample("sample-app-after.png");
} else {
  throw new Error(`unknown phase ${phase}`);
}
await browser.close();
