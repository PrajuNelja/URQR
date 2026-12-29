# Feature 1: Self-Serve SaaS Plans & Billing — Test Report

**Date:** 2026-12-29  
**Roadmap source:** `C:\Users\CMIT\Downloads\URQR_SAAS_ADMIN_ROADMAP_DESIGN_ANALYSIS.pdf`, Feature 1  
**Result:** Partial verification. Automated checks passed after fixing one Modulith boundary issue, but a live browser-to-API-to-database E2E run was blocked by unavailable local services.

## What was tested

The roadmap describes ten areas for Feature 1:

1. **Grace period:** after the seven-day grace window, block new setup/chair creation while preserving active orders and payments.
2. **Webhook ordering:** process Razorpay events idempotently and prevent older events from overwriting newer subscription state.
3. **Downgrade behavior:** preserve active work while soft-locking chairs above the new allowance.
4. **Quota concurrency:** serialize competing hotel/chair creation requests so plan limits cannot be exceeded.
5. **Proration and SaaS tax:** calculate mid-cycle changes in integer paise and invoice 18% SaaS GST with SAC 998314 and billing-profile GSTIN.
6. **Trial eligibility:** allow one free trial per normalized phone number or GSTIN.
7. **Entitlement propagation:** sync plan modules to POS, waiter, and kitchen, clear entitlement cache, and publish `PLAN_UPDATED`.
8. **Dunning:** issue and advance payment notices on D0, D1, D3, and D7.
9. **Group billing:** bill the hotel group and enforce each outlet’s chair allowance and multiplier.
10. **Sensitive owner actions:** restrict cancellation/downgrade to authorized owner/platform roles, require password re-authentication, and audit the change.

## Executed checks

| Check | Result | Evidence |
| --- | --- | --- |
| Property-owner plan activation UI flow | **PASS — 2/2 focused tests** | `frontend/apps/admin-web/src/test/SaasBillingPage.test.tsx` verifies published-plan display, annual selection, password included in the activation request, local no-payment messaging, and the disabled state when local activation is off. Requests are mocked with MSW. |
| Admin web test suite | **PASS — 31/31 tests** | `pnpm --dir frontend --config.verify-deps-before-run=false --filter admin-web test:run --maxWorkers=1` |
| Backend Maven suite | **PASS — 375 tests, 0 failures, 0 errors, 37 skipped** | `mvn.cmd -Dmaven.repo.local=C:\Users\CMIT\.m2\repository -B -f backend/urqr-server/pom.xml test`; build succeeded. |
| Spring Modulith module-boundary check | **PASS** | Included in the backend suite. The initial run found billing importing a non-exposed auth service. A narrow `auth::reauth` API was added and the check passed on rerun. |
| Live owner browser → API → PostgreSQL flow | **NOT RUN** | PostgreSQL, Redis, the API, and admin web were not listening locally. Docker Engine was unavailable. |
| Database/RLS and container-backed integration checks | **SKIPPED** | Testcontainers could not connect to `\\.\pipe\docker_engine`; 37 backend tests were skipped. |
| Live Razorpay checkout/webhook flow | **NOT RUN** | The tested owner flow uses local no-payment plan activation. No live provider transaction or webhook delivery was exercised. |

The UI test proves the owner screen’s local testing flow contract against mocked endpoints. It does **not** prove that the running backend accepts the activation, persists the subscription, or applies entitlements in PostgreSQL.

## Roadmap case coverage

| Roadmap case | Test status | What remains to verify |
| --- | --- | --- |
| 1.1 Grace period and active-work protection | **Not verified end to end** | Advance subscription time across grace expiry; verify new chair/setup operations are rejected while active orders and payments continue. |
| 1.2 Webhook idempotency and monotonic ordering | **Not verified** | Deliver duplicate and out-of-order signed provider events; verify one state transition and no version rollback. |
| 1.3 Non-destructive downgrade | **Not verified** | Downgrade a group with chairs above allowance and active orders; verify soft-lock behavior and active-order continuity. |
| 1.4 Atomic quota race guard | **Not verified** | Run concurrent create requests against a real PostgreSQL instance and verify the allowance is not exceeded. |
| 1.5 Proration, GST, SAC, and GSTIN | **Not verified** | Check billing calculations at cycle boundaries, rounding in paise, invoice tax values, and GSTIN handling. |
| 1.6 One-time trial eligibility | **Not verified** | Try repeat trials using normalized phone and GSTIN variants and verify the second attempt is rejected. |
| 1.7 Entitlement/cache/realtime propagation | **Not verified** | Change a plan and verify POS, waiter, and kitchen entitlements, cache invalidation, and `PLAN_UPDATED` delivery. |
| 1.8 Dunning schedule | **Not verified** | Simulate failed/late payment dates and assert notices at D0/D1/D3/D7, including recovery and dismissal behavior. |
| 1.9 Group billing and outlet chair multipliers | **Partial — mocked UI only** | The owner UI test selects and applies a plan to a mocked group. Multi-hotel totals and per-outlet chair quota enforcement still need a database-backed run. |
| 1.10 Owner/platform authorization and re-auth | **Partial** | The UI test verifies the owner password is submitted. Backend auth/controller tests in the general suite passed, but billing-specific unauthorized, wrong-password, cancellation, and audit scenarios were not exercised through the running API. |

## Environment limitations

At test time, the expected local service ports were not listening: PostgreSQL `5434`, Redis `6379`, API `8080`, and admin web `5175`. The Docker Engine named pipe was unavailable, so Testcontainers-backed tests were skipped by the repository’s test configuration. No provider credentials or live payment calls were used.

## To complete live E2E verification

1. Start the project’s PostgreSQL and Redis services and confirm the Flyway migrations apply cleanly.
2. Start the backend and admin web, then log in as a property owner with a published plan available to the group.
3. For the current local test mode, enable `SAAS_MANUAL_PLAN_ACTIVATION_ENABLED=true`; apply a plan and verify it persists after reload and updates group/outlet entitlements. This path does not use Razorpay.
4. Run the roadmap cases above against seeded fixtures, including concurrent quota requests and active orders during downgrade/grace expiry.
5. When Razorpay integration is intentionally enabled later, separately verify signed webhook retries/order, proration, GST invoices, and dunning in provider test mode.

**Conclusion:** the owner-screen plan selection/activation UI contract, admin-web tests, backend unit suite, and Modulith boundaries pass. Feature 1 is not yet fully E2E-verified because the database-backed, realtime, quota, and provider paths were not available in this run.
