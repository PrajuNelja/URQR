# URQR POS Payment End-to-End Test Report

**Run date:** 2026-12-01

**Result:** PASS for CASH, CARD, and UPI tender recording through the backend HTTP API.

**Scope:** backend and `docs/` only. No frontend files were changed.

## Test setup

- Started the real Spring Boot application with embedded Tomcat on a random local port using `PaymentSwaggerHttpEndToEndTest`.
- Used disposable PostgreSQL 18.7 and Redis 8.2.11 Testcontainers. All 15 Flyway migrations applied to the fresh database.
- Requested `/swagger-ui/index.html` and `/v3/api-docs`; both returned HTTP `200`. The generated OpenAPI schema advertised `CASH`, `CARD`, and `UPI` and included `POST /api/v1/orders/{orderId}/payments`.
- Sent the business requests over HTTP to the running application, using the generated Swagger contract's routes and JSON fields. The server and containers shut down after the test.

## Scenario executed

The test provisioned a temporary hotel and Manager, logged in, created a category and a menu item, then listed the item through the API. The item price was INR 100.00 with 2.50% CGST and 2.50% SGST, yielding a 5.00 tax total and INR 105.00 order total.

For each method, it created a new unpaid order using `POST /api/v1/orders` with a unique `Idempotency-Key`, paid the exact balance using `POST /api/v1/orders/{orderId}/payments`, fetched the receipt, and checked the persisted payment row directly in the isolated PostgreSQL database.

| Method | Order ID | Payment API | Receipt API | Drawer flag | Database row |
|---|---|---:|---:|---:|---|
| CASH | `PAY202612010001` | `201` / `PAID` | `200` / `CASH` | `true` | `CASH`, `105.00` |
| CARD | `PAY202612010002` | `201` / `PAID` | `200` / `CARD` | `false` | `CARD`, `105.00` |
| UPI | `PAY202612010003` | `201` / `PAID` | `200` / `UPI` | `false` | `UPI`, `105.00` |

All receipts reported `grandTotal=105.00` and `taxTotal=5.00`. Exactly one payment row with the expected method and amount existed for each order.

## Swagger payloads

In Swagger UI, use **Authorize** with a Manager bearer token. First create an unpaid order for each payment method:

```http
POST /api/v1/orders
Authorization: Bearer <manager-access-token>
Idempotency-Key: <new-unique-key-for-this-order>
Content-Type: application/json
```

```json
{
  "items": [
    { "menuItemId": "<menu-item-id>", "quantity": 1 }
  ],
  "payments": []
}
```

Use the returned `id` as `{orderId}` and pay the computed balance. For the test item above, the amount is `105.00`:

```http
POST /api/v1/orders/{orderId}/payments
Authorization: Bearer <manager-access-token>
Content-Type: application/json
```

```json
{ "method": "CASH", "amount": 105.00, "referenceNo": "CASH-TEST" }
```

```json
{ "method": "CARD", "amount": 105.00, "referenceNo": "CARD-TEST" }
```

```json
{ "method": "UPI", "amount": 105.00, "referenceNo": "UPI-TEST" }
```

Then retrieve the receipt:

```http
GET /api/v1/orders/{orderId}/receipt
Authorization: Bearer <manager-access-token>
```

The order endpoint requires a fresh unique `Idempotency-Key`; a request without it returns `400 IDEMPOTENCY_KEY_REQUIRED`. The payment request field is `referenceNo`.

## Verification result

- Dedicated live-server test: **1 passed, 0 failed, 0 skipped**.
- Full backend test suite after adding the live-server test: **22 suites, 92 tests, 0 failures, 0 errors, 0 skipped**.
- Fresh database migration: **15 migrations applied successfully**.
- Swagger UI and OpenAPI availability: **HTTP 200**.
- No developer or production database was used or modified.

## What this confirms — and what it does not

The backend accepts CASH, CARD, and UPI as payment/tender methods, persists each method, completes the order, and returns the expected receipt and cash-drawer signal. `openCashDrawer=true` is returned for CASH; CARD and UPI return `false`.

This verifies backend tender recording. It does **not** authorize or capture funds through a card processor, bank, or UPI provider; no external payment gateway was part of this test. It also does not physically activate cash-drawer hardware. Tax totals were checked against the configured backend calculation, not independently assessed for statutory compliance.

## Swagger URL

During the automated run, the live test server was available at `http://127.0.0.1:53898/swagger-ui/index.html`; it has since stopped with the test process. When the backend is started locally on its configured default port, open [`http://localhost:8080/swagger-ui/index.html`](http://localhost:8080/swagger-ui/index.html) or the documented redirect [`http://localhost:8080/swagger-ui.html`](http://localhost:8080/swagger-ui.html). The generated OpenAPI JSON is at `http://localhost:8080/v3/api-docs`.
