# LocalKart — Monsoon Delivery

LocalKart is a Mumbai food and grocery storefront for the Monsoon Meltdown observability challenge. Docker Compose runs the storefront, its supporting services, and a small Grafana LGTM stack on a laptop.

## Quickstart

Install Docker Desktop with Compose and start its engine. From the repository root, run:

```sh
docker compose up
```

Open the [storefront](http://localhost:8080) and [Grafana](http://localhost:3000). Grafana's local default login is `admin` / `admin`; set `GRAFANA_ADMIN_PASSWORD` before starting if you want a different password. Its Prometheus, Loki, and Tempo datasources are provisioned, with no dashboards or alert rules. Use Grafana Explore to investigate the running system.

The Compose file names prebuilt GHCR images for both common laptop architectures. If an image is not available yet, Compose can build it from the included Dockerfile; the first startup will then take longer. After the image publishing workflow has run, `docker compose pull` fetches the latest prebuilt images. A service you change can be rebuilt with `docker compose up --build <service>`.

The default load generator uses seven users and a one user per second ramp. To run a larger monsoon surge, set `MONSOON_SURGE=1`, `USERS`, and `RATE` before `docker compose up` (for example, `MONSOON_SURGE=1 USERS=25 RATE=3 docker compose up` on a shell that supports inline environment variables). Stop the stack with `docker compose down`. `docker compose down -v` also clears local telemetry and storefront data.

Optional local profiling runs with `docker compose --profile profiling up`. It scrapes the catalog's Go heap profile into [Pyroscope](http://localhost:4040). The collector, metrics, logs, traces, and datasource settings are editable in `observability/compose/`.

See [PROBLEM_STATEMENT.md](PROBLEM_STATEMENT.md) for the challenge. The starter environment intentionally leaves investigation and mitigation to participants.
