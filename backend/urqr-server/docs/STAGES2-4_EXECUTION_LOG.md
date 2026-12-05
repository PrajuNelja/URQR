<!-- TEMPORARY STAGES 2-4 EXECUTION LOG - 2026-12-03. Remove after Stage 4 EOD sign-off. -->

# Stages 2-4 Execution Log

**Date:** 2026-12-03
**Scope:** Backend-owned work from the Dec 3 stage plan: event-contract alignment, outbox retry/restart behavior, performance verification, and final billing/catalog regression checks.
**Status:** **Backend work verified; frontend/QA handoffs remain outside this backend-only change.**

## Stage 2 - Cross-module contract alignment

**Status: VERIFIED (backend contract).**

`CentrifugoPublisherTest` now checks exact payload keys and representative values for the four shared event schemas. No event schema or endpoint was changed.

| Outbox type | Public event | Channel | Verified payload |
| --- | --- | --- | --- |
| `ORDER_CREATED` | `order.created` | `hotel:{hotelId}:orders` | `orderId`, `orderNumber`, `grandTotal`, `currency`, `itemCount`, `subtotal`, `discountTotal`, `taxTotal` |
| `ORDER_PAID` | `order.paid` | `hotel:{hotelId}:orders` | `orderId`, `orderNumber`, `grandTotal`, `openCashDrawer`, `paymentMethod`, `paymentMethods` |
| `ORDER_STATUS_CHANGED` | `order.status_changed` | `hotel:{hotelId}:orders` | `orderId`, `status`, `reason` |
| `CATALOG_UPDATED` | `catalog.updated` | `hotel:{hotelId}:catalog` | Category: `categoryId`, `operation`, `active`; item: `itemId`, `categoryId`, `operation`, `available` |

The public envelope remains `eventId`, `hotelId`, `type`, and `payload`. Existing cancellation behavior is covered by `PosOrderServiceTest`: unpaid cancellation, manager confirmation for paid/partial orders, refund-state recording, repeat-cancel conflict, and completed-order conflict. The cancellation event continues to expose only `orderId`, `status`, and `reason`; refund details remain available through the existing order/receipt APIs, as specified in `DAY10_POST_PAYMENT_CANCELLATION.md`.

**Frontend verification boundary:** The backend event payloads are asserted against the shared documented mapping. No frontend files or live browser subscribers were exercised in this backend-only task, so a frontend two-tab receipt/render check remains a handoff item. `DELIVERED` is a relay acknowledgement, not proof that a browser rendered an event.

## Stage 3 - Retry, restart, and performance gate

**Status: VERIFIED (backend relay/recovery).**

Added `deliversAnOrderCreatedWhileCentrifugoIsRestarted` to `UrqrServerApplicationTests`. The test provisions a manager, category, and menu item over the HTTP API; stops the Centrifugo container; creates a real order; observes its persisted outbox event in `PENDING` with the first failed attempt recorded; restarts Centrifugo; then verifies the same event reaches `DELIVERED` with a retry attempt and exactly one outbox row. No event or database schema was changed.

The test container uses stable, dynamically selected host ports because Docker Desktop can change the forwarded port when a stopped container is restarted. Both the initial and restarted API endpoint are checked.

The outbox relay latency integration check passed the plan's `<500 ms` p95 target:

| Measurement | Result |
| --- | ---: |
| Enqueue transaction | 20.124 ms |
| Commit to acknowledgement, all measured events | 136.612 ms |
| 20-event burst p95 | 95.627 ms |
| Steady single-event p95 | 78.062 ms |

The existing Stage 1 run record also verifies ten sequential orders with distinct idempotency keys and replay of each key without duplicate creation, odd-paise GST arithmetic, and loaded outbox claim indexes (`STAGE1_EXECUTION_LOG.md`).

**External QA boundary:** A live two-browser/tab subscriber test and the QA-owned k6/standby run were not executed here. The backend restart integration test proves persistence and eventual Centrifugo acknowledgement, not client rendering or load behavior beyond the measured 20-event test.

## Stage 4 - Cleanup and regression verification

**Status: VERIFIED (local backend workspace).**

- Removed temporary `System.out` output from billing/catalog/payment tests while retaining their assertions.
- Audited `src/main/java/com/nelja/urqr/billing` and `src/test/java/com/nelja/urqr/billing`: no `System.out`, `System.err`, `printStackTrace`, or `log.debug`/`log.trace` matches remain.
- Ran `mvn -B clean test` with Docker Desktop/Testcontainers available. Surefire reports contain **150 tests across 29 suites, 0 failures, 0 errors, 0 skipped**. This includes the application integration suite (13 tests), the Centrifugo contract test, and order cancellation tests.
- `git diff --check` passed.
- The current branch is `Girish`; changes are local. No remote push or fork operation was performed.

## Files changed

| File | Reason |
| --- | --- |
| `src/test/java/com/nelja/urqr/UrqrServerApplicationTests.java` | Exercise an HTTP-created order through Centrifugo outage, persisted retry, restart, and eventual delivery; keep test-container host ports stable during restart. |
| `src/test/java/com/nelja/urqr/billing/outbox/CentrifugoPublisherTest.java` | Assert exact public event payload keys and values for the four shared schemas. |
| `src/test/java/com/nelja/urqr/billing/catalog/item/MenuCatalogCacheIntegrationTest.java` | Remove temporary performance `System.out` line; retain cache performance assertion. |
| `src/test/java/com/nelja/urqr/billing/payment/PaymentSwaggerHttpEndToEndTest.java` | Remove temporary payment/URL `System.out` lines; retain HTTP, payment, receipt, and analytics assertions. |
| `docs/STAGES2-4_EXECUTION_LOG.md` | Record dated evidence and handoff boundaries for this execution. |

All source edits are in backend test files. No production behavior, API contract, database migration, frontend, QA, auth/security, or other project folder was changed.

## Regression and impact assessment

- **API/database impact:** None; this change adds verification coverage and removes test-only console output.
- **Business behavior impact:** None intended. The restart scenario creates only disposable Testcontainers data.
- **Regression evidence:** Full clean Maven suite passed; event-contract and cancellation assertions pass; restart recovery and latency assertions pass.
- **Remaining handoff:** Frontend architect/QA should verify the four event mappings in the live two-tab subscriber and run their agreed k6/standby flow. The backend has not claimed browser-level delivery or a QA-owned load test.
