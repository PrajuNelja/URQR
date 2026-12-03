<!-- TEMPORARY STAGE 1 EXECUTION LOG - 2026-12-03. Remove this file after Stage 1 EOD sign-off. -->

# Stage 1 Execution Log

**Date:** 2026-12-03  
**Scope:** Screenshot Stage 1: order idempotency, paise/GST arithmetic, clean menu/order errors, and outbox claim-index verification.  
**Status:** **VERIFIED**

## Checklist

| Stage 1 check | Work and evidence | Result |
| --- | --- | --- |
| 10+ sequential offline orders; retry each key without duplicate creation or sequence consumption | The PostgreSQL-backed `UrqrServerApplicationTests` scenario created ten orders with distinct keys, replayed each key, checked each replay returned the original ID, checked the next generated sequence remained contiguous, and verified no duplicate orders. | **Passed** |
| Odd-paise arithmetic across GST 0%, 5%, 12%, and 18% | `OrderCalculationEngineTest` checks gross, CGST, SGST, and integer-paise component/total equality for four odd-paise prices across all four slabs. | **Passed** |
| Duplicate names, invalid GST, and unavailable item return clean 400/409 JSON | PostgreSQL-backed HTTP assertions passed for duplicate category (409), duplicate menu item (409), invalid GST (400 with field error), and unavailable-item order (400). Error responses include the expected status/code/message and do not expose exception or stack-trace fields. | **Passed** |
| Outbox due-event indexes used under loaded history; run billing/catalog tests | The PostgreSQL test seeded 50,000 outbox rows, ran `EXPLAIN (ANALYZE, BUFFERS)` on the claim query, and verified both partial indexes were selected without a sequential scan. The full Maven suite also passed billing, catalog, and outbox tests. | **Passed** |

## Verification Run

Command:

```powershell
mvn -B clean test
```

Docker Desktop was available through its Windows named pipe and Testcontainers connected to it. Flyway applied all 21 source migrations to the disposable integration-test database. Final Maven result: **147 tests, 0 failures, 0 errors, 0 skipped; BUILD SUCCESS**.

## Previous Run Note

An earlier non-clean run reported duplicate V20 migrations because `target/classes` contained a stale compiled `V20__record_manual_order_refunds.sql`. The source migration directory contains 21 migrations with refund recording at V21. `mvn clean test` removed the stale build artifact; the clean run applied V20 and V21 in order. No migration source files were changed.

## Ownership and Change Notes

- Changed tests only: `OrderCalculationEngineTest.java` and `UrqrServerApplicationTests.java`.
- No production Java, API contract, schema, migration, frontend, or QA files were changed.
- The screenshot names `billing/outbox/OrderOutboxService.java`; that file is absent. The current claim-query implementation is `src/main/java/com/nelja/urqr/billing/outbox/OutboxTransactionService.java`. No differently named production file was modified.
- No temporary runtime logging was added. This document is date-marked for removal after sign-off.

## Regression Assessment

The entire backend Maven suite passed, including the PostgreSQL-backed application and payment HTTP integration suites, database/RLS checks, and billing/catalog/outbox tests. `git diff --check` reported no whitespace errors in the Stage 1 changes.
