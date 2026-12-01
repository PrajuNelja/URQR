# URQR POS — Day 9–12 Backend Completion Checklist

**Scope:** backend and `docs/` only. No frontend files were modified. No commits, pushes, forks, or branch changes were made.

**Overall status:** implementation and IDE compile check completed; full test and live release verification remain incomplete because Maven could not be started in this environment. See Day 12 and the verification limits below.

## Day 9 — Menu management and Day 10 preparation

- [x] Confirmed category/item create, update, availability, deactivate, and safe category delete paths already audit changes, enqueue `CATALOG_UPDATED`, and schedule tenant catalog cache eviction after commit. Evidence: `MenuCategoryController`, `MenuItemController`, their unit tests, and `MenuCatalogCacheIntegrationTest`.
- [x] Added case-insensitive duplicate-name checks for categories and active menu items. The database has corresponding protection in V17. Duplicate writes return the existing API error envelope with HTTP 409.
- [x] Preserved category-in-use protection: category deactivation/delete returns 409 while active items reference it.
- [x] Confirmed order creation rejects an unavailable menu item with HTTP 400; added a targeted test using a persisted-but-unavailable item.
- [x] Recorded the cancellation/outbox shape and tenant channel contract for Day 10.
- [ ] Live `/pos/menu` integration, Redis mutation/eviction, and PostgreSQL outbox rows were not re-exercised in this turn. Existing Redis integration tests and controller tests cover these behaviors but were not rerun.

## Day 10 — Cancellation and Centrifugo event delivery

- [x] Added nullable `pos_order.cancelled_at` with additive Flyway V16. Existing `cancel_reason` already stores the reason, so no duplicate reason column was added.
- [x] Cancellation now returns 409 for an already-cancelled, completed, or payment-bearing order; successful cancellation stores reason/time, writes audit, and enqueues `ORDER_STATUS_CHANGED` in the same transaction.
- [x] Kept cancellation limited to open, unpaid orders. Cancelling a paid order would need a refund/reversal policy not specified by this work; the current system rejects cancellation when any payment exists.
- [x] Centrifugo wire names now map to `order.created`, `order.paid`, `order.status_changed`, and `catalog.updated`.
- [x] Order events publish to `hotel:{hotelId}:orders`; catalog updates publish to `hotel:{hotelId}:catalog`. Event UUID remains the downstream idempotency key.
- [x] Documented the stable Centrifugo envelope: `{ eventId, hotelId, type, payload }`. Payload shapes are: `order.created` → `orderId`, `orderNumber`, `grandTotal`, `currency`, `itemCount`, `subtotal`, `discountTotal`, `taxTotal`; `order.paid` → `orderId`, `orderNumber`, `grandTotal`, `paymentMethod`, `paymentMethods`, `openCashDrawer`; `order.status_changed` → `orderId`, `status`, `reason`; `catalog.updated` → category/item ID, `operation`, and active/availability state. `paymentMethod` fields are present for paid tenders; status is `CANCELLED` for cancellation.
- [x] Realtime token API now supplies signed subscription tokens for both tenant channels. Updated the backend API contract, OpenAPI snapshot, Swagger test flow, and Spring Modulith named-interface declarations.
- [x] Added publisher HTTP-contract tests for all four event types/channels and poller tests for success, retry, and partial-batch acknowledgement.
- [ ] Live Centrifugo delivery, two-tab event latency, and stop/restart resilience were not exercised because no Centrifugo server or Docker command is available here.

## Day 11 — Offline replay, menu validation, and hardening

- [x] Added a 12-checkout idempotency replay test: distinct keys create 12 results, and replaying a completed key returns the saved result without a 13th creation.
- [x] Added concurrent database-backed `BusinessIdGenerator` allocation coverage for 40 IDs. The generator uses one atomic `INSERT ... ON CONFLICT ... RETURNING` counter per prefix.
- [x] Serialized checkout with item/category availability changes using deterministically ordered pessimistic row locks.
- [x] Added edge-price/GST arithmetic coverage for odd-paise prices and 0%, 5%, 12%, and 18% combined slabs, asserting gross minus discount plus taxes equals line total in paise.
- [x] Menu request validation now requires a positive price, bounds GST/discount rates to 0–100, and rejects missing availability/status booleans. Duplicate item/category names are checked case-insensitively and also protected by V17 indexes.
- [x] Reviewed outbox query/index pairing. The claim query filters only due `PENDING` and expired `PROCESSING` rows; V6 has partial indexes for both sets, so delivered/dead rows are excluded from the polling scan.
- [x] Removed billing poller debug timing logs. A source search found no remaining `System.out` or `log.debug` statements in production billing classes.
- [x] Added receipt/cancellation timestamp assertions in service tests; receipts remain generated only after successful payment.
- [x] Receipt/cancel business rule checked: an unpaid cancelled order has no receipt because receipts are created only after successful payment. Returning a cancelled receipt/status would conflict with that invariant and require a separately approved cancellation receipt/refund contract; no such behavior was invented.
- [ ] k6 full-endpoint p95 under 300 ms and coverage percentage were not measured in this environment.

## Day 12 — Regression and release sign-off

- [x] Added a PostgreSQL integration test that migrates to V15, upgrades through V16/V17, and checks cancellation column, uniqueness indexes, and outbox indexes.
- [x] Updated `backend/urqr-server/API_CONTRACT.md`, `backend/urqr-server/backend-api-docs.json`, and `docs/API_ENDPOINT_TEST_FLOWS.md` to describe the new additive response fields, cancellation timestamp, price validation, event names, and channels.
- [x] IDE project compile check after the implementation: **successful, zero reported problems**.
- [x] Working branch at inspection: `Girish`; HEAD `15faeacd3ff9dc51ab42e03896cb14d95dd622ba`, identical to `origin/develop` at inspection. No local `develop` branch was present. Changes remain uncommitted on `Girish`, consistent with the request to keep work local and avoid forks/pushes.
- [ ] Maven unit/integration suites were not rerun. `mvn` is absent from PATH; `mvnw.cmd -o -version` failed because wrapper distribution 3.9.9 is not cached, and network access to Maven Central was unavailable.
- [ ] The earlier payment report records a passing isolated HTTP checkout run for CASH/CARD/UPI and a prior full-suite result of 22 suites / 92 tests. That report predates these Day 9–12 edits and is not a post-change regression result.
- [ ] No JaCoCo/Maven coverage report or GitHub Actions status for a `v0.2.0` tag was generated/checked. No tag was created.
- [ ] Live final checkout, menu/cancel smoke, live backend logs, Centrifugo latency, k6, and remote CI cannot be claimed from the available evidence.
- [ ] Day 12 merge/push/release publication was not performed. `Girish` already matched the fetched `origin/develop` commit at inspection; your prior instruction was to keep changes local on `Girish` and avoid a fork/push.

## Backend files changed

- Cancellation and order rules: `Order`, `PosOrderService`, `OrderControllerTest`, `PosOrderServiceTest`.
- Menu validation/concurrency: `MenuCategoryController`, `MenuCategoryRepository`, `MenuItemController`, `MenuItem`, `MenuItemRepository`, and catalog tests.
- Realtime contracts: `CentrifugoChannels`, `CentrifugoTokenService`, `RealtimeTokenController`, `CentrifugoPublisher`, `OutboxPoller`, and relevant package declarations/tests.
- Schema: V16 cancellation timestamp; V17 preflight plus unique category and active-item name indexes.
- Regression tests: order idempotency, paise arithmetic, menu input validation, outbox publishing/polling, Flyway upgrade, and concurrent business-ID allocation.
- API documentation: `backend/urqr-server/API_CONTRACT.md` and `backend/urqr-server/backend-api-docs.json`.

## Verification limits / next local step

The compile check establishes source/build-model validity, not test correctness or runtime behavior. To finish the remaining verification, run from `backend/urqr-server` in an environment with Maven 3.9.9 and Docker available:

```powershell
./mvnw.cmd -B test
```

Then run the live Centrifugo/k6 smoke against disposable infrastructure, produce JaCoCo coverage if configured, and check CI/tag state before sign-off. The database tests intentionally fail V17 if pre-existing case-insensitive duplicates are present; inspect and resolve such data through the approved deployment process before applying the migration to a populated database.
