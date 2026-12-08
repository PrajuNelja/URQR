# Prajval Backend Work Summary

**Prepared:** 2026-12-07  
**Scope:** Backend fixes and API behavior recorded for the Prajval work in this repository.  
**Project:** `..`

This document summarizes the backend implementation work and the API routes it affects. It contains no credentials or live tokens.

## Work completed

### Authentication and refresh-token rotation

- Hotel staff login issues a refresh token and expiry for the supported roles: `MANAGER`, `CASHIER`, `COOK`, and `WAITER`.
- Refresh validates the active hotel, active staff account, and current supported role. It consumes the presented refresh token and returns a new access/refresh token pair, preventing reuse of the old refresh token.
- Logout revokes the staff member's active tokens and invalidates cached authorization state.
- A staff member who logged in before this change and received no refresh token must log in again to obtain one.

### Realtime channel permissions

- Realtime role names are normalized, including `ROLE_` prefixes. When an older caller omits the role, the service retains its cashier-compatible default.
- Managers and cashiers receive order and catalog subscriptions. Managers and cooks receive kitchen subscriptions.
- A cook therefore gets a kitchen subscription; order and catalog subscription fields are null by design. A waiter can authenticate but is not currently eligible for `/api/v1/realtime/token`.

### Kitchen access and response shape

- The kitchen ticket DTO uses `id` for its order identifier.
- Managers can read the kitchen overview. Only cooks can update kitchen order status.

### Order cancellation tests and audit behavior

- `PosOrderServiceTest` supplies a mocked `JdbcTemplate` for cancellation cases that query the locked kitchen status. This addresses the null `jdbc` dependency in the affected test setup.
- Cancellation records an `ORDER_CANCELLED` audit event and an order-status outbox event. The cancel route is manager-only; repeated cancellation is rejected by the service's state checks.

### Daily sales tax fields

- The daily sales report includes `totalTaxCollected`, `cgst`, `sgst`, and `vat`, alongside payment totals, payment-method breakdown, cancellations, and refunds.
- The report uses the hotel's configured timezone and business-day cutoff.

## Relevant API endpoints

All protected routes require `Authorization: Bearer <access-token>`. Login, refresh, and branding are public routes.

| Method and path | Access | Purpose |
|---|---|---|
| `POST /api/v1/auth/login` | Public | Authenticate hotel staff and return an access token plus a refresh token for supported staff roles. |
| `POST /api/v1/auth/refresh` | Public; valid refresh token required | Rotate a one-time refresh token and issue a new token pair. |
| `POST /api/v1/auth/logout` | Authenticated staff | Revoke the staff member's active tokens; may include the refresh token in the request body. |
| `GET /api/v1/auth/branding?username={username}` | Public | Resolve hotel branding for a username when exactly one active account matches. |
| `GET /api/v1/realtime/token` | Manager, cashier, or cook | Issue a short-lived Centrifugo connection token and role-scoped channel subscriptions. |
| `POST /api/v1/orders` | Manager or cashier | Create an order. Send an `Idempotency-Key` header for safe retries. |
| `GET /api/v1/orders` | Manager or cashier | List tenant-scoped orders with optional status/time filters and pagination. |
| `GET /api/v1/orders/{id}` | Manager or cashier | Read one tenant-scoped order. |
| `PATCH /api/v1/orders/{id}` | Manager or cashier | Update an order's items. |
| `POST /api/v1/orders/{id}/cancel` | Manager | Cancel an order with a reason and, when needed, refund confirmation. |
| `GET /api/v1/orders/{id}/bill` | Manager or cashier | Read the order bill. |
| `GET /api/v1/kitchen/orders` | Manager or cook | Read the kitchen overview. |
| `PATCH /api/v1/kitchen/orders/{orderId}/status` | Cook | Update a kitchen ticket's status. |
| `GET /api/v1/reports/daily-sales?date=YYYY-MM-DD` | Manager | Read daily sales, payment breakdown, refunds, and tax totals for the business date. |
| `GET /api/v1/audit` | Manager | Read the hotel's paginated audit history. |

## Verification status

- A full Maven run completed successfully earlier in this work: **163 tests, 0 failures, 0 errors, 0 skipped**. That run preceded the later change that expanded refresh-token issuance and rotation to cashier, cook, and waiter roles.
- The existing cashier login test expectation was updated for the new behavior. The full Maven suite has not been rerun after that refresh-token change. The later Day 1 integration run below does not include `AuthControllerTest`.
- Backend-only files were targeted for these changes; no frontend files were intentionally edited as part of this work.

## Day 1 incomplete tasks — completed 2026-12-07

### Prajval branch sync

- Fetched `origin/develop`. The requested baseline `ae9a7e4` is an ancestor of the fetched branch, which had advanced to `96d9465`.
- Fast-forwarded local `Prajval` from `dbebe6b` to `96d9465`; no merge commit was created.
- After the sync, local `Prajval` and `origin/develop` both pointed to `96d9465`. Local `Prajval` was 37 commits ahead of `origin/Prajval`; this sync was not pushed.

### Testcontainers and Flyway V22 verification

Docker Desktop was started. The Compose Postgres service (`postgres:18.7-alpine`) was healthy on `127.0.0.1:5433`. Ran the requested Maven classes with Docker/Testcontainers enabled:

```powershell
.\mvnw.cmd '-Dmaven.repo.local=C:\Users\CMIT\.m2\repository' -B '-Dtest=UrqrServerApplicationTests,RlsAndAtomicityIntegrationTest,MenuCatalogCacheIntegrationTest' '-DforkCount=0' test
```

| Test class | Run | Failures | Errors | Skipped |
|---|---:|---:|---:|---:|
| `UrqrServerApplicationTests` | 15 | 0 | 0 | 0 |
| `RlsAndAtomicityIntegrationTest` | 4 | 0 | 0 | 0 |
| `MenuCatalogCacheIntegrationTest` | 3 | 0 | 0 | 0 |
| **Total** | **22** | **0** | **0** | **0** |

Maven reported `BUILD SUCCESS` in 3:03. The checklist estimated 23 tests, while the three selected classes currently contain 22; all 22 ran with no skips. Testcontainers used PostgreSQL 18.7 and Flyway validated 22 migrations, applying V22 (`add kitchen status`) successfully. A read-only query of the Compose Postgres `flyway_schema_history` also confirmed version 22, `V22__add_kitchen_status.sql`, was installed.

**Result:** The branch sync and requested Testcontainers/Flyway verification passed locally. No push was performed.

## Related execution reports

- [Stage 2 execution report](STAGE2_EXECUTION_REPORT.md)
- [Stages 3 and 4 execution report](STAGE3_STAGE4_EXECUTION_REPORT.md)
- [API endpoint guide](API_ENDPOINTS_GUIDE.pdf)

## Phase 2 final closeout — 2026-12-08

This section records execution of the same-day closeout plan in `prajvalday5.pdf`. The frozen release commit is `b426c4b1123fa35e808ad36e9fcf6bcfc3dedd09`.

### Branch sync and live security checks

- **Prajval sync: PASS.** Local `Prajval`, `origin/develop`, and the `v0.3.0` release target all resolved to `b426c4b`. No merge was needed to align the local branch with frozen `develop`.
- **Cook realtime scope: PASS.** A temporary Hotel A manager and cook were created for the live checks. The cook's `/api/v1/realtime/token` response contained a kitchen subscription for `hotel:a0000000-0000-0000-0000-000000000001:kitchen`; order and catalog channels and subscription tokens were null.
- **Cook route permissions: PASS.** `GET /api/v1/kitchen/orders` returned `200`. Cook requests to payment, cancellation, daily reports, and user administration returned `403`.
- **Tenant isolation: PASS.** Hotel A Manager read of Hotel B order `NEL202612040001` returned `404`.
- **Temporary account cleanup: PASS.** All four temporary closeout accounts are inactive. Creation and deactivation audit events remain in the local audit history; no credentials or tokens were written to this report.

### Maven verification and local services

Ran the full gate from `backend/urqr-server`:

```powershell
.\mvnw.cmd '-Dmaven.repo.local=C:\Users\CMIT\.m2\repository' -B verify '-DforkCount=0'
```

**Result: BUILD SUCCESS — 175 tests, 0 failures, 0 errors, 0 skipped.** The required suites passed: `ModularityTests` (1), `KitchenSecurityTest` (2), `UrqrServerApplicationTests` (15), and `RlsAndAtomicityIntegrationTest` (4).

Live Compose checks at closeout: API actuator `UP` on `127.0.0.1:8080`; Centrifugo healthy on `127.0.0.1:8000` (health check on port 9000); Postgres and Redis healthy. Local Postgres records Flyway V22 (`V22__add_kitchen_status.sql`). The local Postgres mapping is `127.0.0.1:5433`, reflecting this machine's `.env` override. The frontend preview port `4173` had no listener, so no browser-based frontend run was performed.

The live outbox contained 339 `DELIVERED` rows, including all 6 `KITCHEN_ORDER_CREATED` and 115 `KITCHEN_STATUS_CHANGED` events. One older `ORDER_CREATED` event is `DEAD` after 10 attempts (created 2026-11-29); it is not a Kitchen event. It was left unchanged to avoid replaying an old order notification during release verification.

### CI and v0.3.0 release

GitHub Actions on frozen `develop` (`b426c4b`) were **4/4 successful**:

- CI pipeline run 1037.
- QA API Newman pipeline run 561.
- QA performance pipeline run 544.
- Stack compliance pipeline run 1050.

An annotated `v0.3.0` tag, message `Phase 2 Kitchen Display System Release`, was created on frozen commit `b426c4b` and pushed to `origin`. **All 4/4 GitHub Actions pipelines passed on the tag**:

- CI pipeline run 1045.
- QA API Newman pipeline run 567.
- QA performance pipeline run 550.
- Stack compliance pipeline run 1058.

The local `Prajval` branch contains the tagged release commit. This report update is a documentation-only commit on `Prajval`; it does not alter the frozen `develop` release commit or any locked frontend, kitchen, QA, or tests paths.

## Backend remaining closeout - 2026-12-08

This section records the follow-up checklist from `backendremaining.pdf` and supersedes the earlier `v0.3.0` tag target above. The verified source freeze before this report update is `37f2f9c7a84ddf2f6ce005b8e812bdfd4e7b5443` (`origin/develop`). The report itself is a documentation-only closeout change.

### CORS preview origin - PASS

- The local ignored `.env` now includes `http://localhost:4173` and `http://127.0.0.1:4173` alongside the `5173` origins. The tracked `.env.example`, Compose default, and `application.properties` already include both preview ports.
- An `OPTIONS` preflight and a real login request from `Origin: http://localhost:4173` returned `200` with the matching `Access-Control-Allow-Origin` header. The temporary manager account used for that check was deactivated afterward.
- `.env` is local-only and was not included in the Git commit. Any deployed environment that sets `CORS_ALLOWED_ORIGINS` must include the exact preview origin there as well.

### Live kitchen event fan-out - PASS

- Two simultaneous authenticated Centrifugo WebSocket subscribers joined Hotel A's kitchen channel. A fresh test order was moved from `QUEUED` to `PREPARING`; both subscribers received `kitchen.status_changed` for that order.
- Test order `ORD-GRA202612080006` was cancelled after the check. The temporary COOK account was deactivated. No existing orders or COOK records were deleted, and no database was wiped.
- The local outbox query after the live check showed `7` `KITCHEN_ORDER_CREATED` and `116` `KITCHEN_STATUS_CHANGED` events in `DELIVERED`, with `0` delivery errors for both types.
- This verified live delivery to two independent subscribers. The checked-in Playwright suite mocks the realtime API, so it is not evidence of two browser tabs displaying the event.

### Backend and QA gates - PASS

- Full backend Maven suite on `1c58411b485750a981f903ccaea3b8d456ed691b`: **179 tests, 0 failures, 0 errors, 0 skipped**. The subsequent `develop` merge to `37f2f9c` changed no backend Java or test files.
- `ModularityTests` on exact `37f2f9c`: **1 test, 0 failures, 0 errors, 0 skipped**.
- QA evidence on `1c58411` records **46/46 Playwright passes**, including **8/8 Kitchen executions** across `1366x768` and `1920x1080`. The five-route Lighthouse audit records Performance `92-100` and Best Practices `96`; the noted Accessibility scores are `96` for billing and `98` for dashboard, with the other three routes at `100`.
- On exact `37f2f9c`, all four required GitHub Actions workflows completed successfully: CI `1060`, Newman `577`, Performance `560`, Stack Compliance `1073`.

### Final release sync

- The team merged the Swaroopa live-realtime fix and Manjunatha QA evidence into `develop`, producing verified source freeze `37f2f9c`.
- The annotated `v0.3.0` tag was moved from the earlier `b426c4b` target to the final frozen `develop` head after the report update and green release gate.
- `Prajval` and `Girish` were fast-forwarded to the same final release head. The final ref check confirmed `develop`, `Prajval`, `Girish`, and `v0.3.0^{commit}` resolve to the same commit.

