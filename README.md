# LocalKart — Monsoon Meltdown (Track 1)

Welcome to **Track 1** of **Observability Hackathon 2026 (Grafana & Friends Mumbai)**.

**LocalKart** is a Mumbai food and grocery delivery platform running across eight microservices wired to an OpenTelemetry and Grafana LGTM observability stack (`OTel Collector`, `Prometheus`, `Loki`, `Tempo`, `Grafana`, plus optional `Pyroscope`). It is a monsoon evening order surge—latency is climbing, orders are failing or breaking silently, and Grafana starts completely blank so your team can investigate, instrument, alert, and fix the system end-to-end.

Start by reading [PROBLEM_STATEMENT.md](PROBLEM_STATEMENT.md) for the exact deliverables and judging expectations, and review [.github/CODE_OF_CONDUCT.md](.github/CODE_OF_CONDUCT.md) before you begin.

---

## Quickstart

Make sure **Docker Desktop** (or OrbStack) with Docker Compose is running, then launch the stack from the repository root:

```sh
# Standard stack (Storefront + 8 microservices + LGTM)
docker compose up -d

# Recommended: include continuous profiling (Pyroscope at http://127.0.0.1:4040)
docker compose --profile profiling up -d
```

Wait ~20–30 seconds for traffic and telemetry to populate, then open:

| Service | URL | Notes |
| --- | --- | --- |
| **LocalKart Storefront** | http://localhost:8080 | INR (`₹`) catalog and checkout flow |
| **Grafana** | http://localhost:3000 | Login: `admin` / `admin` (override via `GRAFANA_ADMIN_PASSWORD`) |
| **Pyroscope UI** *(with `--profile profiling`)* | http://127.0.0.1:4040 | Continuous heap and CPU runtime profiles (`pprof`) |

> Grafana comes with **Prometheus**, **Loki**, and **Tempo** pre-connected as datasources, and **zero dashboards or alert rules**. Building those is your job.

---

## Useful Commands

### Simulate a Monsoon Order Surge
The default background load uses `7` simulated users at `1` user/s. Once you want to stress-test your dashboards, SLOs, and fixes under heavy monsoon traffic:

```sh
MONSOON_SURGE=1 USERS=25 RATE=3 docker compose --profile profiling up -d loadgenerator
```

*(Note: test checkouts via browser or script require a valid-format card number such as `5105105105105100`.)*

### Rebuild a Service After Fixing Code
Whenever your team patches one of the microservices under `src/`, rebuild and restart just that service:

```sh
docker compose --profile profiling up -d --build <service-name>
```

### Pull / Stop / Reset
```sh
docker compose pull        # Fetch latest prebuilt multi-arch images (amd64 & arm64)
docker compose down        # Stop containers while preserving telemetry volumes
docker compose down -v     # Stop containers and wipe telemetry/state volumes
```

*(If your local Docker environment hits a TLS proxy issue during a custom build, run `DOCKER_BUILDKIT=0 docker compose build <service-name>`.)*

---

## Architecture & Telemetry Reference

- **Application services (`src/`):** `frontend`, `checkoutservice`, `cartservice`, `redis-cart`, `productcatalogservice`, `currencyservice`, `paymentservice`, `shippingservice`, plus `loadgenerator`.
- **Observability configs (`observability/compose/`):** OpenTelemetry Collector exports span metrics (`traces_span_metrics_calls_total`, `traces_span_metrics_duration_milliseconds_bucket` with exemplars) and service graphs to Prometheus, traces to Tempo, and container JSON logs (`trace_id` / `span_id`) via Grafana Alloy to Loki.
- **Grafana MCP (`mcp-grafana`):** Track 1 requires connecting an MCP-compatible AI client to your local Grafana instance for live telemetry triage:

  ```json
  {
    "mcpServers": {
      "grafana": {
        "command": "mcp-grafana",
        "args": ["-t", "stdio"],
        "env": {
          "GRAFANA_URL": "http://localhost:3000",
          "GRAFANA_USERNAME": "admin",
          "GRAFANA_PASSWORD": "admin"
        }
      }
    }
  }
  ```

---

## Ground Rules for Participants

- **Work locally in your own workspace or private team copy.** Do **not** push your dashboards, solutions, or PRs back to this starter repository.
- Follow the [PROBLEM_STATEMENT.md](PROBLEM_STATEMENT.md) rubric: simply starting the containers without correlating signals, building SLIs/SLOs and alerts, fixing root causes, and handling the live second fault during judging will not qualify.
- Original upstream attributions are kept in [ACKNOWLEDGMENTS.md](ACKNOWLEDGMENTS.md).
