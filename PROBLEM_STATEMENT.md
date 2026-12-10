# Track 1 Challenge: Monsoon Meltdown — Observe, Diagnose, Resolve (LocalKart)

## Context
It is a heavy Mumbai monsoon evening and **LocalKart** (a food and grocery delivery platform) is hit by a massive checkout surge. Latency spikes, payments fail intermittently, and orders silently break — yet customers and ops only see symptoms.

You are given a Docker Compose microservices environment (`frontend`, `checkoutservice`, `cartservice`, `redis-cart`, `productcatalogservice`, `currencyservice`, `paymentservice`, `shippingservice`, monsoon load generator) wired to the Grafana LGTM stack (`OTel Collector`, `Prometheus`, `Loki`, `Tempo`, `Grafana`, plus optional `Pyroscope` profiling profile and `k6`).

Inside the running platform are **pre-planted hidden faults**:
- Slow database / catalog lookups
- A gradual memory leak under sustained load
- Intermittent payment failures
- Retry storms amplifying downstream load
- Silent business-logic failures (HTTP `200 OK` responses with wrong or broken order behavior)

Grafana starts with empty datasources — **zero pre-built dashboards and zero alert rules**.

AI coding tools are allowed, so we expect genuine signal correlation, clean SLI/SLO engineering, verified root-cause fixes, and live triage at the judging table.

## Mandatory Deliverables (3 to 4 Hours Target)

1. **Multi-Signal Root-Cause Investigation (Metrics + Logs + Traces + Profiles):**
   - Correlate Prometheus RED metrics/exemplars, Tempo distributed waterfalls, Loki structured logs (`trace_id`), and runtime profiles (`Pyroscope` / `pprof`) to identify and prove **all pre-planted faults**.
   - Show exact evidence (trace IDs, failing hops, leaked memory profile, silent error logs) rather than guessing.

2. **SLIs, SLOs & Error Budgets (User-Journey Driven):**
   - Define measurable user-journey SLIs/SLOs (e.g., checkout availability, payment success rate, p95/p99 end-to-end checkout latency) and track error-budget consumption in Grafana.
   - Build unified Grafana war-room dashboards connecting high-level business/order health to service-level telemetry with one-click drill-downs.

3. **Actionable, Noise-Free Grafana Alerting:**
   - Configure real Grafana Unified Alerting rules (such as SLO burn-rate alerts, payment/checkout degradation, silent logic errors, and memory saturation) that avoid duplicate alert storms during cascading failures and link directly to Tempo traces and Loki logs.

4. **Mitigation & Before/After Verification:**
   - Fix or mitigate at least one root-cause fault cleanly (e.g., bounded retries/backoff, query/cache fix, memory leak patch, or logic validation) and prove measurable recovery under monsoon load (`k6` / `locust` before vs. after).

5. **Grafana MCP (`mcp-grafana`) Setup & Live Second-Fault Triage:**
   - Configure the official Grafana MCP server (`mcp-grafana`) connected to your local Grafana stack so an AI assistant can query live Prometheus, Loki, and Tempo telemetry.
   - During judging, we will trigger a **live second fault** on your running stack. You must detect it, isolate the broken service and root cause via Grafana + `mcp-grafana`, and verify impact in real time.

> **Rule:** Running `docker compose up` without correlating signals to isolate planted faults, defining SLIs/SLOs + alerts, building dashboards, and triaging the live second fault via Grafana + `mcp-grafana` will not qualify.
