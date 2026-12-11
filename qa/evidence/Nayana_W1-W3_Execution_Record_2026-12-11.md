# Nayana W1-W3 Execution Record

Date: 2026-12-11
Target: Local Docker API (127.0.0.1:8080)
Collection: qa/postman/URQR_Waiter_Floor_Collection.json
Environment: qa/postman/URQR_Waiter_Live_Env.json

## Collection preparation
- Postman collection JSON parses successfully.
- 23 requests; all request names are unique.
- Manager payment assertion expects HTTP 201 Created.
- Waiter PREPARING and READY forbidden checks are included.
- Idempotency replay and tenant-header isolation requests are included.

## Local execution evidence

| Check | Result | Assessment |
|---|---|---|
| Manager login | Successful | Passed |
| Cook login | Successful | Passed |
| Waiter login and role verification | Successful | Passed |
| Waiter menu access | 200 | Passed |
| Waiter live-floor endpoint | 200 | Passed |
| Waiter order creation | 201 | Passed |
| Waiter second item addition | Successful | Passed |
| Cook PREPARING transition | Successful | Passed |
| Cook READY transition | Successful | Passed |
| Waiter SERVED transition | Successful | Passed |
| Live-floor verification after SERVED | BILL_DUE; kitchen SERVED; unpaid | Passed |
| Manager CASH payment | 201 | Passed |
| Live-floor verification after payment | T04 FREE; no active order; zero items | Passed |
| Waiter payment forbidden | 403 | Passed |
| Waiter cancel forbidden | 403 | Passed |
| Waiter menu creation forbidden | 403 | Passed with valid request payload |
| Waiter daily report forbidden | 403 | Passed |
| Waiter PREPARING forbidden | 403 | Passed |
| Waiter READY forbidden | 403 | Passed |
| Idempotency replay | Original order ID returned | Passed; no duplicate |
| Manager orders baseline | 200; 20 records | Passed |
| Tenant header override | 200; same 20 order IDs | Passed for this local check |

## Waiter-driven workflow and payment

Test order: GRA202612110002
Order number: ORD-GRA202612110002
Created by: Waiter WTRGRA01
Table: T04
Order type: DINE_IN

- Waiter successfully created the order with Fresh Lime Soda.
- Waiter added a second item; final quantity was 2.
- Subtotal: Rs. 100.00.
- Tax: Rs. 5.00.
- Grand total and balance due: Rs. 105.00.
- Cook successfully transitioned the order through PREPARING and READY.
- Waiter successfully transitioned the order to SERVED.
- Manager successfully completed CASH payment of Rs. 105.00.
- Payment ID: CASHGRA20261211002.
- Final live-floor verification showed T04 as FREE, with no active order and zero items.

## RBAC and tenant-isolation evidence

- Waiter payment, cancellation, menu creation, and daily report requests returned HTTP 403.
- Waiter attempts to set kitchen status to PREPARING and READY returned HTTP 403.
- Menu-create authorization was retested with a valid category ID, valid name, and price; result was HTTP 403.
- Idempotency replay returned the original order GRA202612110002.
- Manager baseline returned 20 orders.
- Supplying the tenant override header returned the same order ID set as the baseline.

## Execution limitations
- The full 23-request Newman collection was not run as a single automated execution.
- Results above are from the individual local API checks performed during this execution.
- Tenant-header isolation evidence is limited to the local baseline comparison.
- No backend authorization changes were made as part of these checks.

## Sign-off status
- Collection preparation: Complete.
- Waiter-driven order and floor workflow: Passed.
- Cook kitchen transitions: Passed.
- Waiter SERVED transition: Passed.
- Manager payment and table release: Passed.
- Waiter RBAC denial checks: Passed.
- Idempotency replay: Passed.
- Tenant-header baseline comparison: Passed for this local check.
- Full Newman execution: Pending.
- W1-W3 local execution: Passed for the checks listed above; full automated collection sign-off remains pending.
