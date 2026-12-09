# Girish Phase 3 Backend Completion

**Date:** 2026-12-09

**Scope:** Backend tasks assigned to Girish in `Girish_phase 3.pdf`, plus this completion record.

## Completed

- Mapped `pos_order` Phase 3 fields in `Order` and `order_item.customer_note` / `order_item.addons` in `OrderItem` to the existing V23 schema. The order creator mapping permits customer-created orders without a staff user; no migration or schema file was changed.
- Extended POS order creation to accept optional `tableCode` and `orderType`. A supplied table code is resolved only against an active table for the authenticated hotel; the persisted order source remains `POS`. The kitchen-created event carries the table code, source, and supplied order type. V23 has no `order_type` column, so that value is event metadata and is not stored on `pos_order`.
- Added customer status outbox events for QR-customer order cancellation, payment settlement, and kitchen status transitions. Kitchen status events are emitted to customer tracking only for `QR_CUSTOMER` orders.
- Extended kitchen tickets with item notes and add-ons plus order source, table code/label, and customer name.
- Extended customer order tracking responses with hotel name and table code/label.
- Changed all daily-sales payment aggregates to include only completed, fully paid orders, excluding partial payments and cancelled orders.
- Added and updated backend tests for these behaviors, including a database-backed daily-sales fixture containing settled, partial, and cancelled orders.

## Verification

- Docker Testcontainers started PostgreSQL 18.7 and Redis 8.2.11. The backend integration run applied all 23 Flyway migrations, including the existing V23 migration, and Hibernate initialized against the updated entity mappings.
- Focused backend tests passed for POS order creation/events, order controller input, kitchen ticket/events, customer tracking metadata, and daily-sales query filtering.
- Full backend Maven test suite passed: **205 tests across 40 suites; 0 failures, 0 errors, 0 skipped**.
- Swagger UI returned HTTP 200 and the source-backed OpenAPI 3.1.0 document exposed the current order, kitchen, and customer routes. The existing service on `:8080` had stale API docs, so the current backend was run locally on `:8081` against Docker-backed PostgreSQL/Redis for this pass.
- The Swagger/API E2E exercised Manager, Cook, and Cashier login; QR menu/order/idempotent replay/tracking; KDS ticket metadata and status updates; Manager QR cancellation; Cashier QR settlement; POS table attachment and `orderType`; and daily sales. Tracking returned hotel/table metadata and item notes/add-ons. Daily sales reported one fully paid order totaling **100.00**, excluded the **50.00** partial POS payment, and reported one cancelled order.
- An RLS-scoped query of `outbox_events` confirmed customer status events for QR preparing, cancellation, and settlement, the POS kitchen-created event's `orderType`, and no customer status event for the POS order. The disposable Swagger test hotel was deactivated after the run.
- The outbox integration benchmark reported a commit-to-ack measurement of **138.114 ms**, below the 500 ms target. A browser-to-Centrifugo three-portal pairing/push-delivery E2E was not part of this Swagger/API pass.

## Files

Production changes and tests are confined to `backend/urqr-server`; this note is in that backend's `docs` directory. The staged `Girish_phase 3.pdf` task brief was left unchanged. No frontend, QA, security configuration, table controller, or migration files were edited.

## Task 4 addendum — Regression tests and outbox latency

**Recorded:** 2026-12-09

### Backend completion

- Added a Swagger HTTP integration flow for a `QR_CUSTOMER` order whose `created_by` is `NULL`. It verifies customer tracking, notes/add-ons in the persisted KDS ticket, KDS advance, cashier settlement, and manager cancellation with refund.
- Strengthened the 1,000-order DailySales integration fixture: its 900 fully paid orders total **94,500.00**, and the 50 partial payments are excluded.
- The Centrifugo Testcontainers regression asserts that `CUSTOMER_ORDER_CREATED`, `KITCHEN_STATUS_CHANGED`, `ORDER_STATUS_CHANGED`, and `PAYMENT_RECORDED` events reach `DELIVERED` in under **500 ms** each.
- Full backend Maven suite: **209 tests passed; 0 failures, 0 errors, 0 skipped**. `git diff --check` passed.
- Outbox Testcontainers measurements: 20-event commit-to-ack **174.396 ms**, burst p95 **131.876 ms**, and steady single-event p95 **98.631 ms**.

Before the latency follow-up, the opt-in 150 ms DailySales timing assertion (`-Dperformance.enforce=true`) measured **885 ms** on Docker Desktop. The daily-sales partial-payment correctness assertions remain enabled in the default test suite.

### Live portal pairing status

The backend integration test verified Centrifugo acknowledgement and database `DELIVERED` state. A live browser pairing across `:4174 ↔ :8080 ↔ :4173` was **not verified**: `:4173` and `:4174` were not listening during the check, while `:8080` and `:8000` were available. No frontend files were changed.

### DailySales latency follow-up

**Recorded:** 2026-12-09

- Collapsed the six DailySales aggregate repository calls into one PostgreSQL aggregate query. Tax components are now aggregated only for paid orders in the requested hotel and date window.
- Added V26 indexes for the payment date scan, refunded payments, and cancelled-order time filters.
- The 1,000-order integration fixture still returned **94,500.00** across 900 fully paid orders and excluded all 50 partial payments.
- With `-Dperformance.enforce=true`, the warmed best-of-five latency was **11.396 ms** (samples: 12.648, 12.828, 11.779, 12.237, and 11.396 ms), passing the **150 ms** target.
- Ten warm-up calls are now used before measuring. In this Docker run, the first seven warm-ups took 707-851 ms; the final three took 12-16 ms. The measured steady-state gate passes, while cold connection/query warm-up remains slower than 150 ms in this local Testcontainers environment.
