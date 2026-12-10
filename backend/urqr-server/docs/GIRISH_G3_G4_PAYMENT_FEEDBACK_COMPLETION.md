# Girish G3/G4 Backend Completion

## G3: Customer payment intent and signed capture webhook

- Added `POST /api/v1/public/orders/{orderId}/payment-intent`. It validates the order tracking token, accepts UPI or CARD, requires `Idempotency-Key`, and returns `intentId`, `orderId`, `amountPaise`, `currency`, `method`, and `status`.
- Payment intents and idempotency responses are stored in Redis for seven days. Reusing a key for a different method or order amount returns `409`.
- Added `POST /api/v1/webhooks/payments`. It verifies HMAC-SHA256 over the exact request bytes with `X-Webhook-Signature` and `PAYMENT_WEBHOOK_SECRET`. Missing signatures return `401`; invalid signatures return `403`.
- A valid `CAPTURED` event settles only an open QR customer order and uses `PosOrderService.recordPayment()` to persist the payment, mark the order paid, create its receipt, and enqueue the existing payment and customer outbox events. Provider payment IDs are serialized with a database advisory lock, so duplicate events return `200` without a second payment or receipt. Cancelled or otherwise ineligible orders return `409`.
- Extended the customer order status response with `paymentStatus`, `paymentMethod`, `receiptNumber`, and `receiptCreatedAt`.

## G4: Feedback storage and reporting

- Added `V29__order_feedback.sql` with unique order feedback, rating validation, JSONB tags, hotel/order foreign key, hotel index, `urqr_app` grants, and enabled/forced hotel RLS.
- Added the tracking-token validated feedback upsert at `POST /api/v1/public/orders/{orderId}/feedback?token=...`. Repeated submissions update the rating and tags.
- Added `GET /api/v1/reports/feedback` with rating totals, average rating, and tag counts. Managers are restricted to their hotel; platform admins can query all hotels or pass `hotelId`.
- Updated route security to allow the public payment/feedback requests and the manager/platform-admin feedback report.

## Verification

- Full backend `mvn verify` passed: 228 tests, 0 failures, 0 errors, 0 skipped. This includes the payment/feedback HTTP integration tests with PostgreSQL 18.7 and Redis 8.2.11 Testcontainers; Flyway applied V29 successfully.
- `git diff --check` passed after implementation.
- The integration test exercised intent idempotency, invalid/missing/valid HMAC signatures, capture settlement, duplicate delivery, cancellation, receipt fields, feedback upsert/validation, and manager/platform-admin reports.
- A separate live UAT request against a manually running API was not executed. The command below signs the exact request body with the configured shared secret and can be run against an unpaid QR order. It exercises the application webhook contract; this repository has no external payment-provider checkout adapter or credentials.

To rerun the full backend suite from the repository root:

```powershell
mvn -B -f backend/urqr-server/pom.xml verify
```

## UAT HMAC command (PowerShell)

Set `$env:PAYMENT_WEBHOOK_SECRET` to the same 32-byte-or-longer secret configured on the API. Set the order ID and tracking token for an unpaid QR customer order. Change `UPI` to `CARD` to exercise card intent creation.

```powershell
$api = "http://localhost:8080"
$orderId = "<QR order id>"
$trackingToken = "<order tracking token>"
$secret = $env:PAYMENT_WEBHOOK_SECRET
if ([string]::IsNullOrWhiteSpace($secret)) { throw "Set PAYMENT_WEBHOOK_SECRET first" }
$encodedToken = [uri]::EscapeDataString($trackingToken)

$intent = Invoke-RestMethod -Method Post `
  -Uri "$api/api/v1/public/orders/$orderId/payment-intent?token=$encodedToken" `
  -Headers @{ "Idempotency-Key" = [guid]::NewGuid().ToString() } `
  -ContentType "application/json" `
  -Body '{"method":"UPI"}'

$body = ConvertTo-Json -Compress -InputObject ([ordered]@{
  event = "CAPTURED"
  intentId = $intent.intentId
  orderId = $intent.orderId
  providerPaymentId = "uat-$([guid]::NewGuid().ToString())"
  amountPaise = $intent.amountPaise
})
$hmac = [System.Security.Cryptography.HMACSHA256]::new([Text.Encoding]::UTF8.GetBytes($secret))
try {
  $signature = [BitConverter]::ToString(
    $hmac.ComputeHash([Text.Encoding]::UTF8.GetBytes($body))
  ).Replace("-", "").ToLowerInvariant()
} finally {
  $hmac.Dispose()
}
$headers = @{ "X-Webhook-Signature" = $signature }

$first = Invoke-RestMethod -Method Post `
  -Uri "$api/api/v1/webhooks/payments" -Headers $headers `
  -ContentType "application/json" -Body $body
$duplicate = Invoke-RestMethod -Method Post `
  -Uri "$api/api/v1/webhooks/payments" -Headers $headers `
  -ContentType "application/json" -Body $body
$first
$duplicate
```

Expected: the first response has `status = CAPTURED` and `duplicate = false`; the second has `status = CAPTURED` and `duplicate = true`. Then request `GET /api/v1/public/orders/{orderId}?token=...` to check the paid status and receipt fields.

## Integration note

This backend has no configured payment-provider SDK or checkout credentials. The intent endpoint creates an internal UPI/CARD intent record and the webhook settles a provider-signed capture. Starting an external bank/provider checkout still requires a provider adapter and its credentials.
