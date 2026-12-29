# POS Operations Features: Issues and Solution Plan

**Status:** Implementation is in progress; API and migration details are being added in the backend.  
**Scope:** Table/chair transfer, bill merge/split, course hold/fire, recipe inventory and automatic sold-out, cashier shifts and Z reports, refunds/voids, and kitchen SLA alerts.

**PDF:** [Open the issues and solutions PDF](POS_OPERATIONS_FEATURES_ISSUES_AND_SOLUTIONS.pdf).

**Implementation record:** [POS operations backend implementation](POS_OPERATIONS_IMPLEMENTATION.md).

**Location rule:** Transfer, merge, and split operate on chairs and chair service sessions. A table may describe the physical layout for multiple chairs, but table-level ordering remains disabled and these operations must not move a bill to a table.

## Summary

These features fit the existing Spring/PostgreSQL/React system, but they need durable backend records and transaction rules before the screens are added. The main design constraint is that current orders are tied to either a table or a chair, while chairs are intentionally detached from tables. The safest path is to add explicit session and bill-group concepts, preserve existing order/payment identities, and keep the current table QR ordering feature disabled unless it is separately enabled.

| Priority | Issue | Solution |
|---|---|---|
| P0 | Chair and table location semantics do not support the proposed transfer flow | Add an explicit active service-session/bill-group model and an optional physical table-to-chair association |
| P1 | Kitchen has item states but no held/released course state | Persist course state and publish KDS work only when a course is fired |
| P1 | Backend has manual availability, not ingredient inventory | Add recipes, stock ledger/reservations, and atomic order-time stock checks |
| P1 | No cashier shift/drawer reconciliation model | Persist shifts and cash movements; calculate Z reports from the ledger |
| P1 | No staff-initiated Razorpay refund or server-side void PIN | Add an idempotent refund workflow and a backend-verified manager override |
| P2 | KDS thresholds differ between the two kitchen clients | Use one hotel/station SLA contract; keep existing chimes and align both displays |

## 1. Table transfer, merge, and split

### Current issue

- `V40__detach_chairs_from_tables.sql` removed the required chair-to-table relationship. `DiningChair` has no table ID, and order creation rejects supplying both `tableCode` and `chairCode`.
- Table-ordering is disabled by default through `app.features.table-level-ordering-enabled`; table management still exists, but this does not provide the requested session transfer behavior.
- There are no transfer, table merge, or order split APIs. An order has a single table or chair location. Payments and item allocations are attached to an order, and receipts are unique per order.
- Grouped customer payments group eligible orders from the same table or chair. They settle those orders together; they do not move sessions, merge order history, or create a single merged receipt.

References: [TableOrderingFeature.java](../src/main/java/com/nelja/urqr/auth/security/TableOrderingFeature.java), [OrderController.java](../src/main/java/com/nelja/urqr/billing/order/OrderController.java), [DiningChair.java](../src/main/java/com/nelja/urqr/billing/table/DiningChair.java), [V40__detach_chairs_from_tables.sql](../src/main/resources/db/migration/V40__detach_chairs_from_tables.sql).

### Solution

1. Preserve chair-level ordering as the authority for waiter assignment and customer QR access. Add a **nullable** table association for physical layout only, allowing one table to have multiple chairs while still allowing standalone chairs. Do not turn table QR ordering back on as part of this work.
2. Add a hotel-scoped `service_session` record for the active seated visit and a `bill_group` record for one or more orders that will settle together. Keep every `order_id`, `order_item_id`, payment, and receipt stable; do not delete and recreate orders to simulate a merge.
3. Add an append-only `session_location_history` record with actor, source, target, reason, and timestamp. A transfer changes the current session location; historical orders and receipts keep their original identifiers and snapshots.
4. Merge by linking eligible chair sessions and their existing orders to one bill group while preserving each order's original chair, service session, and QR lock. Split by moving selected whole, open, unpaid orders from one chair session to another chair; never convert the operation into table-level ordering. Keep paid items with their original payment. Reject splits that would divide an active gateway payment reservation or change an item that is already settled.
5. Run each transfer/merge/split in one database transaction. Lock source and destination sessions, chairs, orders, and bill groups in stable ID order. Reject occupied destinations and active payment intents; or explicitly expire/cancel the intent before the operation. Move or reassign the chair lock atomically so another device cannot claim it mid-transfer.
6. Check waiter assignment in the service layer for every waiter operation. Chair transfer, merge, and split are Manager-only. Waiter order, payment, call, and chair actions still require active assignment to the chair. Keep this policy server-enforced.
7. Publish outbox events after commit so customer tracking, waiter floor, kitchen tickets, and billing views refresh together. Grouped-payment validation must use the new bill group and reject stale membership after a move.

Chair-level route shapes:

- `POST /api/v1/chair-operations/{chairCode}/transfer` — move one active chair session to an available chair.
- `POST /api/v1/chair-operations/merge` — merge active chair bills and retain every order under its original chair session.
- `POST /api/v1/chair-operations/{chairCode}/split` — move selected unpaid whole orders to another chair.

## 2. Hold and fire courses

### Current issue

Order items have persisted `QUEUED → PREPARING → READY → SERVED` states, but no course or release state. The kitchen query currently returns all non-cancelled items. The POS “Hold Cart” is an unsubmitted in-memory cart, not a kitchen course hold. Add-on KOT rounds represent later-added items, not courses.

References: [OrderItem.java](../src/main/java/com/nelja/urqr/billing/order/OrderItem.java), [KitchenService.java](../src/main/java/com/nelja/urqr/kitchen/KitchenService.java), [cartStore.ts](../../../frontend/manager-pos/src/lib/cartStore.ts).

### Solution

1. Add `order_course` with hotel/order/course number, label, state (`HELD`, `FIRED`, `COMPLETED`), `fired_at`, `fired_by`, and a version. Link order items to a course. Orders with no course selection default to one immediately fired course to preserve current behavior.
2. Accept course assignments in customer and staff order requests. Validate all course and item IDs against the same hotel/order and snapshot the assignment at order creation.
3. Add an idempotent `POST /api/v1/orders/{orderId}/courses/{courseNumber}/fire` operation. Only Manager or the Waiter assigned to that chair may fire a course. A repeated request returns the existing fired state without creating a duplicate KOT.
4. Filter held items from both KDS APIs. On fire, enqueue the course ticket and realtime event transactionally. Customer tracking should show “waiting for next course” rather than reporting the held items as queued/preparing.
5. Start the KDS SLA clock at `fired_at`, not at initial order creation. Keep kitchen preparation state separate from course release state; never overload `kitchen_status` to mean “held.”

## 3. Recipe inventory and automatic sold-out

### Current issue

The backend `MenuItem` has a manual `available` boolean, but no ingredient quantity, recipe, inventory ledger, or stock reservation. The menu API does not return stock. The POS has optional `Dish.stock` UI fields and a fallback quantity cap, but these are not authoritative stock data and cannot stop concurrent overselling.

References: [MenuItem.java](../src/main/java/com/nelja/urqr/billing/catalog/item/MenuItem.java), [MenuItemController.java](../src/main/java/com/nelja/urqr/billing/catalog/item/MenuItemController.java), [billing.types.ts](../../../frontend/manager-pos/src/pages/Table_Management/Types/billing.types.ts).

### Solution

1. Add tenant-scoped `inventory_ingredient`, `inventory_balance`, `recipe_component`, and append-only `inventory_movement` tables. Recipe components map a menu item or add-on to an ingredient quantity and unit, with conversion and waste factors.
2. On order commit, atomically reserve the recipe quantities. Lock affected balances in stable ingredient-ID order and reject the entire order if any required quantity is unavailable. Use the order idempotency key so retries do not reserve twice.
3. Track each reservation against its order item. If an item is cancelled before preparation, release the reservation. If preparation has started, record consumption/waste instead of silently returning the stock. Manager adjustments must use a reason and audit record.
4. Keep manual availability separate from computed stock availability. An item is orderable only if it is active, manually enabled, and its recipe has enough available stock. Automatic 86 must not overwrite a Manager’s manual disable decision.
5. Return availability/stock metadata from the backend where needed. Emit `CATALOG_UPDATED`/inventory events after commit and invalidate public-menu caches so Customer, Waiter, Manager POS, and Kitchen screens converge. The backend must reject an order even when an offline or cached client still displays the dish.

## 4. Shift handover and cash-drawer Z report

### Current issue

There is no persisted cashier shift, drawer session, opening/closing count, variance, or Z-report API. `openCashDrawer` is a receipt/print signal, not drawer state. Daily sales is a hotel/date aggregate. A `Payment` row does not directly carry the cashier or shift, and manual cash refunds do not create a cash payout movement.

References: [Payment.java](../src/main/java/com/nelja/urqr/billing/payment/Payment.java), [Receipt.java](../src/main/java/com/nelja/urqr/billing/receipt/Receipt.java), [DailySalesService.java](../src/main/java/com/nelja/urqr/analytics/DailySalesService.java).

### Solution

1. Add `cashier_shift` (`OPEN`/`CLOSED`, hotel, operator/drawer, opened/closed timestamps, opening float, closing count, calculated expected cash, variance, and close reason) plus a `cash_movement` ledger for cash sale, cash refund, paid-in/out, and approved adjustment.
2. Link every cash payment and cash payout to both the active shift and authenticated staff user. Cashier/Waiter/Manager permission to use a drawer should be explicit. Require an open authorized shift for cash transactions; keep non-cash payments outside cash totals.
3. Calculate expected cash server-side from opening float plus cash receipts minus recorded cash payouts. Never accept an expected total from the client. Close the shift under a row lock so a payment cannot race with closure; duplicate close requests return the same close result.
4. Save an immutable Z-report snapshot at close, including counts by payment type, refunds, opening/expected/counted cash, variance, actor, and hotel-local business date. Print that saved snapshot through the existing thermal bridge; reprints must not recalculate it.
5. Keep daily sales and shift totals distinct and reconcile their definitions, including hotel timezone/day cutoff and payment timestamps.

## 5. Razorpay refunds and PIN-gated voids

### Current issue

The production Razorpay adapter creates payment links but has no staff refund operation. The signed webhook can record a completed provider refund, and the current refund logic is full-payment oriented. Paid-order cancellation can record a manual refund confirmation, while captured online payments must first be refunded through the gateway. There is no backend Manager PIN model or PIN verification endpoint.

References: [RazorpayPaymentGatewayClient.java](../src/main/java/com/nelja/urqr/customer/RazorpayPaymentGatewayClient.java), [PaymentWebhookController.java](../src/main/java/com/nelja/urqr/customer/PaymentWebhookController.java), [PosOrderService.java](../src/main/java/com/nelja/urqr/billing/order/PosOrderService.java), [OrderController.java](../src/main/java/com/nelja/urqr/billing/order/OrderController.java).

### Solution: refund workflow

1. Add a Manager-only refund endpoint requiring payment ID, amount, reason, and idempotency key. Validate hotel ownership, captured balance, refundable amount, and order/item allocation on the server.
2. Add a `payment_refund` record with `REQUESTED`, `PENDING`, `SUCCEEDED`, and `FAILED` states, provider refund ID, amount, reason, actor, timestamps, and idempotency key. Support partial and full refund without overwriting the original payment.
3. Use the provider’s refund API through a new `PaymentGatewayClient` operation. Persist the request first and make provider calls retry-safe; do not hold a database transaction open across network I/O. Reconcile the result with the signed webhook and make duplicate callbacks harmless.
4. Change order/payment refund totals only after provider confirmation. Record manual cash refunds as cash movements. Do not mark an order cancelled or a receipt refunded merely because a request was submitted.
5. Preserve the invariant that a `SERVED + PAID` order cannot be cancelled through the ordinary cancel path. A Manager refund must be a distinct, audited workflow.

### Solution: void PIN

1. Keep kitchen void/cancellation state rules on the backend. A Waiter remains limited to queued, assigned items; post-kitchen voids require Manager authority and must not bypass payment/refund rules.
2. Store a per-hotel Manager override credential as a strong one-way hash, never a plaintext PIN. Prefer re-authentication if product policy does not require a separate PIN.
3. Verify the PIN on the protected operation server-side, rate-limit failures, lock out repeated attempts, and bind any short-lived approval to one order/item, reason, Manager, and single use. Record the previous kitchen state and reason in audit history.
4. Define inventory treatment for voided items: release unprepared reservations; record prepared/consumed stock as waste or manager-approved adjustment.

## 6. KDS SLA alerts and sound

### Current issue

Both kitchen clients already have sound alerts and elapsed-time indicators, but their fixed thresholds differ: `manager-pos` uses green through 5 minutes, amber through 12, then red; standalone Kitchen Display System uses amber at 8 minutes and urgent at 15 minutes. The timer is client-side and based on ticket creation, not a shared per-station policy or course release time.

References: [kitchenTimer.ts](../../../frontend/manager-pos/src/pages/Kitchen/Hooks/kitchenTimer.ts), [kitchenConfig.ts](../../../frontend/apps/Kitchen_Display_System/Config/kitchenConfig.ts), [KitchenTicketCard.tsx](../../../frontend/apps/Kitchen_Display_System/Components/KitchenTicketCard.tsx).

### Solution

1. Add a hotel/station SLA policy with warning and overdue thresholds and a defined start event (`course fired` or item queued). Default policies should match current product expectations and be migrated explicitly; do not leave two silent defaults.
2. Return policy and start timestamps from the backend. Both clients can render the same timer locally, but use server timestamps and the same policy; held courses have no running prep SLA until fired.
3. Keep existing new-order chimes. Add an overdue sound only if product wants it, with per-device sound settings, deduplication, and an acknowledgement/cooldown rule to avoid continuous noise. If an operational alert must survive a disconnected display, persist the alert and publish it through the outbox.

## Database, security, and transaction rules

- Every new hotel-owned table must have `hotel_id`, tenant-safe foreign keys/unique keys, forced PostgreSQL RLS, an explicit tenant policy, grants for `urqr_app`, and Hibernate validation coverage.
- Derive hotel, actor, role, and waiter assignment from the authenticated request. Never accept them as trusted request fields.
- Keep each command idempotent. Lock rows in deterministic order; test races among order placement, course fire, cancellation, transfer, payment, inventory reservation, shift close, and refund callbacks.
- Write an audit record with actor, reason, source state, target state, and timestamp for financial and seating changes. Publish realtime/outbox events after commit only.
- Do not edit applied Flyway migrations. Add sequential migrations and include RLS/schema audit tests.

## Recommended implementation order

1. Approve table/chair/session and bill-group semantics, including who can move/merge/split and how paid items behave.
2. Add the session/bill-group schema and transactional APIs; test locks, pending payments, receipt preservation, and waiter assignment.
3. Add course state and fire behavior; update both KDS clients and customer tracking. Ensure the timer starts on fire.
4. Add recipe inventory and reservations; prove concurrent orders cannot oversell and cancellation/void paths reconcile stock.
5. Add shift/cash ledger and immutable Z-report close/reprint.
6. Add provider refunds and the Manager override flow; reconcile webhook replay and partial refunds.
7. Unify KDS SLA configuration and test both displays against the same hotel/station thresholds.

## Minimum verification matrix

- **Location/bills:** transfer into occupied chair; waiter assigned/unassigned/other waiter; concurrent transfer; merge repeated request; split unpaid, partially paid, and paid lines; pending grouped payment during move; cross-hotel IDs; preserved receipts and customer tracking.
- **Courses:** held items are absent from both KDS APIs; fire once and fire twice; correct course order; assigned waiter and Manager authorization; customer status; offline/reconnect; timer begins at fire.
- **Inventory:** simultaneous orders competing for the final ingredient; request replay; addon recipe; quantity conversion; failure rollback; cancellation before/after preparation; manager adjustment; all catalog caches refresh.
- **Shifts:** opening float; cash sale/refund/payout; non-cash exclusion; concurrent payment and close; duplicate close/reprint; variance; hotel-local date cutoff; unauthorized role.
- **Refund/void:** invalid or repeated PIN, throttling; invalid amount; provider timeout/retry; duplicate signed webhook; full/partial refund; grouped payment; no-refund cancellation; served-and-paid guard; audit and inventory outcome.
- **KDS:** same policy in both clients, station overrides, red threshold, held-course timer behavior, sound preference, and reconnect reconciliation.

## Important rollout note

Implement this as additive APIs and schema changes. Keep existing order/payment IDs and contracts intact while clients migrate. Do not enable table-level customer ordering as a side effect of adding physical table/chair grouping. Roll out database/API support first, then Manager/Waiter/Kitchen/Customer clients behind feature flags, and enable each feature only after its integration and RLS tests pass.
