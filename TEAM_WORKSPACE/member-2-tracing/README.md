# Member 2: OpenTelemetry & Distributed Tracing

**Branch:** `feature/tracing`  
**Primary Objective:** Audit and verify end-to-end distributed tracing across all LocalKart services, validate Tempo waterfalls, Prometheus span metrics with exemplars, service graphs, and trace-to-log correlation—and immediately publish the verified metric contract to Members 3 and 4.

---

## 1. Why This Task Matters

Members 3 (Dashboards/SLOs) and 4 (Alerts) **cannot guess metric names**. Your P0 audit locks down the exact Prometheus metric names, labels, exemplar fields, and TraceQL queries emitted by `otel-collector` so the whole team builds real, working dashboards and alerts with zero guesswork.

---

## 2. Existing Implementation Discovered During Audit

**Do NOT duplicate already-working instrumentation.** Here is the exact state found in the repo:

| Service | Language | OTel Tracing Status | Propagator / Handler | Trace ID in Logs? |
| --- | --- | --- | --- | --- |
| `frontend` | Go | Enabled (`ENABLE_TRACING=1`), `initTracing()` in `src/frontend/main.go` L166–224 | `otelhttp.NewHandler`, `otelgrpc.NewClientHandler`, W3C TraceContext + Baggage | **Yes** — `src/frontend/middleware.go` L70–75 (`trace_id`, `span_id`) |
| `checkoutservice` | Go | Enabled (`ENABLE_TRACING=1`), `initTracing()` in `src/checkoutservice/main.go` L153–210 | `otelgrpc.NewServerHandler`, `otelgrpc.NewClientHandler`, W3C TraceContext + Baggage | **Yes** — `logWithTrace(ctx)` |
| `productcatalogservice` | Go | Enabled (`ENABLE_TRACING=1`), `initTracing()` in `src/productcatalogservice/server.go` L168–224 | `otelgrpc.NewServerHandler`, `otelgrpc.NewClientHandler`, W3C TraceContext + Baggage | **Yes** — `logWithTrace(ctx)` L226–235 |
| `shippingservice` | Go | Enabled (`ENABLE_TRACING=1`), `initTracing()` in `src/shippingservice/main.go` L206+ | `otelgrpc.NewServerHandler`, W3C TraceContext + Baggage | **Yes** — `logWithTrace(ctx)` |
| `currencyservice` | Node.js | Enabled (`ENABLE_TRACING=1`), `NodeSDK` + `GrpcInstrumentation` in `src/currencyservice/server.js` L54–97 | `@opentelemetry/instrumentation-grpc` | **Yes** — Pino `mixin()` L27–36 (`trace_id`, `span_id`) |
| `paymentservice` | Node.js | Enabled (`ENABLE_TRACING=1`), `NodeSDK` + `GrpcInstrumentation` in `src/paymentservice/index.js` L36–76 | `@opentelemetry/instrumentation-grpc` | **Yes** — Pino `mixin()` in `src/paymentservice/logger.js` L28–37 (`trace_id`, `span_id`) |
| `cartservice` | .NET | Enabled (`ENABLE_TRACING=1`) in `src/cartservice/src/Startup.cs` L62–69 | `AddAspNetCoreInstrumentation()` + `AddOtlpExporter()` | **GAP: No structured JSON `trace_id` logging verified** (check live logs in Loki) |

### Collector & Backend Pipeline (`observability/compose/`)
- **`otel-collector.yaml`**:
  - Receivers: OTLP gRPC (`0.0.0.0:4317`), HTTP (`0.0.0.0:4318`).
  - Connectors: `spanmetrics` (`exemplars: { enabled: true }`) and `servicegraph: {}`.
  - Exporters: `otlp/tempo` (`tempo:4317`), `prometheus` (`0.0.0.0:8889`, `enable_open_metrics: true`), `otlphttp/loki` (`http://loki:3100/otlp`).
  - Pipelines: `traces` -> `[otlp/tempo, spanmetrics, servicegraph]`, `metrics` -> `[prometheus]`, `logs` -> `[otlphttp/loki]`.
- **`prometheus.yaml`**: Scrapes `otel-collector:8889`, `localhost:9090`, `tempo:3200`, `loki:3100`.
- **`docker-compose.yml`**: Prometheus runs with `--enable-feature=exemplar-storage`.
- **`datasources.yaml`**:
  - Prometheus `exemplarTraceIdDestinations`: `trace_id` and `traceID` -> `tempo`.
  - Loki `derivedFields`: `"trace_id"\s*:\s*"([a-f0-9]{32})"` and `trace_id=([a-f0-9]{32})` -> `tempo`.
  - Tempo `tracesToLogsV2`: `datasourceUid: loki`, `filterByTraceID: true`, `filterBySpanID: true`. `tracesToMetrics` & `serviceMap` -> `prometheus`.

### Confirmed Gaps & Risks to Document/Verify
1. **`cartservice` Redis spans missing:** `src/cartservice/src/Startup.cs` L62–69 registers `AddAspNetCoreInstrumentation()` only—no `StackExchange.Redis` instrumentation, so the 250 ms `Task.Delay(250)` in `RedisCartStore.cs` appears inside the `GetCart` server span rather than as a distinct Redis child span.
2. **Sensitive data (PII) in logs:**
   - `src/checkoutservice/main.go` L326–330 logs `"email": req.Email` in plaintext on order placement.
   - `src/paymentservice/charge.js` L82–83 logs `cardType` and last 4 digits of card number (`cardNumber.substr(-4)`).
   - Check Tempo span attributes to confirm no full credit card numbers or emails appear on spans.
3. **Exact metric name verification (CRITICAL):** `README.md` mentions `traces_span_metrics_calls_total` and `traces_span_metrics_duration_milliseconds_bucket`. Verify in live Prometheus whether the `0.114.0` collector emits those exact names (or `traces_spanmetrics_*` without underscore). Share the **exact** live names and label names with Members 3 & 4 at **T+0:35**.
4. **Service Graph edges:** Verify `traces_service_graph_request_total` (or exact live name) populates in Tempo → Service Graph tab and Prometheus.

---

## 3. Exact Files to Inspect

- `observability/compose/otel-collector.yaml`
- `observability/compose/tempo.yaml`
- `observability/compose/datasources.yaml`
- `observability/compose/prometheus.yaml`
- `src/frontend/main.go` & `src/frontend/middleware.go`
- `src/checkoutservice/main.go`
- `src/cartservice/src/Startup.cs` & `src/cartservice/src/cartstore/RedisCartStore.cs`
- `src/productcatalogservice/server.go`
- `src/paymentservice/index.js`, `src/paymentservice/logger.js`, `src/paymentservice/charge.js`
- `src/currencyservice/server.js`
- `src/shippingservice/main.go`

---

## 4. Prioritized 3-Hour Execution Plan

- **P0 (T+0:15 – T+0:55):**
  1. Query live Prometheus (`http://localhost:9090` or Grafana Explore) to list **all** `traces_*` metric names and labels.
  2. Immediately share the verified metric names & label names with **Members 3 & 4**.
  3. In Grafana → Explore → Tempo, validate a complete end-to-end `POST /cart/checkout` trace waterfall spanning `frontend` → `checkoutservice` → `cartservice`, `productcatalogservice`, `currencyservice`, `shippingservice`, `paymentservice`.
  4. Verify exemplar diamonds appear on Prometheus latency histograms and click straight into Tempo.
  5. Verify **trace-to-log** (`Logs for this span`) and **log-to-trace** (`TraceID` derived field in Loki).
  6. Record at least 2 real fault trace IDs (1 slow `GetCart` ~250 ms+, 1 payment retry storm with multiple `Charge` spans) for the team demo.
- **P1 (T+0:55 – T+1:45):**
  1. Verify Tempo **Service Graph** shows edges between all microservices.
  2. Check spans for sensitive data (card numbers, CVV, emails) and document findings.
  3. Share working TraceQL + exemplar PromQL queries with Members 3, 4, and 5.
- **P2 (Optional):**
  1. Check `cartservice` logs in Loki and document whether adding `AddStackExchangeRedisInstrumentation()` or JSON trace-ID logging is worth a follow-up (do **not** break the running stack mid-hackathon unless coordinated with Member 5).

---

## 5. Step-by-Step Verification Commands & Queries

```powershell
# 1. Verify OTel Collector is healthy and emitting spanmetrics / servicegraph
docker compose logs --tail 30 otel-collector

# 2. Verify live Prometheus metric names (via container or port-forward if needed)
docker compose exec prometheus wget -qO- 'http://localhost:9090/api/v1/label/__name__/values'

# 3. Check raw OpenMetrics output from otel-collector:8889 (confirm exemplars present)
docker compose exec otel-collector wget -qO- 'http://localhost:8889/metrics' | Select-String "traces_" | Select-Object -First 40

# 4. Verify Tempo readiness
docker compose exec tempo wget -qO- 'http://localhost:3200/ready'
```

### Grafana Explore — TraceQL Queries to Validate
*(Test in Grafana → Explore → Tempo → TraceQL)*

```traceql
# Find slow checkout traces (> 500ms)
{ resource.service.name="checkoutservice" && name=~".*PlaceOrder.*" && duration > 500ms }

# Find payment error / retry traces
{ resource.service.name="paymentservice" && status=error }

# Find slow cart lookups (should catch 250ms FAULT_SLOW_REDIS delay)
{ resource.service.name="cartservice" && duration > 200ms }

# Find traces spanning frontend -> paymentservice
{ resource.service.name="frontend" } >> { resource.service.name="paymentservice" }
```

### Grafana Explore — Exemplar PromQL Verification
*(Requires live verification of metric prefix `traces_span_metrics_` vs `traces_spanmetrics_`. Enable **Exemplars** toggle in Grafana query options.)*

```promql
# Example p95 latency with exemplars (replace metric name if live prefix differs)
histogram_quantile(0.95, sum by (le, service_name) (rate(traces_span_metrics_duration_milliseconds_bucket{span_kind="SPAN_KIND_SERVER"}[5m])))
```

---

## 6. Expected Outputs & Verification Criteria

- End-to-end checkout trace in Tempo displays **all 7 app services** (`frontend`, `checkoutservice`, `cartservice`, `productcatalogservice`, `currencyservice`, `shippingservice`, `paymentservice`) under **one** `trace_id`.
- Retry storm trace shows **up to 4** `paymentservice.Charge` child spans under one `PlaceOrder` parent span.
- `GetCart` span shows **≥ 250 ms** duration due to `FAULT_SLOW_REDIS`.
- Clicking a Prometheus exemplar opens the exact Tempo trace.
- Clicking **Logs for this span** in Tempo opens matching Loki logs filtered by `trace_id`.
- Zero full credit card numbers or CVVs exposed in Tempo span attributes.

---

## 7. Common Errors & Troubleshooting

- **No metrics in Prometheus with `traces_span_metrics_*`:** Check the actual metric prefix emitted by `otel-collector-contrib:0.114.0` using the `label/__name__/values` command above (recent versions may emit `traces_spanmetrics_*` without the underscore between `span` and `metrics` and labels like `service_name` vs `service`).
- **Exemplar diamonds missing in Grafana:** Confirm Grafana query options have **Exemplars** turned on, and that `otel-collector` has `enable_open_metrics: true` (confirmed present).
- **`Logs for this span` returns empty:** Check `service_name` label in Loki vs Tempo `resource.service.name`, and verify `cartservice` emits JSON `trace_id` (known potential gap).
- **Tempo `ready` fails or slow:** Give Tempo ~20s after startup; check `GOMEMLIMIT: 192MiB` / `mem_limit: 256m` for OOM restarts.

---

## 8. Deliverables & Locations

- Verified metric & label contract + TraceQL/exemplar queries shared with Members 3, 4, and 5.
- Any OTel collector / datasource adjustments (if needed) in `observability/compose/otel-collector.yaml` or `observability/compose/datasources.yaml` (coordinated with Member 5).
- Live trace evidence (fault trace IDs, waterfall, service graph, exemplar jump, PII audit) ready in Grafana for judging.

---

## 9. Dependencies & Integration Requirements

- **Unblocks Member 3 & Member 4:** Post exact Prometheus metric & label names by **T+0:35**.
- **Supports Member 1:** Provide a "before" `PlaceOrder` trace ID showing retry storm / slow cart so Member 1 can compare "after".
- **Supports Member 5:** Provide 2–3 working TraceQL queries for the final live demo runbook.

---

## 10. Git Commit & Completion Checklist

```powershell
git checkout -b feature/tracing
# If you make any config/code fixes (coordinated with Member 5), commit them in observability/compose/ or src/
```

- [ ] Verified exact live Prometheus `traces_*` metric & label names and shared with M3 & M4.
- [ ] Validated full checkout waterfall across all 7 microservices in Tempo.
- [ ] Saved real trace IDs for slow `GetCart` and `paymentservice` retry storm.
- [ ] Verified Prometheus exemplar → Tempo jump works.
- [ ] Verified Tempo → Loki (`trace_id`) and Loki → Tempo (`TraceID`) links.
- [ ] Verified Service Graph edges and audited span attributes/logs for PII.
- [ ] Documented `cartservice` Redis span gap and `email`/card-last4 log findings.
