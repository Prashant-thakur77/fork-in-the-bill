# Experimentation starter for self-hosted Flagsmith

One command gives you, on your own machine: open-source Flagsmith with Experimentation turned on,
a sample app whose sign-up button comes from a flag, a pre-registered A/B experiment running on
simulated traffic, and a local results dashboard that reads Flagsmith's own results, applies the
registered decision rule and shows flag changes the moment Flagsmith's webhook delivers them.
Then you swap in your own app.

```sh
git clone https://github.com/Prashant-thakur77/fork-in-the-bill.git && cd fork-in-the-bill
selfhost/quickstart.sh          # or: make quickstart
```

Then open http://localhost:8080/results (the command prints the URLs, and picks other ports if
8000 or 8080 is taken). It needs Docker with Compose 2.24 or later, `curl`, `jq`, `openssl` and
2 GB of memory for Docker; it fetches the Flagsmith CLI if you do not have it.

![The local results dashboard after the planned 4,000 simulated visitors](self-hosted-starter/results-dashboard.png)

## For judges (Track 03)

| Criterion | What is true | Evidence you can check |
|---|---|---|
| **Self-hosted Flagsmith** | Open-source Flagsmith **2.295.2** and Postgres 15.5, both pinned by digest, with `EXPERIMENTATION_ENABLED=true`, the task processor and the "Flagsmith database" warehouse. Everything listens on 127.0.0.1. No Flagsmith Cloud account, key or call anywhere in the starter. | [`selfhost/docker-compose.yml`](../selfhost/docker-compose.yml); the [cold-start log](self-hosted-starter/quickstart-cold.txt); the experiment in the self-hosted dashboard: [screenshot](self-hosted-starter/flagsmith-experiment.png) |
| **Integrations and plugins** | A webhook receiver (HMAC-checked) that feeds the results page; the Flagsmith Python SDK with local evaluation in the sample app; the Admin API for results; and the repo's kits: the Python kit, the OpenFeature provider path and the Edge Proxy profile re-run against the starter's instance (examples 01, 05, 09), and the TypeScript kit (`forkbill` on npm) and the MCP server (`forkbill-mcp`) in their own recorded runs on the same self-hosted stack (examples 02, 04, 10). | [What plugs into the same instance](#what-plugs-into-the-same-instance), one line each; the [webhook arriving](self-hosted-starter/results-webhook.png) 1.5 s after a toggle in the self-hosted dashboard |
| **Developer tools** | `selfhost/quickstart.sh`: prerequisite checks, free ports and subnet picked for you, pinned CLI fetched and checksum-verified, idempotent reruns, `--decide`, `--down`. The local results dashboard. A smoke test. The offline assignment check and nine examples that run against the same instance. | [Quickstart output](self-hosted-starter/quickstart-cold.txt), [rerun output](self-hosted-starter/quickstart-rerun.txt), [`--decide` output](self-hosted-starter/quickstart-decide.txt), [smoke test output](self-hosted-starter/smoke.txt), [`tests/unit/test_starter.py`](../tests/unit/test_starter.py) |
| **Easy for others to reuse** | Copy-paste quickstart above; [swap in your own app](#swap-in-your-own-app) in 10 lines; cold start measured from a fresh clone: **ready in 3 min 11 s, decision in 5 min 12 s**; [troubleshooting](#troubleshooting) for every problem hit while building it; [`export.sh`](#make-it-your-own-repository) makes a stand-alone folder with the MIT licence, published as the template repository [flagsmith-experiment-starter](https://github.com/Prashant-thakur77/flagsmith-experiment-starter). | [Verified run](#verified-run), [export check](self-hosted-starter/export.txt) Every push to the template boots the whole starter on a clean GitHub runner, runs the pre-registered experiment, applies the decision and checks that a new visitor gets the winner ([end-to-end runs](https://github.com/Prashant-thakur77/flagsmith-experiment-starter/actions/workflows/e2e.yml), about 4 minutes each). One run failed only on Docker Hub's limit on anonymous image pulls and passed when re-run; the workflow now pre-pulls the images with retries. |

## What you get

| URL | What it is |
|---|---|
| http://localhost:8080/ | The sample app: a landing page whose button text is the flag `signup_button`. `control` says "Sign up", `free_trial` says "Start my free trial". Pressing it sends a `signup` event; leaving the page sends `seconds_on_page`. |
| http://localhost:8080/results | The results dashboard: Flagsmith's exposures and results, the registered rule's outcome, the flag's current value and every flag change Flagsmith posts to the webhook, refreshed every 2 seconds. |
| http://localhost:8000/ | The self-hosted Flagsmith dashboard, with the experiment under Experiments. Log in as `admin@forkbill.local`; the password is in `selfhost/.state/credentials.env` (`grep ADMIN_PASSWORD selfhost/.state/credentials.env`). |

If 8000 or 8080 is taken, the quickstart picks the next free port, says so, and saves it in
`selfhost/.env`.

| The sample app | The experiment in the self-hosted Flagsmith dashboard |
|---|---|
| ![sample app](self-hosted-starter/sample-app.png) | ![Flagsmith experiment page](self-hosted-starter/flagsmith-experiment.png) |

## What the one command does

From the [cold-start log](self-hosted-starter/quickstart-cold.txt) of the verified run:

1. **Checks prerequisites**: Docker reachable, Compose 2.24 or later, `curl`, `jq`, `openssl`,
   `tar`, memory given to Docker, free disk, free ports, a free Docker subnet. If the Flagsmith
   CLI v2 is missing it downloads v2.0.0 from the CLI's GitHub release into `selfhost/.tools/`
   and checks the archive's sha256 against the value pinned in the script.
2. **Brings up Flagsmith** with [`selfhost/bootstrap.sh`](../selfhost/bootstrap.sh): Postgres,
   migrations, API and dashboard, task processor; then Flagsmith's documented first-run
   initialisation (admin user, organisation, project), an environment `Demo`, a Master API key,
   a server-side SDK key and the "Flagsmith database" warehouse connection. Secrets go to
   `selfhost/.env` and `selfhost/.state/credentials.env` (mode 600). Nothing secret is printed.
3. **Hashes the registration** ([`selfhost/starter/registration.md`](../selfhost/starter/registration.md))
   before anything exists in Flagsmith, and records the sha256.
4. **Builds the sample app image** and runs its provisioning step
   ([`provision.py`](../selfhost/starter/starter/provision.py)) from the template
   [`selfhost/starter/experiment.json`](../selfhost/starter/experiment.json): the flag
   `signup_button` with variant `free_trial`, the switch `show_banner`, the metrics `signup`
   (occurrence, higher is better) and `seconds_on_page` (mean, informational), the experiment
   (50/50, started, with the registration's hash in its hypothesis) and the environment webhook.
   Every metric literal is checked against the instance's `OPTIONS` first.
5. **Starts the sample app and the simulated traffic**, prints the URLs, then follows the
   experiment until Flagsmith's results are in and the decision rule has an outcome.

Run it again and nothing is created twice: the [rerun](self-hosted-starter/quickstart-rerun.txt)
took 20 seconds in the verified run, and every object reports `exists`.

```text
== flag, variant, metrics, experiment and webhook (selfhost/starter/experiment.json)
  metric literals: offered by this instance
  flag signup_button: created (1), value 'Sign up'
  variant free_trial: created (1), value 'Start my free trial'
  switch show_banner: created (2), off
  metric signup: created (1), occurrence, up
  metric seconds_on_page: created (2), mean, informational
  experiment 1: created with registration sha256 a7674c592ee9...
  experiment 1: started
  webhook: created, Flagsmith posts flag changes to http://starter-app.internal:8080/webhooks/flagsmith
```

And the end of the same log: the simulated visitors, Flagsmith's results computed by the
self-hosted task processor 15 seconds after the last planned visitor, and the rule applied.

```text
  4000 of 4000 visitors exposed (control 2045, 197 signed up; free_trial 1955, 253 signed up) · Planned sample reached; waiting for Flagsmith's results  [291 s]
  4000 of 4000 visitors exposed (control 2045, 197 signed up; free_trial 1955, 253 signed up) · Roll out free_trial  [312 s]

== Flagsmith's results (as of 2026-11-28T20:15:23.876783Z)
  metric           control n  control mean  free_trial n  free_trial mean  lift    95% interval      chance_to_win
  signup           2045       0.0963        1955          0.1294           0.343   [0.107, 0.579]    0.998
  seconds_on_page  2045       34.194        1955          31.2727          -0.085  [-0.106, -0.065]  0

decision: Roll out free_trial (chance_to_win for signup is 0.998, at least 0.95.)
registered rule: After 4,000 exposed visitors, roll out free_trial if chance_to_win for signup is at least 0.95; otherwise keep control.
done in 312 s. To apply the decision in Flagsmith: selfhost/quickstart.sh --decide
```

Flagsmith counted exactly the 4,000 planned visitors (2,045 + 1,955), the same split the sample
app counted as it served them. `seconds_on_page` is informational, so its `chance_to_win` of 0
(shorter visits under `free_trial`) does not enter the rule.

## The experiment, and why it has a known answer

The registration says, before any data exists:

- hypothesis: "Start my free trial" raises the share of visitors who sign up;
- planned sample: 4,000 exposed visitors, 50/50;
- rule: roll out `free_trial` if Flagsmith's `chance_to_win` for `signup` is at least 0.95,
  otherwise keep control; no decision before the planned sample is in.

**The traffic is simulated** ([`traffic.py`](../selfhost/starter/starter/traffic.py)): 4,000
visitors `sim-00000` to `sim-03999` at 40 a second, each sending `X-Starter-Simulated: 1`. Each one
loads the real page (so Flagsmith assigns the arm and the SDK records the exposure), then signs up
with probability 10% under control and 13% under `free_trial`, and leaves after about 34 or 31
seconds. Those rates are the experiment's right answer: with 2,000 visitors per arm the rule
finds the 30% lift about 9 times in 10. Each visitor's choices are seeded by its id and the arm
it was shown. Which arm that is comes from Flagsmith's hashing with ids each new instance
generates, so two fresh runs split the visitors differently and end on slightly different
numbers. Progress is kept in a volume, so a restart never sends a visitor twice. The dashboard
counts browser visitors (you) separately from simulated ones.

The registration's hash is stored in the experiment's `hypothesis` field in Flagsmith, so the
dashboard shows whether the file still matches, and the quickstart refuses to carry on if it was
edited after the experiment was created.

`selfhost/quickstart.sh --decide` ends the experiment in Flagsmith with the rule's outcome
(`complete` with `rollout_decision=variant` and the winning option). Flagsmith then gives the
winner 100% on the environment, every new visitor sees it, and the webhook shows the change on
the results page ([output](self-hosted-starter/quickstart-decide.txt),
[screenshot](self-hosted-starter/results-decided.png)).

## The results dashboard

A small page served by the sample app ([`results.html`](../selfhost/starter/starter/static/results.html),
no build step, no libraries) that polls `/api/state` every 2 seconds. The app fills that from:

| Panel | Source |
|---|---|
| Decision rule outcome | [`results.decide`](../selfhost/starter/starter/results.py) applied to Flagsmith's results: "Collecting n of 4,000", then "waiting for Flagsmith's results", then "Roll out free_trial" or "Keep control" |
| Flag now | Admin API `GET /environments/<env>/featurestates/?feature=<id>`, including the split after a rollout |
| Live from the sample app | The app's own count of exposures, sign-ups and seconds per arm as it serves pages (kept in a volume) |
| Flagsmith results | Admin API `GET .../experiments/<id>/results/` and `.../exposures/`: n and mean per arm, lift, 95% interval, chance to win |
| Flag changes (webhook) | `POST /webhooks/flagsmith`, checked against `X-Flagsmith-Signature` (HMAC-SHA256 with a secret the quickstart generates). The record leaves out who made the change. |
| Registration | sha256 of `registration.md` against the one in the experiment's hypothesis |

Flagsmith computes results in its task processor when asked, and accepts one request per
experiment every 5 minutes. The app asks once, 15 seconds after the last planned visitor (so the
SDK has flushed its events), and again 5 minutes later if that request was refused. The
**Ask Flagsmith to recompute** button sends the same request by hand.

The app holds the Master API key to read results, so it is published on 127.0.0.1 only.

![Results page showing a webhook delivery](self-hosted-starter/results-webhook.png)

## Swap in your own app

The sample app's flag and event code is these lines in
[`app.py`](../selfhost/starter/starter/app.py). In your own Python service they are:

```python
from flagsmith import Flagsmith
from flagsmith.analytics import EventProcessorConfig

flagsmith = Flagsmith(
    environment_key=os.environ["FLAGSMITH_SERVER_KEY"],  # ser.* key in selfhost/.state/credentials.env
    api_url="http://localhost:8000/api/v1/",
    enable_local_evaluation=True,  # evaluate from the environment document, no call per request
    enable_events=True,  # exposures and events go to the self-hosted API
    event_processor_config=EventProcessorConfig(events_api_url="http://localhost:8000/api/"),
)
flag = flagsmith.get_experiment_flag("signup_button", user_id)  # assigns the arm, records the exposure
button_text = flag.value
flagsmith.track_event("signup", identifier=user_id)  # the conversion, same identifier
flagsmith.close()  # at shutdown: sends events still buffered
```

In Node with `@flagsmith/nodejs` 9.5: `new Flagsmith({environmentKey, apiUrl, enableLocalEvaluation: true,
enableEvents: true, eventProcessorConfig: {eventsApiUrl}})`, then `await flagsmith.getExperimentFlag(name, id)`
and `flagsmith.trackEvent(event, {identifier, value})`.

Then:

1. change the flag, variants and metrics in [`experiment.json`](../selfhost/starter/experiment.json)
   and the hypothesis and rule in [`registration.md`](../selfhost/starter/registration.md);
2. remove the `starter-traffic` service from `selfhost/docker-compose.yml` when real visitors
   arrive (or keep it and point `traffic.py` at your page);
3. `selfhost/quickstart.sh --down && selfhost/quickstart.sh`.

The results page works for any flag with one variant or more: it reads the arm names from the
template and the rule from the registration.

## What plugs into the same instance

The quickstart writes `selfhost/.state/credentials.env`, the file every other piece of this
repository reads for a self-hosted Flagsmith. So after it has run, each of these works against
the same instance with one command (start with `uv sync --extra openfeature` for the Python ones):

| Integration | One command or config line | Real output |
|---|---|---|
| Python kit (`forkbill`, `kit/forkbill`) | `examples/01-python-quickstart/run.sh` | [run.txt](../examples/01-python-quickstart/output/run.txt) |
| TypeScript kit (`forkbill` on npm) | `examples/02-typescript-quickstart/run.sh` (`npm i forkbill`) | [run.txt](../examples/02-typescript-quickstart/output/run.txt) |
| OpenFeature, Flagsmith's provider | `examples/05-openfeature/run.sh` | [run.txt](../examples/05-openfeature/output/run.txt) |
| Edge Proxy 2.24.0 (compose profile `edge`) | `docker compose -f selfhost/docker-compose.yml --env-file selfhost/.env --profile edge up -d edge-proxy` | [with the proxy](../examples/09-compare-modes/output/run-with-edge-proxy.txt) |
| MCP server (`forkbill-mcp` on npm) | `set -a; source selfhost/.state/credentials.env; set +a; npx -y forkbill-mcp` | [transcript](../examples/04-mcp-agent-session/output/transcript.jsonl) |
| Webhook to the results page | created by the quickstart; any flag change in the `Demo` environment | [screenshot](self-hosted-starter/results-webhook.png) |
| Offline assignment check | `examples/07-verify-offline/run.sh` re-derives every arm from the environment document | [run.txt](../examples/07-verify-offline/output/run.txt) |

Three of these were run against the starter's own instance in the verified run, right after the
quickstart ([output](self-hosted-starter/examples-on-starter.txt)): example 01 (Python kit, 36
events sent and 36 stored), example 05 (OpenFeature, 36 and 36) and example 09 in all four
modes including the Edge Proxy (`"all_agree": true` for 200 identities, then 89 events sent and
89 stored under local evaluation). They use their own flag (`agent_routing`), so they run
alongside the starter's experiment without touching it. The TypeScript, MCP and offline-check
examples need Node 22, which that machine did not have; their linked outputs are from the
examples' own run on self-hosted Flagsmith 2.295.2.

## Make it your own repository

```sh
selfhost/starter/export.sh ../my-experiments     # or: make starter-export DEST=../my-experiments
cd ../my-experiments && git init && make quickstart
```

The folder holds only what the starter needs: `selfhost/` (compose file, `bootstrap.sh`,
`quickstart.sh`, the starter app), `flagsmith/lib.sh`, the MIT `LICENSE`, a `Makefile`
(`quickstart`, `decide`, `down`, `smoke`), a `.gitignore` for the secrets and a short README.
Push it and tick "Template repository" in the GitHub settings to let others start from it.
That is how [flagsmith-experiment-starter](https://github.com/Prashant-thakur77/flagsmith-experiment-starter) was made: the export's output, a
standalone README, and a CI check of the scripts, the compose file and the app's Python. Start a
project from it with "Use this template" on GitHub.
The [export check](self-hosted-starter/export.txt) ran the exported folder's quickstart on
its own compose project and ports.

### What is in `selfhost/starter`

| File | What it does |
|---|---|
| [`experiment.json`](../selfhost/starter/experiment.json) | The template: flag, variants, switch, metrics, split |
| [`registration.md`](../selfhost/starter/registration.md) | Hypothesis and decision rule, hashed before the experiment exists |
| [`Dockerfile`](../selfhost/starter/Dockerfile), [`requirements.txt`](../selfhost/starter/requirements.txt) | `python:3.12-slim` (pinned by digest) and the Flagsmith Python SDK 6.7.0 with its dependencies pinned |
| [`starter/provision.py`](../selfhost/starter/starter/provision.py) | Creates or reuses the flag, variants, metrics, experiment and webhook through the Admin API |
| [`starter/app.py`](../selfhost/starter/starter/app.py) | Sample page, events, results API, webhook receiver |
| [`starter/results.py`](../selfhost/starter/starter/results.py) | Reads Flagsmith's results and applies the decision rule |
| [`starter/webhooks.py`](../selfhost/starter/starter/webhooks.py) | Checks the webhook signature and keeps a short record |
| [`starter/traffic.py`](../selfhost/starter/starter/traffic.py) | The simulated visitors |
| [`starter/static/`](../selfhost/starter/starter/static/) | The results page (HTML, CSS, JavaScript; no build) |
| [`smoke.sh`](../selfhost/starter/smoke.sh), [`export.sh`](../selfhost/starter/export.sh) | Smoke test; copy into a folder of its own |

Python's standard library does the rest: no web framework, no front-end build.

## Kubernetes (Helm)

The same starter runs with Flagsmith on Kubernetes, installed from [Flagsmith's official Helm chart](https://github.com/Flagsmith/flagsmith-charts) (`flagsmith/flagsmith` 0.85.0) on a local [kind](https://kind.sigs.k8s.io/) cluster:

```sh
selfhost/k8s/up.sh            # kind cluster, Flagsmith via Helm, the pre-registered experiment, run to an outcome
selfhost/k8s/up.sh --decide   # end the experiment in Flagsmith with the registered rule's outcome
selfhost/k8s/down.sh          # delete the cluster and the local state
```

- [`selfhost/k8s/values.yaml`](../selfhost/k8s/values.yaml) runs the same Flagsmith 2.295.2 image as the compose file (pinned by digest), with the task processor, the chart's Postgres, and Experimentation on through the API's environment: SDK events go to the API and are stored in Postgres, read through the "Flagsmith database" warehouse. The chart's separate `experimentation:` ingestion service needs Kafka or ClickHouse and is not used.
- Nothing is copied: `selfhost/bootstrap.sh` initialises Flagsmith (with `SELFHOST_RUNTIME=k8s` it runs the one-off `flagsmith bootstrap` in the API pod), the `selfhost/starter` image provisions the flag, metrics, experiment and webhook as a Job and runs the app as a Deployment and Service, and `selfhost/quickstart.sh --decide` applies the decision through port-forwards to `localhost:8000` and `localhost:8080`.
- [`.github/workflows/e2e-k8s.yml`](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/workflows/e2e-k8s.yml) runs it on a clean GitHub runner on every change to `selfhost/` and weekly: Flagsmith via Helm, 4,000 simulated visitors, the decision computed with the [flagsmith-decision Action](../.github/actions/flagsmith-decision/README.md) and applied with `--decide`, then checks that the experiment completed with that rollout and that a new identity gets the winner through the API and the sample app. First run: [green in about 5 minutes](https://github.com/Prashant-thakur77/fork-in-the-bill/actions/runs/46271472347) (roll out `free_trial`, chance to win 0.999; the Action agreed).

Details: [`selfhost/k8s/README.md`](../selfhost/k8s/README.md).

## Hardware notes

- **Memory**: the whole stack used about 1 GB (985 MiB) in the verified run (`docker stats`, see
  [stats.txt](self-hosted-starter/stats.txt)). Give Docker at least 2 GB; the quickstart stops
  below that and warns when the host has less than 1.5 GB available.
- **Disk**: about 1.1 GB of images (Flagsmith 540 MB, Postgres 345 MB, Python slim 177 MB, plus
  the sample app's layers), and a few MB of data.
- **CPU**: Flagsmith's migrations dominate the first start. On the verified run's 16-core VM,
  which was also running other jobs (load average around 30), the stack was ready in 191 s; on an
  idle machine `bootstrap.sh` takes about a minute ([earlier run](../selfhost/README.md#verified-run-2026-11-27)).
- **Architecture**: the pinned Flagsmith, Postgres and Python images each have amd64 and arm64 builds
  (checked with `docker buildx imagetools inspect`); the CLI is pinned for Linux and
  macOS on both.
- **Network**: the first run pulls images from `docker.flagsmith.com`, Docker Hub and PyPI, and
  the CLI from GitHub. Nothing else leaves the machine; the SDK and the browser only talk to
  127.0.0.1.

## Troubleshooting

Each of these came up while building the starter.

| Symptom | Cause and fix |
|---|---|
| `Bind for 127.0.0.1:8000 failed: port is already allocated` | Another stack has the port. The quickstart now picks the next free port and saves it in `selfhost/.env`; if you set the port yourself it stops and says so. |
| `all predefined address pools have been fully subnetted` or overlapping networks | The compose file uses `10.213.0.0/24`. When another Docker network has it, the quickstart picks a free `10.2xx.0.0/24` and saves it as `SELFHOST_SUBNET`. |
| Webhook creation fails with `{"url":["Enter a valid URL."]}` | Flagsmith's URL check wants a host with a dot. The app has the network alias `starter-app.internal`, and the webhook points there. |
| Results say "waiting" for a few minutes | Flagsmith accepts one results refresh per experiment every 5 minutes. If a refresh was used early (the button), the app retries 5 minutes later. |
| `registration.md changed after the experiment was created` | You edited the registration after starting. Put it back, or start over with `--down`. That is the point of hashing it first. |
| `flag signup_button exists with value ...; refusing to change it` | A flag of that name exists with another control value. Rename the flag in `experiment.json` or start over with `--down`. |
| Variant creation fails with `{"feature":["This field is required."]}` | The `mv-options` endpoint needs the feature id in the body as well as the path; `provision.py` sends both. |
| `Flagsmith CLI v2 not found` and no internet | Install it yourself (`curl -fsSL https://get.flagsmith.com \| sh`) or put the binary in `selfhost/.tools/bin/`. |
| `Docker has N GiB of memory` | Raise Docker Desktop's memory limit to 2 GB or more. |
| The sample page shows the control text and "no experiment" for a few seconds after a start | Local evaluation polls the environment document every 10 seconds; the traffic generator retries a visitor until it is enrolled, so no planned visitor is lost. |
| Anything else | `docker compose -p <project> logs starter-app flagsmith flagsmith-task-processor` (the project name is printed on the first line). |

`selfhost/quickstart.sh --down` removes the containers, both volumes and `selfhost/.state/`, and
keeps `selfhost/.env` (ports and secrets) and `selfhost/.tools/` (the CLI).

## Codespaces and devcontainers

[`.devcontainer/starter/devcontainer.json`](../.devcontainer/starter/devcontainer.json) gives a
container with Docker inside it (docker-in-docker), `jq`, and ports 8000 and 8080 forwarded. In a
Codespace pick that configuration, then run `selfhost/quickstart.sh`; it points the results
page's links at the Codespace's forwarded Flagsmith URL. It asks for 4 GB of memory. This
configuration has not been run in GitHub Codespaces yet.

## Tests

- Unit tests (in CI): [`tests/unit/test_starter.py`](../tests/unit/test_starter.py) covers the
  registration hash and parsing, the decision rule (collecting, waiting, both outcomes, the exact
  threshold), parsing a real Flagsmith results payload, the webhook signature against the SDK's
  own helper, provisioning against an in-memory Admin API (created once, reused on a rerun,
  refuses a changed registration), the app's tallies, and that the simulated rates are the
  registered ones.
- Smoke test (Docker, not in CI): [`selfhost/starter/smoke.sh`](../selfhost/starter/smoke.sh),
  also `make starter-smoke` and `uv run pytest -m docker tests/integration/test_starter_quickstart.py`.
  It runs the quickstart from nothing, checks every URL, the registration hash, the results, a
  signed and an unsigned webhook, runs the quickstart again to check nothing is created twice,
  and tears down. [Its output](self-hosted-starter/smoke.txt).
- There is no CI job for the smoke test: it needs about 6 minutes of Docker time per run and
  pulls about 1 GB of images. Run it by hand before changing the starter.

## Verified run

2026-11-28, on a Linux VM with 16 cores and 61 GiB (Docker 29.10.1, Compose 5.8.0) that was
also running other jobs: load average 29 at the start and 36 at the end, with other Flagsmith
stacks on the same host. That is why the run set its own compose project and ports.

| Step | Result | Output |
|---|---|---|
| Cold start: fresh clone at commit `7bfce79`, empty volumes, no Flagsmith CLI | Ready to browse after **191 s**; planned sample in at 291 s; Flagsmith's results and the decision at **312 s** (wall 311.7 s) | [quickstart-cold.txt](self-hosted-starter/quickstart-cold.txt) |
| What "cold" left out | The Flagsmith (540 MB) and Postgres (345 MB) images were already on that host, and Docker's build cache from earlier builds was there. A first run on a new machine adds those downloads. | |
| Earlier runs on the same VM | 341 s, and 482 s before the change that stopped the app's start from re-running Flagsmith's migrations | |
| Rerun on the same instance, after updating to the final results page | 20 s, every object `exists`, registration hash unchanged, no visitor sent twice | [quickstart-rerun.txt](self-hosted-starter/quickstart-rerun.txt) |
| Webhook | `show_banner` switched on in the self-hosted dashboard: Flagsmith's timestamp 20:18:59.311, received by the app 20:19:00.829 (1.5 s); 1.7 s on the smoke test's stack; the sample app showed the banner on the next page load | [results-webhook.png](self-hosted-starter/results-webhook.png), [sample-app-banner.png](self-hosted-starter/sample-app-banner.png) |
| `--decide` (on the smoke test's stack) | Experiment 1 `completed` with `rollout_decision: variant`; a new visitor got "Start my free trial"; the flag's split became `free_trial 100%`; the webhook delivered the change 1.7 s after Flagsmith's timestamp; the results page said "Ended: free_trial rolled out" | [quickstart-decide.txt](self-hosted-starter/quickstart-decide.txt), [results-decided.png](self-hosted-starter/results-decided.png), [sample-app-after.png](self-hosted-starter/sample-app-after.png) |
| Memory | 985 MiB for the four containers after the run | [stats.txt](self-hosted-starter/stats.txt) |
| Examples on the same instance | 01, 05 and 09 (with the Edge Proxy) passed | [examples-on-starter.txt](self-hosted-starter/examples-on-starter.txt) |
| Template export | `export.sh` wrote a 27-file folder; its own quickstart (compose project `starter-export`, ports 8350 and 8351) found 10.213.0.0/24 taken and picked 10.214.0.0/24, fetched the CLI, created the experiment with a matching registration hash and was ready in 169 s; `make down` removed it | [export.txt](self-hosted-starter/export.txt) |
| Smoke test (commit `e0e967f`, the final code) | `SMOKE PASSED` in 281 s: from nothing to a decision (ready in 140 s with the host's load down to 17, decision at 261 s), every URL, the registration hash, the results, an unsigned webhook refused (401) and a signed one shown, a second run that created nothing | [smoke.txt](self-hosted-starter/smoke.txt) |

The screenshots were taken with [`examples/screenshots/starter.mjs`](../examples/screenshots/starter.mjs)
(Playwright) through an SSH tunnel to that VM, from the smoke test's stack (kept with `KEEP=1`),
so they show the final code. That is why the webhook list on the results page also has
`smoke_check`, the signed test delivery the smoke test sends. Every run ended with
`selfhost/quickstart.sh --down`.

## Known limits

- The traffic is simulated, and labelled so everywhere; the numbers say nothing about real
  button copy.
- Experimentation runs on the "Flagsmith database" warehouse (Postgres), which Flagsmith calls
  evaluation only. A production self-hosted setup would add the ingestion server and a
  warehouse; see [`selfhost/README.md`](../selfhost/README.md#which-warehouse-and-why).
- The sample app's server is Python's standard library server, fine for a demo, not for
  production traffic.
- The app holds a Master API key so the dashboard can read results; keep port 8080 on
  127.0.0.1.
- Flagsmith refreshes results at most once every 5 minutes per experiment, so the page's
  Flagsmith numbers lag the live counts by up to that.
- The Codespaces configuration has not been run in Codespaces.
