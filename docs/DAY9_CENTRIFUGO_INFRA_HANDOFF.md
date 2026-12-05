# Day 9 Morning Infra, Menu Seed & Centrifugo Handoff (`Prajwal-BN`)

**Owner:** Prajwal B N (`@Prajwal-BN`)  
**Recipients:** Nayana (`@Nayana`), Vennela (`@vennela`), Frontend & QA Teams  
**Status:** Verified on `Prajwal-BN` (synced with `develop` at `7b6ae27`)

---

## 1. Docker Stack Health Verification

All core infrastructure services are running and healthy:

| Service | Container | Host Port | Health Status |
|---|---|---|---|
| PostgreSQL 18.7 | `urqr-server-postgres-1` | `127.0.0.1:5434 -> 5432` | Healthy |
| Redis 8.2.11 | `urqr-server-redis-1` | `127.0.0.1:6380 -> 6379` | Healthy |
| Centrifugo v6.10.3 | `urqr-server-centrifugo-1` | `127.0.0.1:8000 -> 8000`, `9000 -> 9000` | Healthy (`GET http://127.0.0.1:9000/health` -> `200 {}`) |

Compose definitions:
- `infrastructure/docker/docker-compose.yml`
- `backend/urqr-server/docker-compose.yaml`

---

## 2. Clean Menu Seed Verification

Verified directly in PostgreSQL (`urqr` database):
- Active `menu_category` rows: **4**
- Available `menu_item` rows: **9**

Pre-QA / Pre-E2E API check command (requires `urqr-server` running on `:8080`):
```bash
node scripts/verify-menu-seed.js
```
This script authenticates against `POST /api/v1/auth/login`, checks `GET /api/v1/menu/categories?activeOnly=false` and `GET /api/v1/menu/items/all`, and exits non-zero if fewer than 1 active category or 1 available item exists.

---

## 3. Historical Sales Immutability Regression

Executed:
```bash
./mvnw.cmd test -Dtest=DailySalesServiceTest
```
Result:
- **Tests run:** `4`, **Failures:** `0`, **Errors:** `0`, **Skipped:** `0` (`BUILD SUCCESS`)
- Confirms historical daily sales totals remain immutable when menu categories or items are edited or deactivated.

---

## 4. Day 10 Centrifugo Handoff (For Vennela)

### WebSocket & API Endpoints
- **Direct Centrifugo WS:** `ws://127.0.0.1:8000/connection/websocket`
- **Frontend Dev Proxy:** `/connection/websocket` (proxied by Vite to Centrifugo `:8000`)
- **Backend Outbox HTTP API:** `CENTRIFUGO_API_URL=http://centrifugo:8000/api` (authenticated via `X-API-Key`)

### Tenant-Scoped Channels (`CentrifugoChannels.java`)
- **Orders Channel:** `hotel:{hotelId}:orders`
- **Catalog Channel:** `hotel:{hotelId}:catalog`

### Namespace Configuration (`infrastructure/docker/centrifugo/config.json`)
The `hotel` namespace is configured with:
- `presence: true`
- `join_leave: true`
- `history_size: 100`
- `history_ttl: "1m"`
- `force_recovery: true`

### Outbox-to-Centrifugo Relay (`CentrifugoPublisher.java`)
- Publishes ordered event batches to Centrifugo `/api/batch` using `idempotency_key: event.eventId().toString()` so retries after a crash never produce duplicate client deliveries.
- Client connection and channel subscription tokens are issued by `GET /api/v1/realtime/token` (`RealtimeTokenController.java`, `MANAGER` and `CASHIER` roles).
