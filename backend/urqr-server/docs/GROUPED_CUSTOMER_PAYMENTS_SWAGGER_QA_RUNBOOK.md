# Grouped customer payments: Swagger E2E QA runbook

Use this runbook to exercise grouped customer payments against a running URQR
backend. Run it against a QA/test environment with test payment credentials;
do not use real customer orders or real payment credentials.

## 1. Open Swagger and prepare data

1. Open `http://<backend-host>/swagger-ui/index.html` and confirm
   `GET /v3/api-docs` loads.
2. Choose the QA server in Swagger if the server selector is available.
3. Prepare two separate `QR_CUSTOMER` orders that are both `OPEN` and
   `UNPAID`, belong to the same hotel and physical table, and have no payment
   rows or active payment intents. Chair-level QR orders on different chairs
   of the same table are valid.
4. Keep each order's `orderId` and `trackingToken` from its create-order
   response. Keep its server-reported `totalPaise` for checking the aggregate.
5. For cash confirmation, keep a valid staff JWT for a `MANAGER`, `CASHIER`,
   or a `WAITER` assigned to every chair in the selected group.

If QA needs to create fixtures, use the public chair order route documented in
Swagger: `POST /api/v1/public/c/{chairCode}/orders`, with the chair QR secret
query parameter `t` and an `Idempotency-Key`. Do not reuse an order for more
than one successful payment scenario.

## 2. Create a UPI or card group

In Swagger, run `POST /api/v1/public/orders/group-payment-intent`.
Set a fresh `Idempotency-Key` header and submit the two order IDs and their
individual tracking tokens. There is no amount field in this request.

```json
{
  "orders": [
    { "orderId": "<order-1>", "token": "<tracking-token-1>" },
    { "orderId": "<order-2>", "token": "<tracking-token-2>" }
  ],
  "method": "UPI"
}
```

For the card run, use a new order pair (or reset the QA fixtures) and set
`method` to `CARD`.

Expected response: `200`, one `intentId` beginning `gpi_`, both `orderIds`,
`amountPaise` equal to the sum of the two order totals, the requested method,
`PENDING`, currency, and one hosted `paymentUrl`. The server returns
`upiUrl: null`; UPI checkout is hosted at `paymentUrl`.

Record `intentId`, `amountPaise`, `paymentUrl`, and `providerTransactionId`
from the response. Verify the request cannot supply or change the amount.

## 3. Verify grouped idempotency and status polling

1. Repeat the exact request with the same `Idempotency-Key`. It should return
   the same group ID and provider transaction ID, without creating another
   payment link.
2. Reuse that key with a different method or order selection. Expect
   `409 Conflict`.
3. Run `GET /api/v1/public/orders/{orderId}/group-payment-intents/{intentId}`
   with a member order ID, its tracking token as `token`, and the returned
   group ID as `intentId`. Expect the current grouped status and same total.
4. Poll with a valid token for an order outside the group. Expect `404`.
   Poll with an invalid/expired tracking token. Expect `401`.

## 4. Complete a UPI/card payment

1. Open the returned hosted `paymentUrl` and complete a QA payment using the
   selected test method.
2. Wait for the signed provider callback to reach
   `POST /api/v1/webhooks/payments`.
3. Poll the grouped status endpoint until it reports `CAPTURED`.
4. Call `GET /api/v1/public/orders/{orderId}?token={trackingToken}` for each
   member order. Confirm each order reports `paymentStatus: PAID` and a receipt
   number.
5. Replay the same signed capture webhook once. Expect a successful response
   with `status: CAPTURED` and `duplicate: true`; each order must still have
   only one grouped payment recorded.

If QA needs to simulate a provider capture without completing checkout, send
the normalized event below, signed over the exact request body using the QA
`PAYMENT_WEBHOOK_SECRET`. Replace the placeholders with the values returned by
the create response. The normalized event's `orderId` is the group ID.

```json
{
  "event": "CAPTURED",
  "intentId": "<group-intent-id>",
  "orderId": "<group-intent-id>",
  "providerPaymentId": "pay_qa_unique_001",
  "amountPaise": 18400,
  "method": "UPI"
}
```

The signature is HMAC-SHA256 of the exact raw UTF-8 body, hex encoded, sent in
`X-Razorpay-Signature`. Since any whitespace/body edit changes the signature,
use a raw-body client (or the signed QA provider webhook) if Swagger UI changes
the submitted bytes. Never put the real webhook secret in a shared QA report.

## 5. Verify grouped cash

Use a fresh pair of unpaid orders and a fresh idempotency key. Create the group
with `method: "CASH"`.

Expected create response: `200`, one group ID, combined server-calculated
amount, `method: CASH`, `status: AWAITING_CASH`, and no payment URL.

1. In Swagger, authorize with the staff JWT.
2. Run `POST /api/v1/orders/group-payment-intents/{intentId}/cash-confirmation`.
   No request body or amount is supplied.
3. Expect `CASH_CONFIRMED`; verify both customer order status responses show
   `paymentStatus: PAID` and each has a receipt.
4. Repeat cash confirmation. It should remain `CASH_CONFIRMED` and must not add
   extra payment rows.
5. If using a waiter JWT, confirm that waiter is assigned to every chair in
   the group. A waiter without access to any included chair must be denied.

## 6. Negative and isolation checks

Run each case with fresh, unpaid fixtures where necessary.

| Check | Change from a valid request | Expected result |
| --- | --- | --- |
| Minimum selection | Submit one order | `400 Bad Request` |
| Duplicate selection | Repeat one order ID in `orders` | `400 Bad Request` |
| Invalid token | Alter one member's token | `401 Unauthorized` |
| Different hotel | Select orders from two hotels with valid tokens | `409 Conflict` |
| Different table | Select orders from two tables in one hotel | `409 Conflict` |
| Already paid | Include an order with a payment record | `409 Conflict` |
| Not open/unpaid | Include a closed, cancelled, or non-unpaid order | `409 Conflict` |
| Competing intent | Include an order already reserved by another active intent | `409 Conflict` |
| Non-member poll | Poll with an order/token that is not in the group | `404 Not Found` |
| Webhook amount mismatch | Sign a capture with a different `amountPaise` | `409 Conflict`; no group order settles |
| Invalid signature | Change the body after signing or use a wrong secret | `403 Forbidden` |
| Cash role | Call cash confirmation without an authorized staff JWT | `401`/`403` |

## 7. QA execution record

Fill this section during the QA run; this document does not claim that a live
payment-provider run has already been performed.

| Field | QA value |
| --- | --- |
| Environment / backend URL |  |
| Build or revision |  |
| Tester / date |  |
| UPI group result |  |
| Card group result |  |
| Cash group result |  |
| Duplicate webhook result |  |
| Negative checks / failures |  |
| Evidence / issue links |  |
