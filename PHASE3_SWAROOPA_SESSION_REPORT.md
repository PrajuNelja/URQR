# URQR Phase 3 (`phase3/swaroopa`) — Session Engineering & Push Report

**Date:** `2026-12-18`  
**Branch:** `phase3/swaroopa` (synced with `origin/develop` workflow)  
**Scope:** End-to-end Customer Web <-> Waiter POS <-> Manager Dashboard bidirectional payment flow, chair-level QR routing & badges, post-payment UI & persistence fixes, assistance call polling, backend security/API updates, and verification.

---

## 1. Summary of Work Completed

### A. Bidirectional Customer <-> Waiter Payment Flow (`customer-web` & `manager-pos/Waiter`)
1. **Calm URQR Hospitality Alert Palette (No Harsh Red Errors)**
   - Replaced `#C53939` / `#B91C1C` / `#FDF1F0` / `#F2C9C6` alert styling with Warm Espresso (`#8A5634`), Warm Amber (`#B45309` / `#D97706` / `#FEF6E7` / `#F3D9A4`), Clean Blue (`#2563EB` / `#EFF6FF` for UPI), Indigo/Violet (`#6D28D9` / `#F5F3FF` for Card), and Verdant Sage (`#2A7B46` / `#EEF7F0` for Cash/Confirmed) across customer payment/assistance views and waiter mobile/tablet headers, bottom bars, call badges, drawers, floor configs, and error banners.
2. **Customer Self Pay (UPI & Interactive Card Entry)**
   - Updated `PaymentPage.tsx` and added `frontend/apps/customer-web/src/lib/cardValidation.ts` for `Self Pay`:
     - **UPI**: Clean summary + `QRCodeSVG` + `Open UPI App` deep link + status polling.
     - **Card**: Standard placeholder-only inputs (`Name on card`, `0000 0000 0000 0000`, `MM/YY`, `CVV`) with automatic Visa/Mastercard/RuPay formatting & local in-memory React validation only (never persisted or sent raw).
3. **Pay via Waiter & Real-Time Mode Sync**
   - Selecting `Pay via Waiter` shows calm confirmation (`"Request Sent to Waiter"` / `"Waiting for waiter response..."`) and notifies Waiter calls (`WaiterMobileCallsView`, `WaiterTabletRightDrawer`).
   - Clicking **Attend** / **Settle Bill** opens the chair workspace with `"Customer is waiting for your response / payment option"`.
   - Waiter payment mode selection (`PUT /api/v1/orders/waiter-payment-selection`) live-syncs to the customer screen:
     - **Cash**: Waiter enters cash tendered -> Customer sees calm `"Cash Payment Selected"` -> settles to `"Payment Done by Cash"`.
     - **UPI**: Waiter shows/monitors UPI QR (optional UTR) -> Customer sees `"Waiter Selected UPI — Scan & Pay"` with `QRCodeSVG`, `Open UPI App`, and mobile `capture="environment"` camera scan helper.
     - **Card**: Added `WaiterCardValidation.ts` and `WaiterCardDetailsForm.tsx` on Waiter (`WaiterMobilePaymentView.tsx`, `WaiterTabletPaymentPanel.tsx`) ONLY (Visa/Mastercard/RuPay, placeholder-only fields, masked/sanitized `CARD-...` reference). Customer sees a dedicated `"Payment Processing by Card"` status card until Waiter confirms.

### B. Chair Codes, Badges, Vacate Permissions & Waiter Navigation
1. **Exact Chair Codes & Clean `FREE` / `VACATE_PENDING` States**
   - Added/updated `formatWaiterFloorChairLabel`, numeric natural sorting in `useWaiterTabletFloorData.ts`, and floor badge rules across `WaiterTabletFloorStatusConfig.ts`, `floorStatusConfig.ts`, `WaiterMobileFloorGrid.tsx`, and `WaiterTabletFloorGrid.tsx`:
     - Exact chair codes (`GRHA1`, `GRHA2`, ...) displayed consistently across Manager, Waiter, and Customer screens.
     - `FREE` chairs show `Free` at the top and `Empty` / `—` at the bottom (stripping stale `QR` and bill pills).
     - `VACATE_PENDING` shows `"Paid • Vacate"` / `"Ready to Vacate"`.
2. **Waiter-Only Chair Vacate & Stay-on-Screen Post-Payment**
   - Restricted `POST /api/v1/chairs/{chairCode}/vacate` in `ChairController.java` with `@PreAuthorize("hasRole('WAITER')")`.
   - Removed interactive `Vacate Chair` button from `TablesTrackerPage.tsx` (`onVacated` removed), leaving `"Waiter Vacates Chair"` status badge in Manager Dashboard.
   - Updated `useWaiterTabletOrderPayment.ts`, `WaiterMobileOrderWorkspace.tsx`, `WaiterMobileOrderDetails.tsx`, `WaiterTabletOrderSheet.tsx`, `WaiterMobileFloorPage.tsx`, and `WaiterTabletFloorPage.tsx` so settling payment **stays on Order Details** (does not auto-redirect back to the floor list) and exposes `Vacate Chair` directly once paid or `VACATE_PENDING`.

### C. Customer UI Fixes, Feedback Persistence & Assistance Call Flow
1. **Chair QR Local Dev Service-Worker Cache Fix**
   - Disabled Workbox service worker in dev (`vite.config.ts` `devOptions: { enabled: false }`) and unregistered stale dev SWs/caches in `frontend/apps/customer-web/src/main.tsx` so `/order/:chairCode?t=...` cleanly routes to `/c/:chairCode/welcome` without stale table-QR shells.
2. **Mobile `PaymentConfirmedPage` Container Clipping Fix**
   - Added `shrink-0` on hero, receipt reference, and feedback sections in `PaymentCelebrationHero.tsx` and `PaymentConfirmedPage.tsx` plus `pb-5` scroll padding in `StitchCheckoutShell.tsx` `<main>` so `"₹... Paid"` and `"Feedback saved"` never clip into card borders on narrow/short mobile screens.
3. **End-to-End Customer Feedback Persistence (Backend + Customer Web + Manager Dashboard)**
   - **Backend**: Added `loadOrderFeedback(...)` / `loadFeedbackByOrderId(...)` in `CustomerPublicApiService.java` and `PosOrderService.java` to expose `feedbackRating`, `feedbackTags`, and `feedbackCreatedAt` on `OrderStatusResponse` (`GET /api/v1/public/orders/{orderId}`) and `OrderView`. Updated `PaymentSwaggerHttpEndToEndTest.java`.
   - **Customer Web**: Updated `customerApi.ts` (`PublicOrderTrackingExtendedSchema`), `sessionStore.ts` (`orderFeedbacks` + `setOrderFeedback`), and `PaymentConfirmedPage.tsx` so submitted star ratings and tags persist across `ReceiptPage` round-trips and page reloads.
   - **Manager Dashboard**: Updated `Orders.ts` (`orderViewSchema`) and `DashboardOrderDrawer.tsx` (`data-testid="drawer-customer-feedback-section"`) to render `Customer Details & Feedback` for that customer's order.
4. **Customer Assistance Call Attendance Status (`CustomerAssistancePage.tsx`)**
   - Removed the static `"Your request was sent to the waiter."` alert box on `Water`, `Extra Tissues`, `Cutlery`, etc.
   - Clicking an assistance option transitions the button to `"Waiter notified · Send another"` while polling `fetchCustomerServiceRequestStatus(...)` every `2.5s` against new backend endpoints:
     - `GET /api/v1/public/h/{hotelCode}/t/{tableCode}/service-requests/{requestId}`
     - `GET /api/v1/public/c/{chairCode}/service-requests/{requestId}`
     (implemented in `SecurityConfig.java`, `CustomerServiceRequestController.java`, and `CustomerServiceRequestService.java`).
   - Once the waiter marks the request `ATTENDED`, Customer Web renders `"Your request has been attended."` (`data-testid="assistance-attended-status"`).

---

## 2. Verification & Environment Notes

- **Backend (`backend/urqr-server`)**:
  - `.\mvnw.cmd -q test-compile` -> exited `0`.
  - `.\mvnw.cmd -q test "-Dtest=CustomerServiceRequestControllerTest,CustomerServiceRequestServiceTest,ChairServiceTest,OrderControllerTest,PosOrderServiceTest"` -> exited `0`.
  - Note: Docker service (`com.docker.service`) was stopped on host later in the session; run `docker compose up -d --build api` after starting Docker Desktop so the API container includes the `GET .../service-requests/{requestId}` endpoints.
- **Customer Web (`frontend/apps/customer-web`)**:
  - `npm run typecheck` -> passed.
  - `npm run lint` -> passed.
  - `npx vitest run --pool=threads --maxWorkers=1 --no-file-parallelism` -> **9 test files / 55 tests passed** (includes `appRouter.test.tsx`, `customerPaymentFlow.test.tsx`).
  - Note: An earlier `npm run build` passed cleanly; after the final `CustomerAssistancePage` edit, `vite build` transformed all 2472 modules before hitting sandbox Rolldown Rust OOM (run `npm run build` outside restricted sandbox memory if needed before deploy).
- **Manager POS & Waiter (`frontend/manager-pos`)**:
  - `npm run typecheck` -> passed.
  - `npm run lint` -> `0` errors (1 pre-existing warning in `useBilling.ts:1090`).
  - Waiter + Dashboard Vitest (`--pool=threads --maxWorkers=1 --no-file-parallelism`) -> **13 test files / 107 tests passed**.

---

## 3. Complete Changed File Inventory (52 Files Total)

1. `backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java`
2. `backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/PosOrderService.java`
3. `backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerPublicApiController.java`
4. `backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerPublicApiService.java`
5. `backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestController.java`
6. `backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestService.java`
7. `backend/urqr-server/src/main/java/com/nelja/urqr/billing/table/ChairController.java`
8. `backend/urqr-server/src/test/java/com/nelja/urqr/billing/payment/PaymentSwaggerHttpEndToEndTest.java`
9. `frontend/apps/customer-web/vite.config.ts`
10. `frontend/apps/customer-web/src/main.tsx`
11. `frontend/apps/customer-web/src/lib/cardValidation.ts`
12. `frontend/apps/customer-web/src/stores/sessionStore.ts`
13. `frontend/apps/customer-web/src/lib/customerApi.ts`
14. `frontend/apps/customer-web/src/pages/PaymentPage.tsx`
15. `frontend/apps/customer-web/src/pages/CustomerAssistancePage.tsx`
16. `frontend/apps/customer-web/src/components/StitchCheckoutShell.tsx`
17. `frontend/apps/customer-web/src/components/PaymentCelebrationHero.tsx`
18. `frontend/apps/customer-web/src/pages/PaymentConfirmedPage.tsx`
19. `frontend/apps/customer-web/src/test/appRouter.test.tsx`
20. `frontend/apps/customer-web/src/test/customerPaymentFlow.test.tsx`
21. `frontend/manager-pos/src/pages/Table_Management/Types/Orders.ts`
22. `frontend/manager-pos/src/pages/Table_Management/TablesTrackerPage.tsx`
23. `frontend/manager-pos/src/components/Dashboard/DashboardOrderDrawer.tsx`
24. `frontend/manager-pos/src/components/Dashboard/DashboardOrders.test.tsx`
25. `frontend/manager-pos/src/pages/Waiter/Config/WaiterMobileConfig.ts`
26. `frontend/manager-pos/src/pages/Waiter/Config/WaiterTabletThemeConfig.ts`
27. `frontend/manager-pos/src/pages/Waiter/Config/WaiterTabletFloorStatusConfig.ts`
28. `frontend/manager-pos/src/pages/Waiter/floorStatusConfig.ts`
29. `frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletFloorData.ts`
30. `frontend/manager-pos/src/pages/Waiter/Services/WaiterCardValidation.ts`
31. `frontend/manager-pos/src/pages/Waiter/Components/WaiterCardDetailsForm.tsx`
32. `frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiHelpers.ts`
33. `frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiSchemas.ts`
34. `frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletOrderSheet.ts`
35. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileHeader.tsx`
36. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileBottomBar.tsx`
37. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileCallsView.tsx`
38. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorGrid.tsx`
39. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.tsx`
40. `frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletOrderPayment.ts`
41. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileOrderWorkspace.tsx`
42. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileOrderDetails.tsx`
43. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobilePaymentView.tsx`
44. `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletHeader.tsx`
45. `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletRightDrawer.tsx`
46. `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorGrid.tsx`
47. `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.tsx`
48. `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletOrderSheet.tsx`
49. `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletPaymentPanel.tsx`
50. `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.test.tsx`
51. `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.test.tsx`
52. `PHASE3_SWAROOPA_SESSION_REPORT.md`

---

## 4. Manual PowerShell Commands (3-5 Files Per Commit -> Push to `phase3/swaroopa`)

> Run from `C:\Users\bharath hs\Downloads\URQR`. `git reset` clears currently staged index entries without losing any local file edits, so each `git add` + `git commit` bundles only 3-5 related files cleanly.

```powershell
git reset

# 1. Backend: security, order feedback & public assistance controller (5 files)
git add backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/PosOrderService.java backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerPublicApiController.java backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerPublicApiService.java backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestController.java
git commit -m "feat(backend): expose order feedback and assistance request status endpoints"

# 2. Backend: waiter-only chair vacate, service-request query & payment E2E test (3 files)
git add backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestService.java backend/urqr-server/src/main/java/com/nelja/urqr/billing/table/ChairController.java backend/urqr-server/src/test/java/com/nelja/urqr/billing/payment/PaymentSwaggerHttpEndToEndTest.java
git commit -m "feat(backend): restrict chair vacate to waiter and verify feedback E2E"

# 3. Customer Web: dev PWA SW cleanup, card validation & feedback session store (4 files)
git add frontend/apps/customer-web/vite.config.ts frontend/apps/customer-web/src/main.tsx frontend/apps/customer-web/src/lib/cardValidation.ts frontend/apps/customer-web/src/stores/sessionStore.ts
git commit -m "feat(customer-web): disable dev PWA SW cache, add card validation & feedback store"

# 4. Customer Web: payment flow, assistance polling & celebration layout fixes (5 files)
git add frontend/apps/customer-web/src/lib/customerApi.ts frontend/apps/customer-web/src/pages/PaymentPage.tsx frontend/apps/customer-web/src/pages/CustomerAssistancePage.tsx frontend/apps/customer-web/src/components/StitchCheckoutShell.tsx frontend/apps/customer-web/src/components/PaymentCelebrationHero.tsx
git commit -m "feat(customer-web): implement calm waiter payment sync, assistance polling & shell fix"

# 5. Customer Web: persistent payment confirmation feedback & router/payment tests (3 files)
git add frontend/apps/customer-web/src/pages/PaymentConfirmedPage.tsx frontend/apps/customer-web/src/test/appRouter.test.tsx frontend/apps/customer-web/src/test/customerPaymentFlow.test.tsx
git commit -m "test(customer-web): persist post-payment feedback state and verify router/assistance flows"

# 6. Manager Dashboard: display customer order feedback & lock manager vacate action (4 files)
git add frontend/manager-pos/src/pages/Table_Management/Types/Orders.ts frontend/manager-pos/src/pages/Table_Management/TablesTrackerPage.tsx frontend/manager-pos/src/components/Dashboard/DashboardOrderDrawer.tsx frontend/manager-pos/src/components/Dashboard/DashboardOrders.test.tsx
git commit -m "feat(manager-pos): show customer order feedback in drawer and guard chair vacate"

# 7. Waiter Config: calm hospitality palette, chair labels & status config (5 files)
git add frontend/manager-pos/src/pages/Waiter/Config/WaiterMobileConfig.ts frontend/manager-pos/src/pages/Waiter/Config/WaiterTabletThemeConfig.ts frontend/manager-pos/src/pages/Waiter/Config/WaiterTabletFloorStatusConfig.ts frontend/manager-pos/src/pages/Waiter/floorStatusConfig.ts frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletFloorData.ts
git commit -m "style(waiter): apply calm amber call theme, chair code sort & floor badge config"

# 8. Waiter Services & Hooks: waiter card form, schemas & chair sheet logic (5 files)
git add frontend/manager-pos/src/pages/Waiter/Services/WaiterCardValidation.ts frontend/manager-pos/src/pages/Waiter/Components/WaiterCardDetailsForm.tsx frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiHelpers.ts frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiSchemas.ts frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletOrderSheet.ts
git commit -m "feat(waiter): add waiter-side card entry form and chair order sheet schemas"

# 9. Waiter Mobile UI: header, bottom bar, calls & floor grid badges (5 files)
git add frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileHeader.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileBottomBar.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileCallsView.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorGrid.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.tsx
git commit -m "feat(waiter-mobile): update calls banner colors, exact chair labels & vacate flow"

# 10. Waiter Mobile Workspace: stay on order details after payment & card/UPI view (4 files)
git add frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletOrderPayment.ts frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileOrderWorkspace.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileOrderDetails.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterMobilePaymentView.tsx
git commit -m "fix(waiter-mobile): keep waiter on order details post-payment and integrate payment modes"

# 11. Waiter Tablet UI: header, right drawer, floor grid & order sheet (5 files)
git add frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletHeader.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletRightDrawer.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorGrid.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletOrderSheet.tsx
git commit -m "feat(waiter-tablet): sync floor badges, waiter calls drawer & order vacate controls"

# 12. Waiter Tablet Payment Panel, Tests & Session Report (4 files)
git add frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletPaymentPanel.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.test.tsx frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.test.tsx PHASE3_SWAROOPA_SESSION_REPORT.md
git commit -m "test(waiter): add waiter card verification panel, floor tests & session report"

# Push all commits to phase3/swaroopa
git push origin phase3/swaroopa
```
