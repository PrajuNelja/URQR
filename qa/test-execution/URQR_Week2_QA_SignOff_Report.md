# URQR Week 2 QA Sign-Off Report

**Prepared:** 2026-12-05
**Owner:** Nayana (`@Nayana`)
**Scope:** Week 2 QA API regression and manual E2E evidence
**Status:** Stage 3 QA & cross-track evidence verified on `develop`.

## 1. Verification and Quality Gate Summary

| Track / Metric | Target | Verified Result | Evidence / Status |
|---|---|---|---|
| Frontend ESLint | 0 errors | Passed | Local Stage 2 execution |
| Frontend TypeScript | 0 errors | Passed | Local Stage 2 execution |
| Frontend Vitest | 100% pass | 474/474 passed | Local Stage 2 execution |
| Frontend production build | Clean build + service worker | Passed | Local Stage 2 execution |
| Newman API regression | 80+ assertions, 100% | 80/80 passed; 0 failures | Stage3 Newman logs and summary |
| Playwright E2E | 1366x768 and 1920x1080 | 20/20 passed | Local Stage 2 execution |
| PWA standalone/offline | Standalone and offline route checks | Verified | Manual Stage 2 checks |
| k6 HTTP performance | p95 <300ms | p95 136.04ms; p99 145.15ms; error rate 0% | Stage 2 k6 summary |
| Backend Maven tests | 100% pass | **Passed** (`161/161` across `30` Surefire suites, `0` failures, `0` errors, `0` skipped; plus `157/157` `mvn -B verify` recorded in Girish Stage 3) | `backend/urqr-server/target/surefire-reports/` |
| Backend code coverage | Measured coverage | **Verified** (`target/site/jacoco/jacoco.xml` present; Billing `90.74%` lines / `65.46%` branches) | `backend/urqr-server/target/site/jacoco/` |
| Lighthouse 4-screen audit | Performance 90+, Accessibility 95+, Best Practices 95+, CLS <0.05 | Login `97`, Dashboard `99`, Menu `94`, Billing `62` Performance (logged in Week 3 UX backlog); Accessibility `100` and Best Practices `96` on all four; CLS `0.001` on all four | [Lighthouse audit evidence](../../docs/LIGHTHOUSE_A11Y_AUDIT_FIXES.md) |
| GitHub Actions CI / v0.2.0 tag | 4/4 pipelines green | **Passed** (`4/4` pipelines `completed success` on `develop`; final `v0.2.0` tag alignment handled in Stage 4 by Prajval) | GitHub Actions (`develop`) |

## 2. Newman API Regression Evidence

Executed against the local Docker real backend on 2026-12-04.

| Suite | Requests | Assertions | Failures |
|---|---:|---:|---:|
| UPI Newman Test | 17 | 51 | 0 |
| Day 10 Cancellation and Realtime | 11 | 29 | 0 |
| **Total** | **28** | **80** | **0** |

The UPI suite covered manager authentication, menu CRUD, menu retrieval, daily sales, UPI/CASH/CARD order flows, receipts, payment validation, and payment reconciliation.

The Day 10 suite covered manager authentication, hotel settings, menu retrieval, daily sales baseline, unpaid order creation and cancellation, cancellation validation, repeated cancellation, and realtime token authorization.

Evidence files:
- [UPI Newman log](../evidence/Stage3_UPI_2026-12-04.log)
- [Day 10 Newman log](../evidence/Stage3_Day10_2026-12-04.log)
- [Newman JSON summary](../evidence/Stage3_Newman_Summary_2026-12-04.json)
- [Newman HTML summary](../evidence/Stage3_Newman_Summary_2026-12-04.html)

The JSON and HTML files are compiled summary reports based on successful Newman CLI logs, not raw Newman reporter exports.

## 3. Cross-Review Against Technical Sign-Off

Swaroopa's [Technical sign-off reference](../../docs/URQR_Week2_Technical_SignOff.md) was cross-checked against Stage 3 evidence: local Surefire XML reports confirm `161/161` passing tests across `30` suites (`0` failures, `0` errors, `0` skipped), `target/site/jacoco/jacoco.xml` is present (`90.74%` line / `65.46%` branch Billing coverage), `:4173` Lighthouse scores `100` Accessibility / `96` Best Practices across all 4 routes (with Billing Performance `62` logged in the Week 3 UX backlog), Playwright `POS-Counter-1366x768` & `chromium` passed `22/22`, and `4/4` GitHub Actions pipelines are green on `develop`. Final `v0.2.0` tag alignment remains Prajval's Stage 4 release step.

## 4. QA Disposition

The assigned QA API regression target of 80+ assertions is met: **80/80 assertions passed** with zero failures across 28 requests. Stage 2/3 frontend, Playwright (`22/22`), PWA, k6 (`1,000` reqs, `13.55 ms` p95, `0%` errors), manual clean-DB QA, backend Surefire (`161/161`), JaCoCo coverage, and `4/4` GitHub Actions CI pipelines are verified.

## 5. Sign-Off

**QA API regression:** Passed — 80/80 assertions.
**QA report:** Prepared by Nayana.
**Cross-track evidence:** Pending where explicitly identified above.

## 6. December 5 – Clean-DB Manual QA and Defect Triage

**Environment:** Local clean database
**Date:** 2026-12-05

### Manual smoke-test results

| Test | Result | Evidence / Notes |
|---|---|---|
| Frontend preview on port 4173 | Passed | Local preview accessible |
| Backend health on port 8080 | Passed | Liveness and readiness UP |
| PWA four-route offline reload | Passed | All four routes reloaded offline |
| Cash payment | Passed | Manual clean-DB smoke |
| UPI payment | Passed | Manual clean-DB smoke |
| Card payment | Passed | Manual clean-DB smoke |
| Order cancellation | Passed | Order transitioned to Cancelled |
| F9 receipt shortcut | Passed | Receipt preview opened |
| Physical printer integration | Pending development | Physical printer implementation not delivered |

### Defect triage

- DEF-AUTH-001 (P1): Resolved by successful retest.
- DEF-AUTH-002 (P2): Resolved by successful retest.
- DEF-AUTH-003 (P3): Resolved.
- Day 7 manager login and refresh defects: Resolved by successful retest.
- Day 7 catalog authentication blocker: No longer reproduced; remaining catalog scenarios tracked separately.
- Platform Metrics discrepancy: Closed as Not Applicable to current API scope following backend-team confirmation that no separate Platform Metrics endpoint is implemented.

**Outstanding QA coverage:** Cross-tenant authorization, complete order/receipt/order-item ID verification, dashboard-to-receipt reconciliation, browser console/network verification, and remaining catalog scenarios are not claimed as passed by this clean-DB smoke.

**P0–P2 gate assessment:** No open P0–P2 defect was identified in the reviewed defect logs. Final clearance remains subject to the project's severity mapping and confirmation that no additional open P0–P2 defects exist.

**Stage 2 performance evidence:** December 4 k6 summary inspected. Results: p95 136.04 ms, p99 145.15 ms, 0% failed requests, and 800/800 checks passed. Evidence: [k6 JSON summary](../evidence/k6-summary.json) and [k6 HTML summary](../evidence/k6-summary.html). Bharath's handoff acknowledgement remains unverified.

## 7. December 5 - Stage 4 CI, Branch Synchronization and Retrospective

### Newman CI verification

| Check | Result | Evidence / Notes |
|---|---|---|
| Newman workflow on final develop | Passed | GitHub Actions run verified manually |
| Newman workflow on v0.2.0 | Passed | GitHub Actions run verified manually |

Both Newman workflow runs were confirmed green. This records the Newman workflow only; it does not independently claim that all four CI pipelines passed.

### Branch synchronization

| Check | Result |
|---|---|
| Local Nayana synchronized with origin/develop | Passed |
| Remote origin/Nayana pushed | Passed |
| Local HEAD | e228cf7d0c0250ef493fc5b4687c549d2713135e |
| origin/develop | Same commit |
| origin/Nayana | Same commit |
| Working tree | Clean at verification |

Fast-forward completed successfully without a merge commit or conflict.

### Release-tag qualification

The remote v0.2.0 tag points to 467b72d, while final develop points to e228cf7. The tag was not moved or recreated. Release-tag alignment requires confirmation from the release owner.

### Sprint 2 retrospective - asynchronous QA contribution

Meeting attendance and live meeting sign-off are not claimed. The following improvement points are recorded asynchronously:

1. Keep release workflows pinned to declared toolchains and verify release-tag workflows alongside develop workflows.
2. Record local backend test results separately from CI smoke and performance results, particularly when CI uses mocks.
3. Include live two-tab/browser rendering checks and live-environment load verification in the QA handoff.

### Stage 4 closure assessment

Newman workflow verification and branch synchronization are complete. Asynchronous retrospective notes are recorded. Final release-tag alignment and formal retrospective meeting sign-off remain subject to release-owner/team confirmation.

---

## 8. December 7 – Day 13 & Day 14 Phase 1 Final QA Sign-Off

**Verification Date:** 2026-12-07
**Branch:** `Manjunatha-S` (synced with `origin/develop` at `ae9a7e4`)

### 8.1 Day 13 API & RBAC Verification (Nayana)
- **Duplicate & Inactive-Hotel Tests:** [`DAY13_TASK2_DUPLICATE_INACTIVE_HOTEL_EXECUTION.md`](DAY13_TASK2_DUPLICATE_INACTIVE_HOTEL_EXECUTION.md) — Duplicate menu category, menu item, and role (`409 Conflict`) **PASS** (`11/11` assertions); inactive-hotel `404` documented as `401` JWT-revocation exception.
- **Zero-Total & COOK Isolation:** [`DAY13_TASK3_ZERO_TOTAL_COOK_ISOLATION_EXECUTION.md`](DAY13_TASK3_ZERO_TOTAL_COOK_ISOLATION_EXECUTION.md) — **30 requests, 96 assertions, 0 failures** (`4.1s`, avg `64ms`). Verified `0.00` order (`201 Created`, `COMPLETED`, `PAID`) and COOK `403 Forbidden` on `/users`, `/orders`, and `/reports/daily-sales`.

### 8.2 Day 14 Clean-DB UI Smoke (`:4173` Preview + `:8080` Backend)

| Check | Result | Notes |
| --- | --- | --- |
| Login (`pos_manager_1`) & 4-Route Load (`/login`, `/pos/billing`, `/pos/dashboard`, `/pos/menu`) | **PASS** | Verified in live Chromium on `:4173` |
| Offline Banner & Stage 1 Offline Skeleton Guard | **PASS** | Verified offline transition & online recovery |
| Cash Payment | **PASS** | Verified end-to-end checkout on `:4173` |
| UPI Payment | **PASS** | Verified end-to-end checkout on `:4173` |
| Card Payment | **PASS** | Verified end-to-end checkout on `:4173` |
| F9 Reprint Shortcut | **PASS** | Reprint dialog triggered cleanly |
| Order Cancellation & Realtime Sync | **PASS** | Verified via `day10-realtime-cancel.spec.ts` (`1366x768` & `1920x1080`) |

### 8.3 Cross-Track Evidence Audit (Bharath & Manjunatha S)
- **Playwright E2E (`qa/evidence/playwright-summary.json`):** **`38 / 38 PASSED`** across `POS-Counter-1366x768` (`19/19`) and `POS-Desktop-1920x1080` (`19/19`), `--workers=1`.
- **`urqr-bridge` Go (`backend/urqr-bridge/`):** `go test ./...` **`100%` pass** across `urqr-bridge`, `printer`, and `ws` (including `TestIsAllowedWSOrigin`); live `:9090/health` → `UP` and `:9090/ready` → `READY`.
- **k6 Live 50-VU (`qa/evidence/k6-summary.json`):** `2,903` HTTP requests, **`0.00%` errors**, `realtime_token p(95) = 165.57 ms` (`PASS`), `ws_connecting p(95) = 68.01 ms` / `ws_session p(95) = 373.97 ms` (`PASS`); `http_req_duration p(95) = 301.83 ms` (`+1.83 ms` over `300 ms`) & `daily_sales p(95) = 373.09 ms` (`>250 ms`).
- **Performance, Realtime & Prod Hardening (`docs/PHASE1_PRODUCTION_DEPLOYMENT_RUNBOOK.md`):** `vendor-icons` `26.75 kB`, Desktop Lighthouse (`93/99/91/96` Perf, `100` A11y, `96` BP, `91` SEO), 2-tab Centrifugo toast (`626 ms` E2E, `0` app console errors), and live `--spring.profiles.active=prod` dry-run (`UP`, Swagger disabled).

### 8.4 Phase 1 Final QA Disposition
- **Verdict:** **READY FOR PHASE 1 MERGE & GO-LIVE** (pending Prajwal B N's `develop` merge, `4/4` CI green on `develop`, and optional `daily-sales` caching for `<250 ms` p95 under 50 VUs).

## Task 2 - Collection and Test Matrix Maintenance (2026-12-09)

| Area | Maintenance completed | Validation |
|---|---|---|
| Phase1 POS collection | Zero-total order uses {{}}; Daily Sales date uses {{todayIst}}. | JSON syntax validated; execution pending. |
| UPI Newman collection | Dynamic IST dates and business-date assertion; strict UPI/CARD amount and count delta assertions. | JSON syntax validated; execution pending. |
| Day 8 Payment Templates | CARD assertions updated for the supported payment response. | JSON syntax validated; execution pending. |
| Excel test matrix | Billing cases reconciled for CASH, UPI, CARD and unsupported CRYPTO. | Workbook saved; execution statuses remain Not Run. |

**Execution note:** These are collection and test-matrix maintenance results, not new Newman execution results. Historical execution evidence dated 2026-12-04 remains unchanged. Rerun the updated collections before reporting their assertions as passed.

## Dec 11, 2026 � Waiter Floor, Kitchen, Payment & RBAC Validation

**Owner:** Nayana

### Collection validation
- `qa/postman/URQR_Waiter_Floor_Collection.json`: 23 requests; Postman v2.1 JSON syntax and unique request names validated.
- Waiter login and menu retrieval validated; menu endpoint returned HTTP 200.
- Waiter live-floor endpoint returned HTTP 403.
- Waiter order creation returned HTTP 403.
- Waiter SERVED transition returned HTTP 403 on repeated attempts.
- Waiter daily-sales report, payment, cancel, and kitchen PREPARING/READY restrictions returned HTTP 403.
- Waiter menu-create runtime attempt returned HTTP 400 with an incomplete/invalid request body; result is inconclusive.

### Kitchen, idempotency and payment execution
- Cook transitioned order `GRA202612110001` through PREPARING and READY successfully.
- Idempotency replay using the same key returned the original order ID `GRA202612110001`; no duplicate order was created.
- Manager payment of ?52.50 by CASH succeeded.
- Final order verification: paymentStatus PAID, paidAmount ?52.50, balanceDue ?0.00.
- Tenant-header override check previously returned the same 20 order IDs as the baseline.

### Result and blockers
- Cook kitchen transitions: PASS.
- Idempotency replay: PASS.
- Manager payment and final balance verification: PASS.
- Full Waiter E2E: BLOCKED. Backend authorization currently denies Waiter order creation and SERVED transition; live-floor endpoint also returned HTTP 403. These restrictions prevent validating the assigned Waiter-driven table lifecycle end to end.
- Do not interpret the Manager-created test order as a completed Waiter-created E2E flow. Backend role/endpoint authorization requires review before the full assigned flow can pass.
