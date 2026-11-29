# Pre-registration: site experiment 1 (the home page's main button, on real visitors)

Status: registered. This file is hashed in `prereg/HASHES.txt` and tagged `prereg-site1` before the experiment is started and before the site serves either arm. It is never edited after the tag; any change goes in `prereg/experiment-site-1-amendment-<n>.md`.

## Why

The study's own experiments run on coding-agent tasks, which the project sends itself. This one runs on the people who open the site: a small product question, measured with the same Flagsmith experiment, the same kind of rule and the same discipline. It is decided only on the data that arrives after this file is tagged.

## Question

When someone lands on the home page, does a main button that offers the kit ("Use it on your agent") get clicked more often than the one the page has had all along ("Open the board")?

## Hypothesis

<!-- hypothesis:start -->
On the site's home page, making the hero's main button read "Use it on your agent" and open the Use it page (variation use_it), instead of "Open the board" opening the live board (control), raises the share of visitors who click that button (site_hero_click). Units are visitors who saw the home page with JavaScript on, one anonymous Flagsmith identity per browser.
<!-- hypothesis:end -->

## Arms

Served by the Flagsmith flag `site_home_cta` (multivariate) in the same project and environment as `site_notice` and `agent_routing`, from experiment-level bucketing (50/50, 100% rollout). The site never picks an arm.

| Variation key | Flag value | The hero's main button |
|---|---|---|
| `control` (flag value) | `board` | "Open the board →", to `/live` |
| `use_it` | `use_it` | "Use it on your agent →", to `/use-it` |

Both buttons are the same element in the same place (the first, dark button of the hero's button row) with the same style. The other two buttons of that row ("See the results", "Watch the film") and the rest of the page are identical. Both destinations are real pages of the site and both labels say what the page is. Nothing else about a visit depends on the arm.

## Units, assignment and exposure

- Unit: one browser. The site's Worker gives each visitor a random 128-bit id in a first-party cookie (`fb_vid`, 90 days, HttpOnly). It holds no personal data and is not linked to anything else. The Flagsmith identity is `site:<id>`, evaluated by the Worker with the environment's public client-side key and no traits.
- Assignment: when the Worker serves the home page it asks Flagsmith for the identity's `site_home_cta` value and serves the page prerendered for that arm, so the arm is in the HTML itself: no flash, and it works without JavaScript. If Flagsmith fails, answers anything unexpected, or takes longer than 1.5 seconds, the visitor gets the control page, as the site had before.
- Exposure: when the served home page has rendered in a browser with JavaScript on, it tells the Worker which arm it shows. The Worker asks Flagsmith again for that identity and sends Flagsmith's `$flag_exposure` event, once per visitor, only if the identity is enrolled in this experiment and Flagsmith's arm is the arm the page showed. A page that fell back to control while Flagsmith says `use_it` is never exposed.
- Exclusions, fixed now and applied by code before any data: requests whose user agent is empty or contains any of `bot`, `crawl`, `spider`, `slurp`, `preview`, `curl`, `wget`, `python`, `httpx`, `go-http`, `node`, `axios`, `java/`, `headless`, `lighthouse`, `playwright`, `puppeteer`, `phantom`, `selenium` or `facebookexternalhit` are served their arm but never exposed and never counted. Visitors without JavaScript see their arm but are not measured. Requests from origins other than the site's own are refused.
- The operator's own checks of the live site use curl or a headless browser, so they fall under the exclusion above. A check click from an excluded client is sent to Flagsmith as `site_hero_click_check`, which is not a metric of any experiment, so the delivery path can be verified without adding to the data.
- Each site identity is also bucketed by Flagsmith into the other flags of the environment when it is evaluated (including `agent_routing` and `agent_routing_exp5`, which have experiments of their own). No exposure or event for those flags is ever sent for a site identity, so they do not count in those experiments.

## Metric (Flagsmith)

| Metric | Event | Aggregation | Direction | Role |
|---|---|---|---|---|
| site_hero_click | `site_hero_click` | occurrence | up (higher is better) | primary, the only one |

The event is the first click on the hero's main button by an exposed visitor, once per visitor, sent by the Worker when the page reports it (`navigator.sendBeacon`, so the navigation is not delayed). Clicks with a modifier key or on a touch screen count; later clicks by the same visitor do not.

## Decision rule

The results are read once, at the end time below, with `flagsmith/site_decide.sh`, which refreshes Flagsmith's results, saves the raw answer under `analysis/flagsmith/site1/`, applies this rule and, with `--apply`, ends the experiment with the outcome.

1. Not enough data: if either arm has fewer than 100 exposed identities in Flagsmith's results for `site_hero_click`, the result is "not enough data". `control` stays the flag's value, the experiment is ended with `control` as the rollout decision, and the site and README say "not enough data" with the counts. The experiment is not extended and not read a second time.
2. Broken split: otherwise, if Flagsmith reports a sample-ratio p-value below 0.01, or reports none and a chi-square test of the two exposure counts against 50/50 gives p below 0.01, the result is "invalid split" and `control` stays.
3. Otherwise ship `use_it` (end the experiment with `use_it` as the rollout) only if Flagsmith reports a chance to beat control of at least 95% for `use_it` on `site_hero_click`. In every other case, including no chance figure at all, `control` stays and the reason is published.

## Stopping

- End time: 2026-12-06 18:00 UTC. There is no early stop for a good or bad result, and the counts the site shows while it runs do not change the end time.
- The only early stop is a fault: if the experiment breaks the site (a page that does not load, a wrong arm in the HTML), the experiment is ended with `control`, the fault is written up in `DECISIONS.md`, and the result is reported as stopped, not as a win or a loss.

## Sample size and power, stated honestly

Traffic is whoever opens the site during the hackathon's judging and the week after: judges, a few shares, a little search traffic. That may be a few dozen visitors a day. With 100 visitors per arm and a click rate near 10%, a two-sided test at 5% has 80% power only for a rise to about 25%, about 15 percentage points. A smaller real difference will most likely end as "control stays", and fewer than 100 visitors per arm ends as "not enough data". Both outcomes are possible and are reported as they come out, with the counts.

## What is shown while it runs

The site's `/flagsmith` page says which arm the visitor got and shows the Worker's own counts per arm (exposed visitors and first clicks), read live from its D1 database. Those counts are descriptive; the decision uses only Flagsmith's results. The Worker stores only the random id, the arm and two timestamps per visitor: no IP address, no user agent.
