# Platform to Hotel Messages API

Platform administrators can send durable in-app messages to every hotel or a selected set of hotels. Hotel Managers can read and acknowledge messages in their hotel's inbox; they cannot create or send messages. Other hotel roles have no access to the inbox. Clients fetch messages from the inbox when it opens or poll it for updates.

## Authentication and delivery

- Platform send and history endpoints require a `PLATFORM_ADMIN` bearer token.
- Hotel inbox endpoints require a hotel `MANAGER` bearer token and are restricted by PostgreSQL row-level security to that token's hotel.
- Only platform administrators can send. Hotel Managers are read-only recipients; Cashier, Cook, and Waiter roles cannot send or read these messages.
- A message category is one of `GENERAL`, `SUBSCRIPTION`, `FESTIVAL`, or `OFFER`.
- `validUntil` is optional. Expired messages are omitted from the hotel inbox. Omit it for messages that should stay available.
- Messages are plain text; clients should render `body` as text rather than HTML.
- The message is persisted in each recipient hotel's inbox. Delivery is in-app only; it does not send SMS or email.
- `SUBSCRIPTION` messages are manually composed by a platform admin. Automatic expiry reminders require subscription end dates and a scheduler, which are not part of this API.
- Inactive hotels are included in an all-hotels send, but their Managers cannot open the inbox until hotel access is reactivated.

## Send to all hotels

`POST /api/v1/platform/messages`

```json
{
  "subject": "Festival wishes from Nelja Tech",
  "body": "Wishing your team a joyful festival. Contact us to see this month's offers.",
  "category": "FESTIVAL",
  "sendToAll": true,
  "hotelIds": [],
  "validUntil": "2027-01-15T18:30:00Z"
}
```

When `sendToAll` is `true`, `hotelIds` must be omitted or empty. All hotels existing at send time receive a recipient record, including inactive hotels. A response is `201 Created`:

```json
{
  "messageId": "d54a0a32-d8be-47bd-a1f6-78977d6c6049",
  "category": "FESTIVAL",
  "audience": "ALL",
  "recipientCount": 12,
  "createdAt": "2026-12-16T10:00:00Z"
}
```

## Send to selected hotels

Use the same endpoint with `sendToAll: false` and one or more hotel IDs. Duplicate IDs are collapsed; any unknown hotel ID rejects the whole request.

```json
{
  "subject": "Your subscription renewal is coming up",
  "body": "Please contact Nelja Tech before your current access period ends.",
  "category": "SUBSCRIPTION",
  "sendToAll": false,
  "hotelIds": ["GRAINTN0001", "GRAINTN0002"],
  "validUntil": "2027-01-31T18:30:00Z"
}
```

The response has `audience: "SELECTED"` and the number of unique recipients. A request can target up to 500 selected hotels. The subject limit is 160 characters and the body limit is 4,000 characters.

## Platform message history

`GET /api/v1/platform/messages?page=0&size=20`

Returns newest messages first. `size` is bounded to 100.

```json
{
  "items": [
    {
      "messageId": "d54a0a32-d8be-47bd-a1f6-78977d6c6049",
      "subject": "Festival wishes from Nelja Tech",
      "body": "Wishing your team a joyful festival.",
      "category": "FESTIVAL",
      "audience": "ALL",
      "createdBy": "platform-admin",
      "createdAt": "2026-12-16T10:00:00Z",
      "validUntil": "2027-01-15T18:30:00Z",
      "recipientCount": 12,
      "readCount": 7
    }
  ],
  "page": 0,
  "size": 20,
  "total": 1
}
```

## Hotel inbox

`GET /api/v1/hotel/messages?unreadOnly=false&page=0&size=20`

Use `unreadOnly=true` to list unread messages only. The response includes the hotel's current unread count:

```json
{
  "items": [
    {
      "messageId": "d54a0a32-d8be-47bd-a1f6-78977d6c6049",
      "subject": "Festival wishes from Nelja Tech",
      "body": "Wishing your team a joyful festival.",
      "category": "FESTIVAL",
      "createdAt": "2026-12-16T10:00:00Z",
      "validUntil": "2027-01-15T18:30:00Z",
      "readAt": null
    }
  ],
  "page": 0,
  "size": 20,
  "total": 1,
  "unreadCount": 1
}
```

Mark a message read with `PATCH /api/v1/hotel/messages/{messageId}/read`. It is idempotent and returns:

```json
{
  "messageId": "d54a0a32-d8be-47bd-a1f6-78977d6c6049",
  "readAt": "2026-12-16T10:05:00Z"
}
```

The endpoint returns `404` if the message was not sent to the authenticated hotel.
