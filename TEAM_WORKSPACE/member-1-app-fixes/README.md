# Member 1: Application Debugging & Root-Cause Fixes

**Branch:** `feature/app-fixes`  
**Primary Objective:** Investigate all five pre-planted application faults in `src/`, document exact root causes with reproducible evidence, implement at least one clean genuine fix (P0) inside `src/`, and produce before/after regression evidence under monsoon load.

---

## 1. Why This Task Matters

Hackathon judges explicitly require **"Mitigation & Before/After Verification"**: fixing or mitigating at least one root-cause fault cleanly and proving measurable recovery under monsoon load (`MONSOON_SURGE=1`). Simply flipping `FAULT_*` environment variables to `"0"` in `docker-compose.yml` is a configuration toggle, **not** a code fix—you should patch the actual application code in `src/` while keeping environment compatibility intact.

---

## 2. Existing Faults Discovered During Audit

Every fault below was verified directly in the repository source code and `docker-compose.yml`:

| # | Fault | Priority to Fix | Exact File & Lines | Env Var in `docker-compose.yml` |
| --- | --- | --- | --- | --- |
| 1 | **Checkout retry storm** | **P0** | `src/checkoutservice/main.go` L426–444 (`chargeCard`) | `FAULT_RETRY_STORM: "1"` |
| 2 | **Silent INR total mismatch** | **P0** | `src/checkoutservice/main.go` L295–299 (`PlaceOrder`) | `FAULT_INR_TOTAL: "1"` |
| 3 | **Catalog memory leak** | **P0 / P1** | `src/productcatalogservice/product_catalog.go` L36–48, L60, L72 | `FAULT_CATALOG_LEAK: "1"` |
| 4 | **Slow Redis / cart lookup** | **P1** | `src/cartservice/src/cartstore/RedisCartStore.cs` L81–106 (`GetCartAsync`) | `FAULT_SLOW_REDIS: "1"` |
| 5 | **Intermittent payment failures** | **P1 (Document / Optional fix)** | `src/paymentservice/charge.js` L19–20, L75–80 (`charge`) | `FAULT_PAYMENT_FAILURES: "1"`, `FAULT_PAYMENT_FAILURE_RATE: "0.12"` |

> **Do NOT touch:** `src/shippingservice/main.go` L71–99 (`CHAOS_ADMIN_PORT` `/admin/fault`). Judges use that endpoint to inject the **live second fault** during evaluation.

---

## 3. Exact Fault Analysis & Fix Guide

### Fault 1: Checkout Retry Storm (`checkoutservice`)
- **File:** `src/checkoutservice/main.go` lines 426–444 (`func (cs *checkoutService) chargeCard`).
- **Faulty behavior:** When `FAULT_RETRY_STORM == "1"`, `attempts` is set to `4`. The loop calls `client.Charge(ctx, request)` back-to-back with **zero delay, zero backoff, zero jitter**, and retries regardless of gRPC status code (even non-retryable client errors like `InvalidArgument`!). Logs:
  ```json
  {"attempt": 1, "fault": "payment_retry", "severity": "warning", "message": "charge failed: ..."}
  ```
- **Why it hurts:** Combined with the ~12% failure rate in `paymentservice`, every transient error amplifies downstream load on `paymentservice` up to 4x, inflating checkout latency and causing retry storms during traffic surges.
- **How to reproduce:** Run `MONSOON_SURGE=1` and check `checkoutservice` logs for `payment_retry`, or inspect a failing `PlaceOrder` trace in Tempo showing multiple sequential `Charge` spans.
- **Expected behavior:** Bounded retries (e.g., max 2 retries = 3 total attempts or max 2 attempts) with exponential backoff + jitter, respecting `ctx.Done()`, and **only** retrying transient codes (`codes.Unavailable`, `codes.DeadlineExceeded`).
- **Recommended code fix (in `src/checkoutservice/main.go`):**
  1. Import `math/rand` and check `status.Code(err)` so only `codes.Unavailable` and `codes.DeadlineExceeded` are retried.
  2. Cap attempts reasonably (e.g., `maxAttempts := 2` or `3`) and add bounded backoff with jitter (`time.NewTimer` selecting on `ctx.Done()`).
  3. Keep `logWithTrace(ctx).WithFields(...)` logging intact so alerts/dashboards can still observe retry events and prove the drop after the fix!
  4. **Bonus safety:** Do not retry forever; fail fast if `ctx.Err() != nil`.

### Fault 2: Silent INR Total Business-Logic Mismatch (`checkoutservice`)
- **File:** `src/checkoutservice/main.go` lines 295–299 (`func (cs *checkoutService) PlaceOrder`).
- **Faulty behavior:**
  ```go
  if req.UserCurrency == "INR" && os.Getenv("FAULT_INR_TOTAL") == "1" {
      // A small fee discrepancy intentionally remains visible in the charged amount.
      total.Units++
      tlog.WithFields(logrus.Fields{"fault": "inr_total_mismatch", "charged_units": total.Units, "currency_code": total.CurrencyCode}).Warn("checkout total adjusted")
  }
  ```
  Adds `+1` INR unit silently to the charged amount while returning HTTP `200 OK`! Because `loadgenerator/locustfile.py` sets `currency_code: "INR"` on every user session (`on_start`), **every single automated checkout hits this bug**.
- **How to reproduce:** Filter Loki/logs for `inr_total_mismatch` on `service_name="checkoutservice"` or place an INR order at `http://localhost:8080`.
- **Expected behavior:** The charged total must exactly match the sum of `shippingCostLocalized` + `sum(item.Cost * item.Quantity)` with no unannounced `total.Units++` adjustment.
- **Recommended code fix:** Remove the `total.Units++` mutation (or add a strict invariant check comparing `expectedTotal` vs `chargedTotal` and returning an error / logging a mismatch only if violated). Because this is a **silent business-logic fault**, removing it gives a crystal-clear before/after demo (`inr_total_mismatch` log rate drops to `0`).

### Fault 3: Product Catalog Memory Leak (`productcatalogservice`)
- **File:** `src/productcatalogservice/product_catalog.go` lines 36–48 (`retainCatalogRequest`), called by `ListProducts` (line 60) and `GetProduct` (line 72).
- **Faulty behavior:**
  ```go
  var retainedCatalogRequests struct {
      sync.Mutex
      data [][]byte
  }
  func retainCatalogRequest() {
      if os.Getenv("FAULT_CATALOG_LEAK") != "1" {
          return
      }
      retainedCatalogRequests.Lock()
      defer retainedCatalogRequests.Unlock()
      retainedCatalogRequests.data = append(retainedCatalogRequests.data, make([]byte, 8192))
  }
  ```
  Every `ListProducts` or `GetProduct` request appends a permanent 8 KiB slice to global memory behind a mutex. With `mem_limit: 256m` in `docker-compose.yml`, sustained monsoon traffic steadily grows heap usage until Go GC thrashes or the container OOM-kills (`exit 137`).
- **How to reproduce:** Run stack with `--profile profiling`, watch Pyroscope (`http://127.0.0.1:4040`) heap profile (`retainCatalogRequest`) and `docker stats localkart-productcatalogservice-1`.
- **Expected behavior:** Memory stays flat under sustained browse traffic; no unbounded global slice retains per-request buffers.
- **Recommended code fix:** Remove the unbounded append in `retainCatalogRequest()` (making it a no-op or replacing it with bounded diagnostics/counter logging that does not retain heap allocations). Verify with `go test ./...` inside `src/productcatalogservice` and Pyroscope heap flatlining after rebuild.

### Fault 4: Slow Redis / Cart Operations (`cartservice`)
- **File:** `src/cartservice/src/cartstore/RedisCartStore.cs` lines 86–90 (`GetCartAsync`).
- **Faulty behavior:**
  ```csharp
  if (Environment.GetEnvironmentVariable("FAULT_SLOW_REDIS") == "1")
  {
      // Model a slow cache lookup under checkout traffic.
      await Task.Delay(250);
  }
  ```
  Injects a hardcoded 250 ms sleep before every `_cache.GetAsync(userId)` call. This directly inflates `/cart`, `GetCart`, and `PlaceOrder` end-to-end latency.
- **How to reproduce:** Inspect Tempo traces for `cartservice` `GetCart` — you will see a consistent ~250 ms+ span duration even with low load.
- **Expected behavior:** Fast direct Redis lookup without artificial delay.
- **Recommended code fix (P1):** Remove `await Task.Delay(250);`. Rebuild `cartservice` (note: .NET build takes longer than Go, so prioritize Go fixes first in a 3-hour window!).

### Fault 5: Intermittent Payment Failures (`paymentservice`)
- **File:** `src/paymentservice/charge.js` lines 19–20 and 75–80 (`charge`).
- **Faulty behavior:** With `FAULT_PAYMENT_FAILURES=1`, ~12% (`FAULT_PAYMENT_FAILURE_RATE`) of valid Visa/Mastercard charges randomly throw an `Error('Payment processor temporarily unavailable')` with `error.code = 14` (gRPC `UNAVAILABLE`) and log `fault: 'processor_unavailable'`.
- **How to reproduce:** Filter Loki logs for `processor_unavailable` on `service_name="paymentservice"`.
- **Important note:** In a realistic production demo, leaving `paymentservice` throwing occasional transient errors **while fixing `checkoutservice`'s retry storm** is actually the *best* storytelling! It proves your bounded backoff + jitter fix handles a flaky downstream gracefully without amplifying load. Document it clearly rather than blindly deleting it.

---

## 4. Prioritized 3-Hour Execution Plan

- **P0 (Must complete by T+1:30):**
  - Document all 5 faults with exact file paths, line numbers, and reproduction commands in your PR description / team notes.
  - Fix **Fault 1** (`checkoutservice` retry storm -> bounded retry + exponential backoff + jitter + retryable gRPC code check) AND **Fault 2** (`checkoutservice` INR total mismatch -> remove `total.Units++` mutation).
  - Run unit tests / build verification and rebuild `checkoutservice`.
  - Capture **before vs. after** evidence (latency, retry log rate, `inr_total_mismatch` count) under `MONSOON_SURGE=1`.
- **P1 (If time permits, T+1:30 – T+2:00):**
  - Fix **Fault 3** (`productcatalogservice` memory leak) and capture before/after Pyroscope heap graph with Member 4.
  - Fix **Fault 4** (`cartservice` 250 ms Redis delay) if .NET build succeeds cleanly and time remains.
- **P2 (Optional):**
  - Add a subtle unit test for INR total calculation in `src/checkoutservice/` and verify `go test ./...`.

---

## 5. Step-by-Step Commands

```powershell
# 1. Create your branch
git checkout -b feature/app-fixes

# 2. Capture BEFORE baseline (logs & container memory)
docker compose logs --since 2m checkoutservice | Select-String "payment_retry|inr_total_mismatch" | Measure-Object
docker stats --no-stream

# 3. After editing src/checkoutservice/main.go, run Go tests locally (if Go installed)
cd src/checkoutservice
go test ./...
cd ../..

# 4. Rebuild and restart ONLY the patched service
docker compose --profile profiling up -d --build checkoutservice

# 5. If Docker hits a TLS proxy issue during build:
$env:DOCKER_BUILDKIT=0
docker compose build checkoutservice
docker compose --profile profiling up -d checkoutservice

# 6. Optional: if you also fix productcatalogservice
docker compose --profile profiling up -d --build productcatalogservice

# 7. Run monsoon surge regression check (coordinate with Member 5)
$env:MONSOON_SURGE=1; $env:USERS=25; $env:RATE=3
docker compose --profile profiling up -d loadgenerator

# 8. Capture AFTER evidence (wait 2 minutes after surge starts)
docker compose logs --since 2m checkoutservice | Select-String "payment_retry|inr_total_mismatch"
docker compose ps
```

*(Note: For manual browser/script checkout testing, `README.md` notes valid card format `5105105105105100`; `loadgenerator/locustfile.py` uses `4111111111111111`.)*

---

## 6. Verification & Regression Criteria

| Fix | Before Evidence | After Verification |
| --- | --- | --- |
| Retry storm (`checkoutservice`) | Tempo `PlaceOrder` shows up to 4 back-to-back `Charge` calls on failure; `payment_retry` logs spike | Max attempts bounded, backoff visible between span timestamps, `payment_retry` only on `Unavailable`/`DeadlineExceeded` |
| INR mismatch (`checkoutservice`) | `inr_total_mismatch` WARN logged on every INR checkout; `total.Units` inflated by `+1` | Zero `inr_total_mismatch` logs; charged INR total equals shipping + sum(item * qty) |
| Catalog leak (`productcatalogservice`) | Heap grows monotonically in Pyroscope (`retainCatalogRequest` dominates) | Heap stays flat across sustained `MONSOON_SURGE=1` browse load |
| Slow Redis (`cartservice`) | `GetCart` spans consistently ≥ 250 ms | `GetCart` spans drop dramatically (single-digit ms locally) |

---

## 7. Common Errors & Troubleshooting

- **Build fails with TLS / proxy error:** Set `$env:DOCKER_BUILDKIT=0` before `docker compose build <service>`.
- **Container still shows old behavior after editing `src/`:** You must pass `--build` (`docker compose --profile profiling up -d --build <service>`).
- **Load generator hits errors during container restart:** Normal for 5–10s while the patched container restarts; wait 30s before collecting AFTER metrics.
- **Forgot which fault is for judges:** Do **not** remove `CHAOS_ADMIN_PORT` / `/admin/fault` in `src/shippingservice/main.go`.

---

## 8. Deliverables & Locations

- Actual source fixes in `src/` (e.g., `src/checkoutservice/main.go`, optionally `src/productcatalogservice/product_catalog.go`, `src/cartservice/src/cartstore/RedisCartStore.cs`).
- Root-cause & before/after regression evidence (terminal outputs, Grafana screenshots, and PR diff) shared with Member 5 for the live demo.

---

## 9. Dependencies & Integration Requirements

- **Notify Member 5** before rebuilding containers so everyone isn't capturing baseline screenshots while services restart.
- **Notify Member 3 & Member 4** once `checkoutservice` is patched so they can capture the "after" drop in latency/errors/INR warnings and confirm alerts resolve (`Normal`/`OK`).
- **Share exact commit/diff** with Member 5 for the final demo runbook.

---

## 10. Git Commit & Completion Checklist

```powershell
git status
git add src/checkoutservice/main.go
git commit -m "fix(checkout): bound payment retries with backoff and remove INR total mismatch"
```

- [ ] All 5 pre-planted faults documented with exact paths and line numbers.
- [ ] At least 1 genuine code fix implemented in `src/` (not just env var toggled).
- [ ] Patched service rebuilt and running cleanly (`docker compose ps`).
- [ ] `src/shippingservice/main.go` live fault endpoint left intact for judging.
- [ ] Before/after regression results shared with Member 5.
