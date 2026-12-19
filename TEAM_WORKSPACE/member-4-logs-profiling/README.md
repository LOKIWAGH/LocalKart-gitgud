# Member 4: Logs, Pyroscope Profiling & Alerting

**Branch:** `feature/logs-profiling`  
**Primary Objective:** Analyze Loki structured logs (`WARN`/`ERROR` patterns + `trace_id` correlation), validate Pyroscope continuous heap profiling for the `productcatalogservice` memory leak, and configure actionable, noise-free Grafana Unified Alerting rules linked to Tempo traces and Loki logs.

---

## 1. Why This Task Matters

Track 1 judges look for:
1. **Multi-signal proof** including Loki logs (`trace_id`) and runtime memory profiles (`Pyroscope` / `pprof`).
2. **Actionable, noise-free Grafana Unified Alerting** rules covering checkout/payment degradation, silent logic errors, retry storms, and memory growth—that avoid alert storms and link directly to traces/logs.

---

## 2. Existing Implementation Discovered During Audit

### Loki Log Ingestion
- **Alloy** (`observability/compose/config.alloy`): Discovers Docker containers matching compose project `localkart`, adds labels `service_name` (from `com.docker.compose.service`) and `job="docker"`, and pushes to `http://loki:3100/loki/api/v1/push`.
- **Loki** (`observability/compose/loki.yaml`): `v3.3.2`, TSDB v13, `allow_structured_metadata: true`, 24h retention.
- **Grafana Derived Fields** (`observability/compose/datasources.yaml`):
  - `TraceID`: `"trace_id"\s*:\s*"([a-f0-9]{32})"` -> `tempo`
  - `TraceIDText`: `trace_id=([a-f0-9]{32})` -> `tempo`

### Known Fault Log Patterns (Verified in Source)
| Fault | `service_name` | Level | Exact JSON Fields / Message | Source File |
| --- | --- | --- | --- | --- |
| Retry storm | `checkoutservice` | `warning` | `"fault":"payment_retry"`, `"attempt": N`, `"message":"charge failed: ..."` | `src/checkoutservice/main.go` L438 |
| Silent INR mismatch | `checkoutservice` | `warning` | `"fault":"inr_total_mismatch"`, `"charged_units": ...`, `"currency_code":"INR"`, `"message":"checkout total adjusted"` | `src/checkoutservice/main.go` L298 |
| Payment failure | `paymentservice` | `warn` | `"fault":"processor_unavailable"`, `"currency_code": ...`, `"message":"Payment processor temporarily unavailable"` | `src/paymentservice/charge.js` L78 |
| Live shipping fault (judging) | `shippingservice` | `warning` | `"fault":"live_shipping_failure"`, `"message":"shipping unavailable"` | `src/shippingservice/main.go` L189 |
| Checkout failed (cascading) | `checkoutservice` | `error` | `"[PlaceOrder] failed to charge card: ..."` / `"[PlaceOrder] shipping error: ..."` | `src/checkoutservice/main.go` L303, L310 |

### Pyroscope & `pprof` Profiling
- **Only enabled with `--profile profiling`**.
- **Pyroscope UI:** `http://127.0.0.1:4040` (`grafana/pyroscope:1.10.0`).
- **Scraper:** `profile-scraper` (`observability/compose/profiles.alloy`) scrapes `productcatalogservice:6060/debug/pprof/heap` every `30s` with `service_name="productcatalogservice"`.
  - **Audit finding:** `profile.memory` is **enabled**; `profile.process_cpu`, `profile.goroutine`, `profile.block`, and `profile.mutex` are all **`enabled = false`**.
- **Datasource gap:** Pyroscope is **NOT** configured in `observability/compose/datasources.yaml` yet. Use `http://127.0.0.1:4040` directly (or ask Member 5 whether to add a Pyroscope datasource).
- **Expected leak signature:** `retainCatalogRequest` in `src/productcatalogservice/product_catalog.go` L41–48 allocates `make([]byte, 8192)` on every `ListProducts` and `GetProduct` call (`mem_limit: 256m`).

> **Note on Prometheus memory metrics:** `prometheus.yaml` does **not** scrape `cAdvisor` or `node_exporter`. **Do NOT create an alert on `container_memory_usage_bytes` unless you verify it exists in Prometheus!** Check if `go_memstats_*` or `process_resident_memory_bytes` exist on `otel-collector` / `tempo` / `loki`—if `productcatalogservice` memory isn't in Prometheus, alert on its Go leak via `pprof` evidence + check whether a Loki/metric signal is available (document honestly!).

---

## 3. Exact Files to Inspect

- `observability/compose/config.alloy`
- `observability/compose/loki.yaml`
- `observability/compose/profiles.alloy`
- `observability/compose/pyroscope.yaml`
- `observability/compose/datasources.yaml`
- `src/productcatalogservice/product_catalog.go` & `src/productcatalogservice/server.go`
- `src/checkoutservice/main.go`
- `src/paymentservice/charge.js`
- `src/shippingservice/main.go`

---

## 4. Validated LogQL Queries

Test every query in **Grafana → Explore → Loki** first:

```logql
# 1. All WARN/ERROR logs across LocalKart
{job="docker"} | json | severity=~"warn|warning|error|ERROR|WARN"

# 2. Retry storm events in checkoutservice
{service_name="checkoutservice"} |= "payment_retry" | json

# 3. Retry storm rate (per minute)
sum(count_over_time({service_name="checkoutservice"} |= "payment_retry" [1m]))

# 4. Silent INR business-logic mismatches (HTTP 200 OK bugs!)
{service_name="checkoutservice"} |= "inr_total_mismatch" | json

# 5. Intermittent payment processor failures
{service_name="paymentservice"} |= "processor_unavailable" | json

# 6. Live second-fault detection (shippingservice chaos hook)
{service_name="shippingservice"} |= "live_shipping_failure" | json

# 7. Trace-ID lookup across ALL services (replace <TRACE_ID>)
{job="docker"} |= "<TRACE_ID>"

# 8. Count errors/warnings grouped by service
sum by (service_name) (count_over_time({job="docker"} | json | severity=~"warn|warning|error|ERROR|WARN" [5m]))
```

---

## 5. Grafana Unified Alerting Rules (Configure in Grafana UI / `observability/compose/`)

**Important:** Verify exact Prometheus metric names (`<CALLS_METRIC>`, `<DURATION_BUCKET>`) with Member 2 before creating metric-based alerts! Use **Grafana → Alerting → Alert rules** (creates real Unified Alerting rules without needing to restart Prometheus).

| Alert Name | Datasource | Expression | Threshold & `for` | Severity | Summary & Response |
| --- | --- | --- | --- | --- | --- |
| **Checkout Latency Degradation** | Prometheus | `histogram_quantile(0.95, sum by (le) (rate(<DURATION_BUCKET>{service_name="checkoutservice", span_name=~".*PlaceOrder.*"}[5m])))` | `> 1000` ms for `2m` | `warning` | Checkout p95 latency breached 1s SLO. Inspect Tempo `PlaceOrder` waterfall for slow `cartservice.GetCart` or retries. |
| **Payment Failure Rate High** | Prometheus | `sum(rate(<CALLS_METRIC>{service_name="paymentservice", status_code="STATUS_CODE_ERROR"}[5m])) / sum(rate(<CALLS_METRIC>{service_name="paymentservice"}[5m]))` | `> 0.05` (5%) for `2m` | `critical` | Payment failure rate above 5%. Check Loki `{service_name="paymentservice"} \|= "processor_unavailable"` and Tempo error spans. |
| **Checkout Retry Storm** | Loki | `sum(count_over_time({service_name="checkoutservice"} |= "payment_retry" [2m]))` | `> 5` for `1m` | `warning` | Amplified payment retries detected in `checkoutservice`. Check `FAULT_RETRY_STORM` / backoff logic and downstream `paymentservice` errors. |
| **Silent INR Business Logic Mismatch** | Loki | `sum(count_over_time({service_name="checkoutservice"} |= "inr_total_mismatch" [2m]))` | `> 0` for `1m` | `critical` | Orders returning HTTP 200 OK with altered INR totals! Inspect `src/checkoutservice/main.go` `PlaceOrder`. |
| **Shipping Service Failure (Live Fault)** | Prometheus | `sum(rate(<CALLS_METRIC>{service_name="shippingservice", status_code="STATUS_CODE_ERROR"}[2m]))` | `> 0.05` for `1m` | `critical` | `ShipOrder` failing (also check Loki `live_shipping_failure`). Verify `shippingservice` health and chaos admin toggle. |
| **Catalog Memory Growth (Conditional)** | Prometheus / Manual | Verify first if `container_memory_*` or `go_memstats_*` exists for `productcatalogservice`. If **not** present in Prometheus, **do not fabricate a broken alert**—document the gap and optionally alert on `productcatalogservice` OOM/restart logs in Loki or `pprof` check runbook. | N/A until verified | `warning` | Check Pyroscope `http://127.0.0.1:4040` for `retainCatalogRequest` heap growth (`product_catalog.go`). |

### Avoiding Alert Storms
- Set **Notification Policy** grouping by `alertname`, `service_name`.
- Add annotation links on every alert pointing directly to:
  - Grafana Explore → Loki (`{service_name="{{ $labels.service_name }}"}`)
  - Grafana Explore → Tempo (`{ resource.service.name="{{ $labels.service_name }}" && status=error }`)
- **Do NOT** alert separately on every downstream symptom when `paymentservice` is already `critical`—use labels (`team="localkart"`, `severity`) and document a clear inhibition/grouping strategy.

---

## 6. Prioritized 3-Hour Execution Plan

- **P0 (T+0:20 – T+1:30):**
  1. Run all LogQL queries in Grafana Explore → Loki; confirm `trace_id` derived field jumps to Tempo.
  2. Open Pyroscope (`http://127.0.0.1:4040`), select `productcatalogservice` / `memory` (`alloc_space` / `inuse_space`), verify `retainCatalogRequest` grows over time.
  3. Wait for Member 2's metric contract, then create the 5 working Grafana Unified Alerting rules above.
  4. Verify at least 2 alerts actually transition to **`Firing`** under active faults!
- **P1 (T+1:30 – T+2:00):**
  1. Verify alert notification grouping and Tempo/Loki annotation links work cleanly.
  2. Share validated LogQL queries and alert test procedure with Member 5 for the live demo.
- **P2 (Optional):**
  1. Compare `docker stats --no-stream localkart-productcatalogservice-1` at two timestamps (5–10 min apart) under `MONSOON_SURGE=1` to quantify leak rate (MB/min).
  2. Coordinate with Member 5 if adding `profile.process_cpu { enabled = true }` to `observability/compose/profiles.alloy` (requires restarting `profile-scraper`).

---

## 7. Step-by-Step Commands

```powershell
# 1. Verify Alloy & Loki are running and ingesting logs
docker compose logs --tail 20 alloy
docker compose exec loki wget -qO- 'http://localhost:3100/ready'

# 2. Verify Pyroscope & profile-scraper (requires --profile profiling)
docker compose --profile profiling ps pyroscope profile-scraper
docker compose exec productcatalogservice wget -qO- 'http://localhost:6060/debug/pprof/' | Select-Object -First 20

# 3. Measure productcatalogservice memory growth snapshot
docker stats --no-stream --format "table {{.Name}}\t{{.MemUsage}}\t{{.MemPerc}}"

# 4. Trigger & verify live shipping alert (coordinate with Member 5!)
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8081/admin/fault" -ContentType "application/json" -Body '{"enabled":true}'
# Verify alert fires in Grafana -> Alerting, then DISABLE it:
Invoke-RestMethod -Method Post -Uri "http://127.0.0.1:8081/admin/fault" -ContentType "application/json" -Body '{"enabled":false}'
```

---

## 8. Common Errors & Troubleshooting

- **Pyroscope UI unreachable (`127.0.0.1:4040`):** Stack was started without `--profile profiling`. Ask Member 5 to run `docker compose --profile profiling up -d`.
- **Pyroscope shows `No data` initially:** `profiles.alloy` scrapes every `30s`. Wait ~60 seconds after startup and refresh.
- **Loki query returns no logs for `paymentservice` or `currencyservice`:** Verify Pino JSON format uses `"severity"` (confirmed in `logger.js` and `server.js`). Note: Pino may emit `"warn"` whereas Logrus emits `"warning"` — always use `severity=~"warn|warning|error|ERROR|WARN"`.
- **Alert stuck in `Pending`:** Wait for the `for` duration (e.g., `1m` or `2m`) or shorten temporarily during testing.
- **Loki alert fails with "non-instant query":** Use `count_over_time(... [2m])` wrapped in `sum(...)` (an instant metric query) in Grafana Alerting.

---

## 9. Deliverables & Locations

- Live Grafana Unified Alerting rules in Grafana (`http://localhost:3000/alerting/list`) — optionally provisioned in `observability/compose/` with Member 5.
- Validated LogQL queries and Pyroscope heap profile evidence (`http://127.0.0.1:4040`) ready for the live demo.

---

## 10. Dependencies & Integration Requirements

- **Depends on Member 2 (T+0:35):** Exact Prometheus metric names for latency/payment/shipping alerts.
- **Coordinates with Member 3:** Share Loki `inr_total_mismatch` and `payment_retry` queries and align SLO/alert thresholds.
- **Coordinates with Member 5:** Provide alert test procedure (especially `shippingservice` live fault) for the final demo runbook.

---

## 11. Git Commit & Completion Checklist

```powershell
git checkout -b feature/logs-profiling
# If you modify observability/compose/profiles.alloy or add alert provisioning in observability/compose/, commit those changes there.
```

- [ ] Validated LogQL queries for retry storm, INR mismatch, payment failures, and live shipping fault.
- [ ] Confirmed `trace_id` log-to-trace jump works in Grafana.
- [ ] Captured Pyroscope heap profile evidence showing `retainCatalogRequest` leak.
- [ ] Configured and verified ≥ 4 real Grafana Unified Alerting rules (at least 2 confirmed `Firing`).
- [ ] Zero alerts reference nonexistent metrics (documented missing container memory metric gap honestly).
- [ ] Verified with Member 5 for the final demo.
