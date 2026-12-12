# Kitchen Item Status Contract

Kitchen progress is stored per line item. Payment and POS order completion remain separate workflows.

## Status lifecycle

| Status | Meaning | Allowed next action |
| --- | --- | --- |
| `QUEUED` | The kitchen received the item; preparation has not started. | Cook: `PREPARING` |
| `PREPARING` | A cook is preparing the item. | Cook: `READY` |
| `READY` | The kitchen finished the item; it is waiting for waiter pickup. | Waiter: `SERVED` |
| `SERVED` | The waiter marked the item delivered to the diner. | Terminal kitchen state |

Updates advance one state at a time. A cook cannot mark an item `SERVED`, and a waiter cannot mark an item `PREPARING` or `READY`.

## Read kitchen and waiter tickets

`GET /api/v1/kitchen/orders` is available to Manager, Cook, and Waiter roles. Each ticket's `items` now includes the persisted `kitchenStatus` and `kitchenUpdatedAt`, in addition to the existing item ID, name, quantity, notes, and add-ons. The item ID is the target for an individual update. The response includes original order lines and later kitchen-round lines.

Example item response:

```json
{
  "id": "order-item-id",
  "name": "Masala Dosa",
  "quantity": 1,
  "notes": null,
  "addons": [],
  "kitchenStatus": "PREPARING",
  "kitchenUpdatedAt": "2026-12-12T06:00:00Z"
}
```

Waiter clients should find individual items whose `kitchenStatus` is `READY`, collect those items, and update only the item they serve. Other lines in the same order keep their own state.

Status is tracked per order line (`order_item` row). If a line has quantity greater than one, that line's units share a state; independent state per physical unit would require splitting the quantity into separate kitchen lines.

## Update one item

`PATCH /api/v1/kitchen/orders/{ticketId}/items/{itemId}/status`

The ticket ID is the `id` of the kitchen ticket returned by the GET endpoint. The item ID is the `id` in that ticket's `items` array.

```json
{ "kitchenStatus": "READY" }
```

The endpoint checks hotel ownership, ticket membership, cancellation state, caller role, and the one-step transition. It emits the existing `KITCHEN_STATUS_CHANGED` event with `ticketId`, `itemId`, `itemKitchenStatus`, the ticket-level `kitchenStatus`, and the order-level `orderKitchenStatus` summary. It returns the ticket with all item states. Invalid or stale transitions return HTTP 409; invalid role transitions return HTTP 403.

The existing `PATCH /api/v1/kitchen/orders/{ticketId}/status` remains available for legacy ticket-level clients. New kitchen and waiter clients should use the item-specific route when changing a single line.

## Order-level summary

The existing order and table summaries continue to expose one kitchen status for compatibility. The summary is the earliest outstanding stage across the order's items (`QUEUED`, then `PREPARING`, then `READY`); it becomes `SERVED` when all kitchen items are served. Use each item's status when deciding what the kitchen should prepare or what the waiter should collect.

The migration backfills existing order lines from their current order status and later-round lines from their current kitchen-ticket status. New order lines and later-round lines start as `QUEUED`.

