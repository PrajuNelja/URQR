# URQR Phase 3 (`phase3/nayana`) — Daily Session & Push Report (`2026-12-19`)

**Date:** `2026-12-19`  
**Branch:** `phase3/nayana` (base after pulling `develop`: `270aabca`)  
**Scope:** Post-`develop`-sync audit & hardening across **Backend**, **Customer Web**, **Waiter Mobile & Tablet**, **Manager Dashboard**, and **100-Concurrent-Chair Payment Load Verification**.

---

## 1. Summary of Work Completed Today (`2026-12-19`)

### A. Waiter Profile Icon & Modal (`manager-pos/Waiter`)
1. **Added [WaiterProfileDialog.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterProfileDialog.tsx)** styled with the warm espresso/cream hospitality palette matching Customer Web's `ChairOccupiedDialog`.
   - Displays the authenticated waiter's formatted name and email/username from JWT/session identity, supports `Escape` & backdrop click dismissal, and includes bottom container breathing room (`pb-7`).
2. **Wired Header Triggers on Both Tablet & Mobile**
   - [WaiterTabletHeader.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletHeader.tsx) & [WaiterTabletFloorPage.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.tsx): Added clean header profile icon button + `WaiterProfileDialog` popup (`data-testid="waiter-profile-dialog"`).
   - [WaiterMobileHeader.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileHeader.tsx) & [WaiterMobileFloorPage.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.tsx): Added matching mobile profile icon button + `WaiterProfileDialog` popup.
   - [WaiterTabletRightDrawer.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletRightDrawer.tsx): Preserved responsive alignment with waiter calls & drawers.

### B. Multiple Open Waiter Calls & Persist-Until-Vacate Badges
1. **Backend Vacate Lifecycle & Multi-Call Persistence**
   - Added Flyway migration [V49__service_request_vacate_lifecycle.sql](file:///c:/Users/User/URQR/backend/urqr-server/src/main/resources/db/migration/V49__service_request_vacate_lifecycle.sql) adding `vacated_at TIMESTAMPTZ NULL` to `customer_service_request` plus active chair partial index `ix_customer_service_request_chair_active`.
   - [CustomerServiceRequestService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestService.java) & [CustomerServiceRequestController.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestController.java):
     - Added public list endpoints `GET /api/v1/public/c/{chairCode}/service-requests` and `GET /api/v1/public/h/{hotelCode}/t/{tableCode}/service-requests` permitted in [SecurityConfig.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java).
     - Preserved separate `WAITER_CALL` rows when a guest sends distinct requests (e.g., *Water*, *Hot coffee*) while unattended instead of overwriting or dropping previous open calls, and scoped customer visibility to `vacated_at IS NULL`.
   - [ChairService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/table/ChairService.java): Marks all chair `customer_service_request` rows `vacated_at = NOW()` when the waiter vacates the chair, clearing them for the next guest.
   - [useWaiterTabletFloorData.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletFloorData.ts): Keeps distinct open waiter requests uncollapsed so waiters see and attend each call individually.
2. **Customer Web Live `Sent` / `Attended` History**
   - [CustomerAssistancePage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/CustomerAssistancePage.tsx) & [customerApi.ts](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/lib/customerApi.ts): Loads and polls chair service requests across refreshes (`data-testid="assistance-sent-requests"`), showing `Sent` while `OPEN` and updating to `Attended` when the waiter attends the call — retained until chair vacate.

### C. Optional Customer Name Display (`WelcomePage` → `Manager Dashboard`)
- **Customer Web**: Kept guest name optional on [WelcomePage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/WelcomePage.tsx) and stopped substituting fallback names like `"Guest"` on submission in [CartPage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/CartPage.tsx) and [sessionStore.ts](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/stores/sessionStore.ts).
- **Backend**: [Order.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/Order.java) & [PosOrderService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/PosOrderService.java) propagate actual entered `customerName` cleanly to staff `OrderView`.
- **Manager Dashboard**: [DashboardOrdersTable.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/Dashboard/DashboardOrdersTable.tsx) and [DashboardOrderDrawer.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/Dashboard/DashboardOrderDrawer.tsx) show the exact customer-entered name (when provided, or `"Not provided"` in the drawer) and include `customerName` in search filtering.

### D. Rate-Limit Error Fixes & 100-Concurrent-Chair Hardening
1. **Stopped Blocking 429 / Retry Alert Boxes in Customer Web**
   - Updated [customerApi.ts](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/lib/customerApi.ts), [queryClient.ts](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/lib/queryClient.ts), [useActiveTableOrders.ts](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/lib/useActiveTableOrders.ts), [CustomerMenuPage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx), and [OrderTrackingPage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/OrderTrackingPage.tsx) to deduplicate in-flight requests, widen transient retry backoff on `429`, avoid redundant polling bursts, and route local `/order/:chairCode?t=...` cleanly.
2. **Backend Concurrency, Method-Switch & Pool Scaling**
   - [CustomerGroupedPaymentService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerGroupedPaymentService.java): Fixed `assertOrderNotReserved`, `reserveSingleIntent`, and `createPaymentIntent` so single-order `pi_*` intents do not throw `409 Order is reserved by an active grouped customer payment` when a guest switches between `UPI` and `CARD` before payment capture.
   - [PosOrderService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/PosOrderService.java): Cleared `active_customer_payment_id` and `active_customer_payment_expires_at` when an order is marked `PAID`.
   - [BusinessIdGenerator.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/common/id/BusinessIdGenerator.java): Added `ConcurrentHashMap<String, String> hotelPrefixCache` so ID generation avoids repeated `SELECT name FROM hotel` lookups while holding ID-sequence row locks.
   - [PublicRateLimitFilter.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/PublicRateLimitFilter.java), [application.properties](file:///c:/Users/User/URQR/backend/urqr-server/src/main/resources/application.properties), and [application-prod.properties](file:///c:/Users/User/URQR/backend/urqr-server/src/main/resources/application-prod.properties): Raised default `public-per-minute` from `300` to `2000` (keeping `login-per-minute:15`), `DB_POOL_MAX_SIZE` default from `20` to `45`, and `REDIS_POOL_MAX_ACTIVE` default from `32` to `64`.
   - [PaymentPage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/PaymentPage.tsx): Added defense-in-depth `entry.order.chairCode === order.chairCode` check in `otherUnpaidOrders` for strict chair bill isolation.

---

## 2. Verification & 100-Chair Load Test Results (`2026-12-19`)

- **Live Docker API (`http://localhost:8080`, Postgres 18.7 + Redis 8.2)** — 10 back-to-back 100-chair concurrent HTTP rounds (`1,000` checkouts, `0` errors, `0` cross-chair leaks, exact amounts & modes verified):
  - `100x` Self-Pay `UPI` intents (`100/100`)
  - `100x` Self-Pay `CARD` intents + `UPI → CARD` switch (`100/100`)
  - `50%` Self-Pay `UPI` + `50%` Self-Pay `CARD` (`100/100`)
  - `100x` Pay-via-Waiter `CASH` (`100/100`)
  - `100x` Pay-via-Waiter `UPI` (`100/100`)
  - `100x` Pay-via-Waiter `CARD` (`100/100`)
  - `50%` Waiter `CASH` + `50%` Waiter `CARD` (`50/50`)
  - `50%` Waiter `CASH` + `50%` Waiter `UPI` (`50/50`)
  - `3-way` Waiter `CASH` + `UPI` + `CARD` (`34/33/33`)
  - `5-way` simultaneous mix (`25 SELF_UPI + 25 SELF_CARD + 17 WAITER_CASH + 17 WAITER_UPI + 16 WAITER_CARD`)
- **Backend JVM Testcontainers Webhook Stress ([ConcurrentCustomerPaymentStressTest.java](file:///c:/Users/User/URQR/backend/urqr-server/src/test/java/com/nelja/urqr/customer/ConcurrentCustomerPaymentStressTest.java))**:
  - 4 concurrent 100-thread rounds with HMAC-signed `POST /api/v1/webhooks/payments` capture & Postgres verification: **Tests run: 1, Failures: 0, Errors: 0**.
- **Backend Targeted Unit Suite** (`PublicRateLimitFilterTest`, `CustomerSecurityTest`, `CustomerPublicApiControllerTest`, `CustomerOrderServiceTest`, `WaiterPaymentSelectionServiceTest`, `CustomerServiceRequestServiceTest`, `PosOrderServiceTest`): **70 tests passed, 0 failures**.
- **Customer Web**: `tsc --noEmit`, `eslint .`, `vitest run` (**10 files / 73 tests passed**, including [concurrent100Payments.test.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/test/concurrent100Payments.test.tsx)), and `pnpm run build` passed.
- **Manager / Waiter POS**: `tsc --noEmit`, `eslint .`, `vitest run` (**93 files / 610 tests passed**), and `pnpm run build` passed.
- **Kitchen Display System**: `tsc --noEmit` and `pnpm run build` passed.

---

## 3. Manual Git Push Commands (Divided into ≤ 5 Files per Batch)

> **Important:** Do **not** run `git add -A` or stage `D backend/urqr-bridge/scripts/install-windows-service.ps1` (antivirus quarantine in local workspace only).

```powershell
git branch --show-current
git reset
```

### Batch 1 (5 files) — Service Request Vacate Lifecycle & Multi-Call Backend
```powershell
git add `
  backend/urqr-server/src/main/resources/db/migration/V49__service_request_vacate_lifecycle.sql `
  backend/urqr-server/src/main/java/com/nelja/urqr/billing/table/ChairService.java `
  backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestController.java `
  backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestService.java `
  backend/urqr-server/src/test/java/com/nelja/urqr/customer/CustomerServiceRequestServiceTest.java
git commit -m "feat(backend): keep chair service requests until vacate and allow multiple open calls"
git push origin phase3/nayana
```

### Batch 2 (5 files) — Public Security, Rate Limits & Connection Pools
```powershell
git add `
  backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java `
  backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/PublicRateLimitFilter.java `
  backend/urqr-server/src/main/resources/application.properties `
  backend/urqr-server/src/main/resources/application-prod.properties `
  backend/urqr-server/src/test/java/com/nelja/urqr/auth/security/PublicRateLimitFilterTest.java
git commit -m "fix(backend): tune public rate limit, permit public service request list, and raise pool sizes"
git push origin phase3/nayana
```

### Batch 3 (5 files) — Payment Concurrency Fixes, Customer Name & 100-Chair Stress Test
```powershell
git add `
  backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/Order.java `
  backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/PosOrderService.java `
  backend/urqr-server/src/main/java/com/nelja/urqr/common/id/BusinessIdGenerator.java `
  backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerGroupedPaymentService.java `
  backend/urqr-server/src/test/java/com/nelja/urqr/customer/ConcurrentCustomerPaymentStressTest.java
git commit -m "fix(backend): resolve method-switch 409 conflict, cache ID prefix, and add 100-chair payment stress test"
git push origin phase3/nayana
```

### Batch 4 (5 files) — Customer Web: API Retries, Active Polling, Session & Welcome Name
```powershell
git add `
  frontend/apps/customer-web/src/lib/customerApi.ts `
  frontend/apps/customer-web/src/lib/queryClient.ts `
  frontend/apps/customer-web/src/lib/useActiveTableOrders.ts `
  frontend/apps/customer-web/src/stores/sessionStore.ts `
  frontend/apps/customer-web/src/pages/WelcomePage.tsx
git commit -m "fix(customer-web): harden polling/retries, store optional customer name, and handle occupied/rate errors"
git push origin phase3/nayana
```

### Batch 5 (5 files) — Customer Web: Assistance Badges, Cart, Tracking & Chair Bill Isolation
```powershell
git add `
  frontend/apps/customer-web/src/pages/CartPage.tsx `
  frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx `
  frontend/apps/customer-web/src/pages/CustomerAssistancePage.tsx `
  frontend/apps/customer-web/src/pages/OrderTrackingPage.tsx `
  frontend/apps/customer-web/src/pages/PaymentPage.tsx
git commit -m "feat(customer-web): persist Sent/Attended call badges until vacate and isolate chair bills"
git push origin phase3/nayana
```

### Batch 6 (4 files) — Customer Web: Verification & 100-Chair Payment Matrix Tests
```powershell
git add `
  frontend/apps/customer-web/src/test/appRouter.test.tsx `
  frontend/apps/customer-web/src/test/cartAndTracking.test.tsx `
  frontend/apps/customer-web/src/test/customerPaymentFlow.test.tsx `
  frontend/apps/customer-web/src/test/concurrent100Payments.test.tsx
git commit -m "test(customer-web): cover call badge lifecycle, retry flows, and 100-chair concurrent payment matrix"
git push origin phase3/nayana
```

### Batch 7 (4 files) — Manager POS: Dashboard Customer Name Display & Waiter Calls Hook
```powershell
git add `
  frontend/manager-pos/src/components/Dashboard/DashboardOrderDrawer.tsx `
  frontend/manager-pos/src/components/Dashboard/DashboardOrdersTable.tsx `
  frontend/manager-pos/src/components/Dashboard/DashboardOrders.test.tsx `
  frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletFloorData.ts
git commit -m "fix(manager-pos): show customer-entered name on Dashboard and keep open waiter calls separate"
git push origin phase3/nayana
```

### Batch 8 (5 files) — Waiter Profile Modal & Waiter Tablet UI + Tests
```powershell
git add `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterProfileDialog.tsx `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletHeader.tsx `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.tsx `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletRightDrawer.tsx `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.test.tsx
git commit -m "feat(waiter-tablet): add logged-in waiter profile popup with proper bottom spacing"
git push origin phase3/nayana
```

### Batch 9 (4 files) — Waiter Mobile Header/Profile Tests & Session Report
```powershell
git add `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileHeader.tsx `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.tsx `
  frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.test.tsx `
  PHASE3_NAYANA_2026-12-19_REPORT.md
git commit -m "feat(waiter-mobile,docs): add waiter profile popup, tests, and 2026-12-19 session report"
git push origin phase3/nayana
```
