# Backend Outbox Event Tracking Guide

This guide explains how to tell whether an event was queued, relayed, retried, or permanently failed. The outbox is asynchronous: a committed outbox row proves the event was recorded with the business transaction; a `DELIVERED` row indicates the relay acknowledged publication. It does not prove that a browser/client received or rendered the event.

## Current flow

1. A menu mutation runs in a database transaction.
2. `OutboxWriter` inserts an `outbox_events` row in that same transaction with state `PENDING`, attempts `0`, and a due time. Current menu category/item mutations enqueue `CATALOG_UPDATED`.
3. If the business transaction rolls back, its outbox insert rolls back too. If it commits, the poller can claim the row.
4. The poller claims due `PENDING` events and expired `PROCESSING` leases, marks them `PROCESSING`, increments attempts, and sets a 30-second lease. Claiming uses `SKIP LOCKED` so concurrent pollers do not claim the same row.
5. Successful publication is acknowledged as `DELIVERED`. A failed attempt returns to `PENDING` with exponential retry delay, capped at 300 seconds; after the configured maximum of 10 attempts it becomes `DEAD` and retains `last_error` for diagnosis.

The poller is gated by `app.outbox.enabled=true`; its default scheduling delay is 50 ms. Verify the effective runtime configuration rather than assuming the poller is enabled.

## Track a menu event by event ID

Capture the event UUID returned by the writer in application logs/tracing where available, or find the latest row for the tenant and operation using the query below. The current writer records `aggregate_type`, `aggregate_id`, `event_type`, JSON `payload`, `state`, `attempts`, scheduling/lease fields, error, and delivery timestamps.

### Read-only SQL (tenant-scoped)

Run against the intended database with a read-only role and a tenant ID you are authorized to inspect. The transaction-local setting is needed where row-level security relies on `app.hotel_id`:

```sql
BEGIN READ ONLY;
SELECT set_config('app.hotel_id', '<authorized-hotel-uuid>', true);

SELECT event_id,
       event_type,
       aggregate_type,
       aggregate_id,
       payload,
       state,
       attempts,
       next_attempt_at,
       locked_until,
       last_error,
       created_at,
       delivered_at
FROM outbox_events
WHERE hotel_id = '<authorized-hotel-uuid>'
ORDER BY created_at DESC
LIMIT 50;

COMMIT;
```

For one known event, add `AND event_id = '<event-uuid>'`. Use only a local/test database or an approved read-only operational connection. Never put passwords, access tokens, or production secrets in this guide or in shell history.

## Read the state

| State | Meaning | What to check |
|---|---|---|
| `PENDING` | Queued, waiting for its due time, or scheduled for retry. | `next_attempt_at`, poller enablement, logs, and database connectivity. |
| `PROCESSING` | Claimed under a temporary lease. | `locked_until`; if it expires repeatedly, inspect relay health and publisher timeout/errors. |
| `DELIVERED` | Relay publication was acknowledged and recorded. | Correlate `event_id` with relay logs and the relevant client/channel if end-to-end receipt matters. |
| `DEAD` | Retry limit was reached. | Inspect `last_error`, attempts, publisher health, and payload validity. Follow the approved operational replay procedure; do not edit rows manually. |

Use `event_id` to correlate application logs, outbox state, publisher logs, and client-side diagnostics. Avoid logging or sharing sensitive payload values.

## Menu event details

Current menu category and item mutation paths enqueue `CATALOG_UPDATED` through `OutboxWriter` and request catalog-cache eviction after transaction commit. The observed payload shapes are:

```json
{"categoryId":"<id>","operation":"<operation>","active":true}
```

```json
{"itemId":"<id>","categoryId":"<id>","operation":"<operation>","available":true}
```

The relay maps catalog notifications to the catalog realtime channel; order events use the order channel. Current channel naming observed in the backend is `hotel:{hotelId}:catalog` and `hotel:{hotelId}:orders`. The realtime token endpoint is `/api/v1/realtime/token`. Check the current implementation and runtime configuration before relying on channel names or schemas in another client.

## Four Day 10 event schemas

The database stores uppercase internal `event_type` values. `CentrifugoPublisher` maps the four POS event types below to their lowercase wire names and publishes an envelope containing `eventId`, `hotelId`, `type`, and `payload`.

| Internal outbox type | Public wire type | Channel | Payload emitted by current backend |
|---|---|---|---|
| `ORDER_CREATED` | `order.created` | `hotel:{hotelId}:orders` | `orderId`, `orderNumber`, `grandTotal`, `currency`, `itemCount`, `subtotal`, `discountTotal`, `taxTotal` |
| `ORDER_PAID` | `order.paid` | `hotel:{hotelId}:orders` | `orderId`, `orderNumber`, `grandTotal`, `openCashDrawer`; when payment data exists, also `paymentMethod` and `paymentMethods` |
| `ORDER_STATUS_CHANGED` | `order.status_changed` | `hotel:{hotelId}:orders` | `orderId`, `status`, `reason` for cancellation |
| `CATALOG_UPDATED` | `catalog.updated` | `hotel:{hotelId}:catalog` | Category: `categoryId`, `operation`, `active`. Item: `itemId`, `categoryId`, `operation`, `available`. |

Example public envelope:

```json
{
  "eventId": "<outbox-event-uuid>",
  "hotelId": "<hotel-uuid>",
  "type": "order.paid",
  "payload": {
    "orderId": "<order-id>",
    "orderNumber": "<order-number>",
    "grandTotal": 105.00,
    "paymentMethod": "UPI",
    "paymentMethods": ["UPI"],
    "openCashDrawer": false
  }
}
```

The publisher also maps `ORDER_UPDATED` and `PAYMENT_RECORDED` to `order.updated` and `payment.recorded`. Those are additional event types, outside the four listed in the Day 10 plan. The menu/order code enqueues within the same business transaction; delivery is asynchronous.

### Current test evidence and limits

On 2026-12-02, the full Maven suite passed 145 tests with zero failures, errors, or skips. CentrifugoPublisherTest verifies the four type/channel mappings and event envelope. The Testcontainers integration enqueued ORDER_CREATED, ORDER_PAID, ORDER_STATUS_CHANGED, and CATALOG_UPDATED and observed each reach DELIVERED through the Centrifugo container. Separately, generic outbox latency measurements were 145.258 ms p95 for a 20-event burst and 118.713 ms steady. These are backend relay acknowledgements; they do not prove a browser received or rendered the four events. Application integration also asserts the UPI ORDER_PAID payload. No frontend subscriber or Centrifugo restart drill was run.

## Troubleshooting

- **No row appears:** confirm the business transaction committed, the correct tenant/database is selected, and the mutation path calls `OutboxWriter`. A rollback removes the outbox row with the business change.
- **Rows stay `PENDING`:** check `app.outbox.enabled`, poller scheduling, due time, DB claim errors, and service logs.
- **Rows remain `PROCESSING`:** check lease expiry and publisher timeouts. The lease is temporary; a later poll can reclaim expired work.
- **Rows become `DEAD`:** inspect `last_error` and payload/schema compatibility, then use the team's approved replay procedure. Do not manually change state in a production database.
- **Row is `DELIVERED`, but UI did not update:** verify client subscription, tenant/channel, token permissions, event mapping, and client handling. `DELIVERED` is relay acknowledgement, not UI confirmation.
- **Duplicate notification observed:** consumers should use `event_id` for deduplication where their delivery semantics require it; check whether the publisher/client retries after an acknowledgement timeout.

## Safe verification sequence

1. In a local/test environment, perform one menu change and record its returned entity ID and tenant ID.
2. Query the outbox row and confirm `CATALOG_UPDATED`, expected aggregate/payload, and `PENDING` or a later state.
3. Observe the transition to `DELIVERED`; for a failure-path test, simulate a publisher failure in the test harness and confirm retry/backoff and eventual `DEAD` behavior without manual DB mutation.
4. Verify a subscribed test client receives the notification on the expected tenant channel.
5. Roll back a test mutation and confirm neither its business change nor its outbox event remains committed.

Do not claim end-to-end event delivery based only on a database row or a passing unit test; record the runtime/client evidence separately.
