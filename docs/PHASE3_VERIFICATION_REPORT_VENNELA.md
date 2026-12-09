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
| **Task 4** | FE Quality Gates & 3-Portal Live Smoke | **Gates 100% Pass / Host Live Smoke Blocked** | `lint`/`typecheck`/`test:run`/`build` (`84/84`, `552/552` + `7/7`, `29/29`) PASS on `beaddc7`; host `:8080` runs stale 3-day image (`401`/`403`/`500`) + `:4173/:4174/:9101` down; Manjunatha S live E2E `66/66` PASS merged |
| **Task 5** | QA Triage Support & Final `v1.0.0` Sync | **Triage Clear / `v1.0.0` Sync Pending** | `0` Vennela defects from Playwright/A11y; awaiting Nayana Newman, Vishal sign-off & `v1.0.0` tag (`git tag -l`: `v0.2.0`, `v0.3.0`) |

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

---

## 5. Post-Swaroopa Wave 2 & `develop` Integration Verification (`beaddc7`)

Both `phase3/vennela` and `origin/develop` are now aligned at `beaddc7`, which includes **Swaroopa Wave 2** (`4f9bb72` / `91f2d4d`: `TablesModal.tsx`, Dashboard `QR / Table` & `UNPAID` `Collect Payment` calling Vennela's `recordPayment()`, `CartPage.tsx` phone pattern parity, and finalized `tokens.css`), **Bridge WS mutex fix** (`254b703`), **DB/Analytics perf** (`eab1826`, `beaddc7`), and **Manjunatha S live QA evidence** (`045c775` / `8395449`).

All automated frontend quality gates were re-executed on `beaddc7` with **0 errors**:

| Gate | Scope | Command | Result |
| --- | --- | --- | --- |
| **ESLint** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false lint` | **PASS** (`0` errors) |
| **TypeScript** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false typecheck` | **PASS** (`0` errors) |
| **Production Build** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false build` | **PASS** (`3059` modules, `44` PWA entries, `1952.85 KiB`) |
| **Vitest Suite** | `manager-pos` | `pnpm.cmd --config.verify-deps-before-run=false test:run --maxWorkers=1` | **PASS** (**`84/84` files, `552/552` tests**) |
| **ESLint** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web lint` | **PASS** (`0` errors) |
| **TypeScript** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web typecheck` | **PASS** (`0` errors) |
| **Production Build** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web build` | **PASS** (`2449` modules, `16` PWA entries, `675.26 KiB`) |
| **Vitest Suite** | `customer-web` | `pnpm.cmd --config.verify-deps-before-run=false --filter customer-web test:run` | **PASS** (**`7/7` files, `29/29` tests**) |

---

## 6. Vennela Task 4 & Task 5 Final Clarity & Remaining External Blockers

### A. Code & Contract Integration (Complete — Zero Conflicts)
* **All Vennela code (Tasks 1–3) is merged and frozen** with zero edits to locked/teammate files (`backend/**`, `qa/**`, Swaroopa UI components).
* **Swaroopa Wave 2 Wiring Confirmed:**
  * `TablesModal.tsx` imports `getTables`, `createTable`, `toggleTableStatus` from `tablesApi.ts` and dispatches `action: "table_qr"` to `ws://localhost:9101/ws`.
  * `DashboardOrdersTable.tsx` and `DashboardOrderDrawer.tsx` import and call Vennela's `recordPayment()` (`POST /api/v1/orders/{id}/payments`).
  * `CartPage.tsx` uses `PHONE_PATTERN = /^[0-9+().\-\s]{5,32}$/`, matching `cartStore.ts` (`CUSTOMER_PHONE_REGEX`) and backend `CreateOrderRequest`.
* **QA Evidence Merged on `beaddc7`:** `qa/evidence/playwright-summary.json` reports **66/66 PASS** (`POS-Counter-1366x768`: `31/31`, `POS-Desktop-1920x1080`: `31/31`, `Customer-Mobile-360x800`: `4/4`), and all 4 Lighthouse audits (`lh-phase3-*.json`) scored **100 Accessibility**.

### B. Exact Items Outside Vennela Control (Observed Fact Check)
1. **Host Stack & Stale API Container on This Machine:** Docker runs `postgres` (`:5433`), `redis` (`:6379`), `centrifugo` (`:8000/:9000`), and `urqr-server-api-1` (`:8080`), while `:4173`, `:4174`, `:9090`, and `:9101` are down (`node` runs on `:5173`). However, `urqr-server-api-1` is a **3-day-old Phase 1/2 image**: live probes returned `401 Unauthorized` (or `403` with `Origin: http://localhost:4174`) on `/api/v1/public/h/.../t/T01/menu` and `500` on `/api/v1/kitchen/orders`. Live smoke here requires rebuilding `urqr-server-api-1` (running `V23`–`V25` migrations) and starting `:4173`/`:4174`, which modifies locked `backend/**`/Docker state and therefore awaits explicit approval or `Prajval`/`Prajwal B N`.
2. **Local `backend/urqr-server/.env` CORS (`Prajval` / `Prajwal B N`):** `backend/urqr-server/.env.example` and `docker-compose.yaml` include `:4174` / `:5174`, whereas local gitignored `backend/urqr-server/.env` line 14 still lists only `CORS_ALLOWED_ORIGINS=http://localhost:5173` — update locally if running against `:4174` from this checkout.
3. **Preview Origin Default in `TablesModal.tsx` (`Swaroopa` / `Env`):** `VITE_CUSTOMER_WEB_ORIGIN` defaults to `http://localhost:5174`; set `VITE_CUSTOMER_WEB_ORIGIN=http://localhost:4174` when running preview on `:4174`.
4. **KDS `tableCode` vs `tableNumber` (`Girish` / `Swaroopa`):** `KitchenOrderTicketDto.java` emits `tableCode` / `tableLabel`, whereas `frontend/packages/types/ZodSchema/kitchen.schema.ts` and `KitchenTicketCard.tsx` read `tableNumber` (preserved untouched per lock rules).
5. **QR Burst k6 Summary (`qa/evidence/k6-phase3-qr-summary.json`):** `Public menu returns 200` passed `515/515`, while the 20-VU order burst recorded `76` `http_req_failed` responses (`p95 = 933.05 ms`); meanwhile Bharath's 50-VU `qa/evidence/k6-summary.json` passed with `0%` errors.
6. **Task 5 Final `v1.0.0` Sync Pending Release Tag:** `Nayana`'s live Newman / `URQR_Full_Release_QA_SignOff_Report.md`, `Vishal`'s manual UAT sign-off, and the annotated `v1.0.0` tag (`git tag -l` shows only `v0.2.0`, `v0.3.0`; `origin/main` is at `10b9850`) have not been published yet.

### C. Manual Commands (`cmd.exe`)

**1. Push Updated Verification Report to `phase3/vennela`:**
```bat
cd /d C:\Users\91994\Desktop\URQR
git add docs/PHASE3_VERIFICATION_REPORT_VENNELA.md
git commit -m "docs(phase3): verify beaddc7 post-Swaroopa integration and Task 4/5 status"
git push origin phase3/vennela
```

**2. Task 5 Final Sync (Run ONLY After Coordinator Publishes `v1.0.0` Tag):**
```bat
cd /d C:\Users\91994\Desktop\URQR
git fetch --all --prune
git checkout phase3/vennela
git merge --ff-only origin/v1.0.0 || git merge --ff-only v1.0.0
git push origin phase3/vennela
```
