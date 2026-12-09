# Phase 3 Implementation & Verification Report — Vennela (`@vennela`)

**Date:** 2026-12-09
**Role:** Frontend Live Customer APIs, `COOK` Auth/WS & Tables/Settle Wiring
**Working Branch:** `phase3/vennela` (based on `origin/develop` @ `2cdcd84`)
**Release Target:** `v1.0.0`

---

## 1. Completion Status Summary

| Task | Scope | Code & Unit Status | Notes |
| --- | --- | --- | --- |
| **Task 1** | Fix `COOK` `403`, Centrifugo role-switch & KDS polling fallback | **100% Complete** | Verified by unit tests, ESLint, TypeScript, and Vite build |
| **Task 2** | Build `tablesApi.ts` & update `Orders.ts` / `orderApi.ts` | **100% Complete** | Ready for Swaroopa (`TablesModal`, Billing table selector, Cashier Settle) |
| **Task 3** | Switch `customer-web` (`:4174`) to `VITE_ENABLE_MOCKS=false`, `?qr_token=`, `cartStore.ts` | **100% Complete** | Preserves Vitest mock fallbacks while defaulting live builds to real APIs |
| **Task 4** | FE Quality Gates & 3-Portal Live Smoke | **Gates 100% Pass / Live Smoke Pending** | `lint`/`typecheck`/`test:run`/`build` passed; live 4-flow smoke awaits BE Wave 1 + Swaroopa UI Wave 2 |
| **Task 5** | QA Triage Support & Final `v1.0.0` Sync | **Pending** | Standby for QA/Vishal UAT and final `v1.0.0` fast-forward |

---

## 2. File Ownership Verification (Zero Locked Files Touched)

All changes were strictly scoped to Vennela's assigned files (`backend/**`, `qa/**`, and Swaroopa's `styles/`, `components/`, `KitchenTicketCard.tsx`, `KitchenBoardPage.tsx`, `Billing.tsx`, `DashboardOrdersTable.tsx`, `DashboardOrderDrawer.tsx`, `CustomerMenuPage.tsx`, `CartPage.tsx` were untouched):

### Task 1 Files (`COOK` Auth, Centrifugo & KDS Polling)
- `frontend/manager-pos/src/lib/useHotelProfile.ts` — Disables `GET /hotel` query when `user?.role` is `COOK` or `ROLE_COOK` (`0` `403` errors).
- `frontend/manager-pos/src/lib/useHotelProfile.test.tsx` — Added unit test verifying `COOK` skips `/hotel`.
- `frontend/manager-pos/src/lib/centrifugo/realtimeTokenApi.ts` — Supports nullable `orders`/`catalog` tokens and `kitchenSubscriptionToken` / `kitchenChannel`; exports `fetchKitchenSubscriptionToken()`.
- `frontend/manager-pos/src/lib/centrifugo/realtimeTokenApi.test.ts` — Added `COOK` token extraction unit test.
- `frontend/manager-pos/src/lib/centrifugo/centrifugoClient.ts` — Added `getKitchenChannelName()` and `subscribeToKitchen()`.
- `frontend/manager-pos/src/pages/Table_Management/Hooks/useCentrifugo.ts` — Keys shared connection on `tenantId + accessToken + role`, tears down on role/token switch, and subscribes `COOK` strictly to the `kitchen` channel.
- `frontend/manager-pos/src/pages/Table_Management/Hooks/useCentrifugo.test.tsx` — Added `MANAGER -> COOK` role-switch test on the same hotel.
- `frontend/manager-pos/src/pages/Kitchen/Hooks/useKitchenBoard.ts` — Added HTTP polling fallback (`syncTickets()`) whenever `shouldUseLiveApi` is active and `centrifugoStatus === "disconnected"`.
- `frontend/manager-pos/src/pages/Kitchen/Hooks/useKitchenBoard.test.ts` — Added fake-timer test verifying polling while disconnected and stop on reconnect.

### Task 2 Files (`tablesApi.ts` & Order/Settle APIs)
- `frontend/manager-pos/src/lib/tablesApi.ts` — Added Zod-validated `getTables()`, `createTable()`, and `toggleTableStatus()` (`/api/v1/tables`).
- `frontend/manager-pos/src/lib/tablesApi.test.ts` — Added unit tests for all 3 table endpoints.
- `frontend/manager-pos/src/pages/Table_Management/Types/Orders.ts` — Added `orderSourceSchema`, `kitchenStatusSchema`, and optional `orderSource`, `tableId`, `tableCode`, `tableLabel`, `customerName`, `customerPhone`, `kitchenStatus` to `orderViewSchema`.
- `frontend/manager-pos/src/pages/Table_Management/Components/Billing/orderApi.ts` — Added optional `tableCode`/`orderType` on `OrderPayload`, nullable `createdBy` + Phase 3 fields on `OrderView`/`isOrderView`, and `recordPayment()` (`POST /orders/{id}/payments` with `Idempotency-Key`, supporting both 3-arg and 4/5-arg calls).
- `frontend/manager-pos/src/pages/Table_Management/Components/Billing/orderApi.phase3.test.ts` — Added unit tests for `QR_CUSTOMER` orders (`createdBy: null`), `tableCode`/`orderType`, and `recordPayment()` (both explicit amount and 3-arg open-order lookup).

### Task 3 Files (`customer-web` Live Mode, `?qr_token=` & `cartStore.ts`)
- `frontend/apps/customer-web/.env.example` (plus local gitignored `.env`) — Sets `VITE_ENABLE_MOCKS=false` and `VITE_API_BASE_URL=/api/v1`.
- `frontend/apps/customer-web/src/lib/customerApi.ts` — Defaults `isMockApiEnabled()` to `false` outside Vitest (keeping `setMockApiModeForTests` / Vitest mock fallbacks intact) and forwards optional `?qr_token=` on `fetchPublicMenu()` and `createPublicOrder()`.
- `frontend/apps/customer-web/src/lib/router.tsx` — Validates optional `?qr_token=` search param on `/h/$hotelCode/t/$tableCode` and syncs into `useSessionStore`.
- `frontend/apps/customer-web/src/stores/sessionStore.ts` — Persists `qrToken` per active table session and resets on table switch.
- `frontend/apps/customer-web/src/stores/cartStore.ts` — Aligns `MAX_CART_ITEM_QUANTITY` to `99`, `normalizeNotes` to `500` chars, and exports `CUSTOMER_PHONE_REGEX = /^[0-9+().\-\s]{5,32}$/`.
- `frontend/apps/customer-web/src/test/customerApi.test.ts`, `appRouter.test.tsx`, `cartStore.test.ts` — Added tests for `?qr_token=` parsing/forwarding, `99` max qty, `500`-char notes, and `[0-9+(). -]{5,32}` phone validation.

---

## 3. Verification Gate Results (Post-Final-Edit)

| Gate | Scope | Command | Result |
| --- | --- | --- | --- |
| **ESLint** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false lint` | **PASS** (`0` errors) |
| **TypeScript** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false typecheck` | **PASS** (`0` errors) |
| **Production Build** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false build` | **PASS** (`3056` modules, `44` PWA entries) |
| **Vitest Suite** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false test:run --maxWorkers=1` | **PASS** (**`82/82` files, `548/548` tests**) |
| **ESLint** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web lint` | **PASS** (`0` errors) |
| **TypeScript** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web typecheck` | **PASS** (`0` errors) |
| **Production Build** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web build` | **PASS** (`2449` modules, `16` PWA entries) |
| **Vitest Suite** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web test:run` | **PASS** (**`7/7` files, `29/29` tests**) |

---

## 4. Manual Per-Task Commit & Push Commands (`phase3/vennela`)

Run these sequentially from the repository root (`c:\Users\91994\Desktop\URQR`) whenever you are ready to commit and push each task separately:

### Task 1 (`COOK` 403, Centrifugo role-switch & KDS polling fallback)
```powershell
git add `
  frontend/manager-pos/src/lib/useHotelProfile.ts `
  frontend/manager-pos/src/lib/useHotelProfile.test.tsx `
  frontend/manager-pos/src/lib/centrifugo/realtimeTokenApi.ts `
  frontend/manager-pos/src/lib/centrifugo/realtimeTokenApi.test.ts `
  frontend/manager-pos/src/lib/centrifugo/centrifugoClient.ts `
  frontend/manager-pos/src/pages/Table_Management/Hooks/useCentrifugo.ts `
  frontend/manager-pos/src/pages/Table_Management/Hooks/useCentrifugo.test.tsx `
  frontend/manager-pos/src/pages/Kitchen/Hooks/useKitchenBoard.ts `
  frontend/manager-pos/src/pages/Kitchen/Hooks/useKitchenBoard.test.ts
git commit -m "fix(pos,kitchen): block COOK /hotel 403, scope Centrifugo by role/token, and add KDS polling fallback"
git push origin phase3/vennela
```

### Task 2 (`tablesApi.ts`, Phase 3 Order types & `recordPayment`)
```powershell
git add `
  frontend/manager-pos/src/lib/tablesApi.ts `
  frontend/manager-pos/src/lib/tablesApi.test.ts `
  frontend/manager-pos/src/pages/Table_Management/Types/Orders.ts `
  frontend/manager-pos/src/pages/Table_Management/Components/Billing/orderApi.ts `
  frontend/manager-pos/src/pages/Table_Management/Components/Billing/orderApi.phase3.test.ts
git commit -m "feat(pos): add tablesApi, Phase 3 QR order schema fields, and recordPayment settlement client"
git push origin phase3/vennela
```

### Task 3 (`customer-web` live mode, `?qr_token=` & `cartStore` alignment)
```powershell
git add `
  frontend/apps/customer-web/.env.example `
  frontend/apps/customer-web/src/lib/customerApi.ts `
  frontend/apps/customer-web/src/lib/router.tsx `
  frontend/apps/customer-web/src/stores/sessionStore.ts `
  frontend/apps/customer-web/src/stores/cartStore.ts `
  frontend/apps/customer-web/src/test/customerApi.test.ts `
  frontend/apps/customer-web/src/test/appRouter.test.tsx `
  frontend/apps/customer-web/src/test/cartStore.test.ts
git commit -m "feat(customer-web): default to live APIs (VITE_ENABLE_MOCKS=false), forward qr_token, and align cartStore limits"
git push origin phase3/vennela
```

### Report Document (Optional)
```powershell
git add docs/PHASE3_VERIFICATION_REPORT_VENNELA.md
git commit -m "docs(phase3): add Vennela Task 1-3 implementation and verification report"
git push origin phase3/vennela
```
