# The experimentation starter on Kubernetes

The same starter as `selfhost/quickstart.sh`, with Flagsmith running in Kubernetes from
[Flagsmith's official Helm chart](https://github.com/Flagsmith/flagsmith-charts) instead of Docker Compose.

```sh
selfhost/k8s/up.sh            # kind cluster, Flagsmith via Helm, the pre-registered experiment, run to an outcome
selfhost/k8s/up.sh --decide   # end the experiment in Flagsmith with the registered rule's outcome
selfhost/k8s/down.sh          # delete the cluster and the local state
```

Needs Docker, [kind](https://kind.sigs.k8s.io/), Helm 3, kubectl, jq, curl, openssl and the
[Flagsmith CLI v2](https://github.com/Flagsmith/flagsmith-cli). It uses about 3 GB of memory.

## What runs where

| Part | How |
|---|---|
| Flagsmith 2.295.2 (API and dashboard in one image, pinned by digest) | Helm chart `flagsmith/flagsmith` 0.85.0, values in [`values.yaml`](values.yaml) |
| Task processor, Postgres | the same chart (`taskProcessor.enabled`, the chart's bundled Postgres) |
| Experimentation | `EXPERIMENTATION_ENABLED` on the API with Postgres for analytics: SDK events go to the API and are stored in Postgres, read through the "Flagsmith database" warehouse, as in the compose file. The chart's separate `experimentation:` ingestion service (Kafka or ClickHouse) is not used. |
| Initialisation (admin, organisation, project, environment `Demo`, keys, warehouse) | `selfhost/bootstrap.sh` with `SELFHOST_RUNTIME=k8s`: the one-off `flagsmith bootstrap` runs in the API pod |
| Sample app, provisioning, simulated visitors, results dashboard | the `selfhost/starter` image, loaded into the cluster: a Job provisions the flag, metrics, experiment and webhook; a Deployment and Service run the app; the visitors are played inside the app's pod |
| Applying the decision | `selfhost/quickstart.sh --decide`, through port-forwards to `localhost:8000` (Flagsmith) and `localhost:8080` (the app) |

The Django secret key and the warehouse credentials secret are generated once into the Kubernetes Secret
`flagsmith-local`. Keys for the CLI and the app are written to `selfhost/.state/` (mode 600, gitignored) and to
the Secret `starter-env`; nothing is printed.

## Checked on every change

[`.github/workflows/e2e-k8s.yml`](../../.github/workflows/e2e-k8s.yml) runs `up.sh` on a clean GitHub runner. It
computes the decision with the [flagsmith-decision Action](../../.github/actions/flagsmith-decision/README.md)
(read-only, using [`decision-rule.forkbill.json`](decision-rule.forkbill.json), the registration's rule in the
forkbill rule format), applies it with `up.sh --decide`, and checks that the experiment completed with that rollout
and that a new identity gets the winner.
