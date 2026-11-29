# Setup in detail

The quick start is in the [README](../README.md#setup). This page has the environment, the cloud path and the self-hosted path.

## Environment

Copy [`.env.example`](../.env.example) to `.env` (gitignored). Variable names:

| Name | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | model calls |
| `BUDGET_USD_TOTAL`, `BUDGET_USD_DRYRUN`, `BUDGET_USD_PILOT`, `BUDGET_USD_EXP1`, `BUDGET_USD_ROLLOUT`, `BUDGET_USD_EXP2` | hard spend cap and per-phase allowances |
| `FLAGSMITH_ENVIRONMENT_KEY` | server-side SDK key |
| `FLAGSMITH_ENVIRONMENT_API_KEY` | environment key in Admin API paths |
| `FLAGSMITH_API_KEY` | master API key for the CLI (or use `flagsmith login`) |
| `FLAGSMITH_USER_TOKEN` | optional, Admin API only |
| `FLAGSMITH_API_URL_SDK`, `FLAGSMITH_EVENTS_API_URL` | self-hosted SDK and events URLs |
| `REDIS_URL`, `OTEL_EXPORTER_OTLP_ENDPOINT` | queue and telemetry |
| `BOARD_INGEST_URL`, `BOARD_INGEST_SECRET` | live board ingest |
| `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN` | optional, higher image pull limits |

Two scripts read extra names: `FLAGSMITH_HEALTH_WEBHOOK_URL` ([`runner/health.py`](../runner/health.py)) and `FLAGSMITH_ENVIRONMENT_ID` ([`analysis/pull_results.py`](../analysis/pull_results.py)).

## Cloud path

Flagsmith Cloud's managed warehouse needs to be enabled on the environment before results appear.

```sh
flagsmith login
flagsmith init --project <project-id> --environment <environment-key>
make flagsmith-setup   # flags, keyed variant, kill switch, metrics -> flagsmith/ids.json
make smoke             # throwaway flag and experiment, checks exposures and events end to end
make services-up       # Redis, OTel Collector, ClickHouse, Grafana
make pools             # seeded, disjoint task pools
make validate POOL=pilot
make pilot && make power

# write prereg/experiment-1.md, then register it
sha256sum prereg/experiment-1.md >> prereg/HASHES.txt
git tag -a prereg-exp1 -m "Pre-registration for experiment 1" && git push --follow-tags

flagsmith/create_experiment.sh flagsmith/experiment-1.json prereg/experiment-1.md
flagsmith/start_experiment.sh <experiment-id>
uv run python -m integrity.snapshot_env --exp exp1 --label start
make exp1
uv run python -m analysis.pull_results --exp exp1
make analyse
```

Then End Experiment with the winner, `make rollout`, register experiment 2 the same way and `make exp2`, and register the replication and `make exp3`; `uv run python -m analysis.decide --exp <exp> --apply` ends each experiment with its rule's outcome. `make help` lists every target, and `make infra-up` creates the EC2 runner ([`infra/README.md`](../infra/README.md); billable).

## Self-hosted path

[`selfhost/`](../selfhost/README.md) brings up open-source Flagsmith with `EXPERIMENTATION_ENABLED=true` and runs the kit against it. It uses a fake agent loop: no model is called and no money is spent.

```sh
selfhost/bootstrap.sh   # compose up, initialise, environment, keys, warehouse, CLI binding
selfhost/demo.sh        # forkbill init + start experiment, forkbill demo, refresh, results
selfhost/demo.sh all    # the same experiment in remote, local, edge and edge-local modes
```

After `set -a; source selfhost/.state/credentials.env; set +a`, the scripts in `flagsmith/` work against the local instance too.
