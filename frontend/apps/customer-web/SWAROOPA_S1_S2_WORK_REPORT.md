# URQR — Swaroopa Work Report (`phase3/swaroopa`)

**Date:** `2026-12-10`  
**Branch:** `phase3/swaroopa` (Baseline: `1e87bf4`)  
**Owned Scope:** `frontend/apps/customer-web/*` (plus `4` opt-in self-payment integration files in `backend/urqr-server` & `frontend/manager-pos` listed in Section 2B)  
**Current Status:** All Swaroopa tasks (**S1–S8**, `Queued` badge `6.27:1` contrast fix, customer self-payment settlement & Manager Dashboard `onOrderPaid` sync) are **complete and verified locally**.

---

## 1. Summary of Changes Implemented (`S1` – `S8`)

### A. Tunnel Config & Live Payment Intent UI (`S1`)
1. **Cloudflare Tunnel Host Support (`frontend/apps/customer-web/vite.config.ts`)**
   - Added `allowedHosts: ["order.neljatech.in"]` to both `server` (port `5174`) and `preview` (port `4174`).
   - Kept existing `/api/v1` (`http://localhost:8080`), `/connection/websocket` (`http://localhost:8000`), and Workbox `NetworkOnly` rules for `/api/v1/*` `POST`/`PUT`/`PATCH`/`DELETE` intact.

2. **Public API Client Extensions (`frontend/apps/customer-web/src/lib/customerApi.ts`)**
   - Added `createPublicPaymentIntent(orderId, trackingToken, { method }, idempotencyKey)` supporting both:
     - **Standalone mock mode (`isMockApiEnabled()`):** validates order existence (`404`), tracking token (`403`), cancelled order (`409`), `Idempotency-Key` deduplication, INR currency, and `upiUri` generation.
     - **Live backend mode:** `POST /api/v1/public/orders/{orderId}/payment-intent?token={trackingToken}` with `Idempotency-Key` header.
   - Added `submitOrderFeedback(orderId, trackingToken, { rating, tags })` supporting both mock storage and live `POST /api/v1/public/orders/{orderId}/feedback?token={trackingToken}`.
   - Added `PublicOrderTrackingExtendedSchema` to preserve optional backend receipt/payment metadata (`hotelGstin`, `hotelAddress`, `hotelPhone`, `receiptNumber`, `billNumber`, `paymentStatus`, `paymentMode`, `paidAt`) alongside `@urqr/types`.
   - Kept schemas locally inside `customerApi.ts` so `frontend/packages/types` stays untouched until Vennela's `12:15 PM` Sync 1 push.

3. **Payment Screen (`frontend/apps/customer-web/src/pages/PaymentPage.tsx`)**
   - Preserved **`CASH` as instant 1-tap Pay-at-Counter** → navigates straight to `/order/$orderId/confirmed`.
   - Wired **`UPI` and `CARD`** to `createPublicPaymentIntent` (`useMutation`):
     - Stable per-method `Idempotency-Key` ref (`idempotencyKeysRef`) prevents duplicate intents on double-clicks/retries.
     - Disables `confirm-payment-btn` and renders a spinner while mutation is pending.
     - Renders `upiUri` deep-link CTA (`upi-deeplink-anchor`), intent reference, waiting status, and polling/auto-redirect when `paymentStatus` transitions to `PAID`.
     - Displays retryable error alert (`payment-intent-error`) and resets mutation error cleanly on switching payment method.
     - Added cancelled-order banner (`payment-cancelled-banner`) and disabled payment CTA when `order.kitchenStatus === "CANCELLED"`.

---

### B. Feedback Persistence, Stitch UI Parity & Animations (`S2`)
1. **Reusable Stitch Customer UI Components (`frontend/apps/customer-web/src/components/`)**
   - **`StitchCheckoutShell.tsx`:** `360px` Verdant Home mobile shell (`overflow-x-hidden`), sticky rounded back-button top bar with non-overlapping truncated subtitle + right badge slot, and sticky pill footer.
   - **`BillTaxBreakdownCard.tsx`:** Collapsible Stitch bill accordion (`Item Subtotal`, `CGST (2.5%)`, `SGST (2.5%)`, `GST (5%)`, `Total Payable`, tabular INR monospace formatting).
   - **`PaymentMethodSelector.tsx`:** Stitch `Cash` / `UPI` / `Card` radio cards (`h-10 w-10` icon tiles, `border-2` active state, circular radio dot).
   - **`PaymentCelebrationHero.tsx` + `src/styles/tokens.css`:** Stationary check-circle badge with radial flower-star, paper confetti, ribbon, and expanding amber blast animations (`@media (prefers-reduced-motion: reduce)` compliant).
   - **`ThermalReceiptSheet.tsx`:** Stitch gradient header backdrop, recessed `#3B2A1E` printer slot, inner top shadow, green icon tile, `hotelName`, contact info, `GSTIN`, `Bill No.`, `Date & Time`, `Order Type`, `Order No.`, numbered line items with `(qty × unitPrice)`, `GST (5%)`, `GRAND TOTAL`, `Payment Mode`, `Receipt Ref`, `"THANK YOU, VISIT AGAIN!"`, barcode SVG, and serrated zigzag edge.

2. **Payment Confirmed Screen (`frontend/apps/customer-web/src/pages/PaymentConfirmedPage.tsx`)**
   - Wired 1–5 star ratings and feedback chips (`Great Food`, `Quick Service`, `Warm Ambiance`) to `submitOrderFeedback` with optimistic UI updates and a soft non-blocking retry toast (`feedback-retry-toast`) on failure without blocking `View Receipt`.

3. **Receipt Screen (`frontend/apps/customer-web/src/pages/ReceiptPage.tsx`)**
   - Composes `ThermalReceiptSheet` with `PAID` header badge (`receipt-paid-badge`), live/mock GSTIN, contact, receipt reference, payment mode, loading skeleton, and `ErrorRecoveryState` on fetch failure.
   - **S5 Real Download & Share:** Replaced placeholder toasts with a real printable thermal layout (`@media print` in `tokens.css` via `window.print()`) plus formatted UTF-8 receipt Blob download (`URQR-Receipt-{receiptNumber}.txt` with `receiptNumber`, `hotelGstin`, itemized `₹` lines, and `PAID` status), and wired `Share` to `navigator.share({ title, text, url })` with automatic clipboard fallback.

4. **Full 7-Screen Stitch Alignment, Multi-Round Recovery & Mobile A11y/PWA (`S4`–`S7`)**
   - **S4 Optimized WebP Dishes (`public/images/dishes/*.webp`):** Replaced all 6 `.jpg` assets with compressed `720×480` WebP files totaling **`333.6 KB`** (`beverage.webp` `30.5 KB`, `dessert.webp` `42.4 KB`, `flatbread.webp` `51.1 KB`, `starter.webp` `61.4 KB`, `seafood.webp` `61.5 KB`, `main.webp` `86.7 KB` — **`94.2%`** smaller than original `~5.8 MB`) and added explicit `width`/`height`, `loading`, and `decoding="async"` on `StitchDishThumb.tsx` to eliminate CLS.
   - Created dedicated customer Stitch reusable components without modifying existing `StickyCartBar.tsx`, `ItemDetailSheet.tsx`, or `CustomerStates.tsx`:
     - **`components/stitch/StitchTopHeader.tsx`:** Sticky non-overlapping Stitch header with circular back button and safe title/subtitle truncation.
     - **`components/stitch/StitchCartHeader.tsx`:** Exact Cart (`Your Order`) Stitch header with circular back button, table/count subtitle, and `Clear` control.
     - **`components/stitch/StitchCartSummaryCard.tsx`:** Stitch `Bill Summary` breakdown (`Item Subtotal`, `CGST`, `SGST`, `GST 5%`, `Total Payable`).
     - **`components/stitch/StitchDishThumb.tsx`:** Renders compressed `/images/dishes/*.webp` dish photos (`beverage`, `dessert`, `flatbread`, `starter`, `seafood`, `main`, including `soda`/`salmon`/`lobster` keywords) with explicit `width`/`height`, `loading="lazy"`, `decoding="async"`, and SVG fallback if offline/error.
     - **`components/stitch/StitchMenuCard.tsx`:** 2-column Stitch dish cards (`h-24` food photo, `Veg`/`Non-Veg` badge, 2-line description, left price + right `+ Add` or stepper).
     - **`components/stitch/StitchQuantityStepper.tsx`:** Compact `menu-pill` and `cart-box` quantity steppers aligned to `360px` card widths.
     - **`components/stitch/StitchCartItemCard.tsx`:** Cart rows with `48×48` dish photo, line price, subtitle, delete control, and `StitchQuantityStepper`.
     - **`components/stitch/StitchOrderItemCard.tsx`:** Dedicated per-item live tracking cards with dish photo, `qty×` pill, live status pill (`Queued`/`Preparing`/`Ready`/`Served`), and individual 4-stage `Placed · Queued · Preparing · Served` stepper.
     - **`components/stitch/StitchStickyCartFooter.tsx`:** Pill-shaped sticky bottom cart summary bar.
   - Aligned **`WelcomePage.tsx`**, **`CustomerMenuPage.tsx`**, **`CartPage.tsx`**, and **`OrderTrackingPage.tsx`**:
     - Removed the redundant whole-order progress strip on `OrderTrackingPage` so each ordered item renders cleanly with its dedicated single-item tracker & stepper (`StitchOrderItemCard`).
     - Added **`useActiveTableOrders.ts`** + **`StitchActiveOrdersCard.tsx`** and table settlement tracking (`settledOrderIds` in `sessionStore.ts`) so navigating from `OrderTracking` -> `Add More Items` -> `Your Order` (`CartPage`) or placing a 2nd round retains already-ordered dishes across both `Your Order` and `Order Tracking`.
     - Repositioned the Cart delete button cleanly to the aligned top-right corner of `StitchCartItemCard`, highlighted prices/totals consistently across all screens, replaced text glyphs with SVG icons across all action buttons, and kept clean button labels without extra tags or currency amounts (`Continue`, `Skip for Now`, `Track`, `View Order`, `Clear`, `Add More`, `Browse Menu`, `Place Order`, `Add Items`, `Proceed to Pay`, `Pay`, `Pay with Cash`, `Pay via UPI`, `Pay via Card`, `View Receipt`, `Back to Menu`, `Download`, `Share`).
   - **`MobileShell.tsx`:** Fixed header right pill overflow (`max-w-[55%]`, `truncate`, `overflow-hidden`) for shared shells (`InvalidQrPage`).
   - **S6 Expiry Recovery & S3 Realtime Prep:** Handled `403`/`404` expired QR/tracking errors in `CustomerMenuPage.tsx` and `OrderTrackingPage.tsx` by clearing stale cart/session state and routing cleanly to `/invalid-qr`; extended `publicRealtimeClient.ts` & `PaymentPage.tsx` to auto-redirect to `/order/$orderId/confirmed` on `paymentStatus === "PAID"` via Centrifugo or polling.
   - **S7 A11y, Fluid Mobile Responsiveness & Workbox PWA Audit:** Replaced fixed `360px` container caps with fluid edge-to-edge mobile layout (`--urqr-shell-max-width: 100%` below `540px` across all phones `320px–430px+`, centered `440px` frame above `540px`), added explicit `NetworkOnly` Workbox rule for `GET /api/v1/public/orders/*` in `vite.config.ts`, `aria-live="polite"` cart announcements in `CustomerMenuPage.tsx`, and `44px+` tap-target hit boxes across header back buttons, `Veg` toggle, cart delete button, and receipt footer CTAs, and updated the `Queued` pill badge text color from `text-[var(--urqr-text-muted)]` to `text-[var(--urqr-text-secondary)]` (`6.27:1` contrast via `--urqr-text-secondary: #5e4f42`) in `StitchOrderItemCard.tsx` and `StitchActiveOrdersCard.tsx`.
   - **Viewport-Locked Fixed Header & Footer + Top-Anchored Rolling Bill (`tokens.css`, `ThermalReceiptSheet.tsx`, all screens):** Locked `WelcomePage`, `CustomerMenuPage`, `CartPage`, `OrderTrackingPage`, `PaymentPage`/`PaymentConfirmedPage` (`StitchCheckoutShell`), `ReceiptPage`, and `MobileShell` to an `h-dvh overflow-hidden` app frame where `<header>` (`shrink-0`) stays fixed at top, `<footer>` (`shrink-0` with safe-area padding) stays fixed at bottom, and only `<main>` (`min-h-0 flex-1 overflow-y-auto overscroll-y-contain`) scrolls internally (`@media print` resets height/overflow so receipts print full-length). Replaced downward translation with `@keyframes urqrReceiptRollOut` (`clip-path: inset(0 0 100% 0)` → `clip-path: inset(0 0 0% 0)`, `1.45s cubic-bezier(0.22, 1, 0.36, 1) forwards`) so the bill unrolls smoothly from the top recessed `#3B2A1E` printer slot down to the serrated edge without dropping.
   - **Customer UX, Pricing Clarity & Honest Payment Flow (`CartPage`, `OrderTrackingPage`, `PaymentPage`, `PaymentConfirmedPage`, `ReceiptPage`, `lib/money.ts`):**
     - Removed `Guest Details (Optional)` inputs and eliminated duplicate action bars (`New Items to Add` / competing `Pay` & `Add More` buttons) in `CartPage.tsx`; places new draft cart items + `Bill Summary` first above the read-only `Already Ordered` summary card with one `Place Order` CTA.
     - Added `getOrderLineBasePaise` so every item row across `OrderTrackingPage`, `StitchActiveOrdersCard`, `BillTaxBreakdownCard`, and `ThermalReceiptSheet` shows consistent pre-tax unit×qty totals (`₹350.00`) matching `Item Subtotal`, and removed the redundant `GST (5%)` 3rd row beneath `CGST (2.5%)` + `SGST (2.5%)`.
     - Added customer instant self-payment settlement (`confirmPublicPayment` → `POST /api/v1/public/orders/{orderId}/confirm-payment` in `customerApi.ts` & `PaymentPage.tsx`) so customers complete `CASH` (`Pay with Cash`), `UPI`, or `CARD` directly from their phone without waiting at the counter, settling via `GuestPaymentSettlement.settle` → `PosOrderService.recordPayment()` to issue live `PAID` receipts (`RPT...`) and trigger Manager Dashboard `onOrderPaid` cache invalidation immediately.
   - **Official URQR Asset Library Icons & Natural Receipt Header/Footer (`UrqrCustomerIcons.tsx`, `ReceiptPage.tsx`):**
     - Created `components/icons/UrqrCustomerIcons.tsx` from `designs/Manju(26-11-26)/URQR_Day4_Asset_Library_Release_v1.0.0/frontend/react/UrqrPosIcons.tsx` & branding placeholders (`CashTenderIcon`, `UpiQrIcon`, `CardPaymentIcon`, `CashPayIcon`, `QuickSearchIcon`, `VoidCartIcon`, `CentrifugoConnectedIcon`, `OfflineBufferedIcon`, `StoreEmblemIcon`) and wired across Welcome, Menu, Cart, Order Tracking, Payment, and Receipt screens.
     - Updated `ReceiptPage.tsx` to use a seamless continuous top gradient (`from-[#8B5E3C] to-[#744D30]` → `from-[#744D30] via-[#5C3D26] to-[#F5EEE0]`) and natural edge-to-edge cream `Download` / `Share` footer bar.
   - **`S3` Live Backend Integration Complete (`customerApi.ts`, `publicRealtimeClient.ts`, `62ecbee` `G3/G4`):**
     - Aligned `PublicOrderTrackingExtendedSchema`, `PaymentPage`, `PaymentConfirmedPage`, `ReceiptPage`, and `publicRealtimeClient.ts` with Girish's `G3/G4` `OrderStatusResponse` fields (`paymentStatus`, `paymentMethod`, `receiptNumber`, `receiptCreatedAt`) and `POST /feedback` tag limits (`max 40 chars`, `max 20 tags`).

---

## 2. Modified & Added Files (`42` Files Inside `frontend/apps/customer-web/`)

- **Modified (`18`):**
  - `frontend/apps/customer-web/vite.config.ts`
  - `frontend/apps/customer-web/src/index.css`
  - `frontend/apps/customer-web/src/lib/money.ts`
  - `frontend/apps/customer-web/src/lib/customerApi.ts`
  - `frontend/apps/customer-web/src/lib/publicRealtimeClient.ts`
  - `frontend/apps/customer-web/src/stores/sessionStore.ts`
  - `frontend/apps/customer-web/src/styles/tokens.css`
  - `frontend/apps/customer-web/src/components/MobileShell.tsx`
  - `frontend/apps/customer-web/src/pages/WelcomePage.tsx`
  - `frontend/apps/customer-web/src/pages/CustomerMenuPage.tsx`
  - `frontend/apps/customer-web/src/pages/CartPage.tsx`
  - `frontend/apps/customer-web/src/pages/OrderTrackingPage.tsx`
  - `frontend/apps/customer-web/src/pages/PaymentPage.tsx`
  - `frontend/apps/customer-web/src/pages/PaymentConfirmedPage.tsx`
  - `frontend/apps/customer-web/src/pages/ReceiptPage.tsx`
  - `frontend/apps/customer-web/src/test/customerApi.test.ts`
  - `frontend/apps/customer-web/src/test/cartAndTracking.test.tsx`
  - `frontend/apps/customer-web/src/test/customerPaymentFlow.test.tsx`
- **Created (`24`):**
  - `frontend/apps/customer-web/src/components/icons/UrqrCustomerIcons.tsx`
  - `frontend/apps/customer-web/src/lib/useActiveTableOrders.ts`
  - `frontend/apps/customer-web/src/components/StitchCheckoutShell.tsx`
  - `frontend/apps/customer-web/src/components/BillTaxBreakdownCard.tsx`
  - `frontend/apps/customer-web/src/components/PaymentMethodSelector.tsx`
  - `frontend/apps/customer-web/src/components/PaymentCelebrationHero.tsx`
  - `frontend/apps/customer-web/src/components/ThermalReceiptSheet.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchActiveOrdersCard.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchTopHeader.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchCartHeader.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchCartSummaryCard.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchDishThumb.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchQuantityStepper.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchMenuCard.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchCartItemCard.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchOrderItemCard.tsx`
  - `frontend/apps/customer-web/src/components/stitch/StitchStickyCartFooter.tsx`
  - `frontend/apps/customer-web/public/images/dishes/` (`starter.webp`, `seafood.webp`, `main.webp`, `flatbread.webp`, `beverage.webp`, `dessert.webp`)
  - `frontend/apps/customer-web/SWAROOPA_S1_S2_WORK_REPORT.md`

---

### B. Customer Self-Payment Backend & Manager Dashboard Sync (`4` Files — Opt-In Integration)
- `backend/urqr-server/src/main/java/com/nelja/urqr/auth/security/SecurityConfig.java` (permitted `POST /api/v1/public/orders/*/confirm-payment`)
- `backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerPaymentService.java` (added `confirmCustomerPayment(...)` settling via `GuestPaymentSettlement.settle` → `PosOrderService.recordPayment()`)
- `backend/urqr-server/src/main/java/com/nelja/urqr/customer/CustomerPublicApiController.java` (added `@PostMapping("/orders/{orderId}/confirm-payment")`)
- `frontend/manager-pos/src/pages/Table_Management/Components/Dashboard/Dashboard.tsx` (added `onOrderPaid` Centrifugo cache invalidation so customer-settled orders reflect live on the Manager Dashboard)

---

## 3. Verification Gates Passed

- **TypeScript & ESLint (`customer-web` `tsc -b tsconfig.json --noEmit` + `eslint .`):** Passed (`exit 0`)
- **Vitest (`customer-web` `vitest run --maxWorkers=1 --no-file-parallelism`):** **8 test files passed, 40 tests passed (`40/40`)** in `59.32s`
  - Covers idempotent UPI `payment-intent`, `409` cancelled order guard, customer `CASH` / `UPI` / `CARD` self-payment confirmation (`confirmPublicPayment`), double-click lock while pending, error clear on method switch, optimistic feedback + offline non-blocking retry toast, `ReceiptPage` GSTIN / `PAID` / mode / receipt ref, real receipt print/Blob download & `navigator.share` fallback, Centrifugo `paymentStatus === "PAID"` auto-redirect, `403` expired tracking session clearing & `/invalid-qr` redirect, `ErrorRecoveryState`, multi-round Cart/Tracking item retention, compressed WebP CLS image attributes, clean SVG CTA buttons without prices, and all Menu/Cart/Tracking flows.
- **Production PWA Build (`customer-web` `$env:RAYON_NUM_THREADS='1'`, `vite build`):** Built in `1.58s` (`810.74 KiB`) with `NetworkOnly` for `/api/v1/*` mutations and `/api/v1/public/orders/*` queries.
- **Manager POS Verification (`manager-pos`):** `vite build` passed (`2.14s`, `45` precache entries) and Vitest passed (`2/2` files, `24/24` tests, `27.23s`).
- **Live `S3` & Mobile Browser Verification (`412×915` on `http://192.168.1.15:5174/` against Docker `urqr-server-api-1` `:8080`):**
  - Rebuilt Docker `api` image cleanly (`exit 0`).
  - Verified live `CASH` self-pay (`GRA202612100066`, HTTP `200` `PAID`) and `UPI` self-pay (`GRA202612100067`, HTTP `200` `PAID`) end-to-end (`final_step_144.png`), confirmed Postgres order rows (`COMPLETED / PAID`, `CASH / 367.50`, `UPI / 52.50`, receipts `RPTGRA20261210004` / `RPTGRA20261210005`), verified `Queued` pill DOM class (`text-[var(--urqr-text-secondary)]`), custom URQR asset SVG icons, and top-anchored `clip-path` rolling bill animation.

---

## 4. Baseline, Sync Status & `S1`–`S8` Completion (`62ecbee`)

- **Baseline & Overlap Context (`62ecbee`):** All `42` Swaroopa UI/PWA files remain inside `frontend/apps/customer-web/` (shared `StickyCartBar.tsx`, `ItemDetailSheet.tsx`, and `CustomerStates.tsx` untouched). For instant customer self-payment & live Manager sync, `4` additional files were edited locally in `backend/urqr-server` and `frontend/manager-pos`.
- **Sync Status:**
  1. **Vennela Sync 1 (`@urqr/types`):** Merged (`PaymentIntentSchema`, `OrderFeedbackSchema`).
  2. **Manjunatha QA Selector Alignment (`f9486d5`):** Synced Playwright `View Order` / `Your Order` selectors.
  3. **Girish Sync 2 (`G3/G4` → Task `S3` COMPLETE) + Self-Payment & `Queued` Contrast Fix:** Integrated and live-verified against Docker `:8080`, ready to commit and push to `origin/phase3/swaroopa`.
