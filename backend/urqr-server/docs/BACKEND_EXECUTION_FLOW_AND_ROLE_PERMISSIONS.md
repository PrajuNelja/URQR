# URQR Backend Execution Flow, Roles, and Security

**Review date:** 2026-12-21  
**Current local checkout:** branch feature/backend-foundation, commit f7e47963b39da9af2a530bcbbf69358e382f2742  
**Audited integrated source:** origin/feature/backend-foundation, commit 58355beb6dda261b1893b6d132d720292b598e3e (2026-12-21 10:54 +05:30)  
**Older comparison point:** phase3/girish, commit 4a6d5bb7279c52469f587c480e00091c34cd4fe7

> **Branch accuracy:** the local checkout is 1,105 commits behind origin/feature/backend-foundation. The local commit is still the small Spring Boot bootstrap. The later branch contains the full hotel, platform, Property Admin, order, kitchen, payment, and platform operations code described here. This document audits that remote ref; it does not claim that the code is already present in the local checkout or that the service was run during this review.

This guide describes the backend execution path, principal hierarchy, tenant boundaries, permissions, business workflows, database foundation, and source-backed corrections. It is an architecture and workflow guide. The controller source and the running commit's GET /v3/api-docs remain authoritative for request and response schemas.

## 1. Principal hierarchy

The actual owner-level role in the code is PROPERTY_ADMIN. There is no separate OWNER role.

~~~mermaid
flowchart TD
  PA[PLATFORM_ADMIN: global operator] -->|creates and manages| HG[Hotel group]
  HG -->|contains one or more hotels| H[Hotel]
  PA -->|creates account for group| OA[PROPERTY_ADMIN: group owner]
  OA -->|selects one group hotel| M[MANAGER: hotel administrator]
  OA -->|can provision| STAFF[CASHIER / COOK / WAITER]
  M -->|can provision| STAFF
  G[Guest] -->|chair QR plus token| H
  STAFF -->|tenant-scoped APIs| H
~~~

| Principal | Scope | Identity and authority |
|---|---|---|
| PLATFORM_ADMIN | Entire platform | Environment-configured operator account. It owns hotel and group lifecycle, Property Admin accounts, global messages, global analytics, platform audit, telemetry, and platform device inventory. |
| PROPERTY_ADMIN | One hotel group | Separate database account linked to one hotel_group. It can select hotels within that group, manage certain hotel setup and staff, and read group hotel operations. It is not a hotel Manager and has no implicit access outside its group. |
| MANAGER | One hotel | Highest hotel staff role. Runs staff and floor operations, chair provisioning/assignment, orders, cancellations, payments, and hotel reports. |
| CASHIER | One hotel | Order and payment operations, receipt access, table reads, and paid-chair vacate. |
| COOK | One hotel | Kitchen queue and item progress, optionally restricted to a kitchen station. |
| WAITER | One hotel | Assigned-chair service, ready-to-served transitions, waiter calls, and payment collection routes. Source review found assignment enforcement gaps on several waiter endpoints; see Section 11. |
| Guest | One QR session/order capability | No staff role. Public QR token, chair session, and order tracking tokens authorize limited customer operations. |

## 2. Foundation runtime and application boundaries

### 2.1 Runtime and dependencies

The integrated source is a Java 21 Spring Boot service. The backend POM includes Spring MVC, Spring Security resource-server/JWT, Spring Data JPA and JDBC, Redis, validation, Flyway/PostgreSQL, Actuator/Micrometer, Spring Modulith, OpenAPI/Swagger, and Testcontainers support.

At startup the Maven wrapper launches UrqrServerApplication. Spring creates the security chain, controllers, services, repositories, transaction aspects, database and Redis clients, cache configuration, and outbox worker. Flyway applies the versioned PostgreSQL migrations before Hibernate validates the schema. The service listens on API_PORT, default 8080. The context smoke test and ModularityTests exist in the source tree.

### 2.2 Main responsibilities

| Area | Work handled |
|---|---|
| auth | Authentication, hotel and group lifecycle, Property Admin and staff accounts, roles, tenant context, authorization, platform messages, and audit. |
| billing | Menu/catalog, tables and chairs, POS orders, item state, payments, receipts, and transactional outbox writes. |
| customer | Public QR menu/order/tracking, customer service calls, customer payment intents, grouped payment, signed payment webhooks, and feedback. |
| kitchen | Station-aware kitchen ticket reads and persisted order/item state transitions. |
| analytics | Hotel daily sales, CSV reports, feedback reports, and platform analytics. |
| device | Hotel device/bridge heartbeats and hotel/platform inventory. |
| common | Cross-module boundaries, shared payment/realtime interfaces, exception handling, identifiers, persistence support, and response types. |

Spring Modulith expresses module dependencies through package metadata. The realtime token controller in the latest source uses the common WaiterChairSubscriptionProvider interface; ChairService implements that interface. This keeps auth from directly depending on billing and addresses the earlier auth-to-billing dependency concern in the old phase3 snapshot. ModularityTests is present, but this review did not execute it.

### 2.3 Configuration that changes behavior

Defaults below come from application.properties in the audited ref. Deployment values can override them.

| Setting | Default | Effect |
|---|---:|---|
| API_PORT | 8080 | HTTP listener. |
| DB_POOL_MAX_SIZE | 20 | Hikari maximum; production capacity must be tuned against PostgreSQL connection limits and replica count. |
| AUTHORIZATION_CACHE_TTL_SECONDS | 15 | Redis cache for staff role lookup. |
| JWT_TTL_MINUTES | 60 | Access token lifetime, constrained to 1–1440 minutes. |
| Refresh lifetime | 7 days | Refresh tokens are consumed once and replaced on refresh. |
| TABLE_LEVEL_ORDERING_ENABLED | false | Disables legacy table QR menu/order/service-request routes and POS table-code ordering. Physical table records and management APIs remain available. |
| OUTBOX_ENABLED | false | Outbox delivery must be explicitly enabled for deployed realtime delivery. |
| PUBLIC_API_RATE_LIMIT_PER_MINUTE | 60 | Active public per-IP limit in PublicRateLimitFilter. |
| LOGIN_RATE_LIMIT_PER_MINUTE | 15 | Active hotel/platform login limit in PublicRateLimitFilter. Property Admin login is not included in that filter's login-path list. |
| RATE_LIMIT_FAIL_OPEN | false | Redis failure rejects limited requests with 503 by default. |
| RATE_LIMIT_TRUST_FORWARDED_FOR | false | Uses the socket peer by default; if enabled, the first X-Forwarded-For value is trusted. |
| PAYMENT_WEBHOOK_SECRET | unset | Webhook requires at least 32 bytes or returns 503. |
| CORS_ALLOWED_ORIGINS | local and configured NeljaTech origins | Exact origins only; wildcard origins are rejected. X-Tenant-ID and Authorization are allowed headers. |

The configured 60-request public limit is active because PublicRateLimitFilter is explicitly added to the Spring Security filter chain. A separate PublicApiRateLimitFilter with per-IP and per-table settings is disabled and is not added to that chain; its table-specific limit is therefore not active in the audited configuration.

## 3. Request authentication and tenant enforcement

### 3.1 Staff request

1. Staff login verifies the hotel staff account and password.
2. JwtService issues an access token with a hotel_id, uid, role-related identity, token type, and expiry, plus a refresh token.
3. Refresh token IDs are stored in Redis. Refresh consumes the old ID and issues a replacement, so a refresh token cannot be replayed.
4. Each request validates JWT signature, access token type, expiry, and active Redis token state.
5. The converter resolves the staff role from the backend authorization lookup. Role changes invalidate cached authorization; staff suspension revokes the user's sessions.
6. CurrentHotel gets the hotel from the verified token. A caller-provided tenant header cannot replace a staff token's hotel.
7. Transactional methods bind PostgreSQL's app.hotel_id context. Row-Level Security applies an additional tenant boundary on protected tables.

### 3.2 Property Admin request

A Property Admin token deliberately has no hotel_id. It carries uid, principal_type=PROPERTY_ADMIN, and hotel_group_id.

- GET /api/v1/property-admin/hotels uses the group claim and does not need X-Tenant-ID.
- For a hotel-scoped request, the client sends X-Tenant-ID for the selected hotel.
- CurrentHotel validates that the hotel exists in the Property Admin's hotel_group. A hotel in another group returns 403.
- The transaction aspect binds the selected hotel to RLS for that request.
- Hotel selection is a request-scoped choice, not a change to the token's authority. The owner can switch among its group's hotels without receiving a different hotel token.

### 3.3 Platform Admin request

Platform Admin has no hotel_id either. A tenant-specific shared endpoint requires X-Tenant-ID; CurrentHotel then resolves and validates that selected hotel. Platform-only controllers use the platform RLS context. The platform identity is configured through PLATFORM_ADMIN_USERNAME and PLATFORM_ADMIN_PASSWORD rather than a platform-user table.

### 3.4 Public QR request

Public routes use QR capabilities rather than a staff JWT:

- Chair code is the hotel's immutable three-letter prefix, one section letter, and chair number, for example ROYA1.
- The chair QR secret is random. The database stores its hash; the creation or rotation response returns a URL such as /order/ROYA1?t=secret.
- A valid secret or previously established chair session is required for chair menu/session operations. The first customer order can establish an HTTP-only chair session cookie.
- Order tracking tokens authorize customer status, payment, and feedback for an order.
- Order creation and payment intent requests use an Idempotency-Key. Totals and eligibility are calculated on the server.

## 4. Platform Admin flow

### 4.1 Hotel groups and hotel setup

1. Sign in through POST /api/v1/platform/auth/login; refresh through POST /api/v1/platform/auth/refresh.
2. Create and list groups through /api/v1/platform/hotel-groups.
3. Link a hotel to a group with POST /api/v1/platform/hotel-groups/{groupId}/hotels/{hotelId}; unlink with DELETE on the same path. A hotel can belong to at most one group at a time.
4. Create a hotel through POST /api/v1/platform/hotels. This is transactional: it creates the hotel, MANAGER/CASHIER/COOK role rows, and the initial Manager account. WAITER is not in this default role set; it can be created later by the Manager or Property Admin.
5. Platform Admin can create hotel-scoped Manager or Cashier accounts at POST /api/v1/platform/hotels/{hotelId}/users.
6. Hotel access changes through PATCH /api/v1/platform/hotels/{hotelId}/status. Deactivation revokes the hotel's staff tokens and invalidates role cache after commit.

### 4.2 Property Admin account lifecycle

Platform Admin creates and manages the hotel-group owner under /api/v1/platform/hotel-groups/{groupId}/admins:

- POST creates an account only for an existing ACTIVE group.
- GET lists Property Admin accounts for the group.
- PATCH /{adminId}/status activates or suspends the account. Suspension revokes all indexed owner sessions.
- PATCH /{adminId}/password resets its password and revokes all owner sessions.
- There is no delete endpoint; account access is suspended.

The Property Admin account is stored in property_admin, not staff_user. Passwords are BCrypt-hashed. The account has a globally unique username, a hotel_group_id, optional full name/email, ACTIVE or SUSPENDED state, created_by, and timestamps.

### 4.3 Manual renewal and platform messages

There is no subscription ledger, package entitlement, expiry scheduler, invoice, or automatic renewal detector in this backend.

- A Platform Admin may send GENERAL, SUBSCRIPTION, FESTIVAL, or OFFER messages at POST /api/v1/platform/messages.
- A subscription reminder must target exactly one hotel and supply a future renewBy and validUntil at or after renewBy. Other categories cannot have renewBy.
- A new message resolves the previous unresolved message for the same hotel/category as SUPERSEDED.
- Only a Manager can use GET /api/v1/hotel/messages and PATCH /api/v1/hotel/messages/{messageId}/read. Property Admin is excluded from this inbox.
- Platform Admin can review messages and recipient counts with GET /api/v1/platform/messages and per-hotel message state with GET /api/v1/platform/messages/hotels/{hotelId}.
- After off-platform renewal is confirmed, POST /api/v1/platform/hotels/{hotelId}/renewal-confirmation activates the hotel and resolves outstanding subscription messages. Reactivating through status also clears subscription messages.
- Sending a reminder does not deactivate a hotel. Platform Admin controls the message end time and must manually change hotel status if access should be paused.

### 4.4 Platform oversight

The platform control plane includes:

| Capability | Endpoint family |
|---|---|
| Global analytics | GET /api/v1/platform/analytics/overview and /api/v1/platform/analytics/hotels/{hotelId} |
| Platform audit | GET /api/v1/platform/audit-records |
| Outbox telemetry and retry | GET /api/v1/platform/telemetry and POST /api/v1/platform/outbox/{id}/retry |
| Device inventory | GET /api/v1/devices |
| Cross-hotel feedback | GET /api/v1/reports/feedback |
| Hotel/group provisioning | /api/v1/platform/hotels and /api/v1/platform/hotel-groups |

These routes do not turn a Platform Admin into hotel staff. Where a shared hotel endpoint permits Platform Admin, tenant-specific access still requires the platform tenant selection.

## 5. Property Admin (group owner) flow

This is the owner layer missing from the earlier document.

### 5.1 Authentication and hotel selection

1. Platform Admin creates the account for an active hotel group.
2. The owner signs in with POST /api/v1/property-admin/auth/login using username or email and password. The response includes access and refresh tokens, the PROPERTY_ADMIN role, hotelGroupId, and the group's hotel summaries.
3. The owner calls GET /api/v1/property-admin/hotels to refresh the list. This call does not need X-Tenant-ID.
4. For all selected-hotel routes, the owner sends X-Tenant-ID. GET /api/v1/property-admin/roles returns role rows for that selected hotel.
5. Owner refresh/logout endpoints are POST /api/v1/property-admin/auth/refresh and POST /api/v1/property-admin/auth/logout. Logout supports revoking the current session or all owner sessions.

### 5.2 Owner capabilities in the audited source

With a valid group membership and selected X-Tenant-ID, Property Admin can:

- Create/list/update supported staff roles through /api/v1/roles and create/list/get/update/suspend hotel staff through /api/v1/users.
- Create or assign MANAGER, CASHIER, COOK, and WAITER. A Manager can create/assign only COOK and WAITER.
- Read hotel details and settings; update general hotel fields and tax, receipt, and checkout settings.
- Create/update/delete menu categories and items, manage add-ons, change item availability, and read catalog data.
- Read and manage physical tables and table QR data.
- Read the hotel order list, daily sales and CSV export, feedback, hotel audit records, and hotel device health.

### 5.3 Owner boundaries

Property Admin is not allowed by the audited routes to create/modify POS orders, record payments, cancel orders, operate the kitchen, call the waiter realtime token endpoint, access receipts, read waiter chair assignments, or create/assign/rotate chairs. Chair-code setup is Manager-only. The owner can prepare other hotel resources but chair code, chair creation, and assignment currently require a Manager. If the intended owner workflow is full hotel onboarding without Manager assistance, this is a capability gap to resolve deliberately.

The owner also does not receive the Manager-only Platform Admin message inbox. Platform Admin remains the only sender; only Managers are recipients in the current hotel message API.

## 6. Hotel operations from setup through settlement

### 6.1 Hotel settings, menu, and stations

Property Admin or Platform Admin can update hotel details and hotel settings. The settings object contains CGST/SGST/VAT rates, receipt header/footer, selfCheckoutEnabled, and payAtCounterEnabled. The tax patch can include applyToAllItems; when true, the service updates existing menu-item tax rates and publishes a catalog invalidation event. New order lines store calculated tax amounts, so later menu tax changes do not rewrite historical order snapshots.

Menu category/item and add-on endpoints are hotel-scoped. Item availability can also be changed by a Cook. Staff-user records have kitchenStation; the accepted values are ALL, HOT_KITCHEN, GRILL, BEVERAGES, and DESSERTS. A Cook with a named station can only list/update compatible items; station checks also run when changing order/item state. An ALL cook is not station-restricted.

### 6.2 Tables, chairs, QR, and waiter assignment

- Manager sets a unique three-letter hotel chair code once. It is immutable after first assignment.
- Manager bulk-creates chairs by section and numeric range; a request is limited to 500 chairs.
- Each chair code follows [three-letter hotel code][section letter][chair number]. Manager can rotate its QR secret and assign/unassign a Waiter individually or by range.
- A chair can have one assigned waiter at a time. Waiter chair reads and kitchen item serving are restricted to that assignment.
- Changing a Waiter's role or suspending the Waiter unassigns the chairs through a database trigger; existing orders remain.
- Chair lock reset and vacate have separate role/state rules. The latest branch permits Manager and Cashier as well as Waiter to vacate a settled chair.
- The customer chair session can be reset by Manager or Waiter. Current source permits Waiter reset/vacate when the chair is unassigned because the service rejects a different assigned waiter but does not require that an assignment exists. This is included in the findings below.

**Important physical layout detail:** V40__detach_chairs_from_tables.sql removes dining_table_id from dining_chair. In the audited backend, chairs are independent ordering locations; the database does not represent one physical table with multiple chairs. Historical table rows and table-level order support are retained. The table-ordering feature flag is off by default. If the product requires a table containing multiple chair-level ordering locations, the relation must be reintroduced as optional metadata without moving order ownership or waiter assignment away from the chair.

### 6.3 Order creation and the persisted kitchen workflow

1. Guest uses chair QR; Waiter may create a POS order for an assigned chair. Manager/Cashier can create supported POS order types. A dine-in POS order needs a chair while table ordering is disabled.
2. The server validates active chair, guest chair secret/session, waiter assignment where order creation is performed by Waiter, item availability, add-ons, price, tax, and idempotency.
3. Every order item starts QUEUED. Item status persists independently: QUEUED -> PREPARING -> READY -> SERVED, or CANCELLED. The order-level kitchen state is an aggregate for display and is not a replacement for per-item state.
4. Cook advances items from QUEUED to PREPARING to READY; assigned kitchen stations are checked. Waiter advances an assigned READY item to SERVED. Waiter cannot use order-level kitchen transitions.
5. Customer status and kitchen responses read persisted item states. Kitchen READY does not mean customer SERVED; the waiter transition is the serving event.

### 6.4 Item and order cancellation

The service locks the order and affected item during cancellation; kitchen updates also lock the order/item. This serializes a waiter cancellation racing a kitchen PREPARING transition.

Current business rules in PosOrderService:

- Waiter item cancellation requires an OPEN, unpaid order, a reason, and item state QUEUED. A served item cannot be cancelled.
- Manager item cancellation is allowed for an unpaid open order before SERVED, with a reason. Although a prior task described Manager cancellation at any status, current service rejects SERVED items and rejects items whose add-on quantities were already SERVED.
- Waiter whole-order cancellation requires an open, unpaid order and every active item still QUEUED.
- Manager cancellation of a paid order requires appropriate refund confirmation; online gateway captures must be refunded through the gateway first.
- Cancelled lines are excluded from order totals and item payment allocations.
- The order_item row stores cancellation reason and timestamp. The audit record stores the actor, prior item status, and resulting cancelled status/reason.

**Authorization gap:** the Waiter item and whole-order cancellation service paths do not verify the order chair is assigned to the caller. The controller authorizes the WAITER role but does not call the existing assertOrderAccess helper for these mutations. State checks are present; assignment checks are not. See Section 11.

### 6.5 Payment and receipt

- Staff full/partial payment: POST /api/v1/orders/{orderId}/payments.
- Staff selected-item payment: POST /api/v1/orders/{orderId}/payments/items. The service calculates the combined line balance; it rejects cancelled or already-paid items and creates payment_item_allocation rows.
- Staff payment roles include Manager, Cashier, and Waiter. Dine-in payment requires the order's kitchen state to be SERVED. Payment is saved transactionally and order payment state becomes UNPAID, PARTIAL, or PAID.
- Guest single-order intent: POST /api/v1/public/orders/{orderId}/payment-intent, with tracking token and Idempotency-Key.
- Guest grouped intent: POST /api/v1/public/orders/group-payment-intent accepts 2-20 distinct order IDs and tracking tokens plus method. Server validates every token, single hotel, same chair or same legacy table, open/unpaid/customer-accessible/served orders, and amount. It persists the group and membership; client amount is not trusted.
- UPI/CARD grouped intents create one provider payment link; status polling uses an included order's tracking token. Signed payment webhook settles group members within the same database flow. Duplicate capture is idempotent.
- CASH grouped intent remains AWAITING_CASH until a staff caller confirms at POST /api/v1/orders/group-payment-intents/{intentId}/cash-confirmation. The server uses the persisted amount and included member orders.
- Webhook: POST /api/v1/webhooks/payments, HMAC-SHA256 on the exact raw JSON body, normally X-Razorpay-Signature, with X-Webhook-Signature legacy support. PAYMENT_WEBHOOK_SECRET must contain at least 32 bytes.
- Receipts are generated from stored order/payment values and receipt settings. Receipt endpoints are Manager/Cashier-only.

**Checkout setting detail:** selfCheckoutEnabled defaults false and is enforced by the public single and grouped payment-intent services. payAtCounterEnabled defaults true and is returned in customer order status, but the backend does not otherwise enforce it in payment routes. Decide whether it is only a UI hint or a server-side payment restriction.

### 6.6 Customer service calls and feedback

Guests can create chair calls and poll their own request status with the chair capability. Staff use GET /api/v1/waiter/customer-calls and PATCH /api/v1/waiter/customer-calls/{requestId}/attend. Feedback is tied to an order/tracking token and upserted by order; the customer order response includes saved rating/tags and receipt/checkout fields.

**Authorization gap:** the staff call list returns every open hotel call to a Waiter and the attend action checks only hotel and request ID. It does not restrict a Waiter to assigned chairs. This conflicts with chair-only waiter access if that is the intended rule.

### 6.7 Reporting and realtime

Daily sales and CSV export are available to Manager, Property Admin, and Platform Admin with a selected hotel. Feedback is hotel-scoped for Manager/Property Admin; Platform Admin can query one hotel or aggregate all. Hotel audit routes are scoped by CurrentHotel. Platform audit and telemetry routes are Platform Admin-only.

Hotel outbox events are recorded with business changes. When the worker is enabled, it sends realtime events to Centrifugo and retries failures. Outbox delivery defaults off. A service can commit an order/payment while delivery awaits an enabled worker and healthy downstream configuration.

## 7. Permission summary

All rows are also constrained by tenant scope and service state rules. A role grant does not bypass order state, chair assignment, or payment validation.

| Capability | PLATFORM_ADMIN | PROPERTY_ADMIN | MANAGER | CASHIER | COOK | WAITER | Guest |
|---|---:|---:|---:|---:|---:|---:|---:|
| Platform hotel/group lifecycle | Yes | No | No | No | No | No | No |
| Create/suspend/reset Property Admin | Yes | No | No | No | No | No | No |
| Hotel group hotel list | No | Own group | No | No | No | No | No |
| Create hotel staff roles/users | Supported roles | All supported roles in own group | COOK/WAITER | No | No | No | No |
| Hotel details and tax/receipt/checkout setup | Selected hotel | Selected group hotel | Read; chair code set | Read | No | No | Public response fields |
| Menu read | Selected hotel | Selected hotel | Yes | Yes | Yes | Yes | Public menu |
| Menu authoring/add-ons | Selected hotel | Selected hotel | Yes | No | Availability only | No | No |
| Table management | Selected hotel | Selected hotel | Yes | No | No | No | Legacy QR only when enabled |
| Chair provisioning/assignment | No | No | Yes | No | No | Assigned-chair reads only | Chair QR capability |
| Order creation/edit | No | No | Yes | Yes | No | Assigned chair | Public chair order |
| Order list | Selected hotel | Selected hotel | Yes | Yes | No | Assigned scope | Own tracking token |
| Order detail/bill read | Selected hotel only where route permits | No explicit detail route | Yes | Yes | No | Assigned scope | Own tracking token |
| Kitchen read | No | No | Yes | No | Yes, station-limited | Assigned chairs | Sanitized status |
| Kitchen item transitions | No | No | No | No | QUEUED -> PREPARING -> READY | Assigned READY -> SERVED | No |
| Order/item cancellation | No | No | Yes | No | No | Queued-only by state; assignment gap exists | No |
| Staff payment | No | No | Yes | Yes | No | Yes; assignment gap exists | No |
| Guest payment intent | No | No | No | No | No | No | Eligible tracked order |
| Hotel reports/audit | Global routes | Selected group hotel | Own hotel | No daily sales | No | No | No |
| Realtime staff token | No | No | Yes | Yes | Yes | Yes | Public tracked-order token |

Notable route narrowing:

- OrderController class-level operations allow Manager/Cashier/Waiter. Its order-list method separately adds Property Admin/Platform Admin, while single-order get, patch, and bill do not.
- StaffUserController and RoleController admit Platform Admin/Property Admin/Manager at the class level, then enforce which roles each principal can create or assign.
- Chair provisioning and assignment remain Manager-only even though Property Admin can provision all supported staff roles.
- ReceiptController is Manager/Cashier-only.
- Kitchen role grants exclude Property Admin and Platform Admin.
- The public customer routes use QR/session/tracking capabilities, not staff roles.

## 8. Endpoint family map

This is a navigation list, not a duplicate schema. See live OpenAPI and the feature contracts for DTO details.

| Area | Main paths |
|---|---|
| Staff auth | /api/v1/auth/login, /refresh, /logout, /branding |
| Platform auth | /api/v1/platform/auth/login, /refresh |
| Property Admin auth | /api/v1/property-admin/auth/login, /refresh, /logout |
| Property Admin portal | /api/v1/property-admin/hotels, /api/v1/property-admin/roles |
| Platform hotels | /api/v1/platform/hotels, /{hotelId}/status, /{hotelId}/renewal-confirmation, /{hotelId}/users |
| Platform groups | /api/v1/platform/hotel-groups, /{groupId}/hotels, /{groupId}/hotels/{hotelId} |
| Property Admin accounts | /api/v1/platform/hotel-groups/{groupId}/admins and /{adminId}/status or /{adminId}/password |
| Platform messages | /api/v1/platform/messages and /hotels/{hotelId}; Manager inbox at /api/v1/hotel/messages |
| Staff and roles | /api/v1/users/**, /api/v1/roles/** |
| Hotel configuration | /api/v1/hotel, /api/v1/hotel/chair-code, /api/v1/hotel/{id} |
| Catalog | /api/v1/menu/categories/**, /api/v1/menu/items/** |
| Tables/chairs | /api/v1/tables/**, /api/v1/chairs/** |
| POS order/payment | /api/v1/orders/**, /api/v1/orders/{orderId}/payments/**, /api/v1/receipts/** |
| Kitchen | /api/v1/kitchen/orders/** |
| Guest QR | /api/v1/public/c/{chairCode}/**, /api/v1/public/orders/**; table QR route families are feature-gated |
| Payment webhook | POST /api/v1/webhooks/payments |
| Guest calls/waiter queue | /api/v1/public/c/{chairCode}/service-requests and /api/v1/waiter/customer-calls/** |
| Reports/audit/device | /api/v1/reports/**, /api/v1/audit/**, /api/v1/audit-records, /api/v1/devices/** |
| Realtime | /api/v1/realtime/token, /api/v1/public/realtime/token |
| Platform operations | /api/v1/platform/analytics/**, /api/v1/platform/audit-records, /api/v1/platform/telemetry, /api/v1/platform/outbox/{id}/retry |

## 9. Database, audit, and reliability foundation

| Data | Main persisted records or constraint |
|---|---|
| Hotel ownership | hotel_group; hotel.hotel_group_id; property_admin linked by hotel_group_id. HotelGroupService rejects linking a hotel that already belongs to a different group. |
| Owner identity | property_admin with unique username, group FK, BCrypt hash, status, creator, and timestamps. V49__property_admin.sql creates it and grants app access. |
| Staff | staff_user and hotel-scoped role. Role/user changes invalidate Redis authorization; suspension revokes staff tokens. Chair trigger unassigns a Waiter when status or role changes. |
| QR and orders | dining_chair with unique hotel chair code and QR token hash; pos_order; order_item with price/tax snapshots and item kitchen status. |
| Item payments | payment and payment_item_allocation, with hotel-scoped FK constraints and item balance allocations. |
| Grouped customer payment | customer_payment_group and customer_payment_group_order persist one group, its total, provider state, scope, and member orders. A database check requires exactly one group scope: chair or legacy table. |
| Platform communication | platform_message and platform_message_recipient record category, target, validity, read state, and resolution/supersession. |
| Audit and events | audit_record stores staff and non-staff actors; outbox_events stores business events for later realtime delivery. |

Flyway files in the latest ref have one migration per version through V50, including the decimal versions V30.1 and V30.2. The duplicate V42/V43/V45 files found in the older phase3 snapshot have been removed in the audited ref; do not copy the older duplicate-migration warning forward. Flyway out-of-order remains enabled because V29 was introduced after deployments had already applied V30/V31. Any release still needs clean-database and existing-database upgrade verification.

V50__audit_non_staff_actors.sql drops the audit-to-staff foreign key so Property Admin and Platform Admin actions can be recorded. Audit rows remain hotel-scoped, but the actor is currently represented through a string identifier rather than an explicit principal type plus stable actor reference.

## 10. Advantages and design trade-offs

### What the current design gives the product

1. **A real owner layer:** One Property Admin can manage several linked hotels while an X-Tenant-ID membership check keeps every selected-hotel request inside its group.
2. **Separate control and operation:** Platform Admin provisions the system; Property Admin manages group hotels; Manager runs one hotel; Cashier/Cook/Waiter have narrower operational permissions.
3. **Two tenant defenses:** JWT-derived identity and controller/service checks are paired with transaction-bound PostgreSQL RLS for covered tenant data.
4. **Persistent item operations:** Kitchen and serving status are stored per order item, preserving the distinction between kitchen READY and waiter SERVED.
5. **Payment integrity:** Server-calculated order/item/group amounts, row locks, payment allocations, idempotency, signed webhooks, and persisted group membership reduce duplicate or mismatched settlement.
6. **Recoverable realtime:** Transactional outbox can retry delivery separately from the order/payment transaction.
7. **Controlled compatibility:** Physical table data and management survive while table QR ordering stays disabled by default.
8. **Operational controls:** Owner suspension, hotel deactivation, token revocation, audit records, kitchen station limits, receipt settings, and manual renewal provide useful safeguards.

### Costs and limits

- Property Admin introduces a second tenant identity model: hotel-scoped staff carry hotel_id, while group owners need a selected hotel header plus group membership validation.
- The current owner account model is one row per group account, not a richer account/team model. There are no per-user owner scopes or self-service account management.
- The platform administrator is a single environment-configured identity.
- Hotel group suspension and individual hotel deactivation currently have different effects; the group suspension does not suspend child hotel staff sessions.
- Chairs are detached from physical tables, so there is no table-with-many-chairs floor relationship in the current schema.
- Outbox and webhook/realtime health depend on deployment configuration and Redis/PostgreSQL/Centrifugo availability.
- Subscription handling is manual messaging and hotel status, not subscription/package billing.
- Some routes grant WAITER role but do not apply the intended chair-assignment rule, described below.

## 11. Source-backed corrections to prioritize

These findings come from the audited source at 58355be. They are documented here for the backend team; this document did not change source code.

### P0: Enforce waiter assignment on every chair-scoped action

Waiter chair restrictions are not consistently applied outside kitchen item serving and the order read/edit helpers.

- POST /orders/{id}/cancel and POST /orders/{id}/items/{itemId}/cancel delegate to service methods that check state but not assigned_waiter_id.
- PaymentController authorizes Waiter, but PosOrderService.recordPayment and recordItemsPayment do not use callerRole to call assertOrderAccess.
- WaiterPaymentSelectionService receives hotel and order IDs but does not verify waiter assignment.
- Grouped cash confirmation accepts Waiter and settles group members without verifying that each member chair is assigned to that Waiter.
- CustomerServiceRequestService returns all open hotel calls to Waiters and lets a Waiter attend any open request in the hotel.
- ChairService.vacate and resetDeviceLock reject a chair assigned to a different Waiter, but permit a Waiter when the chair is unassigned.

Add one shared service-level assignment guard and call it for all waiter order, item, payment, payment-selection, grouped-cash, call-attend, chair-vacate, and chair-lock actions. A regression suite should cover assigned, unassigned, other-waiter, inactive, table-only, and cross-hotel cases. Keep Manager/Cashier scope separate where those roles are intentionally allowed.

### P1: Include Property Admin credential routes in security helper paths

SecurityConfig permits Property Admin login and refresh, but isCredentialEndpoint lists only hotel and Platform Admin login/refresh. A frontend HTTP client that attaches a stale bearer token to Property Admin login/refresh may have that token parsed before the controller handles the credentials. Add both Property Admin credential paths to the resolver bypass and test requests with no token, a valid token, and an expired token attached.

### P1: Rate-limit Property Admin login and clarify the per-table filter

PublicRateLimitFilter is active in the Spring Security chain, but its login-path list includes only /api/v1/auth/login and /api/v1/platform/auth/login. Property Admin login currently bypasses the configured per-IP login threshold. Add its login route and a dedicated counter dimension. Separately, PublicApiRateLimitFilter's table/IP limit is disabled and not added to the security chain; the general public per-IP limit still applies, but the documented table-specific 30-per-minute limit does not.

If RATE_LIMIT_TRUST_FORWARDED_FOR is enabled, accept forwarded client IP only behind a proxy that strips and writes the header. Add spoofed-header and Redis-outage checks for the deployed topology.

### P1: Make Property Admin email login unambiguous

Property Admin login tries username and then email, but property_admin has a unique constraint only on username. Email is optional and non-unique, while the repository lookup expects one matching account. Duplicate emails across groups can make email login ambiguous. Either add a normalized unique constraint for non-null email or remove email as a login identifier; validate the decision with concurrent and duplicate-email tests.

### P1: Decide group suspension semantics

HotelGroupService marks the group SUSPENDED and revokes Property Admin tokens. It does not mark member hotels INACTIVE or revoke hotel staff tokens. Staff login checks hotel status, not hotel-group status. Thus a suspended group owner is blocked, but staff in an otherwise ACTIVE hotel can continue to log in and operate.

If group suspension is meant as a group-wide access hold, cascade or enforce group status in hotel authentication and revoke member hotel tokens. If it is only an owner-account suspension, use a status name and operator explanation that cannot be mistaken for suspension of all hotels.

### P1: Align chair/table physical layout with the product model

V40 removes the chair-to-table foreign key and table ID. If the product requires one table containing several chair-level QRs, add optional physical-parent metadata and keep orders, assignment, QR validation, payment grouping, and state ownership keyed by chair. Do not re-enable table QR ordering as a side effect. Test customer grouped payments to confirm they cannot mix chair and table scopes.

### P1: Clarify checkout setting enforcement

selfCheckoutEnabled is enforced on customer single and grouped payment intents. payAtCounterEnabled is persisted and included in customer order responses but is not read by backend payment services. Either enforce the setting on the applicable staff/counter route or document it as presentation guidance only.

### P1: Keep Manager cancellation contract aligned with behavior

The service rejects cancellation of SERVED items even for Manager and also rejects cancellation if associated addon quantities are already SERVED. Keep the API docs and UI consistent with this behavior. If post-service cancellation must be supported, define refund/compensation and audit behavior first.

### P2: Expand Property Admin onboarding if it should be self-service

Property Admin can create all supported staff roles and users, edit hotel/tax/receipt/checkout settings, maintain menu, and manage tables. It cannot set the immutable chair prefix or create/assign/rotate chairs; those endpoints are Manager-only. Decide whether that separation is intentional. If owners should onboard a hotel before a Manager logs in, add group-validated Property Admin chair setup, with audit and role tests.

### P2: Add explicit actor type for audit records

V50 drops the staff-user foreign key to permit Platform Admin and Property Admin activity in hotel audit. Add principal_type and a stable actor ID (or a normalized actor table) so queries and retention do not have to infer whether user_id is a staff, owner, or platform actor. Preserve actor identity in audit exports.

### P2: Strengthen operator identity and subscription model

- Replace the shared environment Platform Admin account with individual platform identities, MFA, scoped permissions, and recovery/rotation controls if multiple operators will use the console.
- If subscription automation is required, add plan, module entitlement, term dates, invoice/payment, grace state, and audited renewal records. The current message renewBy is a reminder deadline only and does not automatically expire access.
- Decide whether Property Admins need self-service password/profile changes or multiple owner accounts per group.

### P2: Protect the migration and module boundaries

- The latest ref has no duplicate migration versions, but out-of-order migrations remain enabled for legacy V29 history. Keep new migrations strictly forward-only and test both empty and upgraded databases.
- Keep auth-to-billing access through shared interfaces. Retain the module verification test and run it in the release gate.
- Add source-to-OpenAPI authorization checks so route matcher, method annotation, service assignment, and role matrix do not drift.
- Verify property_admin tenant isolation explicitly. V49 creates the table and group foreign key but does not enable PostgreSQL RLS on property_admin; account queries are currently constrained in the application layer.

## 12. Test and documentation status

The latest source includes PropertyAdminAuthAndScopeTest, PlatformPropertyAdminControllerTest, StaffUserControllerTest, role/controller tests, kitchen station tests, and ModularityTests. These cover owner token claims, group membership, suspended owner/group login, owner hotel and role listing, account creation/status/password lifecycle, and several role checks.

This review inspected source and test definitions only; no Maven or Docker test suite was executed. The findings in Section 11 require runtime regression coverage before release.

Existing backend docs already cover more focused contracts:

- [Platform Admin API Reference](PLATFORM_ADMIN_API_REFERENCE.md)
- [Chair-Level Ordering API](CHAIR_LEVEL_ORDERING_API.md)
- [Grouped Customer Payments](GROUPED_CUSTOMER_PAYMENTS.md)
- [Kitchen Item Status Contract](KITCHEN_ITEM_STATUS_CONTRACT.md)
- [Platform Hotel Messages API](PLATFORM_HOTEL_MESSAGES_API.md)

At the audited ref, those docs do not mention PROPERTY_ADMIN. This guide records the new owner flow and its current authorization boundaries. For exact DTOs, validation constraints, and HTTP responses, update or consult the generated OpenAPI document for the deployed commit.
