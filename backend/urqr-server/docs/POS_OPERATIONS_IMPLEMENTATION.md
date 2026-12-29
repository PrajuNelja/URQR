# POS Operations Backend Implementation

**Scope:** `backend/urqr-server` only  
**Database changes:** `V59__pos_operations_foundation.sql` through `V62__link_kitchen_addon_items_to_inventory_lines.sql` (additive)  
**Table ordering:** remains disabled by default; the new seating and bill operations are chair-scoped.

This document describes the backend implementation currently present in the working tree. It is not a release sign-off: the Maven build, database migration, Swagger calls, and race tests still need to be run in the project environment.

## Chair sessions, transfer, merge, and split

The backend now models a live chair visit with `service_session`. Order IDs, receipts, payments, and order item IDs remain stable during a move. Chair operations require a Manager JWT and an `Idempotency-Key`.

| Endpoint | Body | Behavior |
|---|---|---|
| `GET /api/v1/chair-operations/{chairCode}` | None | Returns active session ID, session version, open order IDs, and bill-group ID. |
| `POST /api/v1/chair-operations/{chairCode}/transfer` | `{"targetChairCode":"ROYA2","reason":"Guest moved"}` | Transfers an active session to a free chair, preserving the session and order identities. Rejects occupied/QR-locked destinations and live payment intents. |
| `POST /api/v1/chair-operations/merge` | `{"chairCodes":["ROYA1","ROYA2"],"targetChairCode":"ROYA1","reason":"Combine party bill"}` | Links active chair sessions and their orders to a chair bill group. Source chairs, QR locks, sessions, and order chair codes are retained. |
| `POST /api/v1/chair-operations/{chairCode}/split` | `{"targetChairCode":"ROYA3","orderIds":["ORD-..."],"reason":"Separate guest bill"}` | Moves selected whole orders from the source chair session to another chair. Only open, fully unpaid orders without payment history can move. |

Each command is performed in a transaction and records audit and outbox entries. A split or transfer does not create a table-level order: moved order rows have `table_id = NULL` and retain the destination `chair_id`.
The existing grouped customer payment flow now accepts orders on multiple chairs when every selected chair belongs to the same active merged chair bill group. The server still validates each order tracking token, current chair group membership, order eligibility, and total. Grouped cash confirmation uses the same order set and checks waiter assignment for every member.

## Hold and fire courses

Order lines accept an optional `courseNumber` field. Existing requests that omit it continue to use course 1, which is created in the fired state so current kitchen behavior remains intact. The order course record stores `HELD`, `FIRED`, or `COMPLETED` separately from each item's kitchen state.

| Endpoint | Access | Behavior |
|---|---|---|
| `GET /api/v1/orders/{orderId}/courses` | Manager; assigned Waiter for that chair | Lists course state and item counts. |
| `POST /api/v1/orders/{orderId}/courses/{courseNumber}/fire` | Manager; assigned Waiter for that chair | Fires a held course once, requires earlier courses to be completed, and enqueues KDS/customer events. |

KDS queries omit held items. Each kitchen item DTO includes course number/state and SLA timestamps/thresholds. Course completion is recorded when all its items are served or cancelled.

## Recipe inventory and automatic availability

PostgreSQL is authoritative for stock. Redis caches recipe definitions only; ingredient balances and reservations are always read and locked in PostgreSQL. Order creation reserves configured menu-item and selected add-on recipe quantities atomically. Repeated order writes reserve only the new quantity delta; queued stock reductions release the excess. A later KDS add-on ticket now records its parent order-item and the selected add-on recipe IDs. Moving that ticket to `PREPARING` consumes only that ticket's recipe quantity from the order-item reservation, leaving reservations for other queued rounds intact. Cancellation releases queued stock or records waste for consumed stock. Stock adjustments require a reason and idempotency key. Recipe/stock changes update `menu_item.inventory_available` and computed add-on availability, publish catalog events, and evict the public-menu cache.

| Endpoint | Access | Example body |
|---|---|---|
| `GET /api/v1/inventory/ingredients` | Manager | None |
| `POST /api/v1/inventory/ingredients` | Manager | `{"name":"Tomato","baseUnit":"g","initialQuantity":5000}` |
| `POST /api/v1/inventory/ingredients/{ingredientId}/adjustments` | Manager | `{"quantityDelta":250,"reason":"Supplier delivery"}` plus `Idempotency-Key` |
| `GET /api/v1/inventory/menu-items/{menuItemId}/recipe` | Manager | None |
| `PUT /api/v1/inventory/menu-items/{menuItemId}/recipe` | Manager | `{"components":[{"ingredientId":"...","quantityPerUnit":120}]}` |
| `GET /api/v1/inventory/menu-item-addons/{addonId}/recipe` | Manager | None |
| `PUT /api/v1/inventory/menu-item-addons/{addonId}/recipe` | Manager | `{"components":[{"ingredientId":"...","quantityPerUnit":15}]}` |

The public menu exposes an item as available only when it is active, manually available, and `inventory_available` is true. The order endpoint repeats the stock check, so stale client menus cannot oversell configured recipes.

## Cashier shifts and Z reports

The database stores cashier shifts, cash movements, payment-to-shift links, and an immutable Z-report snapshot. Managers, Cashiers, and Waiters can open/operate their own shift; Managers can inspect other shifts. Cash movements require idempotency keys. Closing a shift locks it, calculates expected drawer cash from the ledger, and saves one snapshot for later reads/reprints.

| Endpoint | Body |
|---|---|
| `POST /api/v1/cashier-shifts` | `{"drawerCode":"TILL-1","openingFloat":2000.00}` |
| `GET /api/v1/cashier-shifts/current?drawerCode=TILL-1` | None |
| `POST /api/v1/cashier-shifts/{shiftId}/movements` | `{"type":"PAID_OUT","amount":100.00,"reason":"Petty cash"}` plus `Idempotency-Key` |
| `POST /api/v1/cashier-shifts/{shiftId}/refunds` | `{"paymentId":"...","amount":50.00,"reason":"Cash refund"}` plus `Idempotency-Key` |
| `POST /api/v1/cashier-shifts/{shiftId}/close` | `{"countedCash":2310.00,"reason":"End of shift"}` |
| `GET /api/v1/cashier-shifts/{shiftId}/z-report` | None |
| `GET /api/v1/cashier-shifts/{shiftId}/z-report.csv` | None; downloads itemized CSV |
| `GET /api/v1/cashier-shifts/{shiftId}/z-report/print` | None; returns UTF-8 plain text for the local print client |

For backwards compatibility, `app.features.cashier-shifts-required` defaults to `false`. Cash payments continue to work without a shift until the cashier/Waiter shift workflow is deployed; set it to `true` to require an open shift for cash payments. Staff-entered cash, card, and UPI payments are attributed to the active operator shift; only cash sales alter expected drawer cash.

The saved snapshot includes payment-method totals, allocated CGST/SGST/VAT, refund states, item-level paid allocations, and cash-movement rows. It can be read as JSON or exported as CSV. The plain-text print endpoint returns a printer-friendly report for the local print client/bridge; the API does not control the local printer.

## Manager refunds and PIN-gated voids

Online full and partial refunds are Manager-only and must refer to a captured Razorpay payment. The server validates the remaining refundable balance, persists an idempotent request, calls Razorpay outside the database transaction, and reconciles the result through the HMAC-verified payment webhook. Cash refunds are recorded through the shift cash-out route above.

| Endpoint | Body / header |
|---|---|
| `POST /api/v1/payments/{paymentId}/refund` | `{"amount":50.00,"reason":"Guest dispute"}` plus `Idempotency-Key` |
| `GET /api/v1/payment-refunds/{refundId}` | None |
| `POST /api/v1/payment-refunds/{refundId}/reconcile` | None; checks the original Razorpay receipt first, then retries with the same receipt idempotency key only if no matching provider refund exists |
| `POST /api/v1/manager/void-pin` | `{"pin":"123456","currentPin":null}` for first setup; rotation requires current PIN |
| `POST /api/v1/manager/void-pin/approvals` | `{"orderId":"...","itemId":"...","pin":"123456","reason":"Quality issue"}` |

The void approval is hashed at rest, expires after two minutes, is bound to one item, reason, Manager, and kitchen-state snapshot, and can be used once. The item-cancel request must provide the returned token in `X-Manager-Void-Approval` when cancelling an unpaid item in `PREPARING` or `READY`. Waiter cancellation remains limited to queued items on assigned chairs. Ordinary whole-order cancellation cannot bypass the post-kitchen Manager item approval.

## Shared Kitchen SLA policy

`GET /api/v1/kitchen/sla-policy?station=ALL` is available to Managers and Cooks. Managers update a hotel-wide or station policy using:

```json
{
  "stationCode": "ALL",
  "warningSeconds": 300,
  "overdueSeconds": 720,
  "startEvent": "ITEM_QUEUED"
}
```

KDS item responses include `slaStartedAt`, `slaWarningSeconds`, and `slaOverdueSeconds`. `COURSE_FIRED` can be selected as the SLA start event for course-controlled orders. Kitchen item state stays in PostgreSQL; policy reads use Redis.

## Redis cache policy

| Cache | TTL | Source of truth | Eviction |
|---|---:|---|---|
| `dailySales` | 3 seconds | PostgreSQL sales/payment rows | Existing order/payment/kitchen write paths |
| `publicMenu` | 20 seconds | PostgreSQL menu and availability | Catalog and inventory writes |
| `kitchenSlaPolicy` | 10 seconds | PostgreSQL policy row | Policy updates |
| `inventoryRecipes` | 30 seconds | PostgreSQL recipe rows | Recipe updates |

Redis outages are handled as cache failures so reads fall through to PostgreSQL and writes stay successful. A failed eviction leaves the short TTL as the upper bound for stale cached data. Redis must still be configured in the runtime environment for the latency benefit.

## Database and tenant protections

`V59__pos_operations_foundation.sql` adds the session/bill-group, course, inventory, shift/cash, refund, Manager void, and kitchen SLA tables; it also adds chair physical-layout metadata and order/payment columns. `V60__grouped_payment_chair_bill_group.sql` links grouped payment records to a merged chair bill. `V61__inventory_addon_recipes.sql` adds the add-on recipe FK, computed inventory availability, and reservation deltas. `V62__link_kitchen_addon_items_to_inventory_lines.sql` links later-round KDS items to their order lines and snapshots selected add-on recipe IDs for ticket-scoped stock consumption. New tenant-owned tables have forced RLS and the hotel isolation policy. The course/SLA services bind tenant context before JDBC reads/writes. No existing Flyway migration was edited.

Table ordering stays controlled by `app.features.table-level-ordering-enabled` and remains off by default. Physical table association is descriptive layout data for chairs; order placement, assignment, transfer, merge, and split remain chair-level.

## Verification status

The working tree now includes ticket-scoped add-on inventory consumption, refund reconciliation, and Z-report export/print payload gaps described above. IntelliJ's backend project build reports success with no problems. Maven tests and database-backed tests have not run in this pass: the terminal runner failed during setup before Maven could start, and Docker-backed PostgreSQL/Redis end-to-end verification is pending the user's Docker reinstall.

The plain-text print endpoint supplies report content only. A local Manager client must send it to the installed print bridge; physical printer output has not been verified.

## Verification commands

Run from the repository root after the environment is ready:

```powershell
.\backend\urqr-server\mvnw.cmd -B -f .\backend\urqr-server\pom.xml test
```

Then start the backend with PostgreSQL and Redis, inspect `/v3/api-docs`, and execute the chair transfer/merge/split, held-course, stock-reservation, shift close, refund webhook, and void-PIN flows against disposable test data. For inventory, append two kitchen rounds to one order, advance each add-on ticket to `PREPARING` separately, and verify each transition consumes only its own reserved ingredient quantity. Include concurrent stock reservation, payment-versus-chair-move, and shift-close-versus-cash-payment cases before release.
