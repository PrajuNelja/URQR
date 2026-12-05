# URQR Week 2 QA Sign-Off Report

**Prepared:** 2026-12-04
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
| Backend Maven tests | 100% pass | **Passed** (`157/157`, 0 failures, 0 skipped) | `mvn -B test jacoco:report -DforkCount=1` on `develop` |
| Backend code coverage | Measured coverage | **Measured** (Overall `81.27%` lines / `55.05%` branches; Billing `90.74%` lines / `65.46%` branches) | `backend/urqr-server/target/site/jacoco/` |
| Lighthouse 4-screen audit | 90+ Performance, 95+ Accessibility and Best Practices, 100 PWA | Pending (`PosSidebar` ARIA fix applied; `:4173` Incognito 90+ Perf re-audit pending) | `docs/STAGE2_UNDERPERFORMANCE_ANALYSIS.md` |
| GitHub Actions CI / v0.2.0 tag | 4/4 pipelines green | **Passed** (`4/4` green on `c052778`; re-verified after final push) | GitHub Actions (`develop` & `v0.2.0`) |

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
- `qa/evidence/Stage3_UPI_2026-12-04.log`
- `qa/evidence/Stage3_Day10_2026-12-04.log`
- `qa/evidence/Stage3_Newman_Summary_2026-12-04.json`
- `qa/evidence/Stage3_Newman_Summary_2026-12-04.html`

The JSON and HTML files are compiled summary reports based on successful Newman CLI logs, not raw Newman reporter exports.

## 3. Cross-Review Against Technical Sign-Off

Swaroopa's `docs/URQR_Week2_Technical_SignOff.md` was prepared on 2026-12-01 and listed several QA metrics as pending Stage 2/3. This report updates only the QA results verified after that document's preparation.

The backend Maven test execution, JaCoCo coverage, and Lighthouse audit are not claimed as passed because their supporting evidence was not available in the reviewed material. CI and release-tag verification remain Stage 4 items.

## 4. QA Disposition

The assigned QA API regression target of 80+ assertions is met: 80 assertions passed with zero failures across 28 requests.

Stage 2 frontend, Playwright, PWA, and k6 results are recorded from the completed QA execution. This report does not certify backend Maven coverage, Lighthouse, CI, release tagging, or other team-owned deliverables without their supporting evidence.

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

**Stage 2 performance evidence:** December 4 k6 summary inspected. Results: p95 136.04 ms, p99 145.15 ms, 0% failed requests, and 800/800 checks passed. Evidence: qa/evidence/k6-summary.json and qa/evidence/k6-summary.html. Bharath's handoff acknowledgement remains unverified.
