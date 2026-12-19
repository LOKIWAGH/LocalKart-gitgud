# LocalKart — Monsoon Meltdown (Track 1) Team Workspace

**Observability Hackathon 2026 (Grafana & Friends Mumbai)**  
**Execution Window:** 3 hours (target)  
**Repository Root:** `LocalKart-gitgud/`

> **Ground Rule:** Do not push dashboards, solutions, or PRs back to the upstream starter repository. Work locally or in your private team remote.

---

## 1. Project Overview

**LocalKart** is an 8-microservice food and grocery delivery platform (plus `loadgenerator`) wired to an OpenTelemetry and Grafana LGTM observability stack (`otel-collector`, `prometheus`, `loki`, `tempo`, `alloy`, `grafana`, plus optional `pyroscope` and `profile-scraper` under `--profile profiling`).

Grafana (`http://localhost:3000`, `admin` / `admin`) starts with **Prometheus**, **Loki**, and **Tempo** pre-provisioned as datasources, **zero dashboards**, **zero alert rules**, and **no Pyroscope datasource**.

### Confirmed Pre-Planted Faults (Audited in Source)

| Fault | Service | Env Toggle (Default in `docker-compose.yml`) | Exact Source Location | Symptom |
| --- | --- | --- | --- | --- |
| **Retry storm** | `checkoutservice` | `FAULT_RETRY_STORM: "1"` | `src/checkoutservice/main.go` lines 429–442 (`chargeCard`) | Retries `paymentservice.Charge` up to **4 attempts** with no backoff/jitter; logs `fault: "payment_retry"` |
| **Silent INR total mismatch** | `checkoutservice` | `FAULT_INR_TOTAL: "1"` | `src/checkoutservice/main.go` lines 295–299 (`PlaceOrder`) | Increments `total.Units++` for `INR` orders, returning HTTP `200 OK`; logs `fault: "inr_total_mismatch"` |
| **Slow Redis / cart lookup** | `cartservice` | `FAULT_SLOW_REDIS: "1"` | `src/cartservice/src/cartstore/RedisCartStore.cs` lines 86–90 (`GetCartAsync`) | Injects `await Task.Delay(250);` on every `GetCart` call |
| **Catalog memory leak** | `productcatalogservice` | `FAULT_CATALOG_LEAK: "1"` | `src/productcatalogservice/product_catalog.go` lines 36–48 (`retainCatalogRequest`) | Appends `make([]byte, 8192)` (8 KiB) per `ListProducts` (L60) and `GetProduct` (L72) into a global slice behind a mutex |
| **Intermittent payment failures** | `paymentservice` | `FAULT_PAYMENT_FAILURES: "1"`, `FAULT_PAYMENT_FAILURE_RATE: "0.12"` | `src/paymentservice/charge.js` lines 19–20, 75–80 (`charge`) | Fails ~12% of valid charges with gRPC code `14` (`UNAVAILABLE`); logs `fault: "processor_unavailable"` |
| **Live second fault hook (Judging)** | `shippingservice` | `CHAOS_ADMIN_PORT: "8081"` (`127.0.0.1:8081`) | `src/shippingservice/main.go` lines 71–99, 188–191 (`ShipOrder`) | `POST /admin/fault` `{"enabled":true}` fails `ShipOrder` with `codes.Unavailable`; logs `fault: "live_shipping_failure"` |

### Confirmed Telemetry Stack Baseline

- **OTel Collector** (`observability/compose/otel-collector.yaml`): Receives OTLP gRPC `:4317` / HTTP `:4318`. Exports traces to `tempo:4317`, derives `spanmetrics` (with `exemplars: { enabled: true }`) and `servicegraph`, and exposes Prometheus metrics on `:8889` (`enable_open_metrics: true`). Also defines an `otlphttp/loki` log pipeline (`http://loki:3100/otlp`).
- **Prometheus** (`observability/compose/prometheus.yaml`): `v2.55.1`, exemplar storage enabled (`--enable-feature=exemplar-storage`), 15s scrape/evaluation interval. Scrapes `otel-collector:8889`, `localhost:9090`, `tempo:3200`, `loki:3100`. No `rule_files` configured yet.
- **Loki** (`observability/compose/loki.yaml`): `v3.3.2`, TSDB v13, `allow_structured_metadata: true`, 24h retention. Fed by **Grafana Alloy** (`observability/compose/config.alloy`) tailing Docker container logs for compose project `localkart` labeled with `service_name` and `job="docker"`.
- **Tempo** (`observability/compose/tempo.yaml`): `v2.6.1`, OTLP gRPC `:4317`, HTTP `:3200`, local storage, 8h block retention.
- **Pyroscope** (`observability/compose/pyroscope.yaml` + `profiles.alloy`): Only runs with `--profile profiling`. Exposed on `http://127.0.0.1:4040`. Currently scrapes **only** `profile.memory` (`/debug/pprof/heap`) from `productcatalogservice:6060` every `30s`. **Not provisioned in `datasources.yaml`.**
- **Grafana Datasources** (`observability/compose/datasources.yaml`): `prometheus`, `loki` (derived fields for `"trace_id"` and `trace_id=`), and `tempo` (`tracesToLogsV2`, `tracesToMetrics`, `serviceMap`).

---

## 2. Five Team Responsibilities

| Member | Branch | Primary Role | Folder | What to Read First |
| --- | --- | --- | --- | --- |
| **Member 1** | `feature/app-fixes` | Application debugging, root-cause fixes, regression tests | `member-1-app-fixes/` | [member-1-app-fixes/README.md](member-1-app-fixes/README.md) |
| **Member 2** | `feature/tracing` | OpenTelemetry instrumentation audit, traces, exemplars, trace-to-log correlation | `member-2-tracing/` | [member-2-tracing/README.md](member-2-tracing/README.md) |
| **Member 3** | `feature/dashboards` | Grafana dashboards (4), PromQL, SLIs/SLOs & error budgets | `member-3-dashboards/` | [member-3-dashboards/README.md](member-3-dashboards/README.md) |
| **Member 4** | `feature/logs-profiling` | Loki logs, Pyroscope profiling, Grafana Unified Alerting | `member-4-logs-profiling/` | [member-4-logs-profiling/README.md](member-4-logs-profiling/README.md) |
| **Member 5** | `feature/integration-mcp` | Integration, Docker Compose health, Grafana MCP, monsoon surge tests, final demo *(+ optional P2 AI Incident Analyst)* | `member-5-integration-mcp/` | [member-5-integration-mcp/README.md](member-5-integration-mcp/README.md) |

---

## 3. Folder Structure

```text
TEAM_WORKSPACE/
├── README.md                          # You are here (coordination & architecture)
├── member-1-app-fixes/README.md       # Instructions only
├── member-2-tracing/README.md         # Instructions only
├── member-3-dashboards/README.md      # Instructions only
├── member-4-logs-profiling/README.md  # Instructions only
└── member-5-integration-mcp/README.md # Instructions only
```

> **Where actual changes live (no duplicate folders):**
> - **Application fixes:** `src/` (owned by Member 1).
> - **Telemetry, datasources, dashboards, and alert provisioning:** `observability/compose/` and `docker-compose.yml` (coordinated through Member 5), plus live Grafana UI / API (`http://localhost:3000`).
> - `TEAM_WORKSPACE/` is **exclusively** for task instructions and coordination—do not place source code, JSON exports, or config copies inside `TEAM_WORKSPACE/`.

---

## 4. Three-Hour Execution Strategy

| Time Window | Phase | Focus |
| --- | --- | --- |
| **0:00 – 0:20** | **Kickoff & Baseline** | Member 5 boots `docker compose --profile profiling up -d` and confirms all containers + datasources. Everyone creates their feature branch and reads their README. |
| **0:20 – 1:15** | **P0 Parallel Execution** | **M1:** Reproduce faults & pick primary fix(es). **M2:** Verify exact Prometheus metric names, Tempo waterfalls, exemplars, trace-to-log links; share metric contract with M3 & M4. **M3:** Build 4 dashboards + SLO panels in Grafana (`http://localhost:3000`). **M4:** Build LogQL queries, verify Pyroscope heap growth, draft P0 alert rules in Grafana Alerting. **M5:** Install & connect `mcp-grafana` and test live queries. |
| **1:15 – 2:00** | **Fix & Verify** | **M1:** Implement & test primary fix(es) in `src/` and capture before/after evidence. **M3:** Finalize dashboards in Grafana (and optionally provision in `observability/compose/`). **M4:** Test firing alerts in Grafana Unified Alerting. **M5:** Integrate PRs/configs, run `MONSOON_SURGE=1` test. |
| **2:00 – 2:40** | **Integration & Live Rehearsal** | **M5** runs full demo flow including toggling the `shippingservice` live fault (`127.0.0.1:8081/admin/fault`) and triaging it via Grafana + `mcp-grafana`. Fix any broken links/queries. |
| **2:40 – 3:00** | **Polish & Buffer** | Capture final screenshots, verify every artifact in `TEAM_WORKSPACE/`, confirm clean stack state for judges. |

---

## 5. Integration Dependencies

```text
Member 2 (Verified metric names, trace/exemplar/log correlation)
   ├──► Member 3 (PromQL for dashboards & SLIs/SLOs — do not invent metric names!)
   └──► Member 4 (Alert expressions & trace/log links — do not alert on missing metrics!)

Member 1 (Source fixes in src/, before/after behavior)
   └──► Member 5 (Rebuilds patched container, verifies recovery under MONSOON_SURGE=1)

Member 3 (Grafana dashboards & SLOs)       ──┐
Member 4 (Grafana alerts & profiling)      ──┼──► Member 5 (Integration, provisioning, final demo)
Member 2 (Verified metrics & TraceQL)      ──┘
```

**Mandatory Handoff Checkpoints:**
1. **T+0:35:** Member 2 posts the exact live Prometheus metric names (especially `traces_span_metrics_*` and label names like `service_name` / `span_name` / `status_code`) to Members 3 and 4.
2. **T+1:15:** Member 1 shares which fault(s) are fixed in `src/`, the branch/diff, and expected before/after metrics/logs.
3. **T+1:50:** Members 3 and 4 confirm all 4 dashboards and alert rules are live in Grafana (`http://localhost:3000`).
4. **T+2:00:** Member 5 freezes new features and executes end-to-end integration + live second-fault rehearsal.

---

## 6. Shared Git Workflow

Each member works on their own branch cut from `main`:

| Member | Branch Name |
| --- | --- |
| Member 1 | `feature/app-fixes` |
| Member 2 | `feature/tracing` |
| Member 3 | `feature/dashboards` |
| Member 4 | `feature/logs-profiling` |
| Member 5 | `feature/integration-mcp` |

Rules:
- Never commit directly to `main` after kickoff.
- Commit frequently with clear prefixes: `fix(checkout): ...`, `docs(tracing): ...`, `feat(dashboards): ...`, `feat(alerts): ...`, `chore(integration): ...`.
- Do **not** push to the upstream starter repository (`origin` if pointing to `grafanamumbai/...`).
- Keep changes scoped to your assigned folders to avoid merge conflicts.
- Coordinate any edits to `docker-compose.yml` or `observability/compose/` with Member 5 first.

---

## 7. Practical Execution Checklist

### Complete First (T+0:00 – T+0:35)
- [ ] **M5:** Boot `docker compose --profile profiling up -d` and confirm Grafana (`3000`), Storefront (`8080`), Pyroscope (`4040`), and `shippingservice` chaos admin (`127.0.0.1:8081`) are up.
- [ ] **M2:** Query live Prometheus for exact `traces_*` metric & label names and share them with **M3** and **M4**.
- [ ] **All:** Cut your assigned feature branch from `main`.

### Run in Parallel (T+0:35 – T+1:50)
- [ ] **M1:** Reproduce faults, implement P0 code fix in `src/checkoutservice/main.go` (retry storm + INR mismatch), and capture before/after evidence.
- [ ] **M2:** Validate Tempo waterfalls, exemplars, Service Graph, trace-to-log correlation, and PII audit.
- [ ] **M3:** Build the 4 Grafana dashboards + SLI/SLO/error-budget panels using M2's verified metric names.
- [ ] **M4:** Validate LogQL fault queries, Pyroscope heap leak (`retainCatalogRequest`), and Grafana Unified Alerting rules.
- [ ] **M5:** Connect `mcp-grafana` to `http://localhost:3000` and verify live Prometheus/Loki/Tempo queries.

### Integrate (T+1:50 – T+2:40)
- [ ] **M5 + M1:** Rebuild patched `checkoutservice` (`docker compose --profile profiling up -d --build checkoutservice`) and run `MONSOON_SURGE=1 USERS=25 RATE=3`.
- [ ] **M5 + M3 + M4:** Confirm all 4 dashboards and alert rules are live in Grafana and show recovery after M1's fix.
- [ ] **M5:** Rehearse live second-fault (`POST http://127.0.0.1:8081/admin/fault` `{"enabled":true}` -> triage via Grafana + `mcp-grafana` -> reset to `false`).

### Demonstrate to Judges (5–7 min)
- [ ] **Baseline & Surge:** Executive Overview dashboard under `MONSOON_SURGE=1`.
- [ ] **All 5 Planted Faults:** Multi-signal proof (metrics, Tempo waterfall, Loki `trace_id` logs, Pyroscope heap profile).
- [ ] **SLOs & Alerts:** Error-budget burn rate + firing Grafana Unified Alerting rules with trace/log links.
- [ ] **Code Fix & Recovery:** `src/checkoutservice/main.go` diff + measurable before/after drop in retries and `inr_total_mismatch`.
- [ ] **Live Second-Fault Triage:** Real-time detection and root-cause isolation via Grafana + `mcp-grafana`.
- [ ] *(Optional P2 Bonus)* **AI Incident Analyst (`incident-analyst/`):** Demonstrate `POST http://localhost:3001/api/analyze-incident` (or `http://localhost:3001` UI) generating a structured OpenAI incident report from live Grafana telemetry.

---

## 8. Definition of Done

- [ ] All 5 pre-planted faults identified and proven with real multi-signal evidence (metrics, traces, logs, heap profile).
- [ ] At least 1 genuine root-cause fix implemented in `src/` (recommended: `FAULT_RETRY_STORM` + `FAULT_INR_TOTAL` or `FAULT_CATALOG_LEAK`) with before/after verification under `MONSOON_SURGE=1`.
- [ ] Verified distributed traces in Tempo, span metrics with exemplars in Prometheus, and trace-to-log correlation in Loki.
- [ ] 4 Grafana dashboards live in Grafana (`http://localhost:3000`) with SLI/SLO/error-budget panels.
- [ ] Actionable, noise-free Grafana Unified Alerting rules configured and tested live.
- [ ] `mcp-grafana` connected to `http://localhost:3000` and verified querying Prometheus, Loki, and Tempo live.
- [ ] Final demo runbook verified end-to-end, including live second-fault injection on `shippingservice` (`POST http://127.0.0.1:8081/admin/fault`).
