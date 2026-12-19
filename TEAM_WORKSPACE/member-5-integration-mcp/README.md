# Member 5: Integration, Grafana MCP & Final Demo

**Branch:** `feature/integration-mcp`  
**Primary Objective:** Own environment stability, integrate all team deliverables (app fixes, dashboards, alerts, SLOs, queries), connect and verify the official Grafana MCP server (`mcp-grafana`), run end-to-end monsoon surge tests, and lead the live final demonstration including **live second-fault triage**.

---

## 1. Why This Task Matters

Track 1 explicitly requires:
- **"Grafana MCP (`mcp-grafana`) Setup & Live Second-Fault Triage"** — connecting `mcp-grafana` to `http://localhost:3000` so an AI assistant can query live Prometheus, Loki, and Tempo telemetry.
- Running the stack cleanly at judging time and proving end-to-end correlation from symptom to root cause to recovery.

> **Rule from `PROBLEM_STATEMENT.md`:** Failing to triage the live second fault via Grafana + `mcp-grafana` will not qualify.

---

## 2. Existing Architecture Discovered During Audit

### Services in `docker-compose.yml` (project name: `localkart`)

| Container / Service | Host Port | Mem Limit | Key Env / Role |
| --- | --- | --- | --- |
| `frontend` | `8080:8080` | `192m` | Storefront UI (`http://localhost:8080`) |
| `checkoutservice` | internal `5050` | `192m` | `FAULT_RETRY_STORM=1`, `FAULT_INR_TOTAL=1` |
| `cartservice` | internal `7070` | `256m` | `FAULT_SLOW_REDIS=1` |
| `redis-cart` | internal `6379` | `128m` | Redis 7.4.2-alpine (`maxmemory 96mb`, `allkeys-lru`) |
| `productcatalogservice` | internal `3550` / `6060` | `256m` | `FAULT_CATALOG_LEAK=1`, `PPROF_PORT=6060`, `DISABLE_PROFILER=0` |
| `currencyservice` | internal `7000` | `128m` | Currency conversion (INR, USD, etc.) |
| `paymentservice` | internal `50051` | `128m` | `FAULT_PAYMENT_FAILURES=1`, `FAULT_PAYMENT_FAILURE_RATE=0.12` |
| `shippingservice` | **`127.0.0.1:8081:8081`** | `128m` | **`CHAOS_ADMIN_PORT=8081`** (`POST /admin/fault`) |
| `loadgenerator` | internal | `192m` | Locust (`USERS=7`, `RATE=1`, `MONSOON_SURGE=0` default) |
| `otel-collector` | internal `4317`, `4318`, `8889` | `256m` | `spanmetrics` (exemplars on), `servicegraph`, Prometheus exporter |
| `prometheus` | internal `9090` | `384m` | Exemplar storage enabled, 8h/512MB retention |
| `loki` | internal `3100` | `384m` | TSDB v13, 24h retention, structured metadata enabled |
| `alloy` | internal | `128m` | Docker socket log tailing for `localkart` -> Loki |
| `tempo` | internal `4317`, `3200` | `256m` | Local storage, 8h retention, `GOMEMLIMIT=192MiB` |
| `grafana` | `3000:3000` | `256m` | `admin` / `admin` (`datasources.yaml` mounted) |
| `pyroscope` *(profile: `profiling`)* | `127.0.0.1:4040:4040` | `256m` | Continuous profiling storage/UI |
| `profile-scraper` *(profile: `profiling`)* | internal | `160m` | Scrapes `productcatalogservice:6060/debug/pprof/heap` every `30s` |

> **Important:** Prometheus (`9090`), Loki (`3100`), Tempo (`3200`), and OTel Collector (`8889`) are **not** exposed to the host by default—only Grafana (`3000`), Storefront (`8080`), Pyroscope (`4040`), and `shippingservice` chaos admin (`127.0.0.1:8081`). Query Prometheus/Loki/Tempo **through Grafana** (or via `docker compose exec` / `mcp-grafana`).

---

## 3. Exact Files to Inspect

- `docker-compose.yml`
- `observability/compose/datasources.yaml`
- `observability/compose/otel-collector.yaml`
- `observability/compose/prometheus.yaml`
- `observability/compose/loki.yaml`
- `observability/compose/tempo.yaml`
- `observability/compose/config.alloy`
- `observability/compose/profiles.alloy`
- `README.md` (lines 68–84 for official `mcp-grafana` config block)

---

## 4. Prioritized 3-Hour Execution Plan

- **P0 (T+0:00 – T+1:00):**
  1. Launch stack with profiling enabled: `docker compose --profile profiling up -d`.
  2. Verify all containers are `Up` and healthy; verify datasources (`prometheus`, `loki`, `tempo`) in Grafana.
  3. Install and configure official **`mcp-grafana`** connected to `http://localhost:3000`.
  4. Prove `mcp-grafana` can list datasources, run a live PromQL query, run a live LogQL query, and fetch a Tempo trace!
- **P0 (T+1:50 – T+2:40):**
  1. Verify Member 3's 4 dashboards and Member 4's alert rules are live in Grafana (`http://localhost:3000`).
  2. Coordinate rebuilding Member 1's patched service (`docker compose --profile profiling up -d --build checkoutservice`).
  3. Run `MONSOON_SURGE=1 USERS=25 RATE=3` test and verify cross-signal recovery.
  4. Rehearse the **live second-fault triage** using `POST http://127.0.0.1:8081/admin/fault`.
- **P1 (T+2:40 – T+3:00):**
  1. Ensure the `shippingservice` live fault is reset to `{"enabled":false}` before judges arrive!
- **P2 (Optional):**
  1. Add dashboard provisioning config under `observability/compose/` (only if time remains and carefully tested) so dashboards auto-load on restart.
  2. Add Pyroscope datasource to `datasources.yaml` (test carefully first!).
  3. **AI Incident Analyst (`incident-analyst/`):** Run the isolated Node.js service using the official OpenAI SDK (Responses API) to analyze live Grafana telemetry (`Prometheus`, `Loki`, `Tempo`). Only demonstrate after all 5 mandatory deliverables and `mcp-grafana` are working.

---

## 5. Step-by-Step Commands

### A. Launch & Health Check
```powershell
# Start full stack WITH continuous profiling
docker compose --profile profiling up -d

# Wait ~30 seconds, then verify all containers
docker compose --profile profiling ps

# Verify Storefront, Grafana, Pyroscope respond
Invoke-WebRequest -UseBasicParsing http://localhost:8080 | Select-Object StatusCode
Invoke-WebRequest -UseBasicParsing http://localhost:3000/api/health | Select-Object Content
Invoke-WebRequest -UseBasicParsing http://127.0.0.1:4040/ready | Select-Object Content

# Verify Grafana datasources via API (admin:admin)
$pair = "admin:admin"
$bytes = [System.Text.Encoding]::ASCII.GetBytes($pair)
$b64 = [Convert]::ToBase64String($bytes)
Invoke-RestMethod -Uri "http://localhost:3000/api/datasources" -Headers @{ Authorization = "Basic $b64" } | Select-Object uid, name, type, url
```

### B. Grafana MCP Server (`mcp-grafana`) Setup
From `README.md` (lines 70–84), configure your MCP-compatible AI client with:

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

**Verify `mcp-grafana` works:**
1. Confirm `mcp-grafana` binary is installed and on `PATH` (check with `Get-Command mcp-grafana`; if missing, install from official Grafana `mcp-grafana` GitHub release / `go install github.com/grafana/mcp-grafana/cmd/mcp-grafana@latest`).
2. Test through your MCP client:
   - List Grafana datasources → should return `prometheus`, `loki`, `tempo`.
   - List dashboards → should return the 4 imported LocalKart dashboards.
   - Query Prometheus → check `up` or span metrics count.
   - Query Loki → `{service_name="checkoutservice"} |= "inr_total_mismatch"`.
   - Query Tempo / search traces → `resource.service.name="checkoutservice"`.
   - List firing/pending alert rules.

### C. Monsoon Order Surge Test
```powershell
$env:MONSOON_SURGE=1
$env:USERS=25
$env:RATE=3
docker compose --profile profiling up -d loadgenerator

# To return to baseline later:
$env:MONSOON_SURGE=0
$env:USERS=7
$env:RATE=1
docker compose --profile profiling up -d loadgenerator
```

### D. Live Second-Fault Rehearsal (`shippingservice`)
```powershell
# Inject live shipping failure
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8081/admin/fault" -ContentType "application/json" -Body '{"enabled":true}'

# Observe in Grafana + MCP:
#  - Dashboard 3: shippingservice.ShipOrder error rate spikes
#  - Alerting: Shipping Service Failure alert fires
#  - Loki: {service_name="shippingservice"} |= "live_shipping_failure"
#  - Tempo: failing PlaceOrder -> ShipOrder span (codes.Unavailable)

# Reset after rehearsal (MANDATORY before judging!)
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8081/admin/fault" -ContentType "application/json" -Body '{"enabled":false}'
```

### E. Optional P2 Bonus: AI Incident Analyst (`incident-analyst/`)
*(Do not prioritize over `mcp-grafana` or mandatory deliverables. Never hardcode or commit `OPENAI_API_KEY`.)*

```powershell
cd incident-analyst
npm install
$env:OPENAI_API_KEY="sk-..."
npm start
```

- **Minimal UI:** `http://localhost:3001` (click **Analyze Incident**).
- **API test:**
  ```powershell
  Invoke-RestMethod -Method Post -Uri "http://localhost:3001/api/analyze-incident" -ContentType "application/json" -Body '{"lookbackMinutes":15,"service":"all"}' | ConvertTo-Json -Depth 6
  ```
- **Rules:** Keep `OPENAI_API_KEY` in environment variables only; never redesign LocalKart's customer-facing `frontend`; AI only recommends remediation (never auto-executes fixes).

---

## 6. Final Live Demonstration Sequence (5–7 Minutes)

1. **Normal / Baseline Traffic (30s):** Open Dashboard 1 (Executive Overview) and show healthy service graph & live `MONSOON_SURGE=1` traffic.
2. **Faults Visible (60s):** Show all 5 pre-planted faults across signals:
   - Retry storm (`PlaceOrder` vs `Charge` RPS + `payment_retry` logs).
   - Silent INR mismatch (HTTP `200 OK` + `inr_total_mismatch` alert/panel).
   - Slow Redis/cart (`GetCart` ≥ 250 ms span in Tempo).
   - Memory leak (`retainCatalogRequest` heap growth in Pyroscope `http://127.0.0.1:4040`).
   - Intermittent payment failures (`processor_unavailable` in Loki).
3. **Alert Detection (30s):** Show Grafana Unified Alerting firing with links to Loki/Tempo.
4. **Trace Investigation & Root Cause (60s):** Click exemplar → Tempo waterfall → **Logs for this span** (`trace_id`) → pinpoint exact failing hop.
5. **Application Fix & Recovery Verification (60s):** Show Member 1's diff in `src/checkoutservice/main.go` and before/after drop in `inr_total_mismatch` and retry storm amplification.
6. **Live Second-Fault Triage via `mcp-grafana` (90s):** Let judges toggle (or trigger) the live fault, then ask your MCP-connected AI assistant to investigate live Prometheus, Loki, and Tempo via `mcp-grafana` and isolate the failing service + root cause in real time!

---

## 7. Common Errors & Troubleshooting

- **`productcatalogservice` OOM killed (`exit 137`):** Because `FAULT_CATALOG_LEAK=1` with `mem_limit: 256m` leaks 8 KiB/request, it can OOM after long surges. Restart it before the demo (`docker compose --profile profiling restart productcatalogservice`) — unless Member 1 patched it!
- **`mcp-grafana` auth error (401):** Confirm `GRAFANA_URL=http://localhost:3000`, `GRAFANA_USERNAME=admin`, `GRAFANA_PASSWORD=admin` (or your custom `GRAFANA_ADMIN_PASSWORD`).
- **Docker Compose port conflicts:** Check if anything else uses `3000`, `8080`, `4040`, or `8081`.
- **Old telemetry cluttering demo charts:** Narrow Grafana time picker to `Last 15 minutes` (or `docker compose down -v` **only** if you want a full clean reset — warning: wipes dashboards/alerts not exported!).

---

## 8. Deliverables & Locations

- Running `docker compose --profile profiling` stack with all services healthy.
- Working `mcp-grafana` MCP configuration connected to `http://localhost:3000`.
- Any shared provisioning/config updates in `observability/compose/` and `docker-compose.yml`.
- Rehearsed end-to-end surge test and live second-fault (`127.0.0.1:8081/admin/fault`) demo flow.

---

## 9. Dependencies & Integration Requirements

- **Coordinates Member 1:** Rebuild timing for patched containers + before/after screenshot window.
- **Receives from Member 2:** Verified metric names & TraceQL queries.
- **Receives from Member 3:** 4 live Grafana dashboards + SLO definitions.
- **Receives from Member 4:** Live Grafana alert rules, LogQL queries, Pyroscope evidence.

---

## 10. Git Commit & Completion Checklist

```powershell
git checkout -b feature/integration-mcp
# If you update observability/compose/ or docker-compose.yml, commit those changes there.
```

- [ ] All containers running cleanly under `docker compose --profile profiling up -d`.
- [ ] Grafana datasources (`prometheus`, `loki`, `tempo`) verified live.
- [ ] `mcp-grafana` connected and verified querying Prometheus, Loki, and Tempo live.
- [ ] All 4 dashboards and alert rules verified live in Grafana.
- [ ] Member 1's fix rebuilt and verified under `MONSOON_SURGE=1`.
- [ ] Live second-fault (`127.0.0.1:8081/admin/fault`) rehearsed end-to-end and **reset to `false`**.
- [ ] *(Optional P2)* AI Incident Analyst (`http://localhost:3001`) tested against live Grafana telemetry with `OPENAI_API_KEY` in env.
