# URQR API Endpoint Test Flows

A copy-ready guide for checking the backend in Swagger UI or with an HTTP client. Routes and roles below were checked against the backend controllers and the OpenAPI snapshot in `backend/urqr-server/backend-api-docs.json`.

> Run write flows against a local or disposable test database. Hotel, user, menu, order, payment, receipt, and audit records are persisted. Never use real customer or card/UPI details in these examples.

## 1. Start here

When the backend is running locally on its default port:

- Swagger UI: `http://localhost:8080/swagger-ui/index.html`
- OpenAPI JSON: `http://localhost:8080/v3/api-docs`
- Health: `http://localhost:8080/actuator/health/readiness`

In Swagger, select **Authorize** and enter the access token. For an HTTP bearer scheme, paste the token only if Swagger adds the `Bearer` prefix for you. Login and refresh routes do not require a token. All other business routes require the appropriate role token.

Use these placeholders consistently:

| Placeholder | Value to copy from |
|---|---|
| `<platform-token>` | Platform Admin login response `accessToken` |
| `<manager-token>` | Manager login response `accessToken` |
| `<cashier-token>` | Cashier login response `accessToken` |
| `<hotel-id>` | Hotel create response `hotelId` |
| `<category-id>` | Category create response `id` |
| `<item-id>` | Menu item create response `id` |
| `<order-id>` | Order create response `id` |
| `<receipt-number>` | Receipt response `receiptNumber` |
| `<role-uuid>` | Role response `id` |
| `<user-id>` | User create response `id` |

Every request body below uses `Content-Type: application/json`. Replace all angle-bracket placeholders before submitting.

## 2. Health and Swagger smoke check

Call these before business tests:

| Request | Expected |
|---|---|
| `GET /actuator/health` | `200`, `{"status":"UP"}` |
| `GET /actuator/health/liveness` | `200`, `{"status":"UP"}` |
| `GET /actuator/health/readiness` | `200`, `{"status":"UP"}` |
| `GET /swagger-ui/index.html` | `200`, Swagger UI HTML |
| `GET /v3/api-docs` | `200`, JSON with `openapi: "3.1.0"` |

`GET /actuator/info` is exposed by Actuator; depending on the active security configuration it may require authentication.

## 3. Login and tenant setup flow

### 3.1 Sign in as Platform Admin

`POST /api/v1/platform/auth/login`

```json
{
  "username": "<platform-admin-username-from-local-config>",
  "password": "<platform-admin-password-from-local-config>"
}
```

Expected: `200`; copy `accessToken` as `<platform-token>`. Do not put deployment credentials in this document or a shared collection.

### 3.2 Create a test hotel and its first Manager

`POST /api/v1/platform/hotels` with `Authorization: Bearer <platform-token>`:

```json
{
  "hotelName": "API Flow Test Bistro",
  "countryCode": "IN",
  "stateCode": "KA",
  "currency": "INR",
  "timezone": "Asia/Kolkata",
  "dayCutoff": "04:00:00",
  "receiptDetails": { "address": "Test address", "phone": "0000000000" },
  "managerUsername": "manager-unique@example.test",
  "managerPassword": "<manager-password-at-least-8-characters>"
}
```

Expected: `201`; save `hotelId`, `managerUsername`, and the password you supplied. The created hotel includes Manager and Cashier roles. Use a unique email because staff email addresses are globally unique.

### 3.3 Sign in as Manager

`POST /api/v1/auth/login`

```json
{
  "username": "manager-unique@example.test",
  "password": "<manager-password>"
}
```

Expected: `200`; save `accessToken` as `<manager-token>`. Manager login also returns a refresh token.

### 3.4 Add and sign in as Cashier (optional)

As Platform Admin, call `POST /api/v1/platform/hotels/<hotel-id>/users` with `<platform-token>`:

```json
{
  "username": "cashier-unique@example.test",
  "password": "<cashier-password-at-least-12-characters>",
  "role": "CASHIER"
}
```

Expected: `201`. Then call `POST /api/v1/auth/login` with that email and password. Save the returned `accessToken` as `<cashier-token>`.

### 3.5 Refresh tokens

- Platform Admin: `POST /api/v1/platform/auth/refresh` with `{ "refreshToken": "<platform-refresh-token>" }`.
- Hotel Manager: `POST /api/v1/auth/refresh` with `{ "refreshToken": "<manager-refresh-token>" }`.

Expected: `200` and a new token pair. Refresh tokens are single-use; use the newly returned refresh token for the next refresh attempt. A Cashier login may return null refresh-token fields.

## 4. Hotel, role, and staff flows

### Hotel settings

- `GET /api/v1/hotel` as Manager or Cashier: expect the current token's hotel settings.
- `PATCH /api/v1/hotel` as Manager:

```json
{
  "name": "API Flow Test Bistro Updated",
  "currency": "INR",
  "timezone": "Asia/Kolkata",
  "dayCutoff": "04:00:00",
  "receiptDetails": { "address": "Updated test address", "phone": "0000000000" }
}
```

Expected: `200`; GET again to verify the saved name, currency, timezone, cutoff, and receipt details.

### Roles and staff

Manager-only routes:

1. `GET /api/v1/roles` to get the hotel's role IDs.
2. `POST /api/v1/roles` with `{ "name": "COOK" }` or `{ "name": "WAITER" }` to create a custom supported role. Manager and Cashier roles are provisioned with the hotel.
3. `PATCH /api/v1/roles/<role-uuid>` with `{ "name": "WAITER" }` to rename a custom role. Built-in roles cannot be renamed.
4. `POST /api/v1/users` with a role ID from this hotel:

```json
{
  "username": "cook-unique@example.test",
  "password": "<staff-password-at-least-8-characters>",
  "roleId": "<role-uuid>"
}
```

Expected: `201`; save the returned `id`.

5. `GET /api/v1/users` and `GET /api/v1/users/<user-id>` to verify the staff record.
6. `PATCH /api/v1/users/<user-id>` with `{ "roleId": "<another-role-uuid>" }` to change its role. To change a password, include a `password` value of at least 12 characters; changing it revokes the user's tokens.
7. `PATCH /api/v1/users/<user-id>/status` with `{ "active": false }`, then GET the user and verify `status: "INACTIVE"`. Reactivate with `{ "active": true }`.

Expected for successful reads/updates: `200`. The last active Manager cannot be deactivated or reassigned; that attempt returns `409`.

### Platform hotel management

As Platform Admin:

- `GET /api/v1/platform/hotels?page=0&size=20` to list provisioned hotels.
- `PATCH /api/v1/platform/hotels/<hotel-id>/status` with `{ "active": false }` to deactivate, then `{ "active": true }` to reactivate.

Hotel deactivation revokes that hotel's active staff tokens. Do this only at the end of testing; reactivate the hotel and log in again to continue.

## 5. Category and menu item CRUD flow

Use `<manager-token>` for writes. Manager, Cashier, Cook, and Waiter can read the menu.

### Categories

1. Create: `POST /api/v1/menu/categories`

   ```json
   { "name": "Breakfast" }
   ```

   Expected: `200`, `active: true`. Save `id` as `<category-id>`.

2. List: `GET /api/v1/menu/categories` (active categories only by default).
3. Read: `GET /api/v1/menu/categories/<category-id>`.
4. Rename: `PATCH /api/v1/menu/categories/<category-id>` with `{ "name": "Breakfast Updated" }`.
5. List inactive categories too: `GET /api/v1/menu/categories?activeOnly=false`.
6. Safe status/delete behavior is covered in section 8: a category with active menu items cannot be deactivated or deleted (`409`).

### Menu items

Create: `POST /api/v1/menu/items`

```json
{
  "categoryId": "<category-id>",
  "name": "Masala Chai",
  "price": 100.00,
  "discountPercent": 0.00,
  "cgstRate": 2.50,
  "sgstRate": 2.50,
  "vatRate": 0.00
}
```

Expected: `200`; save response `id` as `<item-id>`. The category must be active and belong to the same hotel. Keep the test price above zero.

Then exercise:

- `GET /api/v1/menu/items` — available items by default.
- `GET /api/v1/menu/items?categoryId=<category-id>&available=true` — filter by category and availability.
- `GET /api/v1/menu/items?available=false` — list unavailable active items.
- `GET /api/v1/menu/items/all` — active items under active categories, including unavailable items.
- `GET /api/v1/menu/items/<item-id>` — retrieve one item.
- `PATCH /api/v1/menu/items/<item-id>` with the complete editable item shape above to update name, category, price, or rates.
- `PATCH /api/v1/menu/items/<item-id>/availability` with `{ "available": false }`, then `true` to restore availability.
- `DELETE /api/v1/menu/items/<item-id>` — soft-deactivate the item; expected `204` with no body.

## 6. Order, payment, receipt, and analytics end-to-end flow

Use an available item and an order/payment token (`<manager-token>` or `<cashier-token>`). For the sample item priced at `100.00` with 2.50% CGST and 2.50% SGST, the expected total is `105.00` (`taxTotal: 5.00`). Calculate the amount from the response for your own menu items; do not assume every item has this price or tax rate.

### 6.1 Create an unpaid order

`POST /api/v1/orders` with a new `Idempotency-Key` for every new checkout:

```http
Authorization: Bearer <manager-or-cashier-token>
Idempotency-Key: test-order-<unique-value>
Content-Type: application/json
```

```json
{
  "items": [
    { "menuItemId": "<item-id>", "quantity": 1 }
  ],
  "payments": []
}
```

Expected: `201`, `paymentStatus: "UNPAID"`, and the calculated `grandTotal`. Save `id` as `<order-id>`. Missing `Idempotency-Key` returns `400`; when retrying a request, reuse the same key **and identical body**. Reusing a key with a different body is rejected (`409`).

### 6.2 Read, list, update, and bill

- `GET /api/v1/orders/<order-id>` — verify order status, items, and totals.
- `GET /api/v1/orders?status=OPEN&page=0&size=20&sort=createdAt,desc` — list/filter orders.
- Optional date filters: `from` and `to` are ISO-8601 instants; `from` is inclusive, `to` is exclusive, and `from` must be before `to`.
- `PATCH /api/v1/orders/<order-id>` with `{ "items": [{ "menuItemId": "<item-id>", "quantity": 2 }] }` — replaces the item list on an editable unpaid order and recalculates its totals. Do not include payments here; this endpoint updates items only.
- `GET /api/v1/orders/<order-id>/bill` — verify the current calculated bill.

### 6.3 Record payments (test each method on its own order)

Create a separate unpaid order for each method using section 6.1, then call `POST /api/v1/orders/<order-id>/payments`. The payment endpoint uses `referenceNo`:

```json
{ "method": "CASH", "amount": 105.00, "referenceNo": "TEST-CASH-001" }
```

```json
{ "method": "CARD", "amount": 105.00, "referenceNo": "TEST-CARD-001" }
```

```json
{ "method": "UPI", "amount": 105.00, "referenceNo": "TEST-UPI-001" }
```

Expected: `201`; response `method` matches the request and `paymentStatus` becomes `PAID` when the full balance is covered. `openCashDrawer` is true for CASH and false for CARD/UPI. The method values are exactly `CASH`, `CARD`, and `UPI`.

For an initial payment included in `POST /api/v1/orders`, the nested payment object instead uses `reference`:

```json
{
  "items": [{ "menuItemId": "<item-id>", "quantity": 1 }],
  "payments": [{ "method": "CARD", "amount": 105.00, "reference": "TEST-CARD-AT-CHECKOUT" }]
}
```

The order-create endpoint also requires a fresh `Idempotency-Key`. `MIXED` is not a request method; split tenders use separate CASH/UPI/CARD payment entries, and a paid receipt reports `paymentMethod: "MIXED"` when multiple methods were used.

### 6.4 Retrieve receipt by both routes

After a successful full payment:

- `GET /api/v1/orders/<order-id>/receipt`
- `GET /api/v1/receipts/<receipt-number>` using `receiptNumber` from the first response.

Expected: `200`, matching order/receipt IDs, `snapshot.grandTotal` and `snapshot.taxTotal` matching the order, a top-level `paymentMethod`, and the expected `openCashDrawer`. A receipt is created only after successful payment; do not expect one for an unpaid order.

### 6.5 Verify analytics

Manager only: `GET /api/v1/reports/daily-sales?date=<business-date-YYYY-MM-DD>`.

Expected: `200` with `businessDate`, `currency`, `startsAt`, `endsAt`, `totalPayments`, and `ordersWithPayments`. Use the hotel's business date, timezone, and configured `dayCutoff`; the report period may not align with UTC midnight. After the three sample orders are fully paid, the test tenant's totals should include those completed payments.

## 7. Cancel an unpaid order

Create another unpaid order, then call:

`POST /api/v1/orders/<order-id>/cancel`

```json
{ "reason": "API test cancellation" }
```

Expected: `200`, `status: "CANCELLED"`, and the cancellation reason. Verify with `GET /api/v1/orders/<order-id>`. Use a separate unpaid order for this test; do not cancel a paid order. A cancelled order cannot be paid.

## 8. Category-in-use safety flow

Use a test category that contains an active menu item:

1. `PATCH /api/v1/menu/categories/<category-id>/status` with `{ "active": false }` → expected `409` while an active item references it.
2. `DELETE /api/v1/menu/categories/<category-id>` → expected `409` while an active item references it.
3. `DELETE /api/v1/menu/items/<item-id>` → expected `204` (soft-deactivation).
4. Retry category status change with `{ "active": false }` → expected `200`.
5. `GET /api/v1/menu/categories?activeOnly=false` → verify the category is inactive.
6. `DELETE /api/v1/menu/categories/<category-id>` → expected `204`; the category is deactivated, not physically removed.

## 9. Audit and realtime checks

- Manager: `GET /api/v1/audit?page=0&size=20` → `200` paginated audit records scoped to the Manager's hotel. Check that the preceding category/menu/user operations appear.
- Manager or Cashier: `GET /api/v1/realtime/token` → `200` short-lived connection credentials and separate order/catalog subscription credentials. Use the channel and signed token from the same response. This checks token creation; it does not publish or subscribe a realtime message.

Current response shape:

```json
{
  "connectionToken": "<centrifugo-connection-jwt>",
  "subscriptionToken": "<orders-channel-jwt>",
  "channel": "hotel:<hotel-id>:orders",
  "catalogSubscriptionToken": "<catalog-channel-jwt>",
  "catalogChannel": "hotel:<hotel-id>:catalog",
  "expiresAt": "<ISO-8601 timestamp>"
}
```

The three order events (`order.created`, `order.paid`, `order.status_changed`) publish to `hotel:<hotel-id>:orders`. Catalog mutations publish `catalog.updated` to `hotel:<hotel-id>:catalog`. `eventId` is included as the Centrifugo idempotency key. No external Centrifugo server is exercised by ordinary Swagger calls; publication requires the configured `CENTRIFUGO_API_URL` and `CENTRIFUGO_API_KEY`.

## 10. Full endpoint quick reference

The flow sections above include copyable bodies for write operations. Use the IDs returned by the previous call; `{id}` values are hotel-scoped unless the route explicitly contains `{hotelId}`.

| Method and route | Access | Flow |
|---|---|---|
| `POST /api/v1/platform/auth/login` | Public | Platform login, §3.1 |
| `POST /api/v1/platform/auth/refresh` | Public | Platform token refresh, §3.5 |
| `POST /api/v1/auth/login` | Public | Staff login, §3.3–3.4 |
| `POST /api/v1/auth/refresh` | Public | Manager token refresh, §3.5 |
| `POST /api/v1/platform/hotels` | Platform Admin | Create hotel + Manager, §3.2 |
| `GET /api/v1/platform/hotels` | Platform Admin | List hotels, §3.5 |
| `PATCH /api/v1/platform/hotels/{hotelId}/status` | Platform Admin | Hotel activation, §3.5 |
| `POST /api/v1/platform/hotels/{hotelId}/users` | Platform Admin | Add Manager/Cashier, §3.4 |
| `GET /api/v1/hotel` | Manager, Cashier | Get tenant settings, §4 |
| `PATCH /api/v1/hotel` | Manager | Update tenant settings, §4 |
| `GET /api/v1/roles` | Manager | List roles, §4 |
| `POST /api/v1/roles` | Manager | Create COOK/WAITER role, §4 |
| `PATCH /api/v1/roles/{id}` | Manager | Rename custom role, §4 |
| `GET /api/v1/users` | Manager | List staff, §4 |
| `POST /api/v1/users` | Manager | Create staff, §4 |
| `GET /api/v1/users/{id}` | Manager | Read staff member, §4 |
| `PATCH /api/v1/users/{id}` | Manager | Change staff role/password, §4 |
| `PATCH /api/v1/users/{id}/status` | Manager | Activate/deactivate staff, §4 |
| `GET /api/v1/menu/categories` | Manager, Cashier, Cook, Waiter | List categories, §5 |
| `POST /api/v1/menu/categories` | Manager | Create category, §5 |
| `GET /api/v1/menu/categories/{id}` | Manager, Cashier, Cook, Waiter | Read category, §5 |
| `PATCH /api/v1/menu/categories/{id}` | Manager | Rename category, §5 |
| `PATCH /api/v1/menu/categories/{id}/status` | Manager | Change category status, §5 and §8 |
| `DELETE /api/v1/menu/categories/{id}` | Manager | Deactivate category, §8 |
| `GET /api/v1/menu/items` | Manager, Cashier, Cook, Waiter | List/filter available items, §5 |
| `GET /api/v1/menu/items/all` | Manager, Cashier, Cook, Waiter | List active items including unavailable, §5 |
| `POST /api/v1/menu/items` | Manager | Create item, §5 |
| `GET /api/v1/menu/items/{id}` | Manager, Cashier, Cook, Waiter | Read item, §5 |
| `PATCH /api/v1/menu/items/{id}` | Manager | Update item, §5 |
| `PATCH /api/v1/menu/items/{id}/availability` | Manager | Change availability, §5 |
| `DELETE /api/v1/menu/items/{id}` | Manager | Deactivate item, §5 and §8 |
| `POST /api/v1/orders` | Manager, Cashier | Create order; requires `Idempotency-Key`, §6 |
| `GET /api/v1/orders` | Manager, Cashier | List/filter/paginate orders, §6.2 |
| `GET /api/v1/orders/{id}` | Manager, Cashier | Read order, §6.2 |
| `PATCH /api/v1/orders/{id}` | Manager, Cashier | Replace items on editable order, §6.2 |
| `POST /api/v1/orders/{id}/cancel` | Manager, Cashier | Cancel unpaid order, §7 |
| `GET /api/v1/orders/{id}/bill` | Manager, Cashier | Read bill, §6.2 |
| `POST /api/v1/orders/{orderId}/payments` | Manager, Cashier | Record CASH/CARD/UPI tender, §6.3 |
| `GET /api/v1/orders/{orderId}/receipt` | Manager, Cashier | Read receipt by order, §6.4 |
| `GET /api/v1/receipts/{receiptNumber}` | Manager, Cashier | Read receipt by number, §6.4 |
| `GET /api/v1/reports/daily-sales` | Manager | Daily sales report, §6.5 |
| `GET /api/v1/audit` | Manager | Audit records, §9 |
| `GET /api/v1/realtime/token` | Manager, Cashier | Realtime credentials, §9 |

## 11. Expected negative checks

| Check | Expected result |
|---|---|
| Call protected business route without a token | `401` |
| Cashier attempts Manager-only category/item/staff/role/report/audit write | `403` |
| Create an order with no `Idempotency-Key` | `400`, code `IDEMPOTENCY_KEY_REQUIRED` |
| Reuse an order idempotency key with a different body | `409` |
| Deactivate/delete category while active items still reference it | `409` |
| Create/update an item with a category not active in this hotel | `400` |
| Submit empty order lines or quantity below 1 | `400` validation response |
| Use another hotel's resource ID | No cross-tenant data should be returned; typically not found/forbidden per route |

The common validation error body contains `status`, `code`, `message`, `path`, and `fieldErrors`; exact `code` values vary by validation rule. The API is tenant-scoped by the signed-in staff token. Do not try to select another tenant by changing a request header.

## 12. Important contract notes

- There are two payment request shapes: checkout's nested payment uses `reference`; standalone `POST /orders/{orderId}/payments` uses `referenceNo`.
- Supported tender methods are `CASH`, `CARD`, and `UPI`. `MIXED` is a receipt summary for split tender, not a request method.
- `openCashDrawer` is a response signal; it does not itself actuate physical drawer hardware.
- These API calls record payment tenders. They do not prove a real card authorization/capture or a bank/UPI transfer unless a payment provider is separately integrated.
- This guide follows actual `/api/v1/menu/...` controller routes. `backend/urqr-server/API_CONTRACT.md` currently also mentions `/api/v1/catalog/products` and `/api/v1/catalog/categories`; those routes are absent from the current generated OpenAPI and should not be used for testing this backend.
- The live generated OpenAPI at `/v3/api-docs` is the best route/schema reference for the running build. Related references: [`backend/urqr-server/src/main/resources/API_ENDPOINTS_GUIDE.md`](../backend/urqr-server/src/main/resources/API_ENDPOINTS_GUIDE.md), [`backend/urqr-server/backend-api-docs.json`](../backend/urqr-server/backend-api-docs.json), and [`PAYMENT_E2E_TEST_REPORT.md`](PAYMENT_E2E_TEST_REPORT.md).
