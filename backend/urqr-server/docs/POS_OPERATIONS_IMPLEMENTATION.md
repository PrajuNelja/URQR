# URQR POS operations

The current specification covers 20 restaurant scenarios across Spring Boot, PostgreSQL, Manager POS, Waiter mobile and tablet, Customer QR, and both kitchen clients. Table-level ordering remains disabled. The January 2027 integration changes use additive migrations V65–V70 on top of the existing database.

## Rules that supersede the earlier brief and implementation notes

- The previous 15-scenario checklist is superseded by the 20-scenario specification. Earlier API-only results do not establish browser coverage.
- The former all-chairs assignment rule still applies to transfers and physical splits. For merges, the requesting Waiter must have at least one selected chair. Other assigned Waiters vote, while an unassigned chair needs no vote. Managers can merge directly.
- A group may be formed before ordering. A target code is retained for compatibility with the command schema. It gives no QR priority. Each member QR uses the active server-side group.
- Paying a separate order leaves seating intact. Separating chairs ends their shared bill. The old requirement for a free destination applies only to moving selected whole orders or transferring a visit.
- The older optional cash-shift setting is retired. An open shift is mandatory for a cash sale or cash refund.
- The Manager still authorizes a post-kitchen void. An assigned Waiter can now send the reason from the order screen. Timer thresholds are per-policy values. The example 8 and 15 minutes are configurable.

## Findings and connected paths

| Flow | Root cause and change |
|---|---|
| Seating | An active-session check blocked pre-order grouping. The floor and QR clients previously used one chair as the whole bill. Chair operations now attach sessions and preserve origin, orders and kitchen IDs. Transfer changes the serving chair, invalidates the old visit access and records history. The floor projects the group once and lets staff select a member for orders. |
| Authorization | Assignment checks alone excluded other Waiters. A persistent hotel-scoped inbox records approvals, rejection, withdrawal, escalation and expiry. Locking and replay checks protect execution. The client refreshes pending requests on return. |
| QR checkout | Independent chair queries could present a subset of a group. Server-side membership resolves the balance. Payment validation locks orders, rejects stale membership and reconciles individual payment allocations. Checkout closes visits so a later scan starts clean. |
| Courses and kitchen | Held items and stale timers could be displayed as active work. Course state, server timestamps and the station policy drive both boards. Staff fire once and customer tracking reflects the state. The tablet sheet scrolls so course controls do not cover the service actions. |
| Inventory and voids | Stock and menu visibility must follow order creation and kitchen state. Recipe reservations and add-ons follow the order transaction. Queued cancellation releases stock. A Manager-approved post-preparation void records waste. The Manager sees the pending reason on the order. |
| Online refunds | A full refund lacked the confirming actor required by the order constraint. A read outside the tenant transaction could return a false missing result. Group member payment references also differed from the capture ID. Refunds resolve that ID through the captured group, check callback identity and amount, and retain the original payment and receipt. |
| Drawer | Previously the optional shift setting permitted untracked sales and two operators could open one drawer. A partial unique index protects open drawers. Payment posting locks the shift, closing saves the report and reprints read that snapshot. |
| Test infrastructure | Random three-letter prefixes collided in one shared test database. The application tests use sequential prefixes. A concurrent live recompilation also interfered with Spring test discovery, so server reloads and Maven test runs are separated. |

## Chair sessions, transfer, merge, and split

The backend now models a live chair visit with `service_session`. Order IDs, receipts, payments, and order item IDs remain stable during a move. Chair operations require a Manager or Waiter JWT and an `Idempotency-Key`. Waiters can request cross-assignment merges subject to the rules above. Managers may operate any chair in their hotel. Cashiers and customers cannot call these endpoints.

| Endpoint | Body | Behavior |
|---|---|---|
| `GET /api/v1/chair-operations/{chairCode}` | None | Returns active session ID, session version, open order IDs, and bill-group ID. |
| `POST /api/v1/chair-operations/{chairCode}/transfer` | `{"targetChairCode":"ROYA2","reason":"Guest moved"}` | Transfers an active session to a free chair, preserving the session and order identities. Rejects occupied/QR-locked destinations and live payment intents. |
| POST /api/v1/chair-operations/merge-requests | chairCodes, targetChairCode, reason | Returns EXECUTED for direct merges or PENDING with a request ID. Can create empty visits. |
| GET /api/v1/chair-operations/merge-requests | None | Role-scoped inbox, including pending requests after reconnect. |
| POST /api/v1/chair-operations/merge-requests/{requestId}/respond | decision | Affected Waiter chooses ACCEPT or REJECT. |
| POST /api/v1/chair-operations/merge-requests/{requestId}/cancel or /escalate | None | Requester withdraws a pending request or escalates a rejection. |
| POST /api/v1/chair-operations/merge-requests/{requestId}/manager-decision | decision | Manager chooses APPROVE or REJECT. |
| POST /api/v1/chair-operations/{chairCode}/split-bill | reason | Separate the merged chairs in place. |
| `POST /api/v1/chair-operations/{chairCode}/split` | `{"targetChairCode":"ROYA3","orderIds":["ORD-..."],"reason":"Separate guest bill"}` | Moves selected whole orders from the source chair session to another chair. Only open, fully unpaid orders without payment history can move. |

Each command is performed in a transaction and records audit and outbox entries. A split or transfer does not create a table-level order: moved order rows have `table_id = NULL` and retain the destination `chair_id`.
The existing grouped customer payment flow now accepts orders on multiple chairs when every selected chair belongs to the same active merged chair bill group. The server still validates each order tracking token, current chair group membership, order eligibility, and total. Grouped cash confirmation uses the same order set and checks waiter assignment for every member.
RLS on the chair-operation tables remains hotel-scoped. Waiter assignment is checked in the application service using the locked chair rows and the shared active-Waiter assignment guard.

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

An open operator shift is required for cash. Staff-entered cash, card, and UPI payments are attributed to the active operator shift; only cash sales alter expected drawer cash.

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

An assigned Waiter posts a reason to POST /api/v1/orders/{orderId}/items/{itemId}/void-request. A Manager reads GET /api/v1/orders/{orderId}/void-requests. The void approval is hashed at rest, expires after two minutes, is bound to one item, reason, Manager, and kitchen-state snapshot, and can be used once. The item-cancel request must provide the returned token in `X-Manager-Void-Approval` when cancelling an unpaid item in `PREPARING` or `READY`. Waiter cancellation remains limited to queued items on assigned chairs. Ordinary whole-order cancellation cannot bypass the post-kitchen Manager item approval.

## Shared Kitchen SLA policy

`GET /api/v1/kitchen/sla-policy?stationCode=ALL` is available to Managers and Cooks. Managers update a hotel-wide or station policy using:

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

V65 and V66 support separating bill groups and replaying split commands. V67 preserves order origin. V68 adds kitchen timer completion policy. V69 adds merge requests and approval rows with forced RLS. V70 makes the normalized drawer code unique among open shifts within a hotel. Before deployment, check existing open shifts for duplicate drawer codes ignoring case and surrounding spaces. Resolve duplicates by reconciling and closing the relevant shifts. The migration fails on a conflict and never closes or discards anyone's shift.

## End-to-end scenario results

- 1 Same waiter merge — PASS — browser run 2027-01-01T11-12-54, merged once.
- 2 Cross waiter accept — PASS — browser run 2027-01-01T11-12-54, approved and executed once.
- 3 Rejection then Manager approval — PASS — browser run 2027-01-01T11-12-54.
- 4 Manager rejection — PASS — browser run 2027-01-01T11-12-54, chair state unchanged.
- 5 Three chairs and multiple waiter approvals — PASS — browser run 2027-01-01T11-12-54.
- 6 Concurrent QR orders — PASS — browser run 2027-01-01T11-12-54, one bill without duplicate orders.
- 7 Competing merged payment intents — PASS — browser run 2027-01-01T11-12-54, one accepted and the competing request rejected.
- 8 Merged floor card — PASS — browser run 2027-01-01T11-12-54, one card with the combined total.
- 9 Chair split — PASS — browser run 2027-01-01T11-12-54, independent bills.
- 10 Chair transfer — PASS — browser run 2027-01-01T11-12-54, serving chair and kitchen ticket preserved.
- 11 Hold, fire, kitchen SLA, pay and checkout — PASS — browser run 2027-01-01T11-12-54.
- 12 Inventory reserve, waiter void request, Manager approval, waste and refund — PASS — browser run 2027-01-01T11-12-54.
- 13 Cash shift, merged settlement, refund and Z report — PASS — browser run 2027-01-01T11-12-54.
- 14 Payment versus merge race — PASS — browser run 2027-01-01T11-12-54, no partial result.
- 15 Competing orders for last stock — PASS — browser run 2027-01-01T11-12-54, one order accepted.
- 16 Duplicate refund callback — PASS — browser run 2027-01-01T11-12-54, one refund row and one success audit.
- 17 Offline Waiter return — PASS — browser run 2027-01-01T11-12-54, pending request appeared after reconnect.
- 18 Assignment changed before approval — PASS — browser run 2027-01-01T11-12-54, approval requirements refreshed.
- 19 Cross hotel access — PASS — browser run 2027-01-01T11-12-54, access rejected.
- 20 Checkout and fresh independent QR visits — PASS — browser run 2027-01-01T11-12-54.
- 21 Four chair physical split and settlement — PASS — browser run 2027-01-01T11-12-54.
- 22 Held course transfer and fire — PASS — browser run 2027-01-01T11-12-54.
- 23 Separate payment for one order on a merged bill — PASS — browser run 2027-01-01T11-12-54.
- 24 Requester withdraws and a late accept is ignored — PASS — browser run 2027-01-01T11-12-54.
- 25 Partial refunds after merged checkout, retry and over-refund guard — PASS — browser run 2027-01-01T11-35-19.
- 26 Merge an unassigned chair without extra approval — PASS — browser run 2027-01-01T11-35-19.

Evidence JSON, screenshots, database snapshots and traffic capture are under test-results/pos-operations/2027-01-01T11-12-54 and test-results/pos-operations/2027-01-01T11-35-19.

## Verification status

The disposable database uses the urqr_app role for evidence reads with transaction-local hotel context. The Edge harness signs in separate Waiter, Manager, Cook and kitchen display contexts and opens customer devices for QR flows. Browser actions drive the workflows. Fixture creation, signed payment events, replay and negative checks also use HTTP. The development gateway simulates Razorpay. No real funds or physical printer were used. Scenario 25 verified merged-payment partial refunds with the development gateway. The full-suite p95 result during concurrent E2E load is preserved as a failed run even though its isolated rerun passed.
