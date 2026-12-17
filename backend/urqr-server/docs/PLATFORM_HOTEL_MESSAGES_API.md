# Platform to Hotel Messages API

Platform Admins send in-app notices to hotels. Only a hotel's Manager can read or acknowledge them. Cashier, Cook, and Waiter accounts have no inbox access. The inbox is tenant-isolated by row-level security.

## Message lifecycle

- Every message requires `validUntil`, set by the Platform Admin. The message is available from send time until this timestamp and is omitted after it expires.
- Only the newest unresolved message per hotel and category remains current. Sending a newer message of the same category supersedes the previous one for each targeted hotel. Other categories remain current independently.
- `SUBSCRIPTION` reminders must target exactly one hotel and include `renewBy`, an admin-entered renewal/grace deadline. It is not derived from a subscription record; this system has no subscription dates or automatic reminder/deactivation scheduler.
- Sending a subscription reminder does not deactivate the hotel. A Platform Admin manually deactivates it if renewal is still unconfirmed after the deadline.
- After confirming renewal outside the app, use the renewal-confirmation endpoint. It clears current subscription notices and sets the hotel to `ACTIVE`, restoring Manager login if the hotel was deactivated. The normal hotel reactivation action also clears subscription notices.
- General, festival, and offer messages can target all hotels or selected hotels. Inactive hotels may be recipients, but their Managers cannot sign in to view messages until the hotel is reactivated.
- Messages are plain text. The Manager client should fetch unread messages on app open and poll while the app is active, show them, then call the read endpoint after acknowledgement. Delivery is not SMS/email or a real-time push event.

## Send a general, festival, or offer message

`POST /api/v1/platform/messages` (Platform Admin bearer token)

```json
{
  "subject": "Festival wishes from Nelja Tech",
  "body": "Wishing your team a joyful festival.",
  "category": "FESTIVAL",
  "sendToAll": true,
  "hotelIds": [],
  "validUntil": "2027-01-15T18:30:00Z"
}
```

For a selected audience, use `"sendToAll": false` and provide one or more `hotelIds`. Duplicate IDs are collapsed; unknown hotel IDs reject the request. Up to 500 hotels may be selected.

## Send a subscription reminder

Subscription reminders are single-hotel notices. `renewBy` is the manually chosen deadline by which the hotel should renew; `validUntil` is how long the message remains available. The message must remain visible through `renewBy`.

```json
{
  "subject": "Please renew your hotel access",
  "body": "Please contact Nelja Tech to confirm renewal before the grace deadline.",
  "category": "SUBSCRIPTION",
  "sendToAll": false,
  "hotelIds": ["GRAINTN0001"],
  "validUntil": "2027-01-05T18:30:00Z",
  "renewBy": "2027-01-03T18:30:00Z"
}
```

The Platform Admin supplies both timestamps. No automatic expiry calculation or deactivation occurs.

## Send response

The endpoint returns `201 Created`:

```json
{
  "messageId": "d54a0a32-d8be-47bd-a1f6-78977d6c6049",
  "category": "SUBSCRIPTION",
  "audience": "SELECTED",
  "recipientCount": 1,
  "createdAt": "2026-12-16T10:00:00Z",
  "validUntil": "2027-01-05T18:30:00Z",
  "renewBy": "2027-01-03T18:30:00Z"
}
```

Subjects are limited to 160 characters; bodies are limited to 4,000 characters.

## Current notices for a hotel

`GET /api/v1/platform/messages/hotels/{hotelId}` (Platform Admin bearer token)

Returns only that hotel's current, unexpired, unresolved messages. Each entry includes `readAt`, `validUntil`, and (for subscription reminders) `renewBy`. The Hotels panel uses this to show the notice and deadline to the Platform Admin.

## Confirm renewal and restore access

`POST /api/v1/platform/hotels/{hotelId}/renewal-confirmation` (Platform Admin bearer token)

Call only after confirming renewal outside this application. It clears unresolved `SUBSCRIPTION` notices, sets the hotel status to `ACTIVE`, invalidates cached authorization, and returns:

```json
{
  "hotelId": "GRAINTN0001",
  "status": "ACTIVE",
  "clearedSubscriptionNotices": 1,
  "confirmedAt": "2026-12-16T10:05:00Z"
}
```

The request does not extend a plan or record payment because no subscription/billing entity exists. The existing `PATCH /api/v1/platform/hotels/{hotelId}/status` remains the manual activate/deactivate control; reactivating also clears subscription notices.

## Platform message history

`GET /api/v1/platform/messages?page=0&size=20` returns newest sent messages first. `size` is bounded to 100. Records include `validUntil`, `renewBy`, recipient/read/resolved counts.

## Manager inbox

`GET /api/v1/hotel/messages?unreadOnly=true&page=0&size=20` (hotel Manager bearer token)

Returns only the hotel's current, unexpired, unresolved messages. With `unreadOnly=true`, read messages are excluded. The response includes `unreadCount`. Other hotel roles are denied.

`PATCH /api/v1/hotel/messages/{messageId}/read` marks an active message read idempotently. It returns `404` if the message is not addressed to the hotel or is expired/resolved. The Manager client should poll `unreadOnly=true` while open; this API does not publish realtime message events.