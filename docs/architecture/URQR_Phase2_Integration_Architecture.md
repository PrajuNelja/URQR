# URQR Phase 2 Integration Architecture (`v0.2.0`)

> **Owner:** Manasa (`@UI/UX-design`) • **Baseline:** `develop` / `v0.2.0` (`467b72d`)

---

## 1. End-to-End System Architecture

URQR (`v0.2.0`) runs as a modular monolith backend (`urqr-server`, Spring Boot + Spring Modulith) paired with an offline-first React/Vite PWA (`manager-pos`), a Go WebSocket thermal printer bridge (`urqr-bridge`), PostgreSQL 18 with Row-Level Security (RLS) and Flyway `V1–V21`, Redis 8 cache, and Centrifugo v6 real-time pub/sub.

```mermaid
flowchart LR
    POS["Manager POS PWA\n(React 19 + Vite + IndexedDB)\n:4173 / :5173"]
    BRIDGE["urqr-bridge (Go)\nESC/POS WebSocket\nws://127.0.0.1:9101"]
    API["urqr-server (Spring Modulith)\nREST + JWT + RLS\n:8080"]
    PG[("PostgreSQL 18\nFlyway V1-V21\nRLS + outbox_events\n:5434")]
    REDIS[("Redis 8\nMenu Cache\n:6379")]
    CENT["Centrifugo v6\nWS Pub/Sub\n:8000 / :9000"]

    POS -- "HTTPS/REST + Bearer JWT" --> API
    POS -- "WebSocket (Print / F9 / Drawer)" --> BRIDGE
    POS <-- "WebSocket (hotel:{id})" --> CENT
    API -- "HikariCP + app.hotel_id RLS" --> PG
    API <-- "Catalog Cache" --> REDIS
    API -- "Outbox Relay (250ms)" --> CENT
```

---

## 2. Order Billing, Payment & Real-Time Outbox Sequence

```mermaid
sequenceDiagram
    participant Cashier as Cashier (POS PWA)
    participant API as urqr-server (:8080)
    participant DB as PostgreSQL 18 (RLS)
    participant Cent as Centrifugo (:8000)
    participant Bridge as urqr-bridge (:9101)

    Cashier->>API: POST /api/v1/orders (Idempotency-Key)
    API->>DB: INSERT order + items + outbox_events (PENDING)
    API-->>Cashier: 201 Created (orderId, formattedNumber)
    Cashier->>API: POST /api/v1/orders/{id}/pay (CASH / UPI / CARD)
    API->>DB: UPDATE order status=PAID + payment + outbox_events
    API-->>Cashier: 200 OK (ReceiptData)
    Cashier->>Bridge: WS printReceipt (80mm/58mm + openCashDrawer)
    Bridge-->>Cashier: PRINT_OK
    loop Outbox Relay
        API->>DB: Claim PENDING outbox_events
        API->>Cent: Publish order.created / order.paid / order.status_changed
        API->>DB: Mark DELIVERED
        Cent-->>Cashier: Live Dashboard & Multi-Tab Sync
    end
```

---

## 3. Offline Resilience & Deduplication Flow

```mermaid
flowchart TD
    ACT["Cashier Submits Order"] --> NET{"navigator.onLine\n& API Reachable?"}
    NET -- "Yes" --> LIVE["POST /api/v1/orders\nwith Idempotency-Key"]
    NET -- "No" --> IDB["Queue in IndexedDB\n(OfflineOrderQueue)"]
    IDB --> BANNER["NetworkBanner: Offline Buffered"]
    BANNER --> RECONN["Online Event / Heartbeat Recovery"]
    RECONN --> REPLAY["useOfflineOrderReplay\nReplays with Original Idempotency-Key"]
    REPLAY --> LIVE
    LIVE --> DONE["Zero Duplicate Orders\nReceipt & Dashboard Synced"]
```

---

## 4. `v0.2.0` Frontend Component & Route Inventory

| Route | Screen | Key Components & Hooks | Lighthouse (`:4173` Incognito) |
| --- | --- | --- | --- |
| `/login` | Manager Login | `ManagerLogin`, `useHotelProfile`, `PosHeader` | Perf `97` / A11y `100` / BP `96` |
| `/pos/billing` | Billing POS | `PosSidebar`, `BillingReceiptModal`, `useBilling`, `useAutoReceiptPrint`, `useReceiptReprint` (`F9`), `useOfflineOrderReplay`, `NetworkBanner` | Perf `62` / A11y `100` / BP `96` |
| `/pos/dashboard` | Live Dashboard | `Dashboard`, `DashboardOrdersTable`, `DashboardOrderDrawer`, `analyticsSummary`, Centrifugo live sync | Perf `99` / A11y `100` / BP `96` |
| `/pos/menu` | Menu Management | `MenuManagementPage`, `MenuCategoryList`, `CategoryForm`, `MenuItemList`, `ItemForm`, `DietaryFilterDropdown`, `useCatalogSync` | Perf `94` / A11y `100` / BP `96` |

- **Responsive Viewports Verified:** `1366x768` (cashier touch terminal) and `1920x1080` (desktop manager station), zero horizontal overflow (`scrollWidth <= innerWidth`).
- **Thermal Receipt Parity:** `BillingReceiptModal` matches `urqr-bridge` `80mm` (`48` cols) and `58mm` (`32` cols) ESC/POS layouts, with `F9` reprint suppressing `openCashDrawer`.
