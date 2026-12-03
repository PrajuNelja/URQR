# Day 7-12 Backend Test Execution

**Execution date:** 2026-12-02  
**Result:** Full backend Maven test suite passed.  
**Scope:** `backend/urqr-server`; frontend files and root-level documentation were not changed.

## Run result

- Maven 3.9.9, Java 21.0.6, Spring Boot 4.1.2.
- Command: Maven `-B test`, run from `backend/urqr-server` using the locally cached Maven distribution.
- Build: `BUILD SUCCESS`; 145 tests across 28 test classes; 0 failures, 0 errors, 0 skipped.
- Compiled 102 production source files and 28 test source files.
- Duration reported by Maven: 5 minutes 49 seconds.
- Testcontainers used PostgreSQL 18.7, Redis 8.2.11, and Centrifugo 6.10.3.
- Flyway migrated a fresh database through V20; the migration integration test upgraded a V15 fixture through V20.
- `ModularityTests` passed. RLS and transaction atomicity integration tests passed.

The Maven wrapper could not download Maven while network access was restricted. The cached Maven 3.9.9 executable was used; dependency resolution was allowed for the missing Spring Boot parent before the suite ran.

## Day-by-day backend coverage

| Day | Scenarios exercised | Result and evidence |
|---|---|---|
| 7 - Live order/menu integration | Category and item controller flows; request validation; catalog cache; order creation; receipt retrieval; same-key idempotency and changed-payload conflict. | Passed in `MenuCategoryControllerTest`, `MenuItemControllerTest`, `MenuRequestValidationTest`, `MenuCatalogCacheIntegrationTest`, `OrderControllerTest`, `PosOrderServiceTest`, `PaymentSwaggerHttpEndToEndTest`, and `UrqrServerApplicationTests`. |
| 8 - Payment methods | CASH, CARD, and UPI order payment and receipt flows; mixed tender; cash-drawer behavior; payment method recorded in responses/events. | All three payment types passed in HTTP integration. `PaymentControllerTest`, `PaymentMethodValidationTest`, `PaymentSwaggerHttpEndToEndTest`, and `UrqrServerApplicationTests` passed. |
| 9 - Menu management | Category/item CRUD, duplicate/invalid input, category-in-use conflicts, availability changes, immediate Redis cache behavior, unavailable-item order rejection, GST arithmetic, catalog event enqueue. | Passed in menu controller/validation/cache tests, `OrderCalculationEngineTest`, and `UrqrServerApplicationTests`. An unavailable item returned 400 and did not create an order/outbox event. |
| 10 - Cancellation and outbox | Unpaid, fully paid and partially paid cancellation; manual refund confirmation; manager-only authorization; payment preservation/refund marking; late payment rejection; receipts and sales totals; outbox event types/retries/delivery. | Passed in `PosOrderServiceTest`, `OrderControllerTest`, `PaymentSwaggerHttpEndToEndTest`, `ReceiptControllerTest`, `DailySalesServiceTest`, `CentrifugoPublisherTest`, `OutboxPollerTest`, `RlsAndAtomicityIntegrationTest`, and `UrqrServerApplicationTests`. Missing refund confirmation returned 400 without mutation; cashier cancellation returned 403; repeated/late operations were rejected; manager cancellation returned 200. |
| 11 - Reliability/performance | Ten distinct order keys and idempotent replays; price/tax arithmetic; order search plan; 80-order concurrent burst; outbox burst/steady relay; cache warm path. | Tests passed. Timings from this run are recorded below. These are focused integration measurements, not an all-endpoint k6 run. |
| 12 - Regression/release checks | Full regression suite; Modulith boundaries; tenant RLS and transaction atomicity; fresh and upgrade migrations. | Backend regression, `ModularityTests`, RLS/atomicity, and Flyway checks passed. No develop merge or remote CI/tag check was performed. |

## Test classes executed

The 28 passing classes were: `DailySalesControllerTest`, `DailySalesServiceTest`, `RoleControllerTest`, `PlatformHotelStaffControllerTest`, `HotelServiceTest`, `AuthControllerTest`, `CentrifugoTokenServiceTest`, `OrderIdempotencyFilterTest`, `RsaKeyPropertiesTest`, `TenantFilterTest`, `TenantSecurityServiceTest`, `MenuCategoryControllerTest`, `MenuCatalogCacheIntegrationTest`, `MenuCatalogCacheTest`, `MenuItemControllerTest`, `MenuRequestValidationTest`, `OrderCalculationEngineTest`, `OrderControllerTest`, `PosOrderServiceTest`, `CentrifugoPublisherTest`, `OutboxPollerTest`, `PaymentControllerTest`, `PaymentMethodValidationTest`, `PaymentSwaggerHttpEndToEndTest`, `ReceiptControllerTest`, `ModularityTests`, `RlsAndAtomicityIntegrationTest`, and `UrqrServerApplicationTests`.

## Measurements from this execution

| Measurement | Result |
|---|---:|
| Redis catalog warm-cache p95 | 2.965 ms |
| Order list page size 20 p95 | 72.150 ms |
| Concurrent 80-order burst | 6,258 ms |
| Outbox 20-event burst acknowledgement p95 | 145.258 ms |
| Outbox steady acknowledgement p95 | 118.713 ms |

The outbox measurements end at relay acknowledgement, not browser receipt/render. The 80-order measurement is a single Testcontainers integration scenario and does not substitute for the Day 11 all-endpoint k6 workload.

## Test-run observations

Maven exited successfully with all test cases passing. During Testcontainers shutdown, the log included non-failing Lettuce Redis reconnect and Hikari connection-validation messages as containers were stopped/replaced between Spring test contexts. They did not produce test errors or failures; the run report records them for follow-up if the test harness is hardened.

## Boundary of this test run

This verifies the complete automated **backend** suite for the current local branch. It does not verify a live frontend/browser session, frontend receipt watermark, browser Centrifugo subscriber, a production external money transfer, full endpoint k6 load, a production-like migration lock rehearsal, GitHub Actions/tag state, or a develop merge. These are not exercised by this backend Maven command.

See [DAY10_POST_PAYMENT_CANCELLATION.md](DAY10_POST_PAYMENT_CANCELLATION.md) for the manual refund contract and [OUTBOX_EVENT_TRACKING_GUIDE.md](OUTBOX_EVENT_TRACKING_GUIDE.md) for event delivery checks.
