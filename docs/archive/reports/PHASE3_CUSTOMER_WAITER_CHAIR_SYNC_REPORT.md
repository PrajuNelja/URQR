# URQR Phase 3 — Today's Customer Web, Chair Session & Waiter-Sync Changes Report

**Branch:** `phase3/nayana` (commits pushed on top of `75a3b50e` through `5056f089` + this report update)  
**Report Date:** 2026-12-18  
**Working Tree Note:** All feature, sync, responsive, and test changes are committed to `phase3/nayana`. Note that `backend/urqr-bridge/scripts/install-windows-service.ps1` remains intact in git (`HEAD` & `origin/phase3/nayana`, blob `03357fdc961efde0ee8d1380fd8497703b909a54`), while RAV Endpoint Protection on this Windows machine repeatedly quarantines the checked-out `.ps1` file on disk (`Suspicious.Powershell!PSAA`). Never stage/commit its deletion.

---

## 1. Summary of Changes Completed Today

### 1.1 Menu Card Stepper Responsiveness & Button-Only Add (`customer-web`)
- **`frontend/apps/customer-web/src/components/stitch/StitchMenuCard.tsx`**:
  - Replaced the clickable `<button type="button" onClick={() => onOpenDetail(item)}>` wrapper around the dish thumbnail, veg/non-veg badge, title, and description with a non-interactive `<div>`. Clicking the card image, text, or whitespace no longer adds items or opens customization.
  - Only the dedicated `+ Add` button and `-` / `+` stepper buttons trigger item addition / add-on customization.
  - Added `overflow-hidden` to the menu card container (`<li>`) and `flex-wrap min-w-0` + responsive typography (`text-[11px] sm:text-[12px]`) and right-aligned control wrapper (`ml-auto max-w-full shrink-0`) in the footer bar.
- **`frontend/apps/customer-web/src/components/stitch/StitchQuantityStepper.tsx`**:
  - Made the `"menu-pill"` stepper compact on mobile viewports (`h-[30px]` container with `px-0.5`, `h-6 w-6 shrink-0` buttons, `min-w-[16px]` counter on mobile scaling to `h-[32px]`, `h-7 w-7`, `min-w-[20px]` at `sm:`) so `- qty +` stays inside 2-column phone cards (`>= 360px`) without overflowing the card border.

### 1.2 Combined Complete Chair Bill Across Menu, Cart ("Your Order"), and Order Tracking
- **`frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx`** & **`frontend/apps/customer-web/src/components/stitch/StitchStickyCartFooter.tsx`**:
  - Computed `previousOrdersTotalPaise` across active unpaid, non-cancelled orders already placed at the chair/table and passed it into `StitchStickyCartFooter`.
  - The sticky footer (`data-testid="sticky-cart-bar"`) displays the **combined payable total** (`previousOrdersTotalPaise + draft cart total`) in `data-testid="sticky-cart-total"` and labels the item count with `· Incl. Kitchen Bill` whenever prior unpaid kitchen orders exist.
- **`frontend/apps/customer-web/src/components/stitch/StitchCartSummaryCard.tsx`** (used in `CartPage.tsx`):
  - When `previousOrderCount > 0 && previousOrdersTotalPaise > 0`, displays `Complete Chair Bill` with `New Items Subtotal`, `CGST`, `SGST`, optional `Other Tax / VAT`, `New Items Total`, `Already in Kitchen (N order/orders)`, and a prominent highlighted `Total Payable` (`data-testid="cart-total"`) equal to `new items total + already in kitchen total`.
  - When there are no prior unpaid orders, preserves single-round `Bill Summary` formatting.
- **`frontend/apps/customer-web/src/pages/OrderTrackingPage.tsx`**:
  - Standardized the bottom highlighted combined bill label (`data-testid="tracked-order-total"`) to `Total Payable`.

### 1.3 Colorful, Responsive No-Image "Chair Occupied" Popup
- **`frontend/apps/customer-web/src/components/ChairOccupiedDialog.tsx`** (new shared component):
  - Designed a warm sepia/cream gradient dialog (`rounded-[28px]`, `max-w-[360px] sm:max-w-sm`, `max-h-[calc(100dvh-2rem)] overflow-y-auto`, **no image**) matching `ItemDetailSheet` styling, featuring an amber/terracotta header band, `Seat Unavailable` pill, optional `Chair <code>` badge, alert message box, and next-step guidance list.
  - Preserves `role="dialog"`, `aria-modal="true"`, `aria-labelledby="chair-occupied-title"`, and `data-testid="customer-chair-occupied-dialog"`.
- **`frontend/apps/customer-web/src/pages/WelcomePage.tsx`** & **`frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx`**:
  - Replaced all 3 inline plain white `Chair Occupied` dialogs (`isChairOccupiedError` on Welcome/Menu and `menu.vacatePending` on Menu) with `<ChairOccupiedDialog />`.

### 1.4 Payment Confirmed Bill Summary Alignment
- **`frontend/apps/customer-web/src/pages/PaymentConfirmedPage.tsx`**:
  - Replaced the single-line inline `Sub ... - Disc ... + Tax ...` summary text with a structured `data-testid="confirmed-bill-summary"` sub-section using a 2-column CSS grid (`grid-cols-[1fr_auto]`) for `Item Subtotal`, optional `Discount`, `Taxes (GST)`, and `Total Paid` / `Total Payable`, plus `min-w-0 break-all text-right` on reference IDs so multi-order totals never misalign.

### 1.5 Circular Header Order Tracker SVG Icon & Refresh Persistence Fix
- **`frontend/apps/customer-web/src/components/icons/UrqrCustomerIcons.tsx`**:
  - Added [`OrderTrackerIcon`](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/components/icons/UrqrCustomerIcons.tsx#L391-L421) SVG (serving cloche + live radar arcs) scaled to match `Bell` and `ShoppingCart`.
- **`frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx`**:
  - Replaced the `"Track"` pill tag with a matching `h-11 w-11` (`44×44px`) circular button (`data-testid="customer-track-order"`, `aria-label="Track order"`) with an active-order count badge.
  - Resolved the tracked destination (`activeTrackTarget`) from live `activeOrders`, `activeOrder`, or `orderHistory` (excluding settled/cancelled orders) so returning to Menu, picking draft items, refreshing, and tapping the tracker icon navigates directly to `OrderTrackingPage`.
  - Placed `activeTrackTarget` `useMemo` above early returns to satisfy `react-hooks/rules-of-hooks`.
- **`frontend/apps/customer-web/src/stores/sessionStore.ts`**:
  - Fixed a refresh bug where `chairCode` was omitted from Zustand `partialize` persistence: on every browser refresh, `chairCode` rehydrated as `null`, causing `setChairSession` to detect a false context change and wipe `activeOrder`. Added `chairCode` to `partialize` (plus `prev.tableCode` fallback when `hotelCode === "CHAIR"` for older persisted state) and cleared `chairCode` explicitly inside `clearSession`.

### 1.6 Live Sync of Waiter-Added Chair Orders & Manager Chair Drawer Synchronization
- **Backend (`backend/urqr-server`)**:
  - `CustomerPublicApiController.java`, `CustomerPublicApiService.java`, `SecurityConfig.java`: Added public endpoints `GET /api/v1/public/c/{chairCode}/active-orders` and `GET /api/v1/public/orders/{orderId}/chair-orders` (both permitted in `SecurityConfig` and guarded by chair session / order tracking token verification), returning active non-cancelled unvacated `QR_CUSTOMER`, `WAITER`, and `POS` orders on that chair.
  - `PublicTableTokenService.java` & `CustomerPublicApiService.java`: Issued deterministic `chair:<orderId>` signed tracking tokens for chair-scoped `WAITER`/`POS` orders without writing `tracking_token_hash` (preserving PostgreSQL check constraint `ck_pos_order_customer_qr_fields`), and verified `chair:<orderId>` tokens directly in `verifyOrderTrackingToken`.
  - `CustomerPaymentService.java`, `CustomerGroupedPaymentService.java`, `CustomerServiceRequestService.java`, `WaiterPaymentSelectionService.java`, `KitchenService.java`, `PosOrderService.java`: Widened chair-scoped customer order access, payment intents/captures, `BILL_SETTLEMENT` checks, waiter payment selection broadcasts, and `CUSTOMER_ORDER_STATUS_CHANGED` outbox events to include chair-linked `WAITER`/`POS` orders (`order_source = 'QR_CUSTOMER' OR chair_id IS NOT NULL`), emitted `"itemsUpdated": true` on both waiter `addItems`/`cancelItem` and new sibling chair order creation (`PosOrderService.create`).
- **Customer Web**:
  - `customerApi.ts`: Added `withCredentials: true` on `fetchPublicChairActiveOrders`, `fetchPublicChairOrdersByOrder` (`/public/orders/{orderId}/chair-orders`), and `seedMockWaiterChairOrderForTests`.
  - `publicRealtimeClient.ts`: Parsed `itemsUpdated?: boolean` on `PublicOrderStatusEvent`.
  - `useActiveTableOrders.ts`: Polls both `fetchPublicChairActiveOrders` and `fetchPublicChairOrdersByOrder` for chair sessions, registers newly discovered waiter-placed orders in `sessionStore.orderHistory` without clobbering existing `activeOrder`, subscribes to their live Centrifugo channels, and invalidates chair/order queries when `event.itemsUpdated` arrives.
  - `OrderTrackingPage.tsx` & `PaymentPage.tsx`: Derived `effectiveHotelCode`/`effectiveTableCode` reliably from order `chairCode`, rendered combined `Orders #...` headers, combined itemized bill totals across customer + waiter rounds, and strictly disabled `Proceed to Pay` / `Confirm Payment` until all non-cancelled items across every active chair order reach `SERVED`.
- **Manager POS (`frontend/manager-pos`)**:
  - `components/Dashboard/DashboardOrderDrawer.tsx`: Loaded all open orders for `targetChairCode` via `fetchOpenTableOrders`, rendered combined ordered items (tagged with `#orderNumber`, `Waiter`, and item kitchen status) and combined statutory tax / grand totals (`Combined Chair Total`), kept payment disabled until all open orders on the chair and live chair floor state reach `SERVED`, synced all order IDs via `syncWaiterPaymentSelection`, and settled all unpaid chair orders together cleanly.
  - `pages/Table_Management/Types/Orders.ts`: Normalized `MIXED` `paymentMethod` in `orderViewSchema` so `fetchOpenTableOrders` parses legacy partial/mixed open POS orders alongside active chair orders without schema failures.

### 1.7 Responsive Layout & Viewport Resolution Audit (`Band 1: 360px–767px` & `Band 2: >= 768px`)
- **Band 1 — Customer Web (`frontend/apps/customer-web`, `360px–767px`)**:
  - `src/components/stitch/StitchCartItemCard.tsx`: Added `flex-wrap` and `gap-y-1.5` on the cart item footer row (`max-w-full shrink-0 whitespace-nowrap` on price) so formatted totals and steppers wrap cleanly without squeezing on `360px` phones.
  - `src/components/stitch/StitchOrderItemCard.tsx`: Added `flex-wrap` and `shrink-0 whitespace-nowrap` on the status/price row inside tracked item cards.
  - `src/components/ItemDetailSheet.tsx`: Scaled addon and sticky footer steppers (`w-9 sm:w-10` / `w-10 sm:w-11`, `min-w-[28px] sm:min-w-[32px]`) and allowed the submit button label to truncate safely (`min-w-0`, `<span className="truncate">`, `whitespace-nowrap` price) on narrow `360px` sheets.
  - `src/pages/PaymentPage.tsx`: Added `items-start`, `min-w-0`, `break-words`, `text-right`, and `flex-wrap` across `self-pay-card-details`, `waiter-live-card-panel`, and `cash-awaiting-waiter-panel` so long seat/order lists wrap inside narrow cards.
  - `src/components/ThermalReceiptSheet.tsx`: Allowed `Date & Time`, `Order Type`, and single `Order No.` rows to wrap/break cleanly (`break-words` / `break-all`) and widened itemized table total column (`col-span-6` / `col-span-2` / `col-span-4`) so item names and totals never clip on `360px` widths.
- **Band 1 — Waiter Mobile & Shared Modals (`frontend/manager-pos`, `360px–767px`)**:
  - `src/pages/Waiter/Components/WaiterMobileOrderDetails.tsx`: Added `flex-wrap`, `basis-[210px]`, `break-words`, and `ml-auto` on the customer-waiting call banner so `Attend Call` never squeezes headline/timestamp at `360px`.
  - `src/pages/Waiter/Components/WaiterMobileCallsView.tsx`: Added `flex-wrap`, `break-words`, and `min-w-[min(...,100%)]` on call card headlines and CTA buttons so long labels (`Confirm Cash Payment`, etc.) wrap inside cards cleanly.
  - `src/pages/Waiter/Components/WaiterMobilePaymentView.tsx`: Changed Cash quick chips from `grid-cols-4` to `grid-cols-2 sm:grid-cols-4`, wrapped `waiter-mobile-single-chair-bill-banner`, and tightened payment mode tiles (`py-[12px] sm:py-[14px]`, responsive checkmark offset) for `360px` viewports.
  - `src/pages/Waiter/Components/WaiterCardDetailsForm.tsx`: Changed Expiry / Approval Code row from `grid-cols-2` to `grid-cols-1 min-[420px]:grid-cols-2` so labels and placeholders never truncate on `< 420px` screens.
  - `src/components/MenuManagement/AddonSelectionModal.tsx`: Scaled mobile stepper widths (`h-9 sm:h-10`, `w-9 sm:w-10`) and footer action buttons (`min-w-[82px] sm:min-w-[100px]`, `truncate` confirm label, `whitespace-nowrap` price) to eliminate crowding at `360px`.
- **Band 2 — Waiter Tablet (`frontend/manager-pos`, `>= 768px`)**:
  - `src/pages/Waiter/Components/WaiterTabletHeader.tsx`: Replaced fixed `h-[56px] sm:h-[64px]` with `min-h-[56px] sm:min-h-[64px] py-1.5` so header elements never clip on tighter `768px` tablet widths.
  - `src/pages/Waiter/Components/WaiterTabletOrderSheet.tsx`: Added `flex-wrap` on the left `md:col-span-5` pinned Chair Header and switched customer-waiting banner wrapping from `sm:flex-nowrap` to `xl:flex-nowrap` so `768px–1023px` tablets don't squeeze inside the 5-column pane.
  - `src/pages/Waiter/Components/WaiterTabletOrderPipeline.tsx`: Switched item row wrapping from `flex-wrap sm:flex-nowrap` to `flex-wrap xl:flex-nowrap` inside `md:col-span-5` so dish names, status pills, and `Serve` buttons fit cleanly at `768px–1279px`.
  - `src/pages/Waiter/Components/WaiterTabletMenuCatalog.tsx`: Changed menu grid from `grid-cols-1 sm:grid-cols-2` to `grid-cols-1 lg:grid-cols-2` so `768px–1023px` embedded menus inside `md:col-span-7` render comfortable 1-column cards (and 2 columns at `>= 1024px`).
  - `src/pages/Waiter/Components/WaiterTabletPaymentPanel.tsx` & `WaiterTabletRightDrawer.tsx`: Added `flex-wrap` on the dark payable summary box and single-chair bill banner, and `min-w-[min(...,100%)]` safety on drawer action buttons.
- **Band 2 — Kitchen Display System (`frontend/apps/Kitchen_Display_System`, `>= 768px`)**:
  - `styles.css`: Scoped `box-sizing: border-box` inside `.kds-root`, added `width: 100%; max-width: 100vw; overflow-x: clip;` on `.kds-root` and wrapping on `.brand-subtitle`; added `@media (max-width: 1260px)` rules so `.item-main` wraps `.item-action`/`.item-status` cleanly below `.item-description` even in 3-column `901px–1260px` viewports and `.menu-summary`/`.menu-summary-tools` stack cleanly; added `@media (max-width: 1023px)` to render `.menu-grid` as 2 columns (`768px–1023px`) instead of crowding 3 columns; added `@media (max-width: 820px)` header refinements for `768px–820px`; and moved `.toast-viewport` to bottom-right (`top: auto; bottom: 18px; right: 18px;`) at `@media (min-width: 601px)` so toast notifications never cover header navigation tabs or station filters on `768px–1440px` viewports.

### 1.8 Additional Chair-Sync Fixes & Manager Drawer Updates Added After Initial Report Draft
- **Root Cause Fix — PostgreSQL Constraint vs. Waiter Order Tracking Tokens**:
  - Live end-to-end testing revealed that `CustomerPublicApiService.ensureWaiterOrderTrackingToken` previously tried to `UPDATE pos_order SET tracking_token_hash = ...` on `WAITER`/`POS` chair orders, triggering a PostgreSQL `ck_pos_order_customer_qr_fields` check-constraint violation (`409 Conflict`) because only `QR_CUSTOMER` rows may hold `tracking_token_hash`.
  - Fixed by issuing deterministic `chair:<orderId>` HMAC-signed JWT tracking tokens in memory (no DB write to `WAITER`/`POS` rows) and updating `PublicTableTokenService.verifyOrderTrackingToken` to accept verified `chair:<orderId>` tokens for chair-attached `WAITER`/`POS` orders.
- **Root Cause Fix — Order-Scoped Sibling Discovery Without Cookie/QR-Secret Gaps**:
  - Added `GET /api/v1/public/orders/{orderId}/chair-orders?token={trackingToken}` (`CustomerPublicApiController.activeChairOrdersByOrder` & `CustomerPublicApiService.activeChairOrdersByOrder`) and permitted `/api/v1/public/orders/*/chair-orders` in `SecurityConfig.java`.
  - Updated `customerApi.ts` (`fetchPublicChairOrdersByOrder` + `withCredentials: true` on `fetchPublicChairActiveOrders`) and `useActiveTableOrders.ts` (`sourceOrder` polling & realtime invalidation) so `OrderTrackingPage.tsx` and `PaymentPage.tsx` automatically discover Waiter/POS rounds added to the same chair even across reloads or missing `qrToken`.
- **Backend Realtime Sibling Notification**:
  - Updated `PosOrderService.create` to enqueue `CUSTOMER_ORDER_STATUS_CHANGED` (`itemsUpdated: true`) on pre-existing open chair orders whenever staff adds a new round to that chair.
- **Customer Web Combined Tracking & Strict `SERVED` Payment Gate**:
  - Updated `OrderTrackingPage.tsx` and `PaymentPage.tsx` to fall back to `order.chairCode`, show combined order numbers (`Orders #...`), keep combined item tracking and GST totals updated live, and keep `Proceed to Pay` / `Confirm Payment` strictly disabled (`payment-awaiting-served-banner`) whenever any item in any active chair order is not yet `SERVED`.
- **Manager Live Chairs Drawer Multi-Order Synchronization (`frontend/manager-pos`)**:
  - Updated `DashboardOrderDrawer.tsx` to load all open chair orders via `fetchOpenTableOrders`, display all Customer + Waiter items with `#orderNumber`, `Waiter`, and per-item kitchen status tags, compute `Combined Chair Total (N Orders)`, enforce strict `SERVED` + live chair `COOKING`/`READY` gating before enabling `Payment`, sync all order IDs via `syncWaiterPaymentSelection`, and settle all unpaid orders on the chair together cleanly.
  - Updated `Types/Orders.ts` to normalize `MIXED` `paymentMethod` in `orderViewSchema`, and added explicit regression tests in `TablesTrackerPage.test.tsx`, `cartAndTracking.test.tsx`, `customerPaymentFlow.test.tsx`, `CustomerPublicApiControllerTest.java`, and `CustomerSecurityTest.java`.

---

## 2. Modified & Added Files Inventory

### Backend (`backend/urqr-server`)
- `src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java`
- `src/main/java/com/nelja/urqr/auth/security/PublicTableTokenService.java`
- `src/main/java/com/nelja/urqr/customer/CustomerPublicApiController.java`
- `src/main/java/com/nelja/urqr/customer/CustomerPublicApiService.java`
- `src/main/java/com/nelja/urqr/customer/CustomerPaymentService.java`
- `src/main/java/com/nelja/urqr/customer/CustomerGroupedPaymentService.java`
- `src/main/java/com/nelja/urqr/customer/CustomerServiceRequestService.java`
- `src/main/java/com/nelja/urqr/customer/WaiterPaymentSelectionService.java`
- `src/main/java/com/nelja/urqr/kitchen/KitchenService.java`
- `src/main/java/com/nelja/urqr/billing/order/PosOrderService.java`
- `src/test/java/com/nelja/urqr/auth/security/CustomerPublicApiControllerTest.java`
- `src/test/java/com/nelja/urqr/auth/security/CustomerSecurityTest.java`

### Frontend (`frontend/apps/customer-web`)
- `src/components/ChairOccupiedDialog.tsx` *(new)*
- `src/components/icons/UrqrCustomerIcons.tsx`
- `src/components/ItemDetailSheet.tsx`
- `src/components/ThermalReceiptSheet.tsx`
- `src/components/stitch/StitchCartItemCard.tsx`
- `src/components/stitch/StitchMenuCard.tsx`
- `src/components/stitch/StitchOrderItemCard.tsx`
- `src/components/stitch/StitchQuantityStepper.tsx`
- `src/components/stitch/StitchStickyCartFooter.tsx`
- `src/components/stitch/StitchCartSummaryCard.tsx`
- `src/lib/customerApi.ts`
- `src/lib/publicRealtimeClient.ts`
- `src/lib/useActiveTableOrders.ts`
- `src/stores/sessionStore.ts`
- `src/pages/WelcomePage.tsx`
- `src/pages/CustomerMenuPage.tsx`
- `src/pages/OrderTrackingPage.tsx`
- `src/pages/PaymentPage.tsx`
- `src/pages/PaymentConfirmedPage.tsx`
- `src/test/sessionStore.test.ts`
- `src/test/customerMenuPage.test.tsx`
- `src/test/cartAndTracking.test.tsx`
- `src/test/customerPaymentFlow.test.tsx`

### Frontend (`frontend/manager-pos`)
- `src/components/Dashboard/DashboardOrderDrawer.tsx`
- `src/components/MenuManagement/AddonSelectionModal.tsx`
- `src/pages/Table_Management/TablesTrackerPage.test.tsx`
- `src/pages/Table_Management/Types/Orders.ts`
- `src/pages/Waiter/Services/WaiterTabletApi.ts`
- `src/pages/Waiter/Components/WaiterCardDetailsForm.tsx`
- `src/pages/Waiter/Components/WaiterMobileCallsView.tsx`
- `src/pages/Waiter/Components/WaiterMobileOrderDetails.tsx`
- `src/pages/Waiter/Components/WaiterMobilePaymentView.tsx`
- `src/pages/Waiter/Components/WaiterTabletHeader.tsx`
- `src/pages/Waiter/Components/WaiterTabletMenuCatalog.tsx`
- `src/pages/Waiter/Components/WaiterTabletOrderPipeline.tsx`
- `src/pages/Waiter/Components/WaiterTabletOrderSheet.tsx`
- `src/pages/Waiter/Components/WaiterTabletPaymentPanel.tsx`
- `src/pages/Waiter/Components/WaiterTabletRightDrawer.tsx`
- `src/pages/Waiter/Components/WaiterMobileFloorPage.test.tsx`
- `src/pages/Waiter/Components/WaiterTabletFloorPage.test.tsx`

### Frontend (`frontend/apps/Kitchen_Display_System`)
- `styles.css`

### E2E / Playwright (`tests/`)
- `tests/responsive-viewports-audit.spec.ts` *(new)*

---

## 3. Verification Results Observed

1. **`customer-web` Typecheck, ESLint, Vitest & Build** *(after final edit)*:
   - `npx tsc --noEmit` -> **0 errors**
   - `npx eslint .` -> **0 errors, 0 warnings**
   - `npx vitest run --isolate=false` -> **9 test files passed, 63/63 tests passed**
   - `pnpm run build` (`tsc -b tsconfig.json && vite build`) -> **succeeded (2473 modules transformed)**
2. **`manager-pos` (Waiter Mobile, Tablet & Manager Tables/Drawer) Typecheck, ESLint, Vitest & Build** *(after final edit)*:
   - `npx tsc --noEmit` -> **0 errors** (`tsc -b` inside `pnpm run build` also **0 errors**)
   - `npx eslint .` -> **0 errors** (`1` pre-existing warning in unrelated `Table_Management/Hooks/useBilling.ts:1090`)
   - `npx vitest run src/pages/Table_Management/TablesTrackerPage.test.tsx src/pages/Table_Management/Components/Dashboard/DashboardCancelFlow.test.tsx src/pages/Waiter/Components/WaiterMobileFloorPage.test.tsx src/pages/Waiter/Components/WaiterTabletFloorPage.test.tsx` -> **4 test files passed, 34/34 tests passed**
   - `pnpm run build` (`tsc -b && vite build`) -> **succeeded (3470 modules transformed)**
3. **`Kitchen_Display_System` Typecheck & Build** *(after final edit)*:
   - `pnpm run typecheck` (`tsc --noEmit`) -> **0 errors**
   - `pnpm run build` (`tsc --noEmit && vite build`) -> **succeeded (2314 modules transformed)**
4. **Live Chromium Playwright Multi-Viewport Pixel Audit** *(across Band 1 & Band 2 CSS fixes, `@playwright/test@1.65.1`, Chromium-1255)*:
   - `.\node_modules\.bin\playwright.cmd test tests/responsive-viewports-audit.spec.ts --project=chromium --workers=1` -> **4/4 suites passed** (`0` horizontal overflow, `0` viewport/card edge clipping, `0` same-layer button overlaps across Band 1 `[360, 375, 390, 412, 480, 540, 640, 767]` and Band 2 `[768, 820, 900, 1024, 1220, 1280, 1440]`).
5. **`urqr-server` Backend Tests** *(after final backend edit)*:
   - `.\mvnw.cmd --batch-mode test "-Dtest=CustomerPublicApiControllerTest,CustomerOrderServiceTest,CustomerServiceRequestServiceTest,CustomerSecurityTest,ChairServiceTest,PosOrderServiceTest,CustomerPaymentServiceTest,KitchenServiceTest,WaiterPaymentSelectionServiceTest" "-Djacoco.skip=true" "-DargLine=-XX:+EnableDynamicAgentLoading"` -> **79 tests run, 0 failures, 0 errors, 0 skipped**.
6. **Live Runtime & End-to-End Sync Verification (`GRHT1` / `GRHA2`)**:
   - Rebuilt and started `urqr-server-api-1` (Docker Compose).
   - Verified live Chromium E2E flow on temporary chair `GRHT1`: Customer Order #1 (`ORD-GRA202612180019`) + Staff/Waiter Order #2 (`ORD-GRA202612180020`) appeared together live on Customer Web `OrderTrackingPage` (`2 items`, `₹115.50`, `Proceed to Pay` disabled while unserved) with `0` API errors, and simultaneously in Manager's `/pos/tables` `DashboardOrderDrawer` (both items + `Payment` disabled until served); cleaned up `GRHT1` afterwards.
