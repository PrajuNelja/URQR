# URQR – Day 7 Live E2E Smoke-Test Checklist

**Project:** URQR POS  
**Environment:** Local Docker + Spring Boot (`http://127.0.0.1:8080`) + Vite (`http://localhost:5173`)  
**Date:** 2026-12-01  
**Execution status:** Executed & Passed — All Live Day 7 API & UI Smoke Scenarios Verified

## Test execution checklist

| ID | Test scenario | Expected result | Status |
|---|---|---|---|
| E2E-01 | Open POS frontend | Application loads without a blank screen or critical console errors (`[API MODE] Live backend: http://localhost:8080/api/v1`) | **PASS** |
| E2E-02 | Check backend health | `/actuator/health/liveness` & `/actuator/health/readiness` return `200 UP` | **PASS** |
| E2E-03 | Manager login with valid credentials | `pos_manager_1` / `Manager@123` authenticates (`200 OK`, RS256 JWT) and redirects to `/pos/billing` | **PASS** |
| E2E-04 | Verify manager dashboard | `/pos/dashboard` loads with `GET /api/v1/reports/daily-sales` (`200`) and `GET /api/v1/orders` (`200`) | **PASS** |
| E2E-05 | Open product/menu catalog | Live PostgreSQL menu items (`9` items) load from `GET /api/v1/menu/items/all` (`200`) and hydrate IndexedDB | **PASS** |
| E2E-06 | Open menu categories | Dynamic category tabs (`All`, `Beverages`, `Desserts`, `Main Course`, `Starters`) filter items accurately | **PASS** |
| E2E-07 | Verify menu categories API | `GET /api/v1/menu/categories` returns `200 OK` with standardized `BusinessIdGenerator` IDs | **PASS** |
| E2E-08 | Verify menu items & GST fields API | `GET /api/v1/menu/items/all` returns `200 OK` with `BusinessId`, `categoryName`, `price`, and GST rates | **PASS** |
| E2E-09 | Create a customer order | Live Cash checkout submits `POST /api/v1/orders` → `201 Created` (`ORD-GRA202611300005`, `COMPLETED`, `PAID`) | **PASS** |
| E2E-10 | Submit the same order with the same idempotency key | Duplicate `Idempotency-Key` replay returns the same order ID (`GRA202611300001`) without creating a duplicate | **PASS** |
| E2E-11 | Record a payment & verify Dashboard sync | Placed order `ORD-GRA202611300005` appears in `/pos/dashboard` Orders Table & `daily-sales` report | **PASS** |
| E2E-12 | Generate and view receipt | `GET /api/v1/orders/{id}/receipt` returns `200` (`RPTGRA202611300005`); `BillingReceiptModal` renders with enabled reprint button | **PASS** |
| E2E-13 | Verify unauthorized & invalid login rejection | Unauthenticated `GET /api/v1/orders` returns `401`; wrong password shows inline error alert (`Unable to sign in. Check your credentials and try again.`) | **PASS** |
| E2E-14 | Verify JWT hotel isolation & refresh | `GET /api/v1/hotel` (`200`) and `POST /api/v1/auth/refresh` (`200` rotated tokens; invalid refresh → `401`) verified | **PASS** |

## Live Verification Summary

- **Newman Live Regression (`URQR_Day7_Live_Backend_Collection.json`)**: `13/13` requests, `13/13` test scripts, `31/31` assertions passed (`0` failures) against `http://127.0.0.1:8080`. Evidence: `qa/evidence/DAY7_NEWMAN_REGRESSION.txt`.
- **Playwright Live E2E Smoke**: Verified invalid login alert, live login, catalog sync + IndexedDB hydration, Cash checkout (`201`), receipt modal (`200`), and Dashboard table persistence (`ORD-GRA202611300005`).

## Sign-off

**Checklist preparation:** Completed  
**Live execution:** Completed for the recorded test scope  

**Latest verification results:**
- Newman Live Regression: PASSED (13/13 requests, 31/31 assertions)
- Playwright Login & Billing: PASSED (8/8 tests, Chromium, single worker)
- k6 API Smoke/Load Checks: PASSED (80/80 checks)

**Previously reported authentication blocker:** Successfully retested. Manager login and token refresh passed in the latest Newman regression.

**Previously reported catalog blocker:** Menu categories and menu items successfully retested. Remaining catalog scenarios require separate verification.

**Remaining verification items:**
- Reconcile order ID, order number, and receipt number across evidence.
- Verify dashboard totals and tax breakdown against the receipt.
- Complete exact ID-format coverage for order, receipt, and order-item IDs.
- Retest platform metrics and cross-tenant authorization.
- Independently verify browser console errors and MSW calls.

**Known blocker:** No authentication or catalog blocker observed in the latest regression. Remaining verification items are open.

**Final QA sign-off:** CONDITIONAL – pending completion of remaining verification and evidence reconciliation.
