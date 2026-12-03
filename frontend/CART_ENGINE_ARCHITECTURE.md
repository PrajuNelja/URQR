
# Day 8–10 – Cart Engine, Multi-Payment Checkout & Offline Architecture

## 1. Overview

The Manager POS Billing module supports three payment
methods:

- Cash
- UPI
- Card

The objective is to support multiple payment methods
while preserving existing Cash tender functionality,
preventing duplicate orders, and controlling the
cash drawer based on the selected payment method.

## 2. Component Responsibilities

| Component | Responsibility |
| --- | --- |
| PosCheckoutModal.tsx | Payment method selection and checkout UI |
| CashAmountInput.tsx | Cash amount entry |
| NumericKeypad.tsx | On-screen numeric keypad |
| ChangeSummary.tsx | Change and remaining amount calculation |
| UpiPaymentPanel.tsx | UPI payment interface |
| CardPaymentPanel.tsx | Card payment interface |
| useBilling.ts | Checkout validation, payment dispatch, `order.paid` cart safety & last-receipt tracking |
| paymentPolicy.ts | Payment method mapping and offline policy |
| orderApi.ts | Backend order submission, receipt retrieval & `cancelOrder()` API |
| useAutoReceiptPrint.ts | Automatic receipt print coordination |
| useReceiptReprint.ts | `F9` / UI receipt reprint via bridge (`openCashDrawer: false`) |
| usePosHotkeys.ts | POS keyboard shortcuts (`F9` remapped to Reprint Last Receipt) |
| useOfflineOrderReplay.ts | Tab-safe FIFO IndexedDB replay & `4xx` poison-pill isolation |
| bridgeClient.ts | WebSocket communication and drawer control |
| offlineOrderStorage.ts | Offline Cash order storage in IndexedDB |
| cartStore.ts | Active line items & in-memory `heldCarts` state |

## 3. Multi-Payment Checkout Flow

```mermaid
flowchart TD
    A[Billing POS Cart] --> B[Checkout Modal]
    B --> C[Cash]
    B --> D[UPI]
    B --> E[Card]
    C --> F[Payment Validation]
    D --> F
    E --> F
    F --> G[useBilling]
    G --> H[orderApi]
    H --> I[Backend Order Confirmation]
    I --> J[Receipt Retrieval]
    J --> K[Receipt Print Coordination]
    K --> L[Bridge Client]
    L --> M[Printer and Cash Drawer]
```

Physical printing is subject to runtime safety checks,
bridge availability and hardware support.

## 4. Payment Method Mapping

| UI Method | Backend Method |
| --- | --- |
| Cash | CASH |
| UPI | UPI |
| Card | CARD |

The paymentPolicy.ts module maps the UI payment
method to the backend payment method.

## 5. Checkout State Machine

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Processing: Confirm Payment
    Processing --> Success: Order Confirmed
    Processing --> Error: Checkout Failed
    Processing --> Buffered: Offline Cash Saved
    Error --> Idle: Return to Checkout
    Success --> [*]: View Receipt
    Buffered --> [*]: Continue Billing
```

### State Responsibilities

- Idle: Cashier selects payment and enters details.
- Processing: Checkout request is being processed.
- Success: Backend order confirmation is received.
- Error: Payment or order confirmation failed.
- Buffered: Cash order is saved locally for replay.

Payment details are locked during processing.

Unresolved transactions retain their original payment
details to prevent accidental duplicate submission.

## 6. Backend API Integration

Endpoint:

POST /api/v1/orders

Example Cash request:

```json
{
  "items": [
    {
      "menuItemId": "MENU-001",
      "quantity": 1
    }
  ],
  "payments": [
    {
      "method": "CASH",
      "amount": 500
    }
  ]
}
```

UPI and Card use their corresponding backend method.

An optional payment reference can be included when
available.

## 7. Idempotency Protection

Checkout requests include an Idempotency-Key header.

The original key is retained when retrying an
unresolved checkout.

The key is reset after successful confirmation or
successful offline buffering for the next order.

This reduces duplicate order creation.

## 8. Payment Amount Validation

Cash payments:

- Received amount must cover the payable amount.
- Excess Cash is returned as change.
- Insufficient Cash is rejected.

UPI and Card payments:

- Tendered amount must match the payable amount.
- Cash change is not applicable.

Integer paise calculations are used for validation.

## 9. Offline Payment Policy

| Payment Method | Offline Buffering |
| --- | --- |
| CASH | Allowed |
| UPI | Not Allowed |
| CARD | Not Allowed |

Cash orders can be stored in IndexedDB and replayed
after reconnection.

UPI and Card payments require online verification.

Actual payment authorization must be confirmed by
the relevant payment integration.

## 10. Receipt Generation

After successful backend order confirmation, the
receipt is retrieved using:

GET /api/v1/orders/{orderId}/receipt

The receipt contains confirmed order details,
payment information, totals and tax breakdown.

Receipt retrieval failure must not trigger another
payment submission.

## 11. Cash Drawer Bridge Contract

The bridgeClient.ts module includes the
openCashDrawer boolean in the print payload.

| Payment Method | openCashDrawer |
| --- | --- |
| Cash with drawer requested | true |
| UPI | false |
| Card | false |
| Receipt Reprint | false |
| Unknown Payment Method | false |

Example Cash print payload:

```json
{
  "action": "print",
  "paymentMode": "Cash",
  "openCashDrawer": true
}
```

Example UPI print payload:

```json
{
  "action": "print",
  "paymentMode": "UPI",
  "openCashDrawer": false
}
```

Example Card print payload:

```json
{
  "action": "print",
  "paymentMode": "Card",
  "openCashDrawer": false
}
```

These examples show only the payment-specific
portion of the complete print request.

## 12. Bridge Configuration

The frontend bridge endpoint is configurable using:

VITE_BRIDGE_WS_URL

The bridge README documents the local endpoint:

ws://127.0.0.1:9100/ws

The frontend previously used port 9101 as its
default, while the execution plan specifies 8088.

The actual printing endpoint must be confirmed
with the bridge owner before hardware testing.

## 13. Keyboard Accessibility

Required payment tab shortcuts:

| Key | Action |
| --- | --- |
| 1 | Select Cash |
| 2 | Select UPI |
| 3 | Select Card |
| Left Arrow | Previous Payment Tab |
| Right Arrow | Next Payment Tab |

Shortcuts must not interfere with amount entry,
payment references or active payment processing.

Implemented in `PosCheckoutModal.tsx` (ignoring `input`,
`textarea`, `select`, `[contenteditable='true']`, and
locked/processing states).

## 14. Realtime `order.paid`, Order Cancellation & 2-Tab Cart Safety (Day 10)

### 14.1 Scoped `order.paid` Auto-Clear (`useBilling.ts`)

`useBilling.ts` subscribes to the shared singleton WebSocket hook `useCentrifugo({ onOrderPaid })` without creating an extra `Centrifuge` client. Incoming `order.paid` publications clear the active cart **only** when all three conditions match:

1. `pendingReceipt.current` exists in the current Billing hook instance.
2. `pendingReceipt.current.orderId === event.orderId`.
3. `pendingReceipt.current.tenantId === useAuthStore.getState().tenantId` and `pendingReceipt.current.token === useAuthStore.getState().accessToken`.

Because concurrent Billing tabs for other cashiers either hold no `pendingReceipt` or reference a different `orderId` (or session token), an `order.paid` event on one terminal never clears another cashier's active cart.

### 14.2 Order Cancellation API (`orderApi.ts`)

`cancelOrder(orderId, reason, refundConfirmed)` validates inputs (`1..500` trimmed characters, boolean `refundConfirmed`) and dispatches:

`POST /api/v1/orders/{id}/cancel`

- Body: `{ reason, refundConfirmed }` (`true` when `PAID`/`PARTIAL`, `false` when `OPEN`/`UNPAID`).
- Preserves Axios HTTP `400` / `403` / `409` errors so Dashboard drawers/modals can surface exact backend validation messages.
- Validates the returned `CancelledOrderView` (`status === "CANCELLED"`, `cancelReason`, `cancelledAt`, `refundStatus`, `refundedAmount`).

---

## 15. `F9` Last-Receipt Reprint Flow (Day 10)

- `useBilling.ts` retains `lastCompletedReceipt` scoped to the active `(tenantId, accessToken)` session and clears it on tenant/token change.
- `usePosHotkeys.ts` maps `F9` cleanly to `onReprintLastReceipt` (replacing legacy Card selection, suppressed during key repeats, modifier combos, and active dialogs/modals).
- `Billing.tsx` and `PosHeader.tsx` trigger `useReceiptReprint().reprintReceipt(...)`, sending `action: "reprint"` with `openCashDrawer: false` so duplicate receipts never pop the cash drawer.

---

## 16. IndexedDB Offline Queue, Poison-Pill Drain & Held Cart Isolation (Day 10)

```mermaid
flowchart LR
    Q[Offline Cash Checkout] --> DB[(IndexedDB: offlineOrders)]
    DB -->|"by-store + queueSequence (FIFO)"| R[useOfflineOrderReplay]
    R -->|"POST /orders + Idempotency-Key"| API{Backend}
    API -->|201 Created| S[status: synced]
    API -->|"Permanent 4xx (400/409/413)"| F[status: failed / Failed Sync Banner]
    F -->|continueQueue: true| R
    API -->|"Network / 401 / 403 / 429 / IN_PROGRESS"| P[status: pending / Halt Queue]
    H[Hold / Recall Cart] --> ZS[(Zustand cartStore.heldCarts)]
```

- **Queue Isolation & Recovery:** `offlineOrderStorage.ts` persists records per cashier/store (`live:orders-v3:{tenantId}:{uid}`) with unique `"by-idempotency-key"` enforcement and monotonic `queueSequence`. Across tab close/reopen, both `"pending"` and interrupted `"syncing"` entries count in `getPendingOrderCount(storeId)` (`NetworkBanner.tsx`) and replay sequentially under `navigator.locks` (`urqr-order-replay:{storeId}`) when `VITE_ENABLE_OFFLINE_REPLAY === "true"`.
- **Poison-Pill Isolation:** `classifyOfflineReplayFailure()` isolates permanent `4xx` errors (`VALIDATION_FAILED`, `CONFLICT`, `IDEMPOTENCY_KEY_REUSED`, `REQUEST_TOO_LARGE`) as `"failed"` (`Manual verification required`), allowing remaining queued orders to drain in FIFO order. Retryable transport or `401`/`403`/`429`/`IDEMPOTENCY_IN_PROGRESS` responses pause the queue (`status: "pending"`) without losing or duplicating orders.
- **Held Cart Isolation:** Held carts remain in Zustand (`useCartStore.heldCarts`), separate from IndexedDB `"offlineOrders"` and `"catalog"`, and checkout `clearCart()` resets only active `items`.

---

## 17. Automated Testing

| Test File | Verified Cases |
| --- | --- |
| bridgeClient.test.ts | 13 |
| paymentPolicy.test.ts | 12 |
| useBilling.test.tsx | 13 |
| orderApi.cancel.test.ts | 7 |
| usePosHotkeys.reprint.test.tsx | 4 |
| useReceiptReprint.test.tsx | 9 |
| useOfflineOrderReplay.test.tsx | 4 |
| offlineOrderStorage.test.tsx | 2 |
| NetworkBanner.test.tsx | 9 |
| cartStore.test.ts | 10 |

Additional coverage added in Day 10:

- `cancelOrder` validated response, trimmed `500`-char reasons, and `400`/`403`/`409` propagation.
- `F9` reprint shortcut dispatch without drawer kick or Card/F12 side effects.
- `11+` FIFO queue persistence, duplicate idempotency key deduplication, tab-restart recovery of `"syncing"` records, `4xx` poison-pill isolation, and Held Cart isolation.
- 2-tab `order.paid` cart isolation and session/tenant guard verification.

## 18. Verification Status

### Completed

- Three payment tabs integrated with keyboard shortcuts and Cash drawer gating.
- Live `orderApi.cancelOrder` endpoint & response validator implemented and unit-tested.
- `F9` last-receipt reprint wired without triggering the cash drawer (`openCashDrawer: false`).
- `order.paid` multi-tab and cross-session cart auto-clear safety wired and unit-tested.
- `10+` FIFO IndexedDB queue, `"syncing"` tab-restart recovery, `4xx` poison-pill handling, and Held Cart isolation implemented and verified.
- Leftover `console.log` debug statements removed from `useBilling.ts` and `useAutoReceiptPrint.ts`.

### Pending Hardware / Runtime Verification

- Physical receipt printer and cash drawer sign-off against live `urqr-bridge` hardware.
- Multi-browser E2E + Playwright execution against a running Spring Boot + PostgreSQL + Centrifugo stack.

## 19. Revision History

| Version | Date | Author | Summary |
| --- | --- | --- | --- |
| v0.1.0 | 2026-12-01 | Swaroopa | Day 8 Multi-payment checkout (`CASH` / `UPI` / `CARD`), idempotency, offline buffering, and `openCashDrawer` bridge contract |
| v0.2.0 | 2026-12-03 | Swaroopa | Day 10 `orderApi.cancelOrder`, `order.paid` multi-tab cart safety, `F9` reprint flow, `10+` FIFO & poison-pill offline drain, Held Cart isolation, and debug log cleanup |
