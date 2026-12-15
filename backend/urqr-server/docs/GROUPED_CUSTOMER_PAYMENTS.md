# Grouped customer payments

Grouped payments let a customer pay for two or more unpaid QR orders from the
same hotel table with one hosted payment or one staff cash confirmation. The
server calculates the payable total from the current order records. A client
must never submit an amount.

## Create a grouped payment

`POST /api/v1/public/orders/group-payment-intent`

Required header: `Idempotency-Key` (a stable value for one checkout attempt).

```json
{
  "orders": [
    { "orderId": "order-1", "token": "tracking-token-for-order-1" },
    { "orderId": "order-2", "token": "tracking-token-for-order-2" }
  ],
  "method": "UPI"
}
```

`orders` must contain 2–20 distinct customer QR orders. Every tracking token is
verified. Orders must belong to the same hotel and table, be open and unpaid,
and have no other active payment or recorded payment. The server reserves the
orders together until the intent expires or settles. The total is the sum of
the persisted order totals in paise.

The response shape is:

```json
{
  "intentId": "gpi_…",
  "orderIds": ["order-1", "order-2"],
  "amountPaise": 18400,
  "currency": "INR",
  "method": "UPI",
  "status": "PENDING",
  "paymentUrl": "https://…",
  "upiUrl": null,
  "providerTransactionId": "plink_…",
  "expiresAt": "2026-12-15T12:00:00Z"
}
```

The configured Razorpay adapter returns a hosted checkout URL in `paymentUrl`;
it does not return a raw UPI deep link. For `CARD`, the same response contains
the hosted card checkout URL. Repeating the same request with the same key
returns the existing grouped payment. Reusing a key for a different order set
or method returns `409 Conflict`.

Supported statuses are `PENDING`, `PAYMENT_FAILED`, `AWAITING_CASH`,
`CAPTURED`, `CASH_CONFIRMED`, `REFUNDED`, and `EXPIRED`. Cash groups start at
`AWAITING_CASH`; they do not create a provider link.

## Poll status

`GET /api/v1/public/orders/{orderId}/group-payment-intents/{intentId}?token={trackingToken}`

The supplied order and tracking token must identify a member of that group.
The response uses the same shape as creation. The server lazily marks an
expired intent `EXPIRED` and releases its order reservations.

## Confirm grouped cash

After cash is received, an authenticated `MANAGER`, `CASHIER`, or assigned
`WAITER` confirms the group:

`POST /api/v1/orders/group-payment-intents/{intentId}/cash-confirmation`

No request body or amount is accepted. The backend confirms every stored group
member in one transaction, records a separate order payment and receipt for
each order, and returns `CASH_CONFIRMED`. A retry after successful confirmation
returns the same status. A waiter must have access to every included chair.

## Webhook settlement

The existing signed endpoint remains `POST /api/v1/webhooks/payments` with the
configured `X-Razorpay-Signature` HMAC-SHA256 header. The payment link carries
the group ID as its intent/reference and hotel/order notes. A valid capture
settles every stored order in one database transaction; duplicate capture
events for the same provider payment ID are acknowledged without inserting
additional payment rows. A mismatched amount, method, provider payment ID, or
changed order returns a conflict and leaves the group unsettled. Full refunds
are propagated to all included orders; partial grouped refunds are rejected.

## Reservation and eligibility errors

- `400 Bad Request`: missing/invalid idempotency key, malformed method, or
  fewer than 2 / more than 20 selected orders.
- `401 Unauthorized`: an order tracking token is invalid or expired.
- `404 Not Found`: an order does not exist or the supplied order is not a
  member of the polled group.
- `409 Conflict`: orders span hotels/tables, are no longer open and unpaid,
  have recorded payments, are already reserved, or an idempotency key was
  reused for a different selection.

While a group is active, staff cannot edit, cancel, or independently pay one of
its reserved orders. The same reservation also prevents a single-order guest
payment intent from racing a grouped payment.
