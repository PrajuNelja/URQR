# URQR – Day 7 API Discrepancy and Defect Triage Report

**Project:** URQR POS
**Environment:** Local Docker
**Updated:** 2026-12-01
**Latest test evidence:** `qa/evidence/DAY7_NEWMAN_REGRESSION.txt`
**Latest collection:** `qa/postman/URQR_Day7_Live_Backend_Collection.json`

## Latest execution summary

- API requests executed: 13
- Test scripts executed: 13
- Assertions executed: 31
- Assertions passed: 31
- Assertions failed: 0
- Overall result: PASSED

The earlier November 30 execution recorded 19 requests, 30 assertions, and 18 failures. That execution is retained as historical evidence and is superseded by the latest successful regression for the scenarios retested below.

## Defect 1 – Manager login returns HTTP 401

**Severity:** Critical
**Area:** Authentication
**Previous observation:** Manager login returned HTTP 401 Invalid credentials.
**Latest retest:** Manager login returned HTTP 200 and issued access and refresh tokens.
**Evidence:** Newman request 02 – Manager Login (RS256 JWT).
**Status:** Resolved by successful retest.
**Note:** The latest test confirms successful login; it does not independently establish the underlying root cause.

## Defect 2 – Authenticated catalog endpoints return HTTP 401

**Severity:** High
**Area:** Menu/catalog API
**Previous observation:** Catalog requests returned HTTP 401 during the earlier regression.
**Latest retest:** Menu categories and menu items returned HTTP 200. Category ID format and menu item response fields were validated.
**Evidence:** Newman requests 07 and 08.
**Status:** Authentication blocker resolved by successful retest.
**Remaining verification:** Catalog filtering, search, pagination, and out-of-stock scenarios tracked separately as pending QA coverage.


## Defect 3 – Refresh token request returns HTTP 401

**Severity:** High
**Area:** Authentication/token refresh
**Previous observation:** Refresh request returned HTTP 401.
**Latest retest:** Valid refresh returned HTTP 200 with rotated tokens. Invalid refresh token returned HTTP 401 as expected.
**Evidence:** Newman requests 03 and 05.
**Status:** Resolved by successful retest.

## Defect 4 – Platform metrics endpoint returns HTTP 401

**Severity:** Medium
**Area:** Platform API
**Previous observation:** Metrics request returned HTTP 401 instead of the expected HTTP 200.
**Latest retest:** Not included in the latest Day 7 Newman regression.
**Status:** Closed – Not Applicable to current API scope.
**Backend clarification:** Backend team confirmed that no separate Platform Metrics endpoint is implemented. Current Platform APIs cover hotel listing, creation, status management, and staff creation.

## Additional verification items

1. Cross-tenant authorization requires retesting with valid users from separate tenants.
2. Exact order, receipt, and order-item ID formats require complete verification.
3. Dashboard totals and tax breakdown must be reconciled against the corresponding receipt.
4. Browser console errors and MSW calls require independent browser verification.
5. Catalog filtering, search, pagination, and out-of-stock scenarios remain outside the latest Newman evidence.

## Recommended follow-up

1. Platform Metrics endpoint excluded from current API scope following backend confirmation.
2. Verify cross-tenant access restrictions.
3. Reconcile the order ID, order number, receipt number, totals, and tax values.
4. Complete ID-format checks for orders, receipts, and order items.
5. Capture browser console and network evidence for console errors and MSW calls.
6. Re-run remaining catalog scenarios as required.

## QA disposition

**Latest regression execution:** PASSED (13/13 requests, 31/31 assertions).
**Previously observed login and refresh blockers:** Resolved by successful retest.
**Catalog authentication blocker:** No longer reproduced; remaining catalog scenarios require verification.
**Closed item:** Platform Metrics authorization – Not Applicable to current API scope, following backend confirmation.
**Final regression sign-off:** CONDITIONAL – pending remaining verification and evidence reconciliation.
