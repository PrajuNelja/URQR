# URQR Phase 3 Session Report — 2026-12-23 (`phase3/nayana`)

## Summary
Completed manager/staff access controls, chair QR lifecycle improvements, dynamic hotel branding across Waiter & Kitchen, takeaway order cancellation guards, dashboard realtime sync, menu item dietary type (`All` / `Veg` / `Non-Veg`) end-to-end across Backend + POS + Waiter + Customer Web, and local Docker runtime database reset (while preserving all menu items).

---

## 1. Staff Management Role Tables & Manager Protection
- **Separate Role Tables** ([StaffManagementPage.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Table_Management/Components/StaffManagement/StaffManagementPage.tsx)):
  - Displays separate tables in order: **Managers**, **Cook**, **Waiter** (and **Cashiers** when present/selected).
  - `MANAGER` status renders as a non-interactive read-only badge so managers cannot suspend or activate other manager accounts.
- **Backend Guard** ([StaffUserController.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/auth/access/user/StaffUserController.java)):
  - Rejects `PATCH /api/v1/staff/{id}/status` with `403 FORBIDDEN` when a `MANAGER` attempts to toggle another `MANAGER`'s status (permitted only for `COOK`, `CASHIER`, and `WAITER`).
- **Tests**: [StaffManagementPage.test.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Table_Management/Components/StaffManagement/StaffManagementPage.test.tsx), `StaffUserControllerTest`.

---

## 2. Occupied Chair Inactive Guard & Persistent Chair QR (`View` vs `Rotate`)
- **Occupied Chair Protection**:
  - [ChairService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/table/ChairService.java): Throws `409 CONFLICT` in `setActive(..., false)` if the chair has open orders or an active locked session.
  - [ChairsModal.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/Dashboard/ChairsModal.tsx): Disables the Active -> Inactive toggle when a chair is occupied (`floorState !== "FREE"` or `activeOrderId` present).
- **Persistent QR URL & Separate `View` / `Rotate` Actions**:
  - [V55__dining_chair_qr_url.sql](file:///c:/Users/User/URQR/backend/urqr-server/src/main/resources/db/migration/V55__dining_chair_qr_url.sql): Adds `qr_url VARCHAR(255)` to `dining_chair`.
  - [DiningChair.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/table/DiningChair.java) & [ChairController.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/table/ChairController.java): Persist `qrUrl` on chair create/rotate and expose non-rotating `GET /api/v1/chairs/{chairCode}/qr`.
  - [chairsApi.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/lib/chairsApi.ts) & [ChairsModal.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/Dashboard/ChairsModal.tsx):
    - **View** button displays the existing QR without rotating the token.
    - Side-by-side **Rotate** icon button explicitly rotates the QR token when clicked.
    - **Print All QRs** uses `getChairQr` without rotating tokens.
- **Tests**: [ChairsModal.test.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/Dashboard/ChairsModal.test.tsx).

---

## 3. Dynamic Hotel Name in Waiter & Kitchen
- [HotelController.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/auth/hotel/HotelController.java): Permits `COOK` and `WAITER` roles on `GET /api/v1/hotel`.
- [useHotelProfile.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/lib/useHotelProfile.ts): Fetches `/hotel` for all authenticated roles instead of hardcoding `"Grand Horizon Restaurant"`.
- [KitchenBoardPage.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Kitchen/KitchenBoardPage.tsx): Uses `useHotelProfile()` dynamically in the header.

---

## 4. Takeaway Cancel Guard & POS Dashboard Realtime Updates
- **Takeaway Cancel Guard**:
  - [PosOrderService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/order/PosOrderService.java): Rejects cancelling `TAKEAWAY` orders with `409 CONFLICT` once kitchen status reaches `PREPARING`, `READY`, or `SERVED`.
  - [DashboardOrderDrawer.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/Dashboard/DashboardOrderDrawer.tsx): Hides **Cancel Order** on `TAKEAWAY` orders in `PREPARING`/`READY`/`SERVED`.
  - **Tests**: [PosOrderServiceTest.java](file:///c:/Users/User/URQR/backend/urqr-server/src/test/java/com/nelja/urqr/billing/order/PosOrderServiceTest.java), [DashboardOrders.test.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/Dashboard/DashboardOrders.test.tsx).
- **POS Dashboard Auto-Refresh Without Page Reload**:
  - [Dashboard.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Table_Management/Components/Dashboard/Dashboard.tsx): Invalidates dashboard queries on `onOrder`, `onOrderPaid`, and all `onOrderStatusChanged` events via `useCentrifugo`.
  - [useOrders.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Table_Management/Components/Dashboard/useOrders.ts): Configured `staleTime: 10_000`, `refetchInterval: 15_000`, and `refetchOnWindowFocus: true`.

---

## 5. Customer Web UI Refinements
- [StitchMenuCard.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/components/stitch/StitchMenuCard.tsx): Removed the Veg/Non-Veg badge overlay from menu item cards while keeping the header `All` / `Veg` / `Non-Veg` filter functional.
- [PaymentCelebrationHero.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/components/PaymentCelebrationHero.tsx): Removed `"· Confirmed by ..."` from the Payment Confirmed banner while preserving the `Settled By` row below on `PaymentConfirmedPage` and keeping both off customer bills.

---

## 6. Menu Item `Type` Dropdown (`All` / `Veg` / `Non-Veg`) & Strict Filtering
- **Add / Edit Menu Item UI**:
  - [menuItemForm.utils.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/MenuManagement/menuItemForm.utils.ts), [ItemForm.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/MenuManagement/ItemForm.tsx), [MenuItemList.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/components/MenuManagement/MenuItemList.tsx), [catalogApi.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Table_Management/Components/Billing/catalogApi.ts), [MenuManagementPage.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Table_Management/Components/MenuManagement/MenuManagementPage.tsx):
    - Added **Type** dropdown (`Select type` placeholder → **All**, **Veg**, **Non-Veg**) beside **Item Name**.
    - Added `min-w-0` grid cells and `gap-5 sm:gap-6` spacing between **Item Name ↔ Type** and **Category ↔ Price (₹)** so fields never crowd or touch.
- **Backend Persistence & Classification**:
  - [V56__menu_item_dietary_type.sql](file:///c:/Users/User/URQR/backend/urqr-server/src/main/resources/db/migration/V56__menu_item_dietary_type.sql): Adds `dietary_type VARCHAR(16)` to `menu_item`.
  - [MenuDietaryClassifier.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/catalog/item/MenuDietaryClassifier.java): Classifies Veg vs Non-Veg from category and item names when `dietaryType` is `ALL`/unset.
  - [MenuItem.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/catalog/item/MenuItem.java), [CatalogProductDto.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/catalog/dto/CatalogProductDto.java), [MenuCatalogCache.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/catalog/item/MenuCatalogCache.java), [MenuItemController.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/billing/catalog/item/MenuItemController.java), [CustomerPublicApiService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerPublicApiService.java), [PublicMenuCacheService.java](file:///c:/Users/User/URQR/backend/urqr-server/src/main/java/com/nelja/urqr/customer/PublicMenuCacheService.java): Persist and return `dietaryType` + `vegetarian`.
- **Waiter Tablet & Waiter Mobile Filter UI & Strict Matching**:
  - [waiterApi.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/waiterApi.ts), [WaiterTabletApiSchemas.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiSchemas.ts), [waiterTablet.types.ts](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Types/waiterTablet.types.ts): Added `dietaryType` and `vegetarian`.
  - [WaiterTabletMenuCatalog.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletMenuCatalog.tsx) & [WaiterMobileMenuCatalog.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileMenuCatalog.tsx): Updated filter icons and `All` / `Veg` / `Non-Veg` dropdown indicators + checkmarks to match Customer Web while keeping Waiter button sizes.
  - [CustomerMenuPage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx), [customer.schema.ts](file:///c:/Users/User/URQR/frontend/packages/types/ZodSchema/customer.schema.ts), [WaiterTabletMenuView.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletMenuView.tsx), [WaiterMobileMenuView.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterMobileMenuView.tsx):
    - **All** filter shows every item (`ALL`, `VEG`, `NON_VEG`).
    - **Veg** filter shows **only** `VEG` items (excludes `ALL` and `NON_VEG`).
    - **Non-Veg** filter shows **only** `NON_VEG` items (excludes `ALL` and `VEG`).

---

## 7. Local Docker Runtime Database Reset & Live Environment
- Cleared runtime tables in local Docker Postgres (`pos_order`, `order_item`, `order_item_addon`, `order_feedback`, `kitchen_addon_ticket`, `kitchen_addon_ticket_item`, `payment`, `payment_item_allocation`, `receipt`, `customer_payment_group`, `customer_payment_group_order`, `customer_service_request`, `outbox_events`), unlocked all `405` `dining_chair` rows, and flushed local Redis (`FLUSHDB`), while preserving all `103` `menu_item` records, categories, chairs, and staff.
- Rebuilt and restarted `urqr-server-api` (`localhost:8080`), started `customer-web` (`localhost:5174`), and verified `http://localhost:5174/order/GRHA2?t=fBMlKN9AlHTvHkjX1YZ3RdmKsb19kgAuJjFlBxvZnBA` returns `200 OK` with `dietaryType` populated.

---

## 8. Verification Results
- **`customer-web`**: `tsc --noEmit`, `eslint`, `vitest run` (`1` file, `9` tests passed in `customerMenuPage.test.tsx`; earlier `2` files, `29` tests passed including `customerPaymentFlow.test.tsx`), and `vite build` passed.
- **`manager-pos`**: `tsc --noEmit`, `eslint`, `vitest run` (`3` files, `50` tests passed across `ItemForm.test.tsx`, `WaiterMobileFloorPage.test.tsx`, `WaiterTabletFloorPage.test.tsx`; earlier `ChairsModal.test.tsx`, `DashboardOrders.test.tsx`, `StaffManagementPage.test.tsx`, `KitchenBoardPage.test.tsx` also passed), and `vite build` passed.
- **Docker Backend (`urqr-server-api`)**: `mvn package` (`BUILD SUCCESS`) and live `GET /api/v1/public/c/GRHA2/menu` (`200 OK`) verified.

---

## 9. Follow-Up Updates (Responsive Resolutions, Add-on Pricing & Order Priority)
- **Customer Web Responsive Fixes (`320px–440px+` phones & `600px–1480px` tablets)**:
  - [StitchMenuCard.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/components/stitch/StitchMenuCard.tsx) & [StitchQuantityStepper.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/components/stitch/StitchQuantityStepper.tsx): Compacted `< 400px` card padding, price badge, `+ Add` button, and `menu-pill` stepper with `flex-nowrap` so **Price + `+ Add` / `− qty +` stepper** stay on one horizontal row on `360px` phones (Oppo Reno, Oppo Reno 15, Oppo A57, Samsung A36) and `320px` screens.
  - [CustomerMenuPage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx) & [StitchStickyCartFooter.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/components/stitch/StitchStickyCartFooter.tsx): Tightened `< 360px` padding/gaps (`px-2.5`, `gap-2`) to prevent horizontal overflow.
- **Waiter & Kitchen `760px / 761px` Breakpoint & Resolution-Based Chair Grid**:
  - [WaiterResponsivePage.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/WaiterResponsivePage.tsx): Switched Mobile (`≤ 760px`) vs Tablet (`> 760px`).
  - [WaiterTabletFloorPage.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.tsx) & [WaiterTabletOrderSheet.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletOrderSheet.tsx): Updated `md:` (`768px`) classes to `min-[761px]:` so the 50/50 split activates at `761px+`.
  - [WaiterTabletFloorGrid.tsx](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorGrid.tsx): Scaled chairs per row by width (`4` at `761px–1023px`, `5` at `1024px–1279px`, `6` at `1280px–1439px`, `7` at `1440px+`), while Waiter Mobile keeps `2` chairs per row (`grid-cols-2`).
  - [KitchenPos.css](file:///c:/Users/User/URQR/frontend/manager-pos/src/pages/Kitchen/KitchenPos.css): Aligned `@media (min-width: 761px)` (with `--s: clamp(0.528px, 0.069444vw, 1.3333px)`) and `@media (max-width: 760px)`.
- **Add-on Unit Price Display Fix**:
  - [ItemDetailSheet.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/components/ItemDetailSheet.tsx): Kept header unit price fixed at `formatINR(item.pricePaise)` regardless of add-ons; only the bottom **Add** button shows `grandTotalPaise` (items + add-ons).
- **Chronological Order Numbering + Newest-First Display**:
  - [money.ts](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/lib/money.ts), [useActiveTableOrders.ts](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/lib/useActiveTableOrders.ts), & [OrderTrackingPage.tsx](file:///c:/Users/User/URQR/frontend/apps/customer-web/src/pages/OrderTrackingPage.tsx): Added `compareOrdersChronologically` so `Order 1` is always the first order placed (`createdAt ASC`), and rendered rounds newest-first from top to bottom (`Order 5` → `Order 1`).
- **Post-Update Verification**:
  - **`customer-web`**: `tsc --noEmit`, `eslint`, `vitest run` (`3` files, `40` tests passed), `vite build` passed.
  - **`manager-pos`**: `tsc --noEmit`, `eslint`, `vitest run` (`2` files, `36` tests passed across `WaiterMobileFloorPage.test.tsx` & `WaiterTabletFloorPage.test.tsx`; earlier `KitchenBoardPage.test.tsx` `18/18` passed), `vite build` passed.

