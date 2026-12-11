# Girish G-W1 to G-W3 Backend Completion

Completed the waiter endpoint and realtime work from the Dec 11 sprint brief.

## G-W1: Table Live Status

- Added `GET /api/v1/tables/live` and allowed `MANAGER`, `CASHIER`, and `WAITER` on both table read endpoints.
- Updated request-level security rules so they permit the waiter role to reach the table, order-create, and kitchen routes; controller method guards continue to protect manager-only table mutations and manager-only cancellation.
- The response is built from active dining tables and a tenant scoped lateral join to each table's latest non-cancelled open or unpaid order.
- Included the requested table, order, kitchen, payment, item quantity, total, balance due, floor state, and update timestamp fields.
- Floor state is `FREE` when there is no active order, `BILL_DUE` when the balance is positive, `READY` for ready/served kitchen orders, and `COOKING` otherwise.
- Added a controller authorization test proving `ROLE_COOK` is denied by the endpoint's `@PreAuthorize` policy.

## G-W2: Waiter Order Create and Append

- Allowed `WAITER` on order endpoints while preserving the manager-only cancellation guard and existing payment controller policy.
- Defaulted omitted order type to `DINE_IN` and persisted the value on order creation and updates.
- Validated any supplied table code against an active table in the authenticated hotel for both create and update; updates can attach a table while preserving an existing table when omitted.
- QR customer order updates now enqueue `CUSTOMER_ORDER_STATUS_CHANGED` with the updated kitchen/payment state for customer tracking.

## G-W3: Waiter READY to SERVED and Realtime Tokens

- Allowed waiters to read kitchen tickets and call the kitchen status endpoint.
- Enforced the waiter-only `READY -> SERVED` transition in the service; other waiter transitions return HTTP 403. Existing cook transitions remain unchanged.
- Added waiter order and kitchen channel subscriptions to Centrifugo credentials.
- Kitchen status changes continue to enqueue `KITCHEN_STATUS_CHANGED`, and QR customer orders also enqueue `CUSTOMER_ORDER_STATUS_CHANGED`.

## Verification

Ran the task's focused backend test set:

```powershell
.\mvnw.cmd -q "-Dtest=TableServiceTest,TableControllerTest,OrderControllerTest,PosOrderServiceTest,KitchenServiceTest,KitchenControllerTest,CentrifugoTokenServiceTest" test
```

Result: 74 tests passed, 0 failures, 0 errors. `git diff --check` passed.

Also ran the live HTTP end-to-end flow against the full Spring Boot application with PostgreSQL 18.7 and Redis Testcontainers:

```powershell
.\mvnw.cmd -q "-Dtest=WaiterFlowE2EIntegrationTest" test
```

Result: 1 end-to-end test passed. It verified real waiter and cook JWT authorization, invalid and valid table codes, persisted `DINE_IN`, the live table status and totals, cook preparation, waiter serving, COOK denial on table reads, and the QR customer tracking outbox event. `RlsAndAtomicityIntegrationTest` also passed against PostgreSQL Testcontainers.

## Files Changed

- `src/main/java/com/nelja/urqr/billing/table/TableController.java`
- `src/main/java/com/nelja/urqr/billing/table/TableService.java`
- `src/main/java/com/nelja/urqr/billing/order/OrderController.java`
- `src/main/java/com/nelja/urqr/billing/order/PosOrderService.java`
- `src/main/java/com/nelja/urqr/kitchen/KitchenController.java`
- `src/main/java/com/nelja/urqr/kitchen/KitchenService.java`
- `src/main/java/com/nelja/urqr/auth/security/CentrifugoTokenService.java`
- `src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java`
- Their focused controller/service tests and `WaiterFlowE2EIntegrationTest` under `src/test/java`.

This completion note and all implementation/test edits are within `backend/urqr-server`.
