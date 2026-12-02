
# Day 8 – Multi-Payment Checkout Architecture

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
| useBilling.ts | Checkout validation and payment dispatch |
| paymentPolicy.ts | Payment method mapping and offline policy |
| orderApi.ts | Backend order API integration |
| useAutoReceiptPrint.ts | Automatic receipt print coordination |
| bridgeClient.ts | WebSocket communication and drawer control |
| offlineOrderStorage.ts | Offline Cash order storage |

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

## 14. Automated Testing

| Test File | Passed Tests |
| --- | --- |
| bridgeClient.test.ts | 13 |
| paymentPolicy.test.ts | 12 |
| useBilling.test.tsx | 12 |
| Total Dedicated Tests | 37 |

Test coverage includes:

- Payment method mapping.
- Checkout payload validation.
- Payment reference handling.
- Offline Cash buffering calls.
- Offline UPI and Card rejection.
- Invalid payment amount rejection.
- Cash change calculation.
- Cash drawer flag protection.
- Receipt reprint drawer protection.

The API and offline storage dependencies are mocked
in the billing hook tests.

## 15. Verification Status

### Completed

- Three payment tabs implemented.
- UPI and Card panels integrated into the modal.
- Payment method dispatch implemented.
- Cash drawer flag implemented.
- Dedicated payment unit tests passed.
- Live Cash checkout verified.
- Live Card order confirmation observed.
- Backend receipt retrieval verified.

### Pending

- Checkout modal-specific automated tests.
- Cash amount preservation during tab switching.
- Quick-cash selected pill highlighting.
- Keyboard tab switching.
- Live UPI checkout verification.
- Live payment authorization verification.
- Printing bridge connectivity.
- Physical printer and cash drawer verification.
- Final regression tests, lint and production build.

## 16. Conclusion

The multi-payment frontend checkout logic and
payment-specific cash drawer policy are implemented
and covered by automated tests.

Final hardware integration and remaining checkout
UI verification require team coordination.
