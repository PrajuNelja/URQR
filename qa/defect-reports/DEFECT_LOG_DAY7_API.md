# URQR – Day 7 API Discrepancy and Defect Triage Report

**Project:** URQR POS
**Environment:** Local Docker
**Date:** 2026-11-30
**Test evidence:** qa/evidence/DAY7_NEWMAN_REGRESSION.txt
**Collection:** qa/postman/URQR_Phase1_POS_API_Collection.json

## Execution summary

- API requests executed: 19
- Assertions executed: 30
- Assertions passed: 12
- Assertions failed: 18
- Overall result: Regression execution completed with failures

## Defect 1 – Manager login returns HTTP 401

**Severity:** Critical
**Area:** Authentication
**Observed:** Login using the configured local manager account returns HTTP 401 Invalid credentials.
**Expected:** Valid configured manager credentials should return HTTP 200 and an access token.
**Impact:** Authenticated API regression checks and live POS workflows are blocked.
**Status:** Open – backend investigation required.

## Defect 2 – Authenticated catalog endpoints return HTTP 401

**Severity:** High
**Area:** Menu/catalog API
**Observed:** Product, category, filtering, search, pagination, and out-of-stock checks returned HTTP 401 during the Newman run.
**Expected:** Authorized requests should return the expected catalog response.
**Impact:** Catalog API behavior could not be fully validated.
**Dependency:** Valid authentication/token required.
**Status:** Blocked by Defect 1.

## Defect 3 – Refresh token request returns HTTP 401

**Severity:** High
**Area:** Authentication/token refresh
**Observed:** Refresh request returned HTTP 401.
**Expected:** A valid refresh token should be accepted according to the refresh-token contract.
**Impact:** Token refresh behavior could not be validated with a valid login session.
**Dependency:** Defect 1; valid token setup required.
**Status:** Blocked – investigate after login is restored.

## Defect 4 – Platform metrics endpoint returns HTTP 401

**Severity:** Medium
**Area:** Platform API
**Observed:** Metrics request returned HTTP 401 instead of the expected HTTP 200.
**Expected:** An authorized platform request should return metrics successfully.
**Impact:** Platform metrics response assertions could not be completed.
**Dependency:** Confirm required platform role and valid authorization.
**Status:** Blocked – authorization investigation required.

## Additional observations

1. Health liveness endpoint returned HTTP 200.
2. Negative authentication and malformed JSON checks passed.
3. The cross-tenant test passed under its current assertion, but its authorization behavior should be rechecked using valid credentials.
4. The Newman run executed 30 assertions, not the full 42-assertion target.
5. Some response-body assertions could not run because the API returned unauthorized responses or empty response bodies.

## Recommended triage order

1. Resolve the manager login credential/configuration issue.
2. Re-run login and refresh-token tests.
3. Re-run catalog and platform API checks with valid role-appropriate tokens.
4. Recheck tenant isolation with authenticated users from separate tenants.
5. Re-run the complete regression suite and confirm the 42-assertion target.

## QA disposition

**Execution:** Completed with failures.
**Evidence:** Saved in qa/evidence/DAY7_NEWMAN_REGRESSION.txt.
**Open blocker:** Authentication failure (HTTP 401).
**Final regression sign-off:** Pending backend investigation and successful retest.
