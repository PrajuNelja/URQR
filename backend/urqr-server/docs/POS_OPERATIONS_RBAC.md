# POS Operations RBAC

This document records the current access rules for the five POS operations feature groups. Staff endpoints require a valid staff JWT and remain scoped to the JWT's hotel. Customer-facing menu and payment APIs do not grant access to staff operations.

## Chair transfer, merge, and split

| Role | Access |
|---|---|
| Manager | May read chair session state and transfer, merge, or split chairs across the hotel. |
| Waiter | Can inspect assigned chairs, transfer between assigned chairs and split assigned chairs. Can request a merge from an assigned chair. Each other affected Waiter must accept, or a Manager must approve. Unassigned chairs require no additional vote. |
| Cashier | No access. |
| Customer | No access to the staff chair-operation endpoints. A customer may pay an eligible bill group after staff create it. |

The service locks chairs within the authenticated hotel. The requesting Waiter must own at least one selected chair. Other assigned Waiters can accept or reject in their inbox. One rejection stops execution. The requester can escalate to a Manager or withdraw a pending request. The server rechecks current assignments and payment state. Approval grants only the requested merge, without transferring staff assignments.

## Courses

Managers may list and fire courses across their hotel. Waiters may list or fire courses only for orders on active chairs assigned to them. Cashiers and customers cannot use the staff course endpoints.

## Inventory and recipes

Manager only: ingredient reads and creation, stock adjustments, and menu-item/add-on recipe reads and changes. Public menu users may see computed availability but cannot read or change ingredient stock or recipes.

## Cashier shifts and Z reports

Cash sales and cash refunds require an open shift. Only one shift can be open per hotel and drawer code, including case variants. Managers, Cashiers, and Waiters may open and operate their own shifts, record cash movements/refunds, close a shift, and read or export that shift's Z report. Managers may operate or inspect another staff member's shift. Cashiers and Waiters cannot operate another person's shift.

## Refunds and void approvals

- Online full/partial refund requests and refund reconciliation are Manager only.
- Cash refunds are recorded against a cashier shift and follow the shift ownership rules above.
- Manager void PIN setup and issuance of one-time item-void approvals are Manager only.
- Assigned Waiters can cancel queued items or request a Manager void for an unpaid preparing or ready item. The Manager reviews the reason on the order and authorizes that item with a single-use PIN approval. Paid items require the refund workflow.

## RLS boundary

The POS operations tables use forced PostgreSQL RLS keyed by the transaction's `app.hotel_id`; platform administration has the existing explicit bypass. RLS provides hotel isolation. It does not filter rows by assigned Waiter. Waiter-to-chair authorization is enforced separately by the application assignment guard.

## E2E and Swagger coverage

`UrqrServerApplicationTests.chairOperationsAllowManagersAndAssignedWaitersOnlyAndAreSecuredInSwagger` exercises the chair-operation routes over HTTP with disposable PostgreSQL and Redis services. It checks that an assigned Waiter can transfer, merge, and split; a Waiter assigned to different chairs is denied; Cashiers and unauthenticated requests are denied; Managers can operate chairs assigned to another Waiter; and the transfer operation is documented with bearer authentication in OpenAPI. The focused test passed (1/1).

