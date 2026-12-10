# URQR — Swaroopa Work Report (`phase3/swaroopa`)

**Date:** `2026-12-10`  
**Branch:** `phase3/swaroopa` (Baseline: `1e87bf4`)  
**Owned Scope:** `frontend/apps/customer-web/*` (Zero edits outside `customer-web/`)  
**Current Status:** Tasks **S1, S2, S4, S5, S6, S7**, and independent **S8** tests/build are **complete and verified** locally; **S3** (`Live /api/v1 Swap`) has Centrifugo `PAID` auto-redirect wired and awaits Girish's `02:45 PM` `G3/G4` Sync 2 push.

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
     - **`components/stitch/StitchDishThumb.tsx`:** Renders compressed `/images/dishes/*.webp` dish photos with explicit `width`/`height`, `loading="lazy"`, `decoding="async"`, and SVG fallback if offline/error.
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
   - **S7 A11y & Workbox PWA Audit:** Added explicit `NetworkOnly` Workbox rule for `GET /api/v1/public/orders/*` in `vite.config.ts`, `aria-live="polite"` cart announcements in `CustomerMenuPage.tsx`, and `44px+` tap-target hit boxes across header back buttons, `Veg` toggle, cart delete button, and receipt footer CTAs.

---

## 2. Modified & Added Files (`40` Files Inside `frontend/apps/customer-web/`)

- **Modified (`17`):**
  - `frontend/apps/customer-web/vite.config.ts`
  - `frontend/apps/customer-web/src/index.css`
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
- **Created (`23`):**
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

## 3. Verification Gates Passed

- **TypeScript (`tsc -b tsconfig.json --noEmit`):** Passed (`exit 0`)
- **ESLint (`eslint .`):** Passed (`exit 0`)
- **Vitest (`vitest run --maxWorkers=1 --no-file-parallelism`):** **8 test files passed, 40 tests passed (`40/40`)**
  - Covers idempotent UPI `payment-intent`, `409` cancelled order guard, `CASH` 1-tap Pay-at-Counter, double-click lock while pending, error clear on method switch, optimistic feedback + offline non-blocking retry toast, `ReceiptPage` GSTIN / `PAID` / mode / receipt ref, real receipt print/Blob download & `navigator.share` fallback, Centrifugo `paymentStatus === "PAID"` auto-redirect, `403` expired tracking session clearing & `/invalid-qr` redirect, `ErrorRecoveryState`, multi-round Cart/Tracking item retention, compressed WebP CLS image attributes, clean SVG CTA buttons without prices, and all Menu/Cart/Tracking flows.
- **Production PWA Build (`$env:RAYON_NUM_THREADS='1'`, `vite build`):** Built in `1.50s`, generated `16` precache entries (`794.66 KiB`) and `dist/sw.js` with `NetworkOnly` for `/api/v1/*` mutations and `/api/v1/public/orders/*` queries.
- **Vitest Duration & Scope:** `62.05s` (`exit 0`, run cleanly against final files).
- **Live Preview & Local Environment Verification:**
  - Verified live `vite preview` server on `http://localhost:5174/` and Wi-Fi `http://192.168.1.15:5174/` (`200 OK` HTML, WebP assets, and `/api/v1` proxy to `:8080` / `:8000`).
  - Cleared test backlog from local Docker PostgreSQL (`urqr-server-postgres-1`: `UPDATE 460`, `remaining_kitchen_orders = 0`).

---

## 4. Prior Baseline, Live Readiness & Remaining `02:45 PM` Sync

- **Baseline & Zero-Overlap Context (`1e87bf4` → `f9486d5`):** Prior Phase 3 Task 3 commit (`4f9bb72` in `manager-pos`) was already merged into `origin/develop`. All `S1–S8` edits (`40` files: `17` modified + `23` created) remain strictly inside `frontend/apps/customer-web/`, and shared components (`StickyCartBar.tsx`, `ItemDetailSheet.tsx`, `CustomerStates.tsx`) were left unmodified.
- **Sync Status:**
  1. **Vennela Sync 1 (`@urqr/types`):** Already merged on `origin/phase3/swaroopa` (`PaymentIntentSchema`, `OrderFeedbackSchema` present in `frontend/packages/types/ZodSchema/customer.schema.ts`).
  2. **Manjunatha QA Selector Alignment (`7c65a8a` / `f9486d5`):** Already synced Playwright `View Order` and `Your Order` selectors cleanly.
  3. **Girish Sync 2 (`02:45 PM` → Live Verification of Task `S3`):** Frontend already runs with `isMockApiEnabled() === false` in browser/production builds (`POST /payment-intent`, `POST /feedback`, and Centrifugo/polling `PAID` auto-redirect wired). Live `:8080` verification of `UPI`/`CARD` intent creation, feedback DB persistence, and full receipt metadata (`hotelGstin`, `receiptNumber`, `billNumber`, `paidAt`) — plus final `intentId` vs `id` schema alignment — executes as soon as Girish merges `G3/G4` at `02:45 PM`, followed by final push by `04:00 PM` (Sync 3).
