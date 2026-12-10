# Prajval Overall Backend Tasks - Completion Report

**Updated:** 2026-12-10  
**Repository:** `URQR`  
**Scope:** Backend work associated with the Prajval overall task

## Summary

The backend work adds platform hotel onboarding and status management, hotel tax/receipt/checkout settings, manager dining-table and QR management, kitchen station routing, device heartbeat tracking, and an isolated clean-hotel seed. The related database changes are in Flyway migration `V28__admin_stations_groups_feedback.sql`.

The full backend Maven test suite passed: **221 tests, 0 failures, 0 errors, 0 skipped**. The clean-hotel seed was also run twice inside the PostgreSQL integration-test database and verified to be repeatable without adding duplicate records or orders.

No frontend files were changed. No commit or push was performed.

## Work completed

### Platform hotel onboarding and administration

- Added platform-admin-only hotel endpoints under `/api/v1/platform/hotels`.
- Hotel onboarding creates the hotel, default `MANAGER`, `CASHIER`, and `COOK` roles, and the initial manager account in one transaction.
- The initial manager password is BCrypt-encoded. Request checks cover duplicate hotel codes and usernames, password byte length, and invalid hotel configuration.
- Onboarding records an audit event and returns the created hotel, manager, and role identifiers.
- Hotel listing supports search, status filtering, pagination, and active-table/today-order counts.
- Hotel status changes record an audit event, invalidate cached authorization state, and revoke hotel tokens when a hotel is deactivated.

### Hotel tax, receipt, and checkout settings

- Added manager-only hotel settings read/update routes for CGST, SGST, VAT, receipt header/footer, and self-checkout/counter settings.
- The hotel ID in the path must match the hotel in the authenticated manager's token; a cross-tenant ID returns not found.
- Settings changes are audited.

### Dining-table management and QR links

- Added tenant-scoped table listing and manager-only create, active-status toggle, QR-token rotation, and QR-batch operations.
- Table creation returns a customer QR URL using the live `/h/{hotelCode}/t/{tableCode}?qr_token=...` route.
- Table-code and label inputs are validated. Table operations use the hotel associated with the authenticated user.

### Kitchen station assignments and filtering

- Added a `kitchen_station` value to menu items and staff users. Supported values are `ALL`, `HOT_KITCHEN`, `GRILL`, `BEVERAGES`, and `DESSERTS`; existing records default to `ALL`.
- Staff create/update and menu-item create/update responses carry the station assignment.
- `GET /api/v1/kitchen/orders` accepts an optional `station` filter. Matching tickets include items assigned to that station and items assigned to `ALL`.
- Managers and cooks may read kitchen tickets; only cooks may update kitchen status.

### Device and bridge heartbeat

- Added an authenticated heartbeat endpoint for recording device type, label, bridge-online state, app version, and last-seen time.
- Managers can list their hotel's devices; platform admins can list devices across hotels.
- The new heartbeat table has a per-hotel/device-type/label uniqueness constraint and a hotel/last-seen index.
- Row-level security is enabled and forced on the heartbeat table. Its policy scopes access to the current hotel and permits the explicit platform-admin context.

### Isolated clean-hotel seed

- Added `scripts/seed_clean_hotel.sql` for the separate `PRACLEAN001` development hotel.
- It provisions the hotel, three staff accounts, two menu categories, two menu items assigned to different kitchen stations, and ten dining tables.
- The seed creates no orders and is designed to be repeatable using conflict-safe inserts. It is separate from the existing Grand Horizon data.
- The test report does not reproduce the seed's local-only account credentials.

## API reference

Protected routes require a bearer access token. Role names below refer to the role checks on the controller methods.

- `POST /api/v1/platform/hotels` - platform admin; onboard a hotel and its default staff roles.
- `GET /api/v1/platform/hotels?search=&status=&page=&size=` - platform admin; search and page hotels with counts.
- `PATCH /api/v1/platform/hotels/{hotelId}/status` - platform admin; activate or deactivate a hotel.
- `GET /api/v1/hotel/{id}` and `PATCH /api/v1/hotel/{id}` - manager; read or update tax, receipt, and checkout settings for the current hotel.
- `GET /api/v1/tables` - manager or cashier; list tables for the current hotel.
- `POST /api/v1/tables` - manager; create a table and QR URL.
- `PATCH /api/v1/tables/{id}/status` - manager; activate or deactivate a table.
- `POST /api/v1/tables/{id}/rotate-qr` - manager; rotate a table's QR token.
- `GET /api/v1/tables/qr-batch` - manager; return printable QR paths for the hotel's tables.
- `POST /api/v1/users` and `PATCH /api/v1/users/{id}` - manager; create/update staff, including kitchen station assignments.
- `POST /api/v1/menu/items` and `PATCH /api/v1/menu/items/{id}` - manager; create/update menu items, including kitchen station assignment.
- `GET /api/v1/kitchen/orders?station={station}` - manager or cook; list kitchen orders, optionally filtered by station.
- `PATCH /api/v1/kitchen/orders/{orderId}/status` - cook; update kitchen status.
- `POST /api/v1/devices/heartbeat` - manager, cashier, or cook; record a device heartbeat for the current hotel.
- `GET /api/v1/devices` - manager; list current-hotel device health, or platform admin for platform-wide device health.

## Database changes

Migration `V28__admin_stations_groups_feedback.sql`:

- Creates `hotel_group` and adds nullable `hotel.hotel_group_id` with `ON DELETE SET NULL`.
- Adds constrained station columns to `menu_item` and `staff_user`, defaulting to `ALL` so existing rows retain broad routing.
- Creates `device_heartbeat`, its uniqueness constraint and lookup index, row-level security policy, and application-role grants.

The group table and hotel foreign key provide database-level grouping support. No hotel-group CRUD or assignment HTTP controller was found in the current Java source, so this report does not claim that group management is exposed through the API.

## Verification

- **Full backend Maven suite:** 221 tests passed; 0 failures, 0 errors, 0 skipped. Executed with Java 21 and Maven 3.9.16.
- **Seed repeatability integration test:** `RlsAndAtomicityIntegrationTest.cleanHotelSeedCanRunTwiceWithoutCreatingDuplicatesOrOrders` executes the SQL seed twice and verifies 3 staff, 10 tables, 2 menu items, 2 categories, and 0 orders for `PRACLEAN001`.
- **Tenant isolation:** the persistence integration coverage checks that device heartbeat rows for another hotel are not visible under a hotel-scoped RLS context.
- **Whitespace/conflict check:** `git diff --check` completed cleanly during the implementation verification.

The seed verification used the integration-test PostgreSQL database. It does not claim that the seed was applied to a developer's or production database. No GitHub Actions, deployment, commit, or push is claimed by this report.

## Scope notes

- The migration filename contains `feedback`, but the SQL in it does not create a feedback table, and no feedback route or Java implementation was found in the current backend source. If feedback persistence or API behavior was an explicit checklist item, it remains outside this completed implementation and should not be treated as done.
- Hotel grouping is present at the schema level only; group management endpoints are not included.
- No frontend implementation or frontend verification is included in this backend report.
