# Member 3: Grafana Dashboards & SLOs

**Branch:** `feature/dashboards`  
**Primary Objective:** Build four production-quality Grafana dashboards plus measurable user-journey SLIs, SLOs, and error-budget panels—using **only verified live Prometheus metrics** confirmed with Member 2—directly in Grafana (`http://localhost:3000`) and optionally provisioned via `observability/compose/`.

---

## 1. Why This Task Matters

Track 1 requires **"SLIs, SLOs & Error Budgets (User-Journey Driven)"** and **"unified Grafana war-room dashboards connecting high-level business/order health to service-level telemetry with one-click drill-downs."** Grafana starts completely blank (`zero dashboards`). Your dashboards are the main visual centerpiece at the judging table.

---

## 2. Existing Implementation Discovered During Audit

- **Grafana:** `grafana/grafana:11.4.0` on `http://localhost:3000` (`admin` / `admin`).
- **Pre-provisioned datasources** (`observability/compose/datasources.yaml`):
  - Prometheus: `uid: prometheus` (default)
  - Loki: `uid: loki`
  - Tempo: `uid: tempo`
- **No dashboard provisioning volume exists** in `docker-compose.yml` yet (only `observability/compose/datasources.yaml` is mounted). Build dashboards directly in Grafana (`http://localhost:3000`); if you want them provisioned on container restart, coordinate with Member 5 to add a provisioning config under `observability/compose/` and mount it in `docker-compose.yml`.
- **Metrics source:** `observability/compose/otel-collector.yaml` generates span metrics (`spanmetrics` with `exemplars: { enabled: true }`) and `servicegraph` exported to Prometheus via `otel-collector:8889`.
- **Expected metric families** *(per repo `README.md` — **MUST validate exact names and labels with Member 2 before finalizing PromQL**)*:
  - `traces_span_metrics_calls_total` (or `traces_spanmetrics_calls_total`)
  - `traces_span_metrics_duration_milliseconds_bucket` (or `traces_spanmetrics_duration_milliseconds_bucket`)
  - Service graph metrics (`traces_service_graph_request_total`, etc. — validate with Member 2!)
- **Note on business/silent-logic metrics:** Application code does **not** currently expose a custom Prometheus counter for `inr_total_mismatch`. To visualize silent logic failures on your dashboards, use a **Loki** log-count panel (`sum(count_over_time({service_name="checkoutservice"} |= "inr_total_mismatch" [5m]))`) using datasource `uid: loki`!

---

## 3. Exact Files to Inspect

- `observability/compose/datasources.yaml` (datasource UIDs: `prometheus`, `loki`, `tempo`)
- `observability/compose/otel-collector.yaml`
- `docker-compose.yml` (Grafana service & volume mounts)
- `PROBLEM_STATEMENT.md`

---

## 4. SLI, SLO & Error Budget Definitions

Use a **28-day / 30-day rolling target** mathematically scaled to your **15m / 1h / 6h** hackathon view windows:

| User-Journey SLI | Definition | SLO Target | Error Budget | Measurement Signal |
| --- | --- | --- | --- | --- |
| **Checkout Availability** | Good `PlaceOrder` spans (not `STATUS_CODE_ERROR`) ÷ Total `PlaceOrder` spans | **99.0%** | **1.0%** | Span metrics on `checkoutservice` (`span_name=~".*PlaceOrder.*"`) |
| **Payment Success Rate** | Successful `Charge` spans ÷ Total `Charge` spans | **98.0%** | **2.0%** | Span metrics on `paymentservice` (`span_name=~".*Charge.*"`) |
| **Checkout Latency (p95)** | Share of `PlaceOrder` requests completing ≤ **1000 ms** (or p95 latency ≤ 1000 ms) | **95% ≤ 1000 ms** | **5.0%** | Histogram buckets on `checkoutservice` `PlaceOrder` |
| **Order Integrity (Silent Logic)** | Checkouts without `inr_total_mismatch` log ÷ Total `PlaceOrder` calls | **100.0%** | **0.0%** | Loki `inr_total_mismatch` log rate vs Prometheus `PlaceOrder` count |

**Error Budget Burn Rate Formula (replace `<METRIC>` & labels with Member 2's verified names):**
```promql
# Example: Checkout error ratio vs 1% error budget (burn rate > 1 means burning faster than allowed)
(
  sum(rate(<CALLS_METRIC>{service_name="checkoutservice", span_name=~".*PlaceOrder.*", status_code="STATUS_CODE_ERROR"}[5m]))
  /
  sum(rate(<CALLS_METRIC>{service_name="checkoutservice", span_name=~".*PlaceOrder.*"}[5m]))
) / 0.01
```

---

## 5. Four Dashboard Specifications

Use Grafana template variable `$service` (from `label_values(<CALLS_METRIC>, service_name)`) where helpful, and link panels to **Tempo** traces (via exemplars) and **Loki** logs (data links).

### Dashboard 1: Executive Application Overview (`01-executive-overview.json`)
- **Purpose:** Single-pane "war room" view for leadership/judges connecting user-journey health to faults.
- **Panels:**
  1. **Stat:** Checkout Success Rate (%) — Green ≥ 99%, Yellow 95–99%, Red < 95%.
  2. **Stat:** Payment Success Rate (%) — Green ≥ 98%, Yellow 90–98%, Red < 90%.
  3. **Stat:** Checkout p95 Latency (ms) — Green < 500, Yellow 500–1000, Red > 1000.
  4. **Stat:** Silent INR Mismatch Events (last 5m, Loki) — Green = 0, Red > 0.
  5. **Time series:** End-to-End Request Rate (RPS) by `service_name`.
  6. **Time series:** Error Rate (%) by `service_name`.
  7. **Time series:** Retry Storm Indicator (`payment_retry` log rate from Loki).
- **SRE Incident Usage:** First screen opened during a surge to immediately distinguish availability failures, latency spikes, and silent INR corruption.

### Dashboard 2: Microservice Health & RED Metrics (`02-microservice-red.json`)
- **Purpose:** Rate, Errors, Duration breakdown across all 7 instrumented services with `$service` variable.
- **Panels:**
  1. **Time series:** Request **R**ate (RPS) per service/span (`sum by (service_name) (rate(<CALLS_METRIC>{span_kind="SPAN_KIND_SERVER"}[5m]))`).
  2. **Time series:** **E**rror Rate (%) per service (`STATUS_CODE_ERROR` ÷ total).
  3. **Time series (Exemplars ON):** **D**uration p50 / p95 / p99 (`histogram_quantile(0.95, sum by (le, service_name) (rate(<DURATION_BUCKET>{span_kind="SPAN_KIND_SERVER"}[5m])))`).
  4. **Table:** Top 10 Slowest Operations (`topk(10, histogram_quantile(0.95, ...))`).
  5. **Logs panel (Loki):** Recent `WARN`/`ERROR` logs for `$service` with clickable `TraceID`.
- **SRE Incident Usage:** Pinpoints which exact microservice/RPC (`cartservice.GetCart`, `shippingservice.ShipOrder`, etc.) is driving latency or errors.

### Dashboard 3: Checkout & Payment Reliability (`03-checkout-payment.json`)
- **Purpose:** Deep dive into the critical revenue path and planted monsoon faults.
- **Panels:**
  1. **Time series:** `checkoutservice.PlaceOrder` vs `paymentservice.Charge` RPS (visually exposes **retry storm amplification** when `Charge` RPS > `PlaceOrder` RPS!).
  2. **Time series:** `paymentservice.Charge` error rate (%) + `processor_unavailable` log rate (Loki).
  3. **Time series:** `cartservice.GetCart` p95 latency (highlights the 250 ms `FAULT_SLOW_REDIS` delay).
  4. **Time series:** `shippingservice.ShipOrder` error rate (%) (catches the **live second fault** during judging!).
  5. **Logs panel (Loki):** Filtered `checkoutservice` + `paymentservice` fault logs (`payment_retry|inr_total_mismatch|processor_unavailable`).
- **SRE Incident Usage:** Used to correlate checkout failures, prove retry storm amplification before fix, and prove recovery after Member 1's fix.

### Dashboard 4: SLO & Error Budget Overview (`04-slo-error-budget.json`)
- **Purpose:** Track SLI compliance, remaining error budget, and burn rate.
- **Panels:**
  1. **Gauge:** Checkout Availability SLI vs 99.0% target.
  2. **Gauge:** Payment Success SLI vs 98.0% target.
  3. **Stat:** Checkout Error Budget Remaining (%) over selected range.
  4. **Time series:** Short-window (5m) vs Long-window (30m) Burn Rate with horizontal threshold lines at `1x` (warning) and `14.4x` (critical page).
  5. **Time series:** Checkout p95 latency vs 1000 ms SLO line.
- **SRE Incident Usage:** Tells responders immediately whether an incident threatens the SLO budget or is minor background noise.

---

## 6. Prioritized 3-Hour Execution Plan

- **P0 (T+0:35 – T+1:30):**
  - Wait for Member 2's verified metric/label names (T+0:35).
  - Build and save **Dashboard 1** (Executive Overview), **Dashboard 2** (RED Metrics), and **Dashboard 3** (Checkout & Payment Reliability) in Grafana (`http://localhost:3000`).
- **P1 (T+1:30 – T+2:00):**
  - Build **Dashboard 4** (SLO & Error Budget Overview) in Grafana.
  - Enable **Exemplars** on latency panels and add a drill-down data link to Explore → Tempo.
- **P2 (Optional):**
  - Coordinate with Member 5 to provision the 4 dashboards in `observability/compose/` and mount them in `docker-compose.yml`.
  - Add Service Graph / Node Graph panel on Dashboard 1 or 2.

---

## 7. Step-by-Step Build & Export Procedure

1. Open Grafana at `http://localhost:3000` (`admin` / `admin`).
2. Create folder **LocalKart - Monsoon Meltdown**.
3. Create each dashboard using `uid: prometheus` and `uid: loki`.
4. Test every PromQL query in **Explore** first — confirm non-empty series and sensible units (`percentunit` / `ms` / `reqps`).
5. For each panel, set **No value** gracefully (e.g., `0` for Loki error counts when clean) so healthy states don't show `No data`.
6. Save each dashboard directly in Grafana (`http://localhost:3000`) under folder **LocalKart - Monsoon Meltdown**. (If provisioning via `observability/compose/` with Member 5, place exported JSONs in the mounted provisioning directory.)

---

## 8. Common Errors & Troubleshooting

- **`No data` on PromQL panels:** Double-check metric prefix (`traces_span_metrics_` vs `traces_spanmetrics_`) and exact label names (`service_name` vs `service`, `status_code` values like `STATUS_CODE_ERROR` vs `ERROR`) against Member 2's verified list.
- **NaN on error rate division:** When error count is `0`, `0 / 0` or missing series causes `No data`. Use `or vector(0)` on the numerator.
- **Histogram quantile returns wrong units:** Check whether bucket metric ends in `_milliseconds_bucket` (set unit to `ms`) or `_seconds_bucket` (set unit to `s`).
- **Loki metric query slow or empty:** Keep window `[5m]`, use exact label `{service_name="checkoutservice"}` from `observability/compose/config.alloy`.

---

## 9. Deliverables & Locations

- 4 live Grafana dashboards (`01-executive-overview`, `02-microservice-red`, `03-checkout-payment`, `04-slo-error-budget`) in Grafana (`http://localhost:3000`), optionally provisioned under `observability/compose/` + `docker-compose.yml`.

---

## 10. Dependencies & Integration Requirements

- **Depends on Member 2 (T+0:35):** Exact live Prometheus metric & label names before finalizing PromQL.
- **Coordinates with Member 4:** Align SLI thresholds and error-rate expressions so alerts and dashboard thresholds match.
- **Hands off to Member 5 (T+1:50):** Confirm all 4 dashboards are live in Grafana and ready for the final demo walkthrough.

---

## 11. Git Commit & Completion Checklist

```powershell
git checkout -b feature/dashboards
# If provisioning dashboards in observability/compose/ and docker-compose.yml, commit those changes there.
```

- [ ] All PromQL uses verified live metric names from Member 2 (no invented metrics).
- [ ] 4 dashboards built and verified live against traffic in Grafana (`http://localhost:3000`).
- [ ] Silent INR mismatch (`inr_total_mismatch`) visible via Loki log-count panel.
- [ ] Latency panels have exemplars enabled for one-click Tempo drill-down.
- [ ] Verified with Member 5 for the final demo.
