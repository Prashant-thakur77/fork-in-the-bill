#!/usr/bin/env node
// Browser check of site experiment 1 against a built site served by `vite preview`:
// both arms of the home page render the right button and hydrate without a mismatch, the page
// reports its exposure and the first click, the plain page reports nothing, and the button works
// with reduced motion and without JavaScript. The Worker's beacon routes are stubbed here; the
// Worker itself is tested in board/worker/test/sitecta.test.ts.
//
//   npm run build && npx vite preview --port 4173 &
//   PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/check-site-experiment.mjs http://localhost:4173
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const pw = process.env.PLAYWRIGHT ?? resolve(here, "../../../video/node_modules/playwright/index.mjs");
const { chromium } = await import(pathToFileURL(pw).href);
const base = (process.argv[2] ?? "http://localhost:4173").replace(/\/$/, "");

const ARMS = {
  control: { label: "Open the board", href: "/live" },
  use_it: { label: "Use it on your agent", href: "/use-it" },
};
const HYDRATION = /Minified React error #(418|423|425)|Hydration failed|did not match/i;

let failures = 0;
const check = (ok, what) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures += 1;
};

const browser = await chromium.launch();

const dist = resolve(here, "../dist");
const armPage = (arm) => readFileSync(resolve(dist, "ab", `home-${arm}.html`), "utf8");

/** Opens a page; with opts.arm, "/" is served as the Worker serves it to that arm. */
async function open(path, opts = {}) {
  const context = await browser.newContext({ reducedMotion: opts.reducedMotion ?? "no-preference", javaScriptEnabled: opts.js ?? true });
  const page = await context.newPage();
  const beacons = [];
  const errors = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.route("**/site/ab/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() === "POST") beacons.push({ path, body: JSON.parse(req.postData() ?? "{}") });
    const body =
      path === "/site/ab/me"
        ? { arm: "use_it", enrolled: true, reason: null }
        : path === "/site/ab/stats"
          ? { flag: "site_home_cta", arms: { control: { exposed: 3, clicked: 1 }, use_it: { exposed: 2, clicked: 0 } }, as_of: 1_800_000_000 }
          : { ok: true };
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
  });
  if (opts.arm) {
    await page.route(`${base}/`, (route) => route.fulfill({ status: 200, contentType: "text/html", headers: { "Cache-Control": "private, no-store" }, body: armPage(opts.arm) }));
  }
  await page.goto(`${base}${path}`, { waitUntil: "load" });
  return { context, page, beacons, errors };
}

const button = (page) => page.locator('.home-hero [data-cta="hero-main"]');

// Hydration errors the plain page already has (from parts of the page that are not this
// experiment's) are the baseline: an arm's page must not add any.
const hydrationErrors = (errors) => errors.filter((e) => HYDRATION.test(e)).length;
let baseline = 0;
{
  const { context, page, errors } = await open("/");
  await page.waitForTimeout(1200);
  baseline = hydrationErrors(errors);
  await context.close();
}

for (const [arm, want] of Object.entries(ARMS)) {
  const { context, page, beacons, errors } = await open("/", { arm });
  await page.waitForTimeout(1200);
  const b = button(page);
  check((await b.count()) === 1, `${arm}: one main button in the hero`);
  check((await b.innerText()).startsWith(want.label), `${arm}: the button reads "${want.label}"`);
  check((await b.getAttribute("href")) === want.href, `${arm}: the button opens ${want.href}`);
  check(hydrationErrors(errors) <= baseline, `${arm}: hydrates with no mismatch beyond the plain page's (${hydrationErrors(errors)} vs ${baseline})`);
  const seen = beacons.filter((x) => x.path === "/site/ab/seen");
  check(seen.length === 1 && seen[0].body.arm === arm, `${arm}: one exposure beacon with the arm`);
  await b.click();
  await page.waitForURL(`**${want.href}`, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const clicks = beacons.filter((x) => x.path === "/site/ab/click");
  check(clicks.length === 1 && clicks[0].body.arm === arm, `${arm}: the click beacon fires once with the arm`);
  check(new URL(page.url()).pathname === want.href, `${arm}: the click goes to ${want.href}`);
  await context.close();
}

{
  const { context, page, beacons } = await open("/");
  await page.waitForTimeout(1200);
  const b = button(page);
  check((await b.innerText()).startsWith(ARMS.control.label), "plain page: control's button");
  await b.click();
  await page.waitForTimeout(400);
  check(beacons.length === 0, "plain page (no arm served): nothing is reported");
  await context.close();
}

{
  const { context, page, errors } = await open("/", { arm: "use_it", reducedMotion: "reduce" });
  await page.waitForTimeout(1200);
  const b = button(page);
  check(hydrationErrors(errors) <= baseline, `reduced motion: hydrates with no mismatch beyond the plain page's (${hydrationErrors(errors)} vs ${baseline})`);
  const opacity = await b.evaluate((el) => getComputedStyle(el.closest(".cta-row")).opacity);
  check((await b.isVisible()) && opacity === "1", "reduced motion: the button is visible at once");
  await context.close();
}

{
  const { context, page } = await open("/", { arm: "use_it", js: false });
  const b = button(page);
  check((await b.isVisible()) && (await b.getAttribute("href")) === "/use-it", "no JavaScript: the variant's button is in the HTML and links to /use-it");
  await context.close();
}

{
  const { context, page, errors } = await open("/flagsmith");
  const s = page.locator("#on-this-site");
  await s.locator(".site-exp-arm.is-mine").waitFor({ timeout: 5000 }).catch(() => {});
  check((await s.count()) === 1, "/flagsmith: the site experiment section is on the page");
  check((await s.locator(".site-exp-arm.is-mine code").innerText()) === "use_it", "/flagsmith: the visitor's arm is marked");
  const counts = await s.locator(".site-exp-counts dd").allInnerTexts();
  check(counts.join(",") === "3,1,2,0", "/flagsmith: the counts are the ones the Worker returned");
  check(!errors.some((e) => HYDRATION.test(e)), "/flagsmith: hydrates with no mismatch");
  await context.close();
}

await browser.close();
console.log(failures ? `${failures} check(s) failed` : "all checks passed");
process.exit(failures ? 1 : 0);
