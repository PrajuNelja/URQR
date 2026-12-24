# URQR Phase 3 — Complete Waiter, Customer Web, Add-ons & Backend Changes Report

**Branch:** `phase3/nayana`  
**Commit Range:** `3012c7a..3dc1398` (`10` commits pushed to `origin phase3/nayana`)  
**Total Scope:** `47` files changed (`+3626 / -652` lines across Backend, Customer Web, Shared Add-ons Modal, Waiter Tablet, and Waiter Mobile)  
**Report Date:** 2026-12-17

---

## 1. End-to-End Commit Inventory (`3012c7a..3dc1398`)

| Order | Commit SHA | Commit Message | Scope | Diff Summary |
| --- | --- | --- | --- | --- |
| 1 | `228d1b7` | `fix(backend): deduplicate open customer service requests per chair/table` | Backend Service Request Deduplication | 2 files (`+90 / -4`) |
| 2 | `ac485ee` | `fix(customer-web): polish cash waiter alert and prevent duplicate settlement calls` | Customer Cash Flow, API & Payment Tests | 4 files (`+309 / -72`) |
| 3 | `65adacd` | `fix(customer-web): enforce Chair labels across welcome, menu, cart, and tracking` | Customer Chair-First Store & Flow Pages | 5 files (`+148 / -42`) |
| 4 | `1f6afcd` | `fix(customer-web): enforce Chair labels in confirmation/receipt and add tests` | Customer Confirmation, Receipt & Router/Cart Tests | 4 files (`+41 / -12`) |
| 5 | `7c482b5` | `feat(addons): redesign popup with notes, unified box steppers, and split line pricing` | Waiter & Customer Add-on UI, Split Line Pricing & Store | 5 files (`+953 / -141`) |
| 6 | `da76225` | `fix(waiter): deduplicate realtime/calls handling and support cash settlement hooks` | Shared Waiter Hooks, Schemas & Types | 5 files (`+145 / -55`) |
| 7 | `abef488` | `feat(waiter-tablet): add settle bill CTA, dual payment themes, and ready cleanup` | Waiter Tablet Floor, Calls Drawer, Order Sheet & Payment | 6 files (`+277 / -68`) |
| 8 | `400d540` | `feat(waiter-tablet): add sticky View Cart bar, stepper add-on reopen, and responsive badges` | Waiter Tablet Menu, Pipeline, KOT Basket & Tests | 5 files (`+786 / -88`) |
| 9 | `37e54f4` | `feat(waiter-mobile): align calls settle bill CTA and ready screen cleanup` | Waiter Mobile Floor, Calls, Ready & Order Workspace | 5 files (`+142 / -47`) |
| 10 | `3dc1398` | `feat(waiter-mobile): add View Cart bar, dual payment themes, and stepper add-ons` | Waiter Mobile Order Details, Payment, Menu/Basket & Tests | 6 files (`+735 / -123`) |

---

## 2. Detailed Cross-Cutting Features & Logic Rules

### 2.1 Customer Cash Settlement Flow & Waiter Notification Loop
1. **Customer Selects `CASH` on `PaymentPage.tsx`**:
   - Submitting Cash triggers `cashSettlementMutation`, calling `createCustomerServiceRequest` with `requestType: "BILL_SETTLEMENT"` and passing `{ qrToken: qrToken ?? undefined }` so `/public/c/{chairCode}/service-requests` resolves the active guest token cleanly.
   - If a `401`/`404` occurs when no chair token was present, falls back to `createGroupedPublicPaymentIntent(..., "CASH")`.
   - Online UPI/Card error banners are hidden in Cash mode; instead, a dedicated warm-amber `Request Sent to Waiter` confirmation alert (`cash-awaiting-waiter-panel`) informs the customer that the waiter has been notified and will come to collect cash.
   - The Cash confirmation CTA becomes disabled/polling (`Check Cash Confirmation`) while awaiting settlement, and auto-redirects to `PaymentConfirmedPage` once the waiter records `PAID`.
2. **Duplicate Alert & Duplicate API Call Prevention**:
   - **Customer Web**: Both `PaymentPage.tsx` and `CustomerAssistancePage.tsx` record `markCashSubmitted(...)` in `useSessionStore` (`cashSubmittedOrderIds`) so navigating back and forth does not re-send duplicate `BILL_SETTLEMENT` requests.
   - **Backend**: `CustomerServiceRequestService` introduces `findOpenTableCall(hotelId, tableId, requestType)` and `findOpenChairCall(hotelId, chairId, requestType)`. `create(...)` and `createForChair(...)` reuse any existing `OPEN` call for the same `(hotel_id, table_id/chair_id, request_type)` instead of inserting duplicate `OPEN` rows, updating `message` only when changed.
   - **Waiter Realtime & State**: `useWaiterTabletFloorData.ts` removes duplicate `onOrderPaid` and `onOrderStatusChanged` subscriptions on `useCentrifugo`, coalesces query invalidations via a `50ms` timer, and deduplicates incoming `customerCalls` per `(chairCode || tableCode) + requestType`. Attending a call attends all underlying duplicate IDs for that call.
3. **Waiter `Calls` Notification & Direct Chair Routing**:
   - `WaiterTabletApiSchemas.ts` and `waiterTablet.types.ts` add `requestType: "WAITER_CALL" | "BILL_SETTLEMENT"`.
   - Both Waiter Tablet (`WaiterTabletRightDrawer.tsx`) and Waiter Mobile (`WaiterMobileCallsView.tsx`) render prominent amber `SETTLE BILL` cards showing chair badge (`C01`, etc.), order ID / call ID pill (`whitespace-nowrap truncate`), timestamp, bill amount, `Settle Bill` CTA, and `Attend Call` action.
   - Pressing `Settle Bill` navigates directly to that specific chair's order workspace/sheet with `"CASH"` payment mode selected (`autoOpenPaymentMode="CASH"` on Tablet; `nav.openOrderDetails(call.tableCode)` on Mobile).
4. **Two Distinct Waiter Payment Themes**:
   - **Customer Cash Request Theme** (`WAITER_THEME.customerCashBtn`): Warm Amber (`bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]`) — renders `Settle Cash Bill Request` banner, `Settle Cash Bill` (or `Cash Request • Pending Serve`), and `Confirm Cash Received (₹...)`.
   - **Waiter-Initiated Direct Payment Theme** (`WAITER_THEME.successBtn`): Emerald Green (`bg-[#2A7B46] hover:bg-[#23663A] text-[#FFFDF9]`) — renders `Payment` (or `Payment Pending`) and `Complete Payment (₹...)`.

### 2.2 Add-on Customization Modal, Unified Single-Box Steppers & Split Line Logic
1. **Customer-Style Popup Layout (`AddonSelectionModal.tsx` & `ItemDetailSheet.tsx`)**:
   - **Fixed Header**: Dish image (or fallback `UtensilsCrossed` motif), Veg/Non-Veg indicator pill, category label, dish name, base price, and circular close `×` button.
   - **Scrollable Middle**: `Preferences & Add-ons` list with enlarged `w-5 h-5 rounded-[5px] border-[1.5px]` checkboxes matching Customer Web, per-add-on price tag, and optional `Customization / Note (Optional)` textarea (`data-testid="addon-custom-note-input"`).
   - **Fixed Footer**: Warm gradient footer with generous padding, `Cancel` (`data-testid="addon-cancel-btn"`), item quantity stepper, and primary `Add` / `Update` button (`data-testid="addon-confirm-btn"`) showing computed total (`₹...`).
   - Removed the redundant bottom `Clear Add-ons` button that had cluttered the modal footer.
2. **Unified Single-Box Steppers (`- 1 +`)**:
   - Replaced separate bordered `-` / `+` buttons with **one outer rounded box** (`rounded-xl` / `rounded-2xl`, `border-[1.5px] border-[#DFCBB3]`) containing large `40px`/`44px` `-` and `+` tap targets (`18px`–`20px` icons) for both Whole Item Quantity (`addon-item-qty-dec/val/inc`) and each per-add-on counter (`addon-qty-dec/val/inc`).
3. **Independent Item vs. Per-Add-on Quantity & Split Line Pricing**:
   - Selecting an add-on toggles its count `0 ↔ 1`.
   - Increasing Whole Item Quantity **never auto-increments** selected add-on counts; add-on counts remain independently controlled and clamp cleanly to `0..itemQuantity`.
   - **Example (`5` Biryanis + `4` Sherva)**: Submitting via `expandOrderItemsWithAddonCounts` (`WaiterTabletApiHelpers.ts`) or `ItemDetailSheet.tsx` splits cleanly into `4× Biryani (+ Sherva)` and `1× Biryani` so billing totals and kitchen KOT counts match `5` Biryanis and `4` Shervas without violating backend per-line unique `addonId` rules.
4. **No Extra `Add-ons` Buttons — Reopen Pre-populated via `+` Stepper**:
   - Removed extra standalone `Add-ons` buttons from menu cards and baskets on Customer Web (`CustomerMenuPage.tsx`), Waiter Tablet (`WaiterTabletMenuCatalog.tsx`, `WaiterTabletKotBasket.tsx`), and Waiter Mobile (`WaiterMobileMenuCatalog.tsx`, `WaiterMobileKotBasket.tsx`).
   - Tapping `+ Add` or `+` on an item that already exists in the cart/KOT basket reopens the customization popup pre-populated with its exact saved quantity, per-add-on counts, and customization note (never resetting to `0`), using `replaceMenuItemLines` (`cartStore.ts`) / edit mode in Waiter (`AddonSelectionModal.tsx`).

### 2.3 Waiter UX Polish, Responsive Badges, Outside-Click & Search Deduplication
1. **Menu `View Cart` Sticky Bottom Bar**:
   - Waiter Tablet (`WaiterTabletMenuCatalog.tsx`, `data-testid="waiter-menu-view-cart-btn"`) and Waiter Mobile (`WaiterMobileMenuCatalog.tsx`, `data-testid="waiter-mobile-view-cart-btn"`) display a customer-style right-panel/bottom sticky `View Cart` bar with item count, total, and an enlarged `22px` right-side `ArrowRight` icon navigating directly to the KOT Basket.
2. **Duplicate Search Clear Icons Removed**:
   - Changed search inputs in `WaiterTabletFloorGrid.tsx`, `WaiterTabletMenuCatalog.tsx`, `WaiterMobileFloorGrid.tsx`, and `WaiterMobileMenuCatalog.tsx` from `type="search"` to `type="text"` with `inputMode="search"`, removing the browser's built-in duplicate `×` clear icon alongside the custom clear `×` button.
3. **Outside-Click & Escape Dismissal**:
   - Dietary filter popovers in `WaiterTabletMenuCatalog.tsx` and `WaiterMobileMenuCatalog.tsx`, and right drawers in `WaiterTabletRightDrawer.tsx`, automatically close on outside `pointerdown`/`mousedown` clicks or `Escape` key press.
4. **Mock Ready Cleanup & Responsive Pipeline Badges**:
   - Removed synthetic `liveTables` `READY` fallback generation and deduplicated Ready tickets in `useWaiterTabletFloorData.ts` so `WaiterMobileReadyView.tsx` and `WaiterTabletRightDrawer.tsx` display only genuine serveable ready items.
   - Updated badge and button wrapping, padding, `whitespace-nowrap`, and container layout in `WaiterTabletOrderPipeline.tsx`, `WaiterTabletFloorGrid.tsx`, `WaiterMobileOrderDetails.tsx`, and `WaiterMobileFloorGrid.tsx` so `Serve All`, `Queued`, `Cooking`, `Ready`, `Served ✓`, `BILL`, `CALL`, and `QR` badges never clip or crowd across breakpoints.

### 2.4 Chair-First Terminology Enforcement
- Exported `formatCustomerSeatLabel({ hotelCode, tableCode, chairCode, tableLabel })` in `frontend/apps/customer-web/src/stores/sessionStore.ts` (`CHAIR_ROUTE_SENTINEL = "CHAIR"`).
- Updated `WelcomePage.tsx`, `CustomerMenuPage.tsx`, `CartPage.tsx`, `OrderTrackingPage.tsx`, `CustomerAssistancePage.tsx`, `PaymentPage.tsx`, `PaymentConfirmedPage.tsx`, `ReceiptPage.tsx`, and Waiter Mobile/Tablet floor labels so chair QR sessions (`/c/:chairCode`) and chair orders render `Chair <code>` everywhere (`Chair Cleaning`, `Served to Chair`, `Call waiter to chair`, `Available after all chair orders are served`, `Clear chair search`, `Floor chairs`), while preserving legacy `/h/:hotelCode/t/:tableCode` fallback compatibility.

---

## 3. Complete File-by-File Changelog (All 47 Files)

### 3.1 Backend (`2` files — Commit `228d1b7`)

| File | Diff | Exact Changes |
| --- | --- | --- |
| `backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerServiceRequestService.java` | `74 ++-` | Added `findOpenTableCall(hotelId, tableId, requestType)` and `findOpenChairCall(hotelId, chairId, requestType)`. Updated `create(...)` and `createForChair(...)` to reuse any existing `OPEN` call for the same table/chair + `requestType`, updating `message` only if changed and returning the existing `ServiceRequestResponse` instead of creating duplicate `OPEN` records. Preserved `activeCalls` and `attend`. |
| `backend/urqr-server/src/test/java/com/nelja/urqr/customer/CustomerServiceRequestServiceTest.java` | `20 +` | Added unit test `createWaiterCallReusesExistingOpenRequestWithoutInsertingDuplicate` asserting an existing `OPEN` request is returned without calling `save` to insert a duplicate row. |

---

### 3.2 Customer Web (`16` files — Commits `ac485ee`, `65adacd`, `1f6afcd`, `7c482b5`)

| File | Commit | Diff | Exact Changes |
| --- | --- | --- | --- |
| `frontend/apps/customer-web/src/pages/PaymentPage.tsx` | `ac485ee` | `257 +++++++--` | Fixed Cash flow via `cashSettlementMutation` calling `createCustomerServiceRequest` (`BILL_SETTLEMENT`, `{ qrToken }`) with fallback to `createGroupedPublicPaymentIntent(..., "CASH")`; replaced UPI/Card error noise on Cash mode with warm-amber `Request Sent to Waiter` confirmation (`cash-awaiting-waiter-panel`), `Check Cash Confirmation` polling until `PAID`, and `markCashSubmitted` guard. Updated labels to Chair-first terminology. |
| `frontend/apps/customer-web/src/pages/CustomerAssistancePage.tsx` | `ac485ee` | `48 +-` | Added `markCashSubmitted` guard so Cash/Bill requests aren't duplicated across navigation; updated assistance call messaging and actions to Chair-first phrasing (`Call waiter to chair`, `Chair Cleaning`). |
| `frontend/apps/customer-web/src/lib/customerApi.ts` | `ac485ee` | `29 +-` | Updated `createCustomerServiceRequest` to accept optional `{ qrToken?: string }` and pass it when invoking chair/public service-request endpoints cleanly. |
| `frontend/apps/customer-web/src/test/customerPaymentFlow.test.tsx` | `ac485ee` | `47 +-` | Added/updated payment flow tests verifying Cash waiter notification alert (`Request Sent to Waiter`), `qrToken` propagation, disabled/polling confirmation state, and duplicate settlement prevention. |
| `frontend/apps/customer-web/src/stores/sessionStore.ts` | `65adacd` | `26 +` | Exported `CHAIR_ROUTE_SENTINEL = "CHAIR"`, `formatCustomerSeatLabel(...)`, `cashSubmittedOrderIds`, and `markCashSubmitted(...)` for Chair-first labels and duplicate Cash call prevention. |
| `frontend/apps/customer-web/src/pages/WelcomePage.tsx` | `65adacd` | `15 +-` | Replaced `Table` copy with `formatCustomerSeatLabel` Chair-first label on welcome header/seat pill. |
| `frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx` | `65adacd` | `114 ++--` | Applied Chair-first seat labels via `formatCustomerSeatLabel`, removed extra per-card `Add-ons` button clutter, and wired card `+`/add interaction so existing customizable items reopen `ItemDetailSheet` with saved state for editing. |
| `frontend/apps/customer-web/src/pages/CartPage.tsx` | `65adacd` | `15 +-` | Applied Chair-first seat labels and chair kitchen submission summary copy via `formatCustomerSeatLabel`. |
| `frontend/apps/customer-web/src/pages/OrderTrackingPage.tsx` | `65adacd` | `20 +-` | Updated order status copy and payment gating labels to Chair-first phrasing (`Served to Chair`, `Available after all chair orders are served`). |
| `frontend/apps/customer-web/src/pages/PaymentConfirmedPage.tsx` | `1f6afcd` | `16 +-` | Updated payment confirmation seat metadata/copy to `formatCustomerSeatLabel` (`Chair ...`). |
| `frontend/apps/customer-web/src/pages/ReceiptPage.tsx` | `1f6afcd` | `16 +-` | Updated digital receipt seat badge/header copy to `formatCustomerSeatLabel` (`Chair ...`). |
| `frontend/apps/customer-web/src/test/appRouter.test.tsx` | `1f6afcd` | `16 +` | Added router test coverage asserting Chair-first labels render for `/c/:chairCode` navigation. |
| `frontend/apps/customer-web/src/test/cartAndTracking.test.tsx` | `1f6afcd` | `5 +-` | Updated `Proceed to Pay` assertion from `link` to disabled `button` state (`expect(proceedPayBtn).toBeDisabled()`) matching served-gating behavior. |
| `frontend/apps/customer-web/src/components/ItemDetailSheet.tsx` | `7c482b5` | `255 +++++++--` | Redesigned header, Veg/Non-Veg pill, optional customization note input, unified single-box steppers (`- qty +`) for both item quantity and each add-on count (without square/circle clutter inside stepper boxes), clamping add-on quantities to `0..itemQuantity`, split-line submission, and edit-mode (`initialQuantity`, `initialAddonCounts`, `initialNotes`, `submitLabel`, `onReplaceInCart`). |
| `frontend/apps/customer-web/src/stores/cartStore.ts` | `7c482b5` | `63 +++` | Added `replaceMenuItemLines(...)` and split-line storage helpers so editing an item's quantity, per-add-on counts, or customization notes replaces all existing cart lines for that item cleanly. |
| `frontend/apps/customer-web/src/test/customerMenuPage.test.tsx` | `7c482b5` | `82 ++-` | Added Vitest cases verifying per-add-on stepper clamping, unified item/add-on totals, split cart lines (`5` items + `4` add-ons), customization notes, and reopening pre-populated saved state from `+`. |

---

### 3.3 Shared Add-on Modal & Line-Splitting Helper (`2` files — Commit `7c482b5`)

| File | Commit | Diff | Exact Changes |
| --- | --- | --- | --- |
| `frontend/manager-pos/src/components/MenuManagement/AddonSelectionModal.tsx` | `7c482b5` | `577 +++++++++++++++++----` | Complete Customer-style popup redesign for Waiter & POS: fixed hero image/`UtensilsCrossed` header, Veg/Non-Veg pill, enlarged `w-5 h-5` checkboxes, optional note textarea (`addon-custom-note-input`), unified single-box steppers for item quantity (`addon-item-qty-dec/val/inc`) and per-add-on quantity (`addon-qty-dec/val/inc`), warm gradient fixed footer with proper left/right spacing (`addon-cancel-btn`, `addon-confirm-btn`), removed `Clear Add-ons`, and pre-populated edit mode (`initialQuantity`, `initialAddonCounts`, `initialNotes`). |
| `frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiHelpers.ts` | `7c482b5` | `117 +++++` | Added `expandOrderItemsWithAddonCounts(...)` helper splitting items with partial add-on counts (e.g., `5` Biryanis with `4` Sherva -> `4` lines with Sherva + `1` plain Biryani line) cleanly for KOT/order submission and edit-mode reconstruction. |

---

### 3.4 Waiter Shared Hooks, Schemas & Types (`5` files — Commit `da76225`)

| File | Commit | Diff | Exact Changes |
| --- | --- | --- | --- |
| `frontend/manager-pos/src/pages/Waiter/Types/waiterTablet.types.ts` | `da76225` | `3 +` | Extended Waiter call/payment types to carry `requestType` (`"WAITER_CALL" | "BILL_SETTLEMENT"`) and Chair/Cash settlement hooks metadata. |
| `frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiSchemas.ts` | `da76225` | `11 +-` | Updated Zod customer call schema to parse `requestType` (`WAITER_CALL` / `BILL_SETTLEMENT`) from `/waiter/customer-calls`. |
| `frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletFloorData.ts` | `da76225` | `122 +++--` | Deduplicated active calls per `(chairCode || tableCode) + requestType`, attended all matching duplicate call IDs on `Attend Call`, removed synthetic `liveTables` `READY` fallback generation, deduplicated Ready tickets, and removed duplicate Centrifugo `onOrderPaid`/`onOrderStatusChanged` subscriptions (coalescing invalidations with a `50ms` timer). |
| `frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletOrderPayment.ts` | `da76225` | `59 ++-` | Added initial mode parameter support (`openCompleteTablePayment(preferredMode?)`), Cash settlement auto-resolution, and automatic clearing/attending of open `BILL_SETTLEMENT` calls once payment completes. |
| `frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletOrderSheet.ts` | `da76225` | `5 +` | Wired `activeCall` into order sheet payment initialization so Cash settlement requests preselect `"CASH"` cleanly on both Tablet & Mobile. |

---

### 3.5 Waiter Tablet Components & Theme (`11` files — Commits `abef488`, `400d540`)

| File | Commit | Diff | Exact Changes |
| --- | --- | --- | --- |
| `frontend/manager-pos/src/pages/Waiter/Config/WaiterTabletThemeConfig.ts` | `abef488` | `1 +` | Added `customerCashBtn: "bg-[#D97706] hover:bg-[#B45309] text-[#FFFDF9]"` amber token alongside `successBtn` emerald green. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.tsx` | `abef488` | `19 +-` | Added `autoOpenPaymentMode` state, `onAutoOpenPaymentHandled`, `onSettleBillCall` (selects chair and sets `"CASH"` payment mode directly from notification), and resets mode on drawer/chair close. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorGrid.tsx` | `abef488` | `21 +-` | Switched floor search input from `type="search"` to `type="text" inputMode="search"` (removing duplicate native clear `×`), updated aria labels to Chair-first (`Clear chair search`, `Floor chairs`), added amber `BILL` pill vs red `CALL` pill, and made top card badge row `flex-wrap` with `whitespace-nowrap`. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletRightDrawer.tsx` | `abef488` | `179 +++++--` | Added click-outside (`pointerdown`/`mousedown`) + `Escape` close listener; redesigned `Calls` notifications with distinct amber `SETTLE BILL` badge, aligned chair + order/call ID pills (`whitespace-nowrap truncate`), `Settle Bill` CTA (`onSettleBillCall`), and cleaned up `Ready` list to use live Ready tickets only. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletOrderSheet.tsx` | `abef488` | `113 +++-` | Added `autoOpenPaymentMode` handling, amber `Settle Cash Bill Request` banner when chair has `BILL_SETTLEMENT`, and dual-theme bottom payment trigger (`Settle Cash Bill` in amber vs `Payment` in green). |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletPaymentPanel.tsx` | `abef488` | `12 +-` | Added `isCustomerCashRequested` prop switching confirm button to amber (`!bg-[#D97706] hover:!bg-[#B45309]`) with `Confirm Cash Received (₹...)` label when settling a customer Cash request, keeping green `Complete Payment (₹...)` for waiter-initiated payments. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletOrderPipeline.tsx` | `400d540` | `69 ++-` | Improved responsive spacing, `flex-wrap`, and `whitespace-nowrap` pill styling across `Serve All`, `Queued`, `Cooking`, `Ready`, and `Served ✓` items/headers so badges never collide or overflow. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletMenuCatalog.tsx` | `400d540` | `118 ++++-` | Added outside-click/Escape dismiss on dietary filter dropdown, removed duplicate native `type="search"` clear icon, removed extra `Add-ons` button from item cards, added pre-populated saved state reopen when tapping `+ Add`/`+` on existing customizable items, and added sticky bottom `View Cart` bar (`waiter-menu-view-cart-btn`) with enlarged `22px` `ArrowRight` icon. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletMenuView.tsx` | `400d540` | `157 ++++--` | Wired edit-mode state (`AddonSelectionModal`) with item quantity, per-add-on counts, customization notes, line replacement/splitting (`expandOrderItemsWithAddonCounts`), and `View Cart` navigation to KOT basket. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletKotBasket.tsx` | `400d540` | `35 +-` | Grouped split customizable lines cleanly, displayed customization notes and add-on summaries, and removed redundant `Add-ons` quick button clutter. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.test.tsx` | `400d540` | `495 ++++++++++++++++++` | Added comprehensive Waiter Tablet tests for `Settle Bill` notification routing, dual amber/green payment themes, Ready ticket cleanup, outside-click filter dismissal, sticky `View Cart` navigation, per-add-on unified steppers (`5` items + `4` add-ons), customization notes, and reopening pre-populated saved state. |

---

### 3.6 Waiter Mobile Components (`11` files — Commits `37e54f4`, `3dc1398`)

| File | Commit | Diff | Exact Changes |
| --- | --- | --- | --- |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.tsx` | `37e54f4` | `1 +` | Wired `onSettleBillCall={(call) => nav.openOrderDetails(call.tableCode)}` into `WaiterMobileCallsView`. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorGrid.tsx` | `37e54f4` | `17 +-` | Changed mobile search input from `type="search"` to `type="text" inputMode="search"` (removing duplicate native clear `×`), rendered amber `BILL` vs red `CALL` pills, and kept badges `whitespace-nowrap`. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileCallsView.tsx` | `37e54f4` | `156 ++++--` | Redesigned mobile call notifications with clear alignment of chair badge, order/call ID pill (`whitespace-nowrap`), timestamp, amber `SETTLE BILL` styling, `Settle Bill` CTA (`onSettleBillCall`), and `Attend Call` action. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileReadyView.tsx` | `37e54f4` | `10 +-` | Cleaned up empty/mock Ready states so only real active serveable tickets render cleanly. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileOrderWorkspace.tsx` | `37e54f4` | `5 +-` | Passed `activeCall`, derived `isCustomerCashCall`, forwarded `isCustomerCashRequested={isCustomerCashCall}` to `WaiterMobilePaymentView`, and preselected `"CASH"` when opening payment from a cash request (`openCompleteTablePayment(isCustomerCashCall ? "CASH" : undefined)`). |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileOrderDetails.tsx` | `3dc1398` | `148 ++++--` | Added warm-amber `Settle Cash Bill Request` banner with order `#` + timestamp + `Attend Call`, responsive `flex-wrap` wrapping and badge pill spacing for `Serve All`, `Queued`, `Cooking`, `Ready`, `Serve`, and dual-theme payment button (`Settle Cash Bill` / `Cash Request • Pending Serve` in amber vs `Payment` / `Payment Pending` in green). |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobilePaymentView.tsx` | `3dc1398` | `12 +-` | Added `isCustomerCashRequested` prop styling confirm CTA in amber (`!bg-[#D97706] hover:!bg-[#B45309]`) with `Confirm Cash Received (₹...)` vs green `Complete Payment (₹...)`. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileMenuCatalog.tsx` | `3dc1398` | `103 +++-` | Added outside-click/Escape dismissal for filter dropdown, removed duplicate native `type="search"` clear icon, removed extra `Add-ons` button, wired `+` on existing customizable items to reopen saved state, and added sticky `View Cart` bar (`waiter-mobile-view-cart-btn`) with enlarged `22px` `ArrowRight` icon. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileMenuView.tsx` | `3dc1398` | `331 +++++++++---` | Wired `AddonSelectionModal` edit mode (item qty, per-add-on steppers, customization note), line-splitting via `expandOrderItemsWithAddonCounts`, and sticky `View Cart` flow to `WaiterMobileKotBasket`. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileKotBasket.tsx` | `3dc1398` | `32 +-` | Grouped split customizable lines, surfaced add-on counts and notes clearly, and removed redundant `Add-ons` button clutter. |
| `frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileFloorPage.test.tsx` | `3dc1398` | `232 +++++++++` | Added Waiter Mobile tests covering `Settle Bill` notification routing, dual amber/green payment buttons, `View Cart` navigation, search deduplication, unified box add-on steppers, customization notes, and reopening saved state on `+`. |

---

## 4. Backend vs. Frontend Endpoint Sync Audit

- **Customer Web (`/api/v1/public/**`)**: All public menu, chair menu, order placement, tracking, payment intent, grouped payment intent, service request (`BILL_SETTLEMENT` / `WAITER_CALL`), and feedback endpoints are synced — **zero missing Customer screens**.
- **Waiter (`manager-pos`)**: Live chair floor (`/chairs/live`, `/chairs/assigned`), menu (`/menu/items/all`), KOT creation (`POST /orders` with `chairCode`), serving (`PATCH /kitchen/orders/{ticketId}/items/{itemId}/status`), payment (`POST /orders/{orderId}/payments`), and calls (`/waiter/customer-calls`, `/attend`) are synced.
- **Backend Endpoints Without Dedicated Waiter/Manager Screens Yet (Optional Future Work)**:
  - **Waiter (optional future enhancements)**:
    1. Item / Order Cancellation UI (`POST /api/v1/orders/{id}/items/{itemId}/cancel`, `POST /api/v1/orders/{id}/cancel`)
    2. Item-Level Partial Payment UI (`POST /api/v1/orders/{orderId}/payments/items`)
    3. Grouped Cash Confirmation endpoint (`POST /api/v1/orders/group-payment-intents/{intentId}/cash-confirmation`)
    4. Waiter POS `notes` persistence (`OrderController.LineRequest` currently accepts `menuItemId`, `quantity`, `addonIds` only)
  - **Manager POS (outside Waiter/Customer)**:
    1. Hotel Messages Inbox (`/api/v1/hotel/messages`, `/read`)
    2. Hotel Audit Logs (`/api/v1/audit`, `/api/v1/audit-records`)
    3. Manager Menu CSV Import / Export UI (`/api/v1/menu/items/import-csv`, `/export-csv`)

---

## 5. Verification Summary (Pre-Push CI Checks on Final Edits)

- `pnpm run typecheck` (`manager-pos`, `customer-web`, `admin-web`): **Passed** (`0` errors)
- `pnpm run lint` (`manager-pos`, `customer-web`, `admin-web`): **Passed** (`0` errors; `1` pre-existing warning in `useBilling.ts:1052`)
- `customer-web` Vitest (`pnpm --config.verify-deps-before-run=false --filter customer-web test:run --maxWorkers=1`): **9 files, 46/46 tests passed**
- `admin-web` Vitest (`pnpm --config.verify-deps-before-run=false --filter admin-web test:run --maxWorkers=1`): **1 file, 13/13 tests passed**
- `manager-pos` Vitest (`pnpm run test:run -- --maxWorkers=2`): **92 files, 593/593 tests passed**
- Production builds (`pnpm run build` across `manager-pos`, `customer-web`, `admin-web`): **All 3 passed**
- Backend Maven (`.\mvnw.cmd test -Dtest=CustomerServiceRequestServiceTest,CustomerServiceRequestControllerTest`): `compile` (`164` main files) & `testCompile` (`60` test files) **Passed** (`javac` 21); local Surefire execution stalled after printing `T E S T S` and was cancelled at `180s` (recommend running `CustomerServiceRequestServiceTest` via CI or local IDE runner).
