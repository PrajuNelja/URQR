# URQR Kitchen Display System

This is a standalone React and Vite kitchen display app. It follows the supplied KDS design and calls the URQR backend; it contains no sample order or menu data.

## Folder layout

- Components contains the sign-in card, kitchen header, order lanes, ticket cards, menu availability view, logout dialog, and toast notifications.
- Config contains lane labels, refresh and timer thresholds, theme/session storage keys, and presentation helpers.
- Hooks owns the authenticated session, kitchen board refresh and actions, Centrifugo connection, menu state, and toast lifecycle.
- Services contains the HTTP client and authentication, kitchen, menu, and realtime API calls.
- Types contains the API response types and Zod validation for tickets, menu items, authentication, and realtime credentials.
- Kitchen.tsx joins the application screens and shared state. main.tsx mounts React. styles.css implements the design and tablet/mobile layouts.
- index.html, vite.config.ts, tsconfig.json, and package.json configure the standalone Vite app.
- main.tsx imports the manager POS theme, base, typography, shared components, dashboard, and navigation styles from `frontend/manager-pos/src/Styles`; the KDS colors and focus states use the shared tokens while its lane and ticket layouts remain KDS-specific.

## Run locally

From the repository's frontend directory, run:

    pnpm install
    pnpm --filter kitchen-display-system dev

Open http://localhost:5176. The backend must be running at http://localhost:8080; the development proxy forwards /api/v1 to it and Centrifugo websocket traffic to http://localhost:8000. The proxy uses the backend's default allowed local origin, http://localhost:5173. Sign in with an existing kitchen staff account. There are no default credentials.

For a production bundle:

    pnpm --filter kitchen-display-system build

To serve that bundle locally:

    pnpm --filter kitchen-display-system preview

## Backend integration

- POST /api/v1/auth/login, /auth/refresh, and /auth/logout provide the authenticated session.
- GET /api/v1/kitchen/orders loads active tickets. The board refreshes every 12 seconds and resyncs after kitchen-channel Centrifugo events.
- PATCH /api/v1/kitchen/orders/{ticketId}/items/{itemId}/status advances individual items. A cook controls QUEUED → PREPARING → READY; a waiter can mark a READY item SERVED.
- PATCH /api/v1/kitchen/orders/{ticketId}/status is used for bulk lane actions when all active ticket items are in that lane. Mixed-status tickets use item updates so sibling items stay in their current lanes.
- GET /api/v1/menu/items/all loads menu availability, including unavailable items.
- PATCH /api/v1/menu/items/{id}/availability changes menu availability. The backend authorizes cooks and managers to make this change; other roles can view menu status but cannot change it.
- GET /api/v1/realtime/token supplies authenticated Centrifugo credentials. Cooks and managers subscribe to the kitchen channel; waiters subscribe only to their assigned chair channels. Polling remains active if live updates are unavailable.

Order cards show each lane's matching items, add-ons, item notes, ticket notes, chair/table label, order number, customer, round, and elapsed timer. Cards become amber after 8 minutes and urgent after 15 minutes.
