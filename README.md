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

---

## Implemented Submission Summary (Monsoon Meltdown)

### 1. Architecture & Provisioning
- **Observability Stack (`docker-compose.yml`, `observability/compose/`):**
  - `otel-collector` (`0.114.0`) receives OTLP (`4317`/`4318`), exports traces to `tempo:4317`, generates `spanmetrics` (with exemplars) + `servicegraph` to Prometheus (`:8889`).
  - `prometheus` (`v2.55.1`, exemplar storage enabled), `loki` (`v3.3.2`), `alloy` (`v1.5.1` Docker log ingestion), `tempo` (`v2.6.1`), `pyroscope` (`v1.10.0`) + `profile-scraper` (`--profile profiling`), and `grafana` (`11.4.0`).
  - `docker-compose.yml` supports `GRAFANA_PORT` (default `3000`; use `GRAFANA_PORT=3005` if `3000` is occupied) and mounts provisioned dashboards and alert rules so they survive container restarts.

### 2. Implemented Application Fixes & Regression Tests
- **`src/checkoutservice/main.go`:**
  - **Retry Storm Fix (`chargeCard`):** Bounded retries to `2` attempts with exponential backoff + jitter, `ctx.Done()` cancellation handling, and retry filtering to transient gRPC codes only (`codes.Unavailable`, `codes.DeadlineExceeded`).
  - **Silent INR Total Mismatch Fix (`PlaceOrder`):** Removed `total.Units++` mutation on `INR` orders and added `computeOrderTotal` verification.
- **`src/checkoutservice/main_test.go`:**
  - Added `TestComputeOrderTotalINR`, `TestIsRetryablePaymentError`, and `TestRetryBackoffWithJitterBounded`.
  - Verified with `go test -v ./...` in `golang:1.27.0-alpine` (all `checkoutservice` and `money` unit tests passed).
- Preserved `src/shippingservice/main.go` live fault endpoint (`POST /admin/fault` on `CHAOS_ADMIN_PORT=8081`) for judging.

### 3. Provisioned Grafana Dashboards & SLOs
Provisioned via `observability/compose/dashboards.yaml` into folder **LocalKart - Monsoon Meltdown**:
1. `01-executive-overview.json` (`localkart-exec-overview`) — Checkout & Payment success rates, Checkout p95 latency, Silent INR mismatch count (Loki), RPS, Error rate, Service health.
2. `02-microservice-red.json` (`localkart-microservice-red`) — `$service`-filtered RPS, Error rate, p50/p95/p99 latency with exemplars, Top 10 slowest operations, WARN/ERROR logs.
3. `03-checkout-payment.json` (`localkart-checkout-payment`) — `PlaceOrder` vs `Charge` RPS (retry amplification), Payment failure rate, `GetCart` p95 latency, `ShipOrder` error rate, fault logs.
4. `04-slo-error-budget.json` (`localkart-slo-budget`) — Checkout Availability SLI (`99.0%` SLO, `1%` budget), Payment Success SLI (`98.0%` SLO), Order Integrity (`100%` / 0 INR mismatches), Error budget remaining, 5m vs 30m burn rate, Checkout latency SLI (`1000 ms`).

### 4. Provisioned Grafana Unified Alerting (`observability/compose/alerting/alerts.yaml`)
1. `Checkout Availability Degradation` (`lk-checkout-avail`, critical)
2. `Payment Failure Spike` (`lk-payment-failure`, critical)
3. `Checkout Latency Degradation` (`lk-checkout-latency`, warning)
4. `Checkout Retry Storm Detected` (`lk-retry-storm`, warning, Loki)
5. `Silent INR Business Logic Mismatch` (`lk-inr-mismatch`, critical, Loki)
6. `Catalog Memory Saturation / Errors` (`lk-catalog-memory`, warning, Loki + Pyroscope annotation)
7. `Shipping Service Failure` (`lk-shipping-failure`, critical)

### 5. Grafana MCP (`mcp-grafana`)
- Configured in `.mcp.json` using `mcp-grafana` (`v2.10.0`, stdio transport).
- Verified live JSON-RPC queries against local Grafana (`http://localhost:3005`): `search_dashboards` (4 dashboards), `query_prometheus` (`up`), and `query_loki_logs` (`{job="docker"}`).

### 6. Optional AI Incident Analyst (`incident-analyst/`)
- Isolated Node.js service (`server.js`) querying Grafana's Prometheus/Loki/Tempo proxy endpoints and calling the OpenAI Responses API (`OPENAI_API_KEY` via env). Syntax-checked (`node --check server.js`); live OpenAI end-to-end call not yet run.

### 7. Honest Limitations & Pending Verification
- Local Docker builds for `frontend`, `checkoutservice`, `currencyservice`, `paymentservice`, `shippingservice`, and `loadgenerator` did not complete within the time window; therefore **live Locust surge traffic (`MONSOON_SURGE=1`), live Tempo distributed traces, live alert firing transitions, and before/after container recovery measurements have not been verified at runtime yet**.
- LocalKart Grafana was verified on `http://localhost:3005` (`GRAFANA_PORT=3005`) while host port `3000` was occupied by a separate container.
