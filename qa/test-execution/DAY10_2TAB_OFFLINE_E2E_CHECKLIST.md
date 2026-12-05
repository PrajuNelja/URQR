# Day 10 Stage 3 — Manual 2-Tab Realtime & Offline-to-Online E2E Checklist

**Owner:** Nayana (`@Nayana`)  
**Pre-Requisites:** Clean seeded DB, Docker (`postgres`, `redis`, `centrifugo`) healthy, Backend (`:8080`) & Frontend (`:5173`) running.

---

## A. Live 2-Tab Realtime Flow (`< 2s` SLA)
1. **Billing ➔ Dashboard (`order.created` / `order.paid`):**
   - Open Tab 1 (`/pos/billing`) and Tab 2 (`/pos/dashboard`) logged in as Manager (`pos_manager_1`).
   - Confirm `CentrifugoStatusPill` shows **Live** (`emerald`) in both tabs.
   - Complete a `CASH`, `UPI`, and `CARD` order in Tab 1.
   - Verify Tab 2 Dashboard prepends each order within `< 2s` with the `1.5s` highlight pulse and updates Daily Sales KPI totals without page reload.
2. **Menu ➔ Billing (`catalog.updated`):**
   - Open Tab 1 (`/pos/menu`) and Tab 2 (`/pos/billing`).
   - Toggle an item **Out of Stock** in Tab 1.
   - Verify Tab 2 Billing marks the item unavailable within `< 2s` without reload; toggle back **Available** and verify recovery.
3. **Dashboard Cancel ➔ Live KPI Subtraction (`order.status_changed`):**
   - Open `DashboardOrderDrawer` on a `PAID` order in Tab 2, click **Cancel Order**, enter reason, check `refundConfirmed`, and submit.
   - Verify `CANCELLED` badge + strikethrough amount render immediately, `DailySales` KPI subtracts the cancelled amount, and a second cancel returns `409 Conflict`.

## B. F9 Reprint & Offline-to-Online Queue Drain
1. **F9 Reprint Last Receipt (`/pos/billing`):**
   - Complete an order, press **`F9`**, and verify receipt reprint opens/prints with `openCashDrawer: false`.
2. **Offline Cash Queue & Poison-Pill Isolation:**
   - Set browser **Offline** (DevTools Network -> Offline).
   - Verify `/pos/menu` mutation buttons are disabled with `"Menu editing requires internet"`.
   - Submit **3+ Cash orders** offline; verify `NetworkBanner` displays exact `pending sync` count.
   - Close and reopen the tab while still offline; verify queued orders persist in IndexedDB and Held Cart is untouched.
   - Restore **Online**; verify FIFO replay completes with zero duplicate orders (`Idempotency-Key`), and any permanent `4xx` item moves to `"Failed Sync"` without blocking valid orders.

## C. Security & Regression Sweep
- Run `URQR_Day10_Cancellation_Realtime.json` + Week 2 Postman/Newman suite (`80+` assertions).
- Confirm `401` on missing/tampered JWT, `403` on non-manager cancel/menu write, `409` on double-cancel, and `400` on XSS/SQLi payloads.
