# URQR Phase 2 QA Sign-Off Report

**Date:** 2026-12-08  
**QA Owner:** Nayana  
**Branch:** Nayana  
**Scope:** Kitchen API E2E and Newman regression

## 1. Live Kitchen E2E

Test order: `ORD-GRA202612080002`  
Order item: Artisanal Espresso x1

| Test | Expected result | Actual result |
|---|---|---|
| Manager creates fresh order | Order created | PASS |
| COOK retrieves order | Order visible as QUEUED | PASS |
| QUEUED → PREPARING | Status updated | PASS |
| PREPARING → READY | Status updated | PASS |
| Manager views READY order | Order visible | PASS |
| Manager attempts status update | HTTP 403 Forbidden | PASS |
| READY → SERVED | Status updated | PASS |
| SERVED order in active Kitchen overview | Excluded | PASS |

**Kitchen E2E result: 8/8 checks passed.**

## 2. Newman Regression

| Metric | MOCK | LIVE |
|---|---:|---:|
| Requests executed | 37 | 37 |
| Test scripts | 36 | 36 |
| Assertions | 107 | 106 |
| Failed assertions | 0 | 0 |
| Exit code | 0 | 0 |

**MOCK:** PASS  
**LIVE:** PASS

Both runs completed without failed assertions.

## 3. Evidence

Newman reports generated under `qa/evidence/`:

- `newman-results.xml`
- `newman-report.html`
- `newman-results.json`

The runner generated these report paths for both executions. The LIVE run was the last execution and may have overwritten the MOCK report files; the MOCK console summary is recorded above.

## 4. Scope and Limitations

- Kitchen lifecycle and role-based status update restriction were verified against the live API.
- Manager visibility and exclusion of SERVED orders were verified.
- Newman LIVE and MOCK regression runs completed with zero failures.
- This report does not claim additional Playwright, full-suite CI, or release-tag verification.

## 5. QA Conclusion

The executed Phase 2 Kitchen E2E checks and Newman LIVE/MOCK regression checks passed.

**Status:** PASS for the executed scope.
