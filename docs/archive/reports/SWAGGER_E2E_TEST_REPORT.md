# Backend Swagger and E2E Fix Report

**Date:** 2026-12-15  
**Branch / base revision:** `phase3/girish` / `aab0420`  
**Scope:** backend only. No frontend files were modified. Changes are uncommitted.

## Completed fixes

1. **Removed the Modulith dependency cycle.** Added the `common.realtime.WaiterChairSubscriptionProvider` boundary. `ChairService` implements it, and `RealtimeTokenController` now depends on that shared interface instead of the billing service.
2. **Updated stale unit-test fixtures.** `OrderControllerTest` now supplies `TableOrderingFeature`, chair-aware requests, and the manager role. `PaymentControllerTest` stubs and verifies the role-aware payment service signature.
3. **Moved HTTP E2E fixtures to chair ordering.** Payment, webhook, feedback, catalog checkout, kitchen workflow, and Centrifugo restart scenarios now create chairs and submit chair codes/tokens. Kitchen integration assertions use the item-specific status route and assign the waiter chair used by the test.
4. **Regenerated the OpenAPI artifact.** `backend-api-docs.json` is now OpenAPI 3.1.0 with 78 paths, including chair management, public chair menu/order, item kitchen status, and item payment routes.
5. **Reduced kitchen queue query work.** Replaced the per-order add-on quantity lookup with one grouped add-on aggregation in the ticket query. The endpoint still returns the full active queue when pagination parameters are omitted.
6. **Updated kitchen SQL mock bindings** to account for the aggregate CTE parameters.

## Verification

Full backend Maven suite, with Docker-backed PostgreSQL and Redis:

```text
mvn -B -o test
Tests run: 281, Failures: 0, Errors: 0, Skipped: 0
BUILD SUCCESS
```

The run includes 57 test suites. Relevant live HTTP results:

| Suite / check | Result |
| --- | --- |
| `ModularityTests` | Pass; no module cycle |
| `PaymentSwaggerHttpEndToEndTest` | 2 passed; Swagger UI and `/v3/api-docs`, payments, signed webhook, and feedback flow passed |
| `WaiterFlowE2EIntegrationTest` | 1 passed; chair assignment, waiter order/payment, and item status flow passed |
| `UrqrServerApplicationTests` | 16 passed; route inventory, chair-based kitchen workflows, and OpenAPI checks passed |
| `KitchenServiceTest` | 16 passed |

Scale test p95 from the full suite:

| Endpoint | p95 |
| --- | ---: |
| Audit records | 88.460 ms |
| Kitchen orders | 128.271 ms |
| Platform hotels | 83.911 ms |

The kitchen queue remains below the 200 ms benchmark while preserving the unpaged response behavior.
