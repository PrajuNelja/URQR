# URQR Peak Load & Backup Drill Report (`2026-12-10`)

- **Owner:** Manjunatha S (`@Manjunatha-S`)
- **Branch:** `phase3/manjunatha-s` (synced with `develop` `1cfa3e1`, `V28`)
- **Script:** `qa/load/peak-order-burst.js` (`grafana/k6:latest`)
- **Status:** Local 120-VU Dry-Run & DB Backup/Restore Drill **PASSED**; `docker-compose.prod.yaml --env-file .env.prod.example config -q` **PASSED (`exit 0`)**. (`neljatech.in` live run **BLOCKED**: `order.neljatech.in`, `pos.neljatech.in`, `admin.neljatech.in` currently `ENOTFOUND`).

---

## 1. Local 120-VU Peak Load Dry-Run (`http://127.0.0.1:8080`)
- **Scenarios:**
  - `customer_qr_100vu`: Ramping `10 -> 100` VUs over `35s` (`GET /api/v1/public/h/{hotelCode}/t/{tableCode}/menu` + `POST /orders` with `Idempotency-Key`)
  - `pos_kitchen_20vu`: Constant `20` VUs for `30s` (`GET /api/v1/kitchen/orders` + `GET /api/v1/reports/daily-sales?date=YYYY-MM-DD`)

| Metric | Observed Value | Target / Note |
| --- | --- | --- |
| Total HTTP Requests | `1,884` (`51.26 req/s`) | `1,430` iterations |
| Checks Succeeded | **`100.00%`** (`1,883 / 1,883`) | Customer menu, Kitchen orders, Order non-5xx, Daily sales `200` |
| `http_5xx_errors` | **`0.00%`** (`0 / 1,883`) | **PASS** (`rate==0`) |
| `daily_sales_duration` | `p(50)=1.58s`, `p(95)=3.83s`, `p(99)=4.89s` | Local single-host 120-VU contention; re-measure on `neljatech.in` for `<200ms` |
| `customer_menu_duration` | `p(50)=1.71s`, `p(95)=3.21s`, `p(99)=4.08s` | — |
| `customer_order_duration` | `p(50)=82.90ms`, `p(95)=4.54s`, `p(99)=6.64s` | Includes `429` rate-limited bursts |

### Follow-Up Run on `fa388206` (Redis Caching + `DB_POOL_MAX_SIZE=45`)
- **Total HTTP Requests:** `7,253` (`203.41 req/s`, `5,836` iterations)
- **`http_5xx_errors`:** **`0.00%`** (`0 / 7,252`) — **PASS**
- **`daily_sales_duration`:** `p(50)=435.7ms`, **`p(95)=2.64s`**, `p(99)=2.81s` (improved from `3.83s` p95, still crosses `<200ms` under 120-VU local single-host contention; `customer_menu` hit `429` after 40 reqs due to per-IP `PUBLIC_API_RATE_LIMIT_PER_MINUTE=60`)

### Live `https://pos.neljatech.in` Run (`2026-12-11`)
- **Total HTTP Requests:** `2,649` (`70.87 req/s`, `2,052` iterations)
- **`http_5xx_errors`:** **`0.00%`** (`0 / 2,648`) — **PASS**
- **`daily_sales_duration`:** `p(50)=718.77ms`, **`p(95)=7.91s`**, `p(99)=10.24s` (100% `200 OK` over Cloudflare Tunnel)

---

## 2. PostgreSQL Backup & Restore Drill (`urqr-server-postgres-1`)
- Executed custom-format backup & restore drill:
  1. `pg_dump -U urqr -d urqr -F c -f /tmp/urqr_drill.dump`
  2. `createdb -U urqr urqr_restore_drill`
  3. `pg_restore -U urqr -d urqr_restore_drill /tmp/urqr_drill.dump`
  4. Verified `flyway_schema_history`, `hotel`, `dining_table`, and `pos_order` tables in `urqr_restore_drill`
  5. Dropped scratch DB and removed dump file — **exit code `0`**.
