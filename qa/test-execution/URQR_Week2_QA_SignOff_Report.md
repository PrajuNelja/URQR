# URQR Week 2 QA Sign-Off Report

**Prepared:** 2026-12-05
**Owner:** Nayana (`@Nayana`)
**Scope:** Week 2 QA API regression and manual E2E evidence
**Status:** QA evidence consolidated; cross-track items remain pending where source evidence is unavailable.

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
| Backend Maven tests | 100% pass | 91 tests in available Surefire XML; 0 failures, 0 errors, 0 skipped (run provenance not established) | `backend/urqr-server/target/surefire-reports/` |
| Backend code coverage | Measured coverage | Not verified; JaCoCo XML and HTML reports were not found | JaCoCo evidence unavailable in current checkout |
| Lighthouse 4-screen audit | Performance 90+, Accessibility 95+, Best Practices 95+, CLS <0.05 | Partial: Login 97, Billing 62, Dashboard 99, Menu 94 Performance; Accessibility 100 and Best Practices 96 on all four; CLS 0.001 on all four | [Lighthouse audit evidence](../../docs/LIGHTHOUSE_A11Y_AUDIT_FIXES.md); billing Performance remains below target |
| GitHub Actions CI / v0.2.0 tag | 4/4 pipelines green | Reported as 4/4 green on `c052778` in technical sign-off; current workflow status and tag alignment not independently reverified | [Technical sign-off reference](../../docs/URQR_Week2_Technical_SignOff.md) |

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

Swaroopa's [Technical sign-off reference](../../docs/URQR_Week2_Technical_SignOff.md) was prepared on 2026-12-01 and listed several QA metrics as pending Stage 2/3. This report updates only the QA results verified after that document's preparation.

The available local Surefire XML contains 91 tests with zero failures, errors, or skipped tests; its run provenance is not established, so it does not substantiate the 157/157 figure in the technical sign-off. No JaCoCo XML or HTML report was found, so backend coverage is not verified. Lighthouse results are partial, with Billing Performance below target. The technical sign-off records CI as 4/4 green on c052778, but current workflow status and release-tag alignment have not been independently reverified in this checkout. These discrepancies are recorded without modifying the team-owned technical sign-off.

## 4. QA Disposition

The assigned QA API regression target of 80+ assertions is met: 80 assertions passed with zero failures across 28 requests.

Stage 2 frontend, Playwright, PWA, and manual clean-DB results are recorded from the QA execution. Newman API regression passed 80/80 assertions. The available Surefire XML records 91 passing tests, but does not establish the claimed 157-test run. Backend coverage remains unverified. Lighthouse is partial because Billing Performance is 62. CI and release-tag alignment remain pending independent verification.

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
