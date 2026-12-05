# Day 10: Post-Payment Cancellation

**Status:** Backend implemented and verified; frontend/operations handoff remains.  
**Decision owner:** Girish, 2026-12-02.  
**Scope:** Backend only. Frontend source is not changed.

## Approved business behavior

The selected behavior combines cancellation of fully paid and partially paid orders:

1. A hotel manager reviews the cancellation request, checks the order and payment evidence, and performs the refund outside URQR using the hotel's existing cash, UPI, or card process.
2. After verifying that the refund has completed, the manager submits the existing cancel endpoint with a required reason and refundConfirmed=true.
3. URQR records the order cancellation and manager-confirmed refund disposition. It does not contact or initiate a refund through a payment provider.
4. For a partially paid order, the manager refunds all captured payment rows on that order. The refund total is the amount received so far, not the remaining unpaid balance.
5. Original payment amount, method, and reference remain unchanged. The payment rows are marked as refunded; the original receipt snapshot remains intact and the receipt response reports the current order/refund status.
6. A cancel request without recorded payment continues to support the existing unpaid-order cancellation with refundConfirmed omitted or false.
7. A repeated cancel after cancellation returns 409; recording any later payment remains prohibited because cancellation changes the order status while holding its row lock. If the manager loses the HTTP response, retrieve the order and confirm its current status before retrying; do not repeat the external refund.

### In scope

- Fully paid/completed order cancellation with manager-confirmed full manual refund.
- Partially paid/open order cancellation with manager-confirmed refund of every captured tender.
- Unpaid/open cancellation, as supported previously.
- Auditing, transactional order/payment updates, existing ORDER_STATUS_CHANGED event, receipt status, and separate cancellation/refund totals in daily sales.

### Explicitly out of scope

- URQR-initiated card or UPI provider refunds.
- Partial refund of one tender while keeping an order active.
- Refund of only one payment row while cancelling an order with multiple captured tenders.
- Correcting a duplicate charge while retaining the valid order.
- Changing the original receipt snapshot or deleting payment/order/receipt history.
- New frontend code, manager UI changes, or realtime event schema changes.

## Backend behavior and data model

PaymentStatus remains the original order settlement state (UNPAID, PARTIAL, PAID). Refund disposition is separate:

~~~text
Order status:    OPEN or COMPLETED -> CANCELLED
Payment status:  UNPAID, PARTIAL, or PAID (preserved as originally settled)
Refund status:   NONE -> REFUNDED (only when the manager confirms a refund)
~~~

The order stores the total refunded amount, manager user ID, and confirmation time. Each original payment row stores NONE or REFUNDED and a refund timestamp. All captured tenders for the order are marked together. The stored amounts and payment references are not modified.

If payment rows do not reconcile with their aggregate amount, or their total does not match the expected unpaid/partial/paid order state, the cancellation is rejected with 409. A paid/partial order without refundConfirmed=true is rejected with 400 and no refund status, order status, audit, or outbox mutation is committed.

Daily sales keeps cancelled payments out of captured sales totals and adds separate cancelledOrders and refundedAmount totals based on cancellation/refund time. For legacy cancelled orders without cancelled_at, the count uses updated_at, which was set when the order was cancelled. The daily report remains tenant-scoped and uses the hotel's configured timezone and business-day cutoff.

## API examples

### Unpaid order

~~~http
POST /api/v1/orders/{orderId}/cancel
Authorization: Bearer <manager-token>
Content-Type: application/json
~~~

~~~json
{
  "reason": "Guest left before preparation"
}
~~~

### Fully paid order, after manual refund verification

~~~json
{
  "reason": "Wrong order paid at counter",
  "refundConfirmed": true
}
~~~

### Partially paid order, after refunding each captured tender

For a 105.00 order with 20.00 CASH and 30.00 UPI collected, the manager refunds 20.00 CASH and 30.00 UPI, then submits:

~~~json
{
  "reason": "Guest left after partial payment",
  "refundConfirmed": true
}
~~~

The backend records refundedAmount: 50.00; it does not include the unpaid 55.00 balance.

### Additive cancellation response fields

~~~json
{
  "status": "CANCELLED",
  "paymentStatus": "PARTIAL",
  "refundStatus": "REFUNDED",
  "refundedAmount": 50.00,
  "cancelReason": "Guest left after partial payment",
  "cancelledAt": "<timestamp>"
}
~~~

The receipt response adds orderStatus, refundStatus, and refundedAmount without modifying its historical snapshot. Daily-sales adds cancelledOrders and refundedAmount.

## Database impact and rollout

Migration V20__record_manual_order_refunds.sql adds refund tracking columns to pos_order and payment with defaults that preserve existing rows. It adds checks for valid order and payment refund state. No existing payment, receipt, or order rows are rewritten or deleted.

The migration is additive and works on a fresh database through V20. Testcontainers also exercises a V15 schema upgrade through V20. That upgrade fixture is not a sanitized production snapshot or a populated V19 rollback rehearsal. ALTER TABLE still takes a brief metadata lock. For rollback, deploy the prior application version while retaining V20 columns and refund data; do not drop columns or erase refund evidence. Test the migration duration on a production-like database before release.

## Team handoff

**Frontend team:** the request can optionally include refundConfirmed; paid and partial cancellation must include true only after the manager confirms the manual refund is complete. Read refundStatus, refundedAmount, and orderStatus from order/receipt responses. Display the original receipt snapshot as historical evidence and show cancellation/refund disposition separately. Reason presets from the blueprint can continue to be sent as the existing free-text reason.

**Operations/accounting:** define the hotel procedure for recording proof of an external refund in the existing reference/audit process. This API stores a manager confirmation but cannot independently verify a cash handoff, bank settlement, or card/UPI provider refund.

## Implementation and verification log

| Item | State | Evidence |
|---|---|---|
| Record selected business rule and options | Done | ARCHITECT_DISCUSSION.md, issue BE-D10-REFUND |
| Add distinct order/payment refund state | Verified | Unit tests and HTTP assertions confirm refund state is separate from payment settlement state |
| Add additive V20 schema | Verified in Testcontainers | Full Maven tests migrated a fresh PostgreSQL 18.7 database through V20 and upgraded a V15 schema fixture through V20; production-like data/locking rehearsal remains a release task |
| Require manager confirmation for paid/partial cancellation | Verified | Missing confirmation returns 400 and leaves the order/payment unchanged; cashier receives 403 without mutation; manager-confirmed paid and partial cancellations pass HTTP integration |
| Preserve original payment amounts and mark refunded rows | Verified | HTTP integration checks the original payment amount/reference remain stored while payment/order refund state and confirmation time are persisted |
| Return cancellation/refund fields on orders and receipts | Verified | HTTP integration retrieves the unchanged receipt snapshot alongside current CANCELLED/REFUNDED status |
| Report cancellations/refunds separately from captured sales | Verified | HTTP integration observes 2 cancelled orders and 145.00 refunded while captured total remains 315.00; unit test covers the report fields |
| Add unit and HTTP scenarios | Verified | Full suite rerun 2026-12-02: 145 tests across 28 classes, 0 failures, 0 errors, 0 skipped; Modulith test passed (Maven reported 5m49s) |
| Generate current billing coverage | Verified | JaCoCo 0.8.16: 90.32% lines (728/806), 67.55% branches (229/339), 90.59% methods (231/255), and 98.00% classes (49/50) |
| Verify frontend integration | Handoff open | Frontend source is outside this task scope; request/response changes are documented above |
| Verify manager workflow in the actual frontend and external refund evidence process | Handoff open | UI and hotel accounting procedure require their respective owners |

The backend implementation and automated checks are verified on this branch. The test suite cannot prove that an operator actually transferred money outside URQR; the hotel manager's confirmation is the explicit business control. No frontend source was edited.
