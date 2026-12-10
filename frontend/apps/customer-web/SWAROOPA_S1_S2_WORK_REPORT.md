# URQR — Swaroopa Work Report (`phase3/swaroopa`)

**Date:** `2026-12-10`  
**Branch:** `phase3/swaroopa` (Baseline: `1e87bf4`)  
**Owned Scope:** `frontend/apps/customer-web/*` (Zero edits outside `customer-web/`)  
**Current Status:** Tasks **S1 (`10:15–11:30 AM`)** and **S2 (`11:30 AM–01:20 PM` local UI/mock/test scope)** are **complete and verified** locally.

---

## 1. Summary of Changes Implemented (`S1` + `S2`)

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
   - Composes `ThermalReceiptSheet` with `PAID` header badge (`receipt-paid-badge`), live/mock GSTIN, contact, receipt reference, payment mode, `Download` / `Share` action bar, loading skeleton, and `ErrorRecoveryState` on fetch failure.

4. **Shared Shell & Contrast Fixes**
   - **`MobileShell.tsx`:** Fixed header right pill overflow (`max-w-[55%]`, `truncate`, `overflow-hidden`) so long order numbers (e.g., `Table 01 · #ORD-GRA202612100004`) never overlap back buttons on Menu, Cart, or Order Tracking.
   - **`OrderTrackingPage.tsx`:** Updated `Proceed to Pay` CTA text contrast to `text-[var(--urqr-on-primary)]` while preserving `data-testid="tracking-step-*"` and `/h/$hotelCode/t/$tableCode` routing.

---

## 2. Modified & Added Files (`16` Files Inside `frontend/apps/customer-web/`)

- **Modified (`10`):**
  - `frontend/apps/customer-web/vite.config.ts`
  - `frontend/apps/customer-web/src/lib/customerApi.ts`
  - `frontend/apps/customer-web/src/styles/tokens.css`
  - `frontend/apps/customer-web/src/components/MobileShell.tsx`
  - `frontend/apps/customer-web/src/pages/OrderTrackingPage.tsx`
  - `frontend/apps/customer-web/src/pages/PaymentPage.tsx`
  - `frontend/apps/customer-web/src/pages/PaymentConfirmedPage.tsx`
  - `frontend/apps/customer-web/src/pages/ReceiptPage.tsx`
  - `frontend/apps/customer-web/src/test/customerApi.test.ts`
  - `frontend/apps/customer-web/src/test/customerPaymentFlow.test.tsx`
- **Created (`6`):**
  - `frontend/apps/customer-web/src/components/StitchCheckoutShell.tsx`
  - `frontend/apps/customer-web/src/components/BillTaxBreakdownCard.tsx`
  - `frontend/apps/customer-web/src/components/PaymentMethodSelector.tsx`
  - `frontend/apps/customer-web/src/components/PaymentCelebrationHero.tsx`
  - `frontend/apps/customer-web/src/components/ThermalReceiptSheet.tsx`
  - `frontend/apps/customer-web/SWAROOPA_S1_S2_WORK_REPORT.md`

---

## 3. Verification Gates Passed

- **TypeScript (`tsc -b tsconfig.json --noEmit`):** Passed (`exit 0`)
- **ESLint (`eslint .`):** Passed (`exit 0`)
- **Vitest (`vitest run --maxWorkers=1`):** **8 test files passed, 36 tests passed (`36/36`)**
  - Covers idempotent UPI `payment-intent`, `409` cancelled order guard, `CASH` 1-tap Pay-at-Counter, double-click lock while pending, error clear on method switch, optimistic feedback + offline non-blocking retry toast, `ReceiptPage` GSTIN / `PAID` / mode / receipt ref, `/invalid-qr` missing-token guard, and `ErrorRecoveryState`.
- **Production PWA Build (`$env:RAYON_NUM_THREADS='1'`, `vite build`):** Built in `2.22s`, generated `16` precache entries (`739.09 KiB`) and `dist/sw.js` with `NetworkOnly` for `/api/v1/*` mutations.

---

## 4. Prior Baseline Note & Remaining Team Syncs

- **Baseline Context (`1e87bf4`):** Prior Phase 3 Task 3 commit (`4f9bb72` — `TablesModal`, Dashboard `Collect Payment` drawer, and `QR`/`UNPAID` badges in `manager-pos`) was already merged into `origin/develop`. Today's edits touched zero files outside `customer-web/`.
- **Pending External Syncs:**
  1. **`12:15 PM` (Vennela Sync 1):** Pull `@urqr/types` schemas (`PaymentIntent`, `OrderFeedback`) into `customerApi.ts`.
  2. **`02:45 PM` (Girish Sync 2 → Task `S3`):** Pull live `/payment-intent`, `/webhooks/payments` (`OPEN → PAID` settlement + Centrifugo outbox events), `/feedback`, and receipt metadata fields, verify live against `:8080`, re-run gates (`S4`), and push `origin/phase3/swaroopa` by `04:00 PM` (Sync 3).
