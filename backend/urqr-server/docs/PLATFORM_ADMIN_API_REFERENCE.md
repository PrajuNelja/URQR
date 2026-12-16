# Platform Admin API Reference

This reference documents the platform-admin routes currently implemented by `backend/urqr-server`.
The API prefix is `/api/v1`. Send and receive JSON unless an endpoint says otherwise.

## Authentication

Use the platform-admin access token on protected routes:

```http
Authorization: Bearer <accessToken>
Content-Type: application/json
```

Only `/api/v1/platform/auth/login` and `/api/v1/platform/auth/refresh` are called without an access token.
Login is configured with `PLATFORM_ADMIN_USERNAME` and `PLATFORM_ADMIN_PASSWORD`. Configure both; the password must
be at least 8 characters. Refresh tokens are single-use: a successful refresh consumes the submitted refresh token
and returns a replacement pair.

## Login and token refresh

### `POST /api/v1/platform/auth/login`

Request:

```json
{
  "username": "platform-admin@example.com",
  "password": "replace-with-platform-admin-password"
}
```

Success (`200 OK`):

```json
{
  "accessToken": "<jwt>",
  "tokenType": "Bearer",
  "expiresAt": "2026-12-16T12:00:00Z",
  "refreshToken": "<refresh-jwt>",
  "refreshExpiresAt": "2026-12-23T12:00:00Z",
  "username": "platform-admin@example.com",
  "role": "PLATFORM_ADMIN"
}
```

`401` means credentials were invalid. `503` means platform-admin login is not configured.

### `POST /api/v1/platform/auth/refresh`

Request:

```json
{
  "refreshToken": "<refresh-jwt>"
}
```

Success (`200 OK`): the same response shape as login, containing a new access token and a new refresh token.
An invalid, expired, used, or revoked refresh token returns `401 Unauthorized`.

## Hotel provisioning and staff

### `POST /api/v1/platform/hotels`

Creates a hotel, its default `MANAGER`, `CASHIER`, and `COOK` roles, and the initial Manager account in one operation.
The Manager email must be globally unique. `code` is 3–64 letters, digits, underscores, or hyphens; `currency` is
three letters. Manager password length is 8–72 characters and at most 72 UTF-8 bytes.

Request:

```json
{
  "name": "Grand Horizon Hotel",
  "code": "GRAND01",
  "timezone": "Asia/Kolkata",
  "currency": "INR",
  "managerUsername": "manager@grandhorizon.example",
  "managerPassword": "replace-with-manager-password"
}
```

Success (`201 Created`):

```json
{
  "hotelId": "GRAND01",
  "managerUserId": "<staff-user-id>",
  "roleIds": {
    "MANAGER": "<manager-role-id>",
    "CASHIER": "<cashier-role-id>",
    "COOK": "<cook-role-id>"
  }
}
```

An existing hotel code or staff email returns `409 Conflict`; invalid configuration returns `400 Bad Request`.
For legacy clients only, a missing `code` is assigned a generated UUID and becomes the hotel ID.

### `GET /api/v1/platform/hotels`

Query parameters (all optional):

| Parameter | Default | Meaning |
|---|---:|---|
| `search` | none | Matches hotel code or name. |
| `status` | none | `ACTIVE` or `INACTIVE`. |
| `page` | `0` | Zero-based page index; negative values are treated as `0`. |
| `size` | `20` | Page size, bounded to 1–100. |

Success (`200 OK`): a Spring `Page<HotelSummary>`. Example for one result:

```json
{
  "content": [
    {
      "hotelId": "GRAND01",
      "name": "Grand Horizon Hotel",
      "currencyCode": "INR",
      "timezone": "Asia/Kolkata",
      "status": "ACTIVE",
      "createdAt": "2026-12-16T08:00:00Z",
      "activeTableCount": 12,
      "todayOrderCount": 48
    }
  ],
  "pageable": {
    "pageNumber": 0,
    "pageSize": 20,
    "offset": 0,
    "paged": true,
    "unpaged": false,
    "sort": { "empty": true, "sorted": false, "unsorted": true }
  },
  "totalPages": 1,
  "totalElements": 1,
  "last": true,
  "size": 20,
  "number": 0,
  "sort": { "empty": true, "sorted": false, "unsorted": true },
  "numberOfElements": 1,
  "first": true,
  "empty": false
}
```

An unsupported `status` filter returns `400 Bad Request`.

### `PATCH /api/v1/platform/hotels/{hotelId}/status`

Request:

```json
{
  "active": false
}
```

Success (`200 OK`):

```json
{
  "id": "GRAND01",
  "name": "Grand Horizon Hotel",
  "currencyCode": "INR",
  "timezone": "Asia/Kolkata",
  "dayCutoff": "04:00:00",
  "receiptDetails": {},
  "status": "INACTIVE",
  "createdAt": "2026-12-16T08:00:00Z",
  "upiId": null,
  "branding": {
    "matched": true,
    "hotelId": "GRAND01",
    "brand": "GRAND HORIZON HOTEL",
    "headline": "Grand Horizon operations, unified.",
    "description": "Dedicated POS billing, menu control, and live settlements for Grand Horizon Hotel.",
    "highlights": [
      "Property ID: GRAND01",
      "Settlement: INR · Cutoff 04:00",
      "Timezone: Asia/Kolkata"
    ]
  }
}
```

The hotel is returned with its new status. Deactivation also invalidates hotel authorization and revokes hotel tokens.
An unknown hotel ID returns `404 Not Found`.

### `POST /api/v1/platform/hotels/{hotelId}/users`

Creates a hotel-scoped `MANAGER` or `CASHIER` account for an active hotel. Username must be a globally unique email.
Password must be 12–72 characters and at most 72 UTF-8 bytes.

Request:

```json
{
  "username": "cashier@grandhorizon.example",
  "password": "replace-with-staff-password",
  "role": "CASHIER"
}
```

Success (`201 Created`):

```json
{
  "id": "<staff-user-id>",
  "hotelId": "GRAND01",
  "username": "cashier@grandhorizon.example",
  "role": "CASHIER",
  "status": "ACTIVE",
  "createdAt": "2026-12-16T08:15:00Z"
}
```

`role` accepts only `MANAGER` or `CASHIER`. An inactive/missing hotel returns `404`; a duplicate email or
unconfigured hotel role returns `409`; an oversized BCrypt password returns `400`.

## Hotel groups

### `POST /api/v1/platform/hotel-groups`

Request:

```json
{
  "name": "West Region"
}
```

Success (`201 Created`):

```json
{
  "id": "HG-<uuid>",
  "name": "West Region",
  "status": "ACTIVE",
  "hotelCount": 0
}
```

### `GET /api/v1/platform/hotel-groups`

No request body. Success (`200 OK`) returns an array of group responses:

```json
[
  {
    "id": "HG-<uuid>",
    "name": "West Region",
    "status": "ACTIVE",
    "hotelCount": 2
  }
]
```

### `GET /api/v1/platform/hotel-groups/{groupId}/hotels`

Lists the hotels currently linked to a group. No request body.

Success (`200 OK`):

```json
[
  {
    "hotelId": "GRAND01",
    "name": "Grand Horizon Hotel",
    "status": "ACTIVE",
    "currencyCode": "INR",
    "timezone": "Asia/Kolkata"
  }
]
```

An empty array means the group has no linked hotels. An unknown group returns `404 Not Found`.

### `PATCH /api/v1/platform/hotel-groups/{groupId}`

Request:

```json
{
  "status": "SUSPENDED"
}
```

Success (`200 OK`): returns the updated group response (`id`, `name`, `status`, `hotelCount`). `status` accepts
`ACTIVE` or `SUSPENDED`; an unknown group returns `404 Not Found`.

### `POST /api/v1/platform/hotel-groups/{groupId}/hotels/{hotelId}`

Links the hotel to the group. No request body.

Success (`200 OK`):

```json
{
  "groupId": "HG-<uuid>",
  "hotelId": "GRAND01",
  "status": "LINKED"
}
```

Linking the same hotel to the same group again returns `LINKED`. A hotel already linked to another group returns
`409 Conflict`; a missing group or hotel returns `404 Not Found`.

### `DELETE /api/v1/platform/hotel-groups/{groupId}/hotels/{hotelId}`

Unlinks the hotel. No request body. Success is `204 No Content` with an empty response body. A missing group, hotel,
or link returns `404 Not Found`.

## Platform operations

### `GET /api/v1/platform/analytics/overview`

No request body. Returns platform-wide counts for completed and paid orders, active tables, and recently online
bridges (`200 OK`):

```json
{
  "orderCount": 1200,
  "grossSales": 825000.50,
  "activeTables": 86,
  "onlineBridges": 7
}
```

### `GET /api/v1/platform/audit-records`

No request body. Optional query parameters:

| Parameter | Default | Meaning |
|---|---:|---|
| `hotelId` | none | Restrict records to a hotel. |
| `action` | none | Exact action filter. |
| `entityType` | none | Exact entity filter. |
| `from` | none | Inclusive ISO-8601 timestamp, e.g. `2026-12-01T00:00:00Z`. |
| `to` | none | Inclusive ISO-8601 timestamp. |
| `page` | `0` | Zero-based page index; negative values are treated as `0`. |
| `size` | `20` | Page size, bounded to 1–100. |

Success (`200 OK`): a Spring `Page<PlatformAuditDto>`; each item has this shape:

```json
{
  "id": "<audit-id>",
  "hotelId": "GRAND01",
  "userId": "<actor-id>",
  "action": "HOTEL_STATUS_CHANGED",
  "entity": "Hotel",
  "entityId": "GRAND01",
  "oldValue": "ACTIVE",
  "newValue": "INACTIVE",
  "createdAt": "2026-12-16T09:00:00Z"
}
```

The Page wrapper uses the same pagination metadata shape shown for hotel listing. If both `from` and `to` are supplied
and `from` is later than `to`, the endpoint returns `400 Bad Request`.

### `GET /api/v1/platform/telemetry`

No request body. Success (`200 OK`):

```json
{
  "pendingOutbox": 4,
  "failedOutbox": 1,
  "deadLetterOutbox": 2,
  "hotelsOnline": 3,
  "bridgesOnline": 5,
  "bridgesOffline": 1,
  "hotelDevices": [
    {
      "hotelId": "GRAND01",
      "onlineDevices": 3,
      "offlineDevices": 1
    }
  ]
}
```

### `POST /api/v1/platform/outbox/{id}/retry`

`id` is the outbox event UUID. No request body. Only an event in `DEAD` state can be reset for retry.

Success (`200 OK`):

```json
{
  "eventId": "<event-uuid>",
  "hotelId": "GRAND01",
  "state": "PENDING",
  "attempts": 0,
  "nextAttemptAt": "2026-12-16T09:00:00Z"
}
```

An unknown event returns `404 Not Found`; an event that is not dead-lettered returns `409 Conflict`.

## Platform-admin access on shared endpoints

These routes are shared with hotel Managers but have explicit platform-admin access. They are included because the
backend lets a platform admin use them.

### `GET /api/v1/reports/feedback`

No request body. Optional query parameter `hotelId` limits the report to one hotel. A platform admin can omit it to
query all hotels.

Success (`200 OK`):

```json
{
  "totalFeedback": 85,
  "averageRating": 4.62,
  "ratingCounts": {
    "1": 2,
    "2": 3,
    "3": 8,
    "4": 20,
    "5": 52
  },
  "tagCounts": {
    "Fast Service": 30,
    "Great Taste": 27
  },
  "hotelId": null,
  "allHotels": true
}
```

When `hotelId` is specified, `hotelId` is echoed and `allHotels` is `false`.

### `GET /api/v1/devices`

No request body or query parameters. A platform admin receives device heartbeats across hotels (`200 OK`):

```json
[
  {
    "id": "<device-heartbeat-id>",
    "hotelId": "GRAND01",
    "deviceType": "BRIDGE",
    "label": "Kitchen bridge",
    "bridgeOnline": true,
    "appVersion": "1.0.0",
    "lastSeenAt": "2026-12-16T09:00:00Z"
  }
]
```

## Access scope notes

- Protected routes above require the platform-admin bearer token. Hotel-scoped resources remain scoped by the server;
  do not pass a client-supplied actor identity.
- `GET /api/v1/reports/daily-sales` and `GET /api/v1/reports/daily-sales/export` are Manager-only because their
  method-level authorization narrows the controller role. `POST /api/v1/devices/heartbeat` is also unavailable to a
  platform admin; it is for hotel Manager, Cashier, and Cook devices.
- Examples use illustrative IDs, counts, and timestamps. The response property names and DTO shapes follow the
  controller/service records in the current source.
