# Day 8 QA Execution Summary — Multi-Payment (`CASH` / `UPI` / `CARD`)

- **Date:** 2026-12-01
- **QA Owner:** Nayana
- **Scope:** UPI & Card Payment Methods (`POST /api/v1/orders`, `GET /api/v1/orders/{id}/receipt`, `GET /api/v1/reports/daily-sales`, `PosCheckoutModal`, `BillingReceiptModal`, Dashboard 3-method breakdown, and Day 9 Menu CRUD Newman folder)

## 1. Morning Session — Newman API Regression

- **Collection:** `qa/postman/UPI Newman Test.json` & `qa/postman/URQR Day 8 – Payment Templates.json`
- **Environment:** `qa/postman/environments/Local Docker.postman_environment.json`

| Check | Evidence File | Result |
|---|---|---|
| `POST /api/v1/orders` (`UPI`) + Receipt (`openCashDrawer: false`) | `qa/evidence/DAY8_UPI_NEWMAN_RESULTS.txt` | **4 requests, 17 assertions, 0 failed** |
| `POST /api/v1/orders` (`UPI` + `CARD`) + Receipts | `qa/evidence/DAY8_CARD_NEWMAN_RESULTS.txt` | **6 requests, 29 assertions, 0 failed** |
| Invalid `paymentMethod` (`"CRYPTO"`) `400` + `daily-sales` 3-bucket totals (`CASH` + `UPI` + `CARD`) | `qa/evidence/DAY8_DAILY_SALES_NEWMAN_RESULTS.txt` | **10 requests, 39 assertions, 0 failed** |
| Day 9 Menu Management CRUD folder (`/api/v1/menu/*`) | `qa/postman/UPI Newman Test.json` (`Day 9 - Menu Management CRUD`) | **Drafted & ready (7 requests)** |

## 2. Afternoon Session — Multi-Payment UI, Dashboard & Keyboard Verification

- **UPI & Card Checkout UI (`PosCheckoutModal.tsx`, `UpiPaymentPanel.tsx`, `CardPaymentPanel.tsx`):**
  - `UPI` tab renders dynamic QR (`qrcode.react`), hotel UPI ID (`urqr.hotel.upi-id` via `GET /api/v1/hotel` with `"hotel@upi"` fallback), and inline error/retry state.
  - `CARD` tab renders EDC terminal prompt and confirms `paymentMethod: "CARD"` with `openCashDrawer: false`.
  - `BillingReceiptModal.tsx` displays `Payment: CASH / UPI / CARD` and hides `Cash Tendered` / `Change Due` for `UPI` and `CARD`.
- **Dashboard 3-Method Breakdown (`DashboardBreakdown.tsx`, `DashboardOrdersTable.tsx`, `DashboardOrderDrawer.tsx`):**
  - `DailySalesService` returns deterministic `CASH`, `UPI`, and `CARD` buckets (with `0` defaults for empty buckets and `CANCELLED` order exclusion).
  - Orders table and drawer display `CASH` / `UPI` / `CARD` badges cleanly without cash-tendered artifacts on digital orders.
- **Tab Switching & Keyboard Shortcuts:**
  - `1` (`Cash`), `2` (`UPI`), `3` (`Card`), `ArrowLeft`, and `ArrowRight` switch tabs cleanly in `PosCheckoutModal` without interfering with numeric/text inputs.

## 3. Day 9 Readiness

- `Day 9 - Menu Management CRUD` folder (`Create Category`, `Edit Category`, `Create Menu Item`, `Edit Menu Item`, `Toggle Item Availability Off`, `Delete Menu Item`, `Delete Category`) is staged in `qa/postman/UPI Newman Test.json`.
- `scripts/verify-menu-seed.js` is available to verify menu seed baseline before Day 9 QA execution.
