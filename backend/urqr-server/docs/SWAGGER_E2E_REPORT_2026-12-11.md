# URQR Backend Swagger E2E Report — 2026-12-11

## Environment

- Local Docker services: API, PostgreSQL, Redis, and Centrifugo were running; PostgreSQL and Redis reported healthy.
- Swagger UI: `GET /swagger-ui/index.html` returned HTTP 200.
- OpenAPI: `GET /v3/api-docs` returned HTTP 200 with OpenAPI 3.1.0 and 79 operations.
- Local-only test fixtures were inserted directly into the test database. No seed SQL, credentials, or secrets were added to the repository.
- The API was returned to the repository's normal Compose configuration after the temporary webhook HMAC test. The temporary secret was not retained.

## Verification results

| Area | Result |
| --- | --- |
| Swagger and OpenAPI | Pass — UI 200; 79 operations documented. |
| Protected-route authentication | Pass — all 67 OpenAPI operations declaring security returned HTTP 401 when called without credentials. |
| POS API Newman suite | Pass — 37 requests, 106 assertions, 0 failures. |
| Customer QR Newman suite | 49 requests, 31 assertions, 2 failures from a burst check that sends one request rather than a burst. |
| UPI/Card regression suite | Pass — 27 requests, 61 assertions, 0 failures. |
| UPI in-scope suite | Pass — 17 requests, 51 assertions, 0 failures. |
| Day 8 payment templates | Pass — 6 requests, 27 assertions, 0 failures. |
| Day 7 regression suite | Pass — 13 requests, 31 assertions, 0 failures. |
| Day 10 cancellation/realtime suite | Pass — 11 requests, 29 assertions, 0 failures. |
| Waiter floor suite | Pass after the fix — 23 requests, 34 assertions, 0 failures. |
| Phase 4 admin/security suite | 58 requests, 42 assertions, 4 collection expectation mismatches (details below). |
| Public menu rate limit | Pass — 65 sequential requests from one test client: requests 1–60 returned 2xx; requests 61–65 returned 429 with `Retry-After: 60`. |
| UPI and Card payment E2E | Pass with a temporary test HMAC secret — payment intent replay returned the same intent; invalid signature returned 403; signed `CAPTURED` and duplicate replay returned 200; each order had one payment and one receipt; tracked status was `PAID`. Daily Sales and Manager feedback reporting also returned successfully. |
| Waiter realtime token | Pass — authenticated Waiter received the orders, catalog, and kitchen subscription credentials. |
| Maven waiter integration test | Pass — `WaiterFlowE2EIntegrationTest`: 1 test, 0 failures/errors. |

Across the nine Newman suites, the final run results total 241 requests and 412 assertions: 406 passed and 6 failed. The Waiter suite was rerun after the backend fix; its earlier failure is not included in that total.

## Findings and follow-up

1. The customer collection's “burst” check sends one public order request. It receives HTTP 201, so it cannot verify burst limiting. The direct 65-request check above verified that the limiter returns 429 at request 61.
2. The Phase 4 collection expects HTTP 200 for an unknown status filter; the API returns HTTP 400. The collection also labels one valid public order request as a burst and expects 429; that request receives HTTP 201. These are the four remaining Phase 4 assertions. Reconcile the filter contract and change both collections to issue actual burst traffic before treating those cases as regressions.
3. The base local Compose configuration does not provide `PAYMENT_WEBHOOK_SECRET`; without deployment configuration the payment webhook responds HTTP 503. The signed webhook flow passed only while a temporary test secret was injected, and the API was then restored to the base Compose configuration. Configure the secret in the runtime environment for future webhook tests and deployments.
4. The suite covers the core POS, QR customer, payment, waiter, kitchen, cancellation, feedback, sales, and realtime flows, plus authentication denial across all documented protected operations. It does not submit a valid business payload to every one of the 79 operations; operation-by-operation happy-path coverage remains incomplete.

## Backend changes made during verification

- `src/main/java/com/nelja/urqr/billing/table/TableService.java`: verified the branch's live floor-state precedence, where READY and QUEUED/PREPARING states are evaluated before the balance-due fallback. This keeps an unpaid queued waiter order in `COOKING`.
- `src/test/java/com/nelja/urqr/billing/WaiterFlowE2EIntegrationTest.java`: adds an assertion that a newly created waiter dine-in order appears as `COOKING` in the live table response.
- `src/test/java/com/nelja/urqr/kitchen/KitchenControllerTest.java`: updates two test calls for the controller's current pagination arguments so test compilation succeeds.

Test fixtures and the temporary webhook secret were local-only. Changes in this update are limited to backend files.
