# Chair-level ordering API

This contract keeps dining tables as physical parents. A table can contain many chairs; QR orders, waiter ownership, kitchen item progress, cancellations, and item payments are scoped to the chair and order items.

## Rollout and existing table API

`app.features.table-level-ordering-enabled` defaults to `false` (`TABLE_LEVEL_ORDERING_ENABLED=false`). With the default, the legacy customer menu/order/service-request routes that identify a table return `404`. Existing table rows and manager table-management endpoints remain available. The order POS endpoint requires `chairCode` for a dine-in order while this flag is off. Do not turn the flag on for a release unless legacy table ordering is intentionally being restored.

## Hotel code and chair QR management

All manager routes below require a bearer token with `MANAGER` role.

### Set the hotel's three-letter prefix once

```http
POST /api/v1/hotel/chair-code
Content-Type: application/json

{"chairCode":"ROY"}
```

Returns `{"chairCode":"ROY"}`. The value is unique across hotels and cannot be changed after it is set. It is the prefix used to construct chair codes.

### Create chairs under a physical table

```http
POST /api/v1/tables/{tableId}/chairs/bulk
Content-Type: application/json

{"section":"A","firstNumber":1,"lastNumber":10}
```

Each result contains `chairCode`, `tableId`, `tableCode`, `active`, and `qrUrl`, for example `/order/ROYA1?t=<secret>`. Chair codes are `{three-letter hotel prefix}{section letter}{chair number}`. Create returns each secret once. The database stores only a SHA-256 hash. Keep each returned QR URL private; use the rotate endpoint if a URL is lost or exposed.

### List chairs

```http
GET /api/v1/chairs
```

Returns chair/table/assignment details but omits QR secrets and `qrUrl`.

### Regenerate a QR secret

```http
POST /api/v1/chairs/{chairCode}/rotate-qr
```

Returns a replacement `qrUrl`; the previous secret becomes invalid immediately.

### Assign chairs

Assign or clear one chair:

```http
PUT /api/v1/chairs/{chairCode}/assignment
Content-Type: application/json

{"waiterId":"<active waiter staff id>"}
```

Set `waiterId` to `null` to unassign it. Assign a continuous range in one hotel section:

```http
POST /api/v1/chairs/assignments
Content-Type: application/json

{"fromChairCode":"ROYA1","toChairCode":"ROYA10","waiterId":"<active waiter staff id>"}
```

Ranges must contain existing chairs and are limited to 500 chairs. An active `WAITER` user is required. A chair has one waiter assignment at a time. Suspending/removing a waiter or changing their role clears their chair assignments; historical orders remain linked to the chair.

Waiter clients use:

```http
GET /api/v1/chairs/assigned
```

This returns only the signed-in waiter's active chairs.

## Guest menu and order creation

The QR URL's `t` value is required on both endpoints. A code/secret mismatch, inactive chair, or inactive parent table returns `404`.

```http
GET /api/v1/public/c/ROYA1/menu?t=<secret>
POST /api/v1/public/c/ROYA1/orders?t=<secret>
Idempotency-Key: <unique retry key>
Content-Type: application/json
```

The order body uses the existing customer contract:

```json
{
  "customerName": "Guest",
  "customerPhone": "9876543210",
  "items": [
    {"menuItemId":"<menu item id>","quantity":2,"notes":"No chilli","addons":[]}
  ]
}
```

The response includes the tracking token, order number, `chairCode`, and totals. Reuse the same idempotency key only to retry the same request on the same chair. A key used on a different chair is independent.

Customer order tracking remains:

```http
GET /api/v1/public/orders/{orderId}?token=<tracking token>
```

The response includes `chairCode` and each item's persisted `kitchenStatus`.

## Waiter and kitchen APIs

Authenticated waiters see only orders and kitchen tickets for chairs currently assigned to them. Order, bill, waiter-chair, and kitchen ticket responses include `chairCode`.

Kitchen status is stored per order item:

```http
PATCH /api/v1/kitchen/orders/{ticketId}/items/{itemId}/status
{"kitchenStatus":"PREPARING"}
```

COOK may advance `QUEUED -> PREPARING -> READY`; WAITER may advance `READY -> SERVED`. Every item has its own state, so advancing one item leaves sibling lines unchanged. `CANCELLED` is terminal.

## Cancellation rules

Cancel one item:

```http
POST /api/v1/orders/{orderId}/items/{itemId}/cancel
{"reason":"Guest changed their mind"}
```

- A waiter may cancel only an item whose persisted status is `QUEUED`, on a chair assigned to that waiter, and only while the order is open and the item is unpaid.
- A manager may cancel an unpaid item at any kitchen status.
- Paid or partially paid items cannot be cancelled through this endpoint.
- The cancellation is serialized against kitchen item updates by locking the item row. If the kitchen advances it first, the waiter receives `409`; if cancellation commits first, the kitchen cannot advance the cancelled item.
- Responses retain `cancelReason`, `cancelledAt`, `cancelledBy`, and `cancelledFromStatus` for each cancelled item.

Cancel a whole order:

```http
POST /api/v1/orders/{orderId}/cancel
{"reason":"Duplicate order"}
```

A waiter may cancel an unpaid order only if every non-cancelled item is still `QUEUED` and the chair remains assigned to that waiter. A manager may use the existing whole-order cancellation/refund flow; payment refunds retain its existing confirmation rules. Whole-order cancellation records the prior status and actor on the order and each affected item. Cancelling an individual item does not alter sibling item states.

## Whole-order and selected-item payments

The existing endpoint records a payment amount toward the open order balance:

```http
POST /api/v1/orders/{orderId}/payments
{"method":"UPI","amount":120.00,"referenceNo":"UPI-REF-123"}
```

To settle selected item balances, use:

```http
POST /api/v1/orders/{orderId}/payments/items
Content-Type: application/json

{"itemIds":["<order item id>","<another item id>"],"method":"CASH","referenceNo":null}
```

The server calculates the unpaid balance for each selected item. Cancelled or already fully paid items are rejected. An item cannot receive more than its remaining balance. Existing `paymentStatus` wire values are preserved: `UNPAID`, `PARTIAL` (partially paid), and `PAID`. Cancelled item totals are removed from the order total.

## Migration notes

Flyway migration `V37__chair_level_ordering.sql` adds the immutable hotel prefix, `dining_chair`, order chair linkage and cancellation audit columns, and `payment_item_allocation`. Existing table/order data remains intact. Existing payment rows are attributed to active order lines in FIFO order so item paid-balance checks can work after rollout. The migration adds row-level security policies and hotel-scoped foreign keys/indexes.
