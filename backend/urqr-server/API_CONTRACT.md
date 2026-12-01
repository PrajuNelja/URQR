# URQR POS API contract

All business endpoints require `Authorization: Bearer <access-token>`. Tenant identity comes from the verified JWT. The live generated OpenAPI document is `GET /v3/api-docs`; Swagger UI is `GET /swagger-ui.html`.

New hotel Manager and staff login usernames must be email addresses. Email usernames are matched without regard to case and are unique across every hotel. `POST /api/v1/platform/hotels` and `POST /api/v1/platform/hotels/{hotelId}/users` return `409 Conflict` if that email is already assigned.

## Catalog

`GET /api/v1/catalog/products` returns a paged list. Filters use the authenticated tenant and support `categoryId` and `available` (`true` by default; pass `false` to list out-of-stock products). Page size is capped at 100. Supported sorting fields are `name`, `price`, and `id`.

```http
GET /api/v1/catalog/products?page=0&size=20&available=true&sort=name,asc
```

`GET /api/v1/catalog/categories` returns a paged list. `activeOnly=true` is the default; pass `false` to include inactive categories. Supported sorting fields are `name`, `active`, and `id`.

```http
GET /api/v1/catalog/categories?page=0&size=20&activeOnly=true&sort=name,asc
```

The response uses Spring's page shape (`content`, `totalElements`, `totalPages`, `number`, `size`, and related paging fields). Product responses include `id`, `categoryId`, `name`, `price`, `available`, discount percent, and tax rates.

## Create an order

`POST /api/v1/orders` accepts one to 100 menu item lines and an optional list of payments. Use menu item IDs returned by the menu/catalog API. The example uses the local seed's Masala Chai; its demo price is ₹80.00 plus 9% CGST and 9% SGST, for a total of ₹94.40. Demo tax values are not production tax advice.

```json
{
  "items": [
    { "menuItemId": "<existing-menu-item-id>", "quantity": 1 }
  ],
  "payments": [
    { "method": "CASH", "amount": 94.40, "reference": null }
  ]
}
```

Use an existing formatted menu item ID and make the payment amount equal to the computed order total. Business IDs are strings without underscores. Without a payment, the order remains open and unpaid. A full payment completes the order and stores its receipt snapshot in the same database transaction.

Payment methods are `CASH`, `UPI`, and `CARD`. A payment can be partial or split across methods; the order completes when payments exactly cover its balance, and overpayment is rejected. The order-create response includes `openCashDrawer`, true when any initial tender is cash. The payment response includes the same flag for its tender method. Receipt responses include `paymentMethod` and `openCashDrawer`; `paymentMethod` is a single method or `MIXED` for split tender, with the distinct methods also recorded in the receipt snapshot. An order with no payment has no receipt payment method and does not request the drawer to open.

The order response includes the formatted order ID/number, status, payment status, subtotal, discount, tax and grand totals, a UUID `eventId` for the outbox record, item snapshots, `openCashDrawer`, and `cancelledAt` (null unless cancelled). A successful cancellation also returns the trimmed `cancelReason`. Only an open, unpaid order can be cancelled; orders with payments are not cancelled because that operation would require a refund workflow. Repeated cancellation returns `409`.

`GET /api/v1/realtime/token` returns a connection token plus signed subscription credentials for `hotel:{hotelId}:orders` and `hotel:{hotelId}:catalog`. `order.created`, `order.paid`, and `order.status_changed` publish on the orders channel; `catalog.updated` publishes on the catalog channel. Event IDs are passed to Centrifugo as idempotency keys. A successful outbox row insert is transactionally coupled to its business write; remote delivery depends on the configured Centrifugo endpoint and key.

Menu category names are unique case-insensitively per hotel. Active menu item names are unique case-insensitively per hotel. Duplicate writes return `409`; menu item prices must be positive and GST rates must be between 0 and 100 inclusive. Application validation provides a clear response, with Flyway V17 enforcing uniqueness at the database boundary. V16 adds nullable `pos_order.cancelled_at`; cancellation reason was already stored in `cancel_reason`.

The generated OpenAPI document is authoritative if a field changes.

`DELETE /api/v1/menu/categories/{id}` and `PATCH /api/v1/menu/categories/{id}/status` return `409 Conflict` when active menu items still use the category. Deactivate those items before deactivating the category.

## Search and reprint

```http
GET /api/v1/orders?status=OPEN&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z&page=0&size=20&sort=createdAt,desc
GET /api/v1/orders/<order-id>/receipt
```

The date range is inclusive at `from` and exclusive at `to`. Results are scoped to the authenticated hotel. A cashier from another hotel receives no order or receipt data.

## Local checks

```powershell
Invoke-RestMethod http://localhost:8080/actuator/health/liveness
Invoke-RestMethod http://localhost:8080/actuator/health/readiness
Invoke-WebRequest http://localhost:8080/v3/api-docs | Select-Object -ExpandProperty Content
```

Expected: liveness and readiness return `{"status":"UP"}`; OpenAPI JSON contains `"openapi":"3.1.0"` and the catalog/order paths. Use Swagger UI to obtain a token and exercise the protected requests.
