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
| Waiter menu access | 200 | Passed |
| Waiter live-floor endpoint | 403 | Blocked for Waiter |
| Waiter order creation | 403 | Blocked by backend authorization |
| Waiter SERVED transition | 403 | Blocked by backend authorization |
| Manager orders baseline | 200; 20 records | Passed |
| Tenant header override | 200; same 20 order IDs | Passed for this local check |
| Waiter daily report | 403 | Expected denial |
| Waiter payment | 403 | Expected denial |
| Waiter cancel | 403 | Expected denial |
| Waiter kitchen PREPARING | 403 | Expected denial |
| Waiter kitchen READY | 403 | Expected denial |
| Waiter menu creation | 400 | Inconclusive; invalid/incomplete request |
| Waiter order update | 400 | Inconclusive; invalid/incomplete request |

## Cook, idempotency and payment execution

Test order: GRA202612110001
- Created by Manager for T01, DINE_IN.
- Item: Fresh Lime Soda, quantity 1.
- Grand total: Rs. 52.50.
- Cook successfully transitioned kitchen status to PREPARING and READY.
- Idempotency replay with the same key returned the original order ID; no duplicate was created.
- Manager CASH payment succeeded: Rs. 52.50.
- Final GET verification: PAID, paidAmount Rs. 52.50, balanceDue Rs. 0.00.

## Execution limitations and blockers
- The assigned full Waiter create -> kitchen -> served -> paid flow was not completed.
- Backend authorization denies Waiter order creation and SERVED transition.
- Waiter live-floor access is also denied.
- The Manager-created order validates the Cook, idempotency and Manager payment portions only; it is not evidence of a completed Waiter-driven E2E.
- No full Newman run was performed.
- No backend authorization changes were made.

## Sign-off status
- Collection preparation: Complete.
- Safe local checks: Executed; results recorded above.
- Cook kitchen transitions: Passed.
- Idempotency replay: Passed.
- Manager payment and final balance verification: Passed.
- W1-W3 full end-to-end execution: Blocked / partial; not signed off as passed.
