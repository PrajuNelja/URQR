# Waiter floor screen update

## UI changes

- Removed the global `Menu / KOT` header shortcut. The existing table detail
  flow for adding items remains available.
- Removed the manual spinning refresh control. Live query polling and
  realtime-triggered query invalidation remain active.
- Reworked the mobile bottom navigation to use compact `Tables`, `Ready`, and
  `Calls` labels with separate counts. Full labels remain visible on wider
  screens. The three tabs keep their existing behavior and test IDs.
- Kept the existing color palette, chime, logout, floor filters, table cards,
  order sheet, ready-item workflow, and customer-call actions.

## Existing backend API mapping

The waiter screen's existing API client uses the following backend contracts:

- `GET /api/v1/tables/live` for the live floor summary.
- `GET /api/v1/kitchen/orders` for waiter-scoped kitchen tickets.
- `PATCH /api/v1/kitchen/orders/{ticketId}/items/{itemId}/status` with
  `{"kitchenStatus":"SERVED"}` for serving an individual ready item.
- `GET /api/v1/waiter/customer-calls` and
  `PATCH /api/v1/waiter/customer-calls/{requestId}/attend` for customer calls.
- Existing waiter order and payment routes remain unchanged.

## Backend contract note

In the current source, `GET /api/v1/tables/live` is authorized only for
`MANAGER` and `CASHIER`, while `GET /api/v1/chairs/assigned` is the
waiter-authorized assignment route. The floor screen still consumes
`/tables/live`; a waiter-scoped live-floor response is needed to reconcile the
source contract with this table-oriented screen. No backend contract was
changed as part of the UI work.

## Local run check (2026-12-15)

- The running API container returned 200 for health and Swagger. A verified
  local WAITER login received 200 from `/tables/live` (8 rows),
  `/kitchen/orders` (47 rows), `/waiter/customer-calls` (0 rows), and
  `/menu/items/all` (11 rows).
- That container is older than the current checkout: `/chairs/assigned`
  returned 500 because the route was absent. The current-source Docker rebuild
  then failed compilation in `GuestPaymentSettlementAdapter` and
  `PaymentController` because their `PosOrderService` calls do not match its
  current method signatures. Runtime behavior therefore does not validate the
  current source contract.
- `corepack pnpm@11.28.4 --dir frontend install --frozen-lockfile` restored
  `@sentry/react` without changing the manifest or lockfile. The frontend build
  passed after providing a process-local `NODE_PATH` to the installed Windows
  Rolldown binding, which pnpm had not linked automatically. Vite is running at
  `http://localhost:5173`; its entry point and waiter module both return 200.
- Headless Edge logged into the local WAITER account and checked 360×800,
  820×1180, and 1280×800. All three had no horizontal overflow; mobile showed
  compact tab labels, wider layouts showed full labels, the removed Menu/KOT
  shortcut and refresh button were absent, and the floor loaded 8 tables.
- The focused `WaiterFloorPage.test.tsx` run passed 6 of 7 tests. Its remaining
  test still expects the removed Menu/KOT header button, so that assertion is
  stale. The screen check also logged a refused optional bridge connection to
  `localhost:9101`; waiter table data still loaded from the API.

## QA note

The responsive viewport check passed locally. One component test still needs
its obsolete Menu/KOT-button expectation updated. The current API image/source
mismatch and failed backend source build must be resolved before treating the
full waiter flow as production-verified.
