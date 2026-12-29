# Waiter Tablet Chair-Only Sync & UI Update Report

**Date:** December 16, 2026  
**Branch:** `phase3/swaroopa`  
**Developer:** Vishal (Frontend)  
**Scope Rule:** Frontend-only updates (`frontend/manager-pos/src/...`); **0 backend or Flyway files modified**; other apps/routes (`WaiterFloorPage` mobile, `TablesTrackerPage`, `Kitchen`, `Billing`, `Dashboard`, `customer-web`, `admin-web`) preserved with zero regressions.

---

## 1. Executive Summary

All Waiter Tablet flows (`/waiter`) now operate **100% on Phase 3 chair-level backend contracts** (`GET /api/v1/chairs/live`, `chairCode`, chair customer calls, chair-scoped kitchen tickets, and `hotel:{hotelId}:chair:{chairCode}` Centrifugo channels) while rendering consistent `C01` / `C02` chair labels across every Waiter Tablet screen and drawer.

After cross-checking every endpoint directly against the Java backend controllers and DTOs:
- All active REST endpoints, role annotations, request payloads, and response DTOs exist and match cleanly.
- A field-name mismatch caught during backend verification (`ChairSubscription.subscriptionToken` vs `token` in `realtimeTokenApi.ts`) was fixed and re-verified.
- All approved Waiter Tablet UI refinements (compact split order sheet, pinned KOT basket header/footer, single-card Orders pipeline, header/drawer icons and centered empty states, `w-7 h-7` stepper) remain intact.

---

## 2. Backend Endpoint Verification Matrix

| Flow | Frontend Request / Hook | Verified Backend Controller & Contract |
| --- | --- | --- |
| **Live Chairs Floor** | `GET /api/v1/chairs/live` (`WaiterTabletApi.ts`) | `ChairController.live()` (`@PreAuthorize("hasAnyRole('MANAGER','CASHIER','WAITER')")`): returns `LiveChairStatusDto` (`chairId`, `chairCode`, `active`, `floorState`, `activeOrderId`, `orderNumber`, `orderSource`, `kitchenStatus`, `paymentStatus`, `itemCount`, `grandTotal`, `balanceDue`, `updatedAt`). `WAITER` sees assigned active chairs; `MANAGER`/`CASHIER` see all active chairs. |
| **Legacy Container Fallback** | `GET /api/v1/chairs/assigned` (`WAITER`) or `GET /api/v1/chairs` (on `403`, e.g. `MANAGER`) + `GET /api/v1/orders` | `ChairController.assigned()` / `ChairController.list()`: returns `ChairResponse(id, chairCode, active, assignedWaiterId, qrUrl, createdAt, updatedAt)`. Never calls `/tables`. |
| **Create New KOT Order** | `POST /api/v1/orders` with `{ orderType: "DINE_IN", chairCode, items, payments: [] }` (`WaiterTabletMenuView.tsx`) | `OrderController.create()`: rejects `tableCode` when table-level ordering is disabled, rejects having both `tableCode` and `chairCode`, validates `chairCode` (`[A-Za-z]{4}[1-9][0-9]{0,4}`), and requires waiter chair assignment (`PosOrderService.assertChairAssignment`). |
| **Open Chair Orders & Order Detail** | `GET /api/v1/orders?status=OPEN&page=...&size=100&sort=createdAt,asc` & `GET /api/v1/orders/{id}` (`WaiterTabletApi.ts`) | `OrderController.list()` / `OrderController.get()` (`MANAGER`, `CASHIER`, `WAITER`): returns `OrderView` including `chairCode`. Frontend matches `(order.chairCode ?? order.tableCode)`. |
| **Kitchen Tickets & Serve Item** | `GET /api/v1/kitchen/orders?includeServed=true` & `PATCH /api/v1/kitchen/orders/{ticketId}/items/{itemId}/status` (`WaiterTabletApi.ts`, `useWaiterTabletFloorData.ts`) | `KitchenController.list()` & `KitchenController.updateItemStatus()` (`WAITER`, `COOK`): returns `KitchenOrderTicketDto` including `chairCode`. Waiter Tablet advances individual items to `SERVED`. |
| **Customer Assistance & Bill Calls** | `GET /api/v1/waiter/customer-calls` & `PATCH /api/v1/waiter/customer-calls/{requestId}/attend` (`WaiterTabletApi.ts`) | `CustomerServiceRequestController` (`MANAGER`, `WAITER`): returns `ServiceRequestResponse(id, tableCode, tableLabel, chairCode, requestType, message, status, createdAt)`. Note: chair calls set `tableCode = null` and `chairCode = chair.chairCode()`, handled cleanly by `CustomerCallResponseSchema`. |
| **Menu & Payment Settlement** | `GET /api/v1/menu/items/all` & `POST /api/v1/orders/{orderId}/payments` | `MenuItemController.listAll()` (`MANAGER`, `CASHIER`, `COOK`, `WAITER`) & `PaymentController.pay()` (`MANAGER`, `CASHIER`, `WAITER`). |
| **Realtime Auth & Subscriptions** | `GET /api/v1/realtime/token` (`realtimeTokenApi.ts`, `useCentrifugo.ts`) | `RealtimeTokenController.renew()` & `CentrifugoTokenService`: for `WAITER`, returns `catalogSubscriptionToken` and `chairSubscriptions` (`[{ chairCode, subscriptionToken, channel }]` on `hotel:{hotelId}:chair:{chairCode}`) with `subscriptionToken` (`orders`) and `kitchenSubscriptionToken` set to `null`. |

### Important Backend Behavior Notes (Without Editing Backend)
1. **Unused Helpers in `WaiterTabletApi.ts`:** `markOrderServed` (`PATCH /kitchen/orders/{id}/status`) and `appendWaiterOrderItems` (`PATCH /orders/{id}`) remain exported only for file compatibility and are **not invoked** by Waiter Tablet UI. (`KitchenService.updateStatus` rejects `WAITER` at ticket level; Waiter Tablet uses item-level `updateKitchenItemStatus` instead.)
2. **Centrifugo Chair Fan-Out:** In `PosOrderService.create` + `CentrifugoPublisher`, `KITCHEN_ORDER_CREATED` includes `chairCode` so Centrifugo publishes to `hotel:{hotelId}:chair:{chairCode}`, while `ORDER_CREATED` does not populate `chairCode`. Waiter Tablet keeps full sync via chair channel `kitchen.*` publications plus 2s active polling on `/chairs/live`, `/orders`, and `/kitchen/orders`.

---

## 3. All Frontend Changes Implemented

### A. Chair-Only APIs, Schemas, Types & Realtime (`24` modified frontend files)
- **`frontend/manager-pos/src/pages/Table_Management/Types/Orders.ts`**
  - Added `chairCode: z.string().nullable().optional()` to `orderViewSchema`.
- **`frontend/manager-pos/src/pages/Waiter/Types/waiterTablet.types.ts`**
  - Added `chairCode?: string | null` on `CustomerCallItem`, `CustomerCallResponse`, `LiveTableStatusDto`, and `WaiterKitchenTicket`.
  - Updated `CreateWaiterOrderPayload` to carry `chairCode`.
- **`frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApiSchemas.ts`**
  - Updated `CustomerCallResponseSchema` to accept nullable `tableCode` + `chairCode`, normalizing `tableCode` to `(raw.chairCode ?? raw.tableCode ?? raw.tableLabel).trim()`.
  - Updated `LiveTableStatusRawSchema` / `LiveTableStatusSchema` to accept backend `chairId` + `chairCode` (alongside compatibility `tableId`/`tableCode`).
  - Updated `CreateWaiterOrderPayloadSchema` to require `chairCode` (or `tableCode` fallback) and added `chairCode` on `WaiterKitchenTicketSchema`.
- **`frontend/manager-pos/src/pages/Waiter/Services/WaiterTabletApi.ts`**
  - Switched `fetchLiveTables()` to call `/chairs/live` directly (removing `getTables` dependency), with `/chairs/assigned` (or `/chairs` on `403`) + `/orders` fallback if needed.
  - Updated `fetchOpenTableOrders()` to filter by `(order.chairCode ?? order.tableCode)`.
- **`frontend/manager-pos/src/lib/centrifugo/realtimeTokenApi.ts` & `centrifugoClient.ts`**
  - Added `ChairSubscriptionToken` (`chairCode`, `subscriptionToken`, `channel`), `fetchChairSubscriptions()`, `fetchChairSubscriptionToken()`, and `centrifugoClient.subscribeToChair()`.
- **`frontend/manager-pos/src/pages/Table_Management/Hooks/useCentrifugo.ts`**
  - Added `WAITER` role mode (`isWaiterRole`): connects Centrifugo to `catalog` and every channel in `chairSubscriptions` instead of subscribing to null `:orders` / `:kitchen` channels. Left `MANAGER`, `CASHIER`, and `COOK` flows untouched.
- **`frontend/manager-pos/src/pages/Waiter/Hooks/useWaiterTabletFloorData.ts` & `useFloorRealtime.ts`**
  - Disabled `useKitchenRealtime` for `WAITER` accounts (`enabled: realtimeEnabled && !isWaiterRole`) so Waiter avoids unauthorized `:kitchen`/`:orders` subscriptions while `MANAGER` inspection still works.
  - Added `chairCode` propagation to synthesized `readyTickets` and `customerCalls`.
  - Added `kitchen.order_created` and `kitchen.order_cancelled` to `FLOOR_EVENTS` in `useFloorRealtime.ts`.
- **`frontend/manager-pos/src/pages/Waiter/Hooks/waiterTabletOrderHelpers.ts`, `useWaiterTabletOrderSheet.ts`, `useWaiterTabletOrderPayment.ts`**
  - Updated ticket-matching, free-chair ticket cleanup, and payment ticket cleanup to check `(ticket.chairCode ?? ticket.tableCode ?? ticket.tableNumber)`.

### B. `C01` Formatting & Waiter Tablet UI Refinements
- **`frontend/manager-pos/src/pages/Waiter/Config/WaiterTabletFloorStatusConfig.ts`**
  - Extended `extractChairNumber` (`formatWaiterFloorChairLabel`, `getWaiterFloorChairSearchText`) to convert backend codes (`GRAA1` → `C01`, `GRAA12` → `C12`) as well as `C01`/`T01` into `C01`..`Cxx` everywhere in Waiter Tablet UI while preserving raw `chairCode` (`GRAA1`) as the API value.
- **`frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletFloorGrid.tsx` & `WaiterTabletFloorPage.tsx`**
  - Renders `C01` on chair floor cards, hides inner clutter, shows full-height centered empty state (`No chairs match this filter`), and locks `md:h-dvh md:overflow-hidden` when the split Order Sheet is open.
- **`frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletOrderSheet.tsx` & `WaiterTabletOrderPipeline.tsx`**
  - Placed compact Chair header (`Floor` back button + chair icon + `C01` + source/status badges) cleanly inside the left `Orders` column.
  - Removed the extra wrapper card, `[Queued]` pill, and `"X kitchen order update(s) active"` container; placed `Order #<number>` at the top-left of each Order card with clean scrollable items (`[scrollbar-width:none]`).
- **`frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletHeader.tsx` & `WaiterTabletRightDrawer.tsx`**
  - Added `ChefHat` / `BellRing` icons left of `Ready` and `Calls` labels in header buttons and drawers.
  - Applied full-height centered empty states for both `No dishes ready` and `No active calls`.
  - Formatted Ready ticket and Customer Call badges through `formatWaiterFloorChairLabel(...)`.
- **`frontend/manager-pos/src/pages/Waiter/Components/WaiterTabletMenuView.tsx`, `WaiterTabletMenuCatalog.tsx`, `WaiterTabletKotBasket.tsx`, `WaiterTabletPaymentPanel.tsx`**
  - Menu view sends `chairCode` on `POST /orders` and shows formatted `C01` labels in chair selector and success toast.
  - Pinned search/category header in Menu Catalog and pinned Header (`Menu` back button + item count + `Clear Basket`) + Footer (totals + `Send to Kitchen (KOT)`) in KOT Order Basket, with centered full-height `No items selected` + `Add Items` empty state and `w-7 h-7` quantity stepper.
  - Formatted chair label in `WaiterTabletPaymentPanel.tsx` and serve toast in `useWaiterTabletOrderSheet.ts`.

### C. Automated Tests (`WaiterTabletFloorPage.test.tsx`)
- Updated existing tests for `/chairs/live`, `POST /orders` sending `chairCode`, `C03` in Ready drawer, and `/chairs/assigned` + `/orders` fallback.
- Added a dedicated test: `"syncs with backend Phase 3 chair contracts (GRAA1 -> C01, null tableCode calls, chairCode POST /orders)"` covering real `LiveChairStatusDto`, `ServiceRequestResponse` (`tableCode: null`), `KitchenOrderTicketDto`, `OrderView`, and `POST /orders` payload.

---

## 4. Verification Results (Latest Run)

1. **Backend Untouched:**
   - `git status --short backend` → **no changes (0 backend files modified)**
2. **Vitest Targeted Suites (`5` files, `39` tests):**
   - Command: `pnpm --dir frontend test:run manager-pos/src/pages/Waiter/Components/WaiterTabletFloorPage.test.tsx manager-pos/src/pages/Waiter/WaiterFloorPage.test.tsx manager-pos/src/pages/Waiter/Hooks/useFloorRealtime.test.tsx manager-pos/src/pages/Table_Management/Hooks/useCentrifugo.test.tsx manager-pos/src/pages/Table_Management/TablesTrackerPage.test.tsx`
   - Result: **5/5 files passed, 39/39 tests passed** (`WaiterTabletFloorPage`: 12/12, `WaiterFloorPage`: 11/11, `useCentrifugo`: 10/10, `TablesTrackerPage`: 3/3, `useFloorRealtime`: 3/3).
3. **TypeScript Typecheck:**
   - `pnpm --dir frontend typecheck` (`tsc -b manager-pos/tsconfig.json --noEmit`) → **0 errors**
4. **ESLint:**
   - `pnpm --dir frontend lint` (`eslint manager-pos`) → **0 errors / 0 warnings**

---

## 5. Live Testing Prerequisites (Docker Environment)
- Note: If the local Postgres database starts clean with `0` rows in `dining_chair` and `hotel.chair_code = NULL`, seed the hotel prefix and chairs before testing Waiter Tablet live:
  1. Set hotel chair prefix (`POST /api/v1/hotel/chair-code`)
  2. Create chairs in bulk (`POST /api/v1/chairs/bulk`)
  3. Assign chairs to a `WAITER` user (`POST /api/v1/chairs/assignments`) if testing with a Waiter login (or sign in as `MANAGER` to view all active chairs on `/waiter`).
