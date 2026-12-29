# URQR — Bharath Phase 2 Verification & Phase 3 Kickoff Report

**Date:** 2026-12-08  
**Owner:** Bharath (`@Bharath`)  
**Branches Verified:**
- `Bharath` (`3499d84`, synced with `origin/Bharath` and `origin/develop` `1b4b435` / `v0.3.0`)
- `phase3/bharath` (branched cleanly from `origin/develop` at `1b4b435` / `v0.3.0`; local-only, not pushed)

---

## 1. Phase 2 Live `urqr-bridge`, `:4173` Preview, and `k6` Final Check (on `1b4b435`)

### 1.1 `urqr-bridge` Daemon & ESC/POS Simulator Verification
- **Virtual Printer Simulator (`qa/printer-simulator/printer.py`):** Listening on `127.0.0.1:9100`.
- **Go Hardware Bridge (`backend/urqr-bridge`):**
  - `GET http://127.0.0.1:9090/health` → `{"status":"UP","service":"urqr-bridge"}`
  - `GET http://127.0.0.1:9090/ready` → `{"status":"READY"}`
  - `GET http://127.0.0.1:9090/status` → `{"service":"urqr-bridge","httpPort":"9090","wsPort":"9101","printerTarget":"127.0.0.1:9100"}`
  - `ws://localhost:9101/ws` handshake & heartbeat:
    - Initial status event: `{"event":"printer_status","status":"PRINTER_READY","message":"Connected to URQR Bridge"}`
    - `{"action":"ping"}` → `{"event":"pong","status":"PRINTER_READY"}`
  - Live WebSocket print dispatch (`QA-BRIDGE-CHECK-1`) → `{"success":true,"orderId":"QA-BRIDGE-CHECK-1","status":"PRINTER_READY","message":"Receipt printed successfully (864 bytes)"}`.

### 1.2 Production Preview (`:4173`) + Live Backend (`:8080`) Verification
- Built production bundle via `pnpm --dir frontend run build` (`3,055` modules, `VitePWA` service worker `dist/sw.js` with `44` precache entries).
- Verified `http://localhost:4173` against live Docker Compose backend (`urqr-server` on `:8080`, Postgres `5433` Flyway `v22`, Redis `6379`, Centrifugo `8000`):
  - `tests/pos-viewport.spec.ts` (`POS-Counter-1366x768`): **1/1 passed**
  - `tests/screen1-login.spec.ts` (`POS-Counter-1366x768`): **4/4 passed**
  - `tests/screen2-billing.spec.ts` (`POS-Counter-1366x768`): **4/4 passed**

### 1.3 Live 50-VU `k6` Centrifugo + Backend Sanity (`v0.3.0`)
Executed:
```powershell
$env:K6_LIVE_BACKEND="true"
k6 run qa/k6-tests/day10-centrifugo-50vu.js
```

| Metric / Threshold | Target | Measured Result | Status |
|---|---|---|---|
| `checks_succeeded` | 100% | `3,585 / 3,585` (`100.00%`) | **PASS** |
| `http_req_failed` | `< 1%` | `0.00%` (`0 / 3,585`) | **PASS** |
| `http_req_duration p(95)` | `< 300ms` | `82.22ms` (`avg 22.44ms`) | **PASS** |
| `daily_sales_duration p(95)` | `< 250ms` | `100.05ms` (`avg 28.99ms`) | **PASS** |
| `realtime_token_duration p(95)` | `< 500ms` | `40.87ms` (`avg 15.18ms`) | **PASS** |
| `ws_connecting p(95)` | `< 500ms` | `17.78ms` (`avg 5.27ms`, `1,792` sessions) | **PASS** |
| `ws_session_duration p(95)` | — | `321.27ms` (`avg 306.46ms`) | **PASS** |

---

## 2. Phase 3 Kickoff Implementation (`phase3/bharath` from `1b4b435`)

Implemented an independent ESC/POS **Table QR Sticker Print Template** in `backend/urqr-bridge` with zero dependencies on Frontend, Backend, Design, or QA.

### 2.1 Files Added / Updated
| File | Purpose | Paired Test / Verification |
|---|---|---|
| `backend/urqr-bridge/printer/qr.go` | Standard ESC/POS 2D QR Code (`GS ( k`, Fn 65/67/69/80/81) command builders + payload validation | `backend/urqr-bridge/printer/qr_test.go` |
| `backend/urqr-bridge/printer/escpos.go` | Added `Builder.QRCode` and `Builder.QRCodeWithOptions` helpers | `backend/urqr-bridge/printer/qr_test.go`, `bridge_test.go` |
| `backend/urqr-bridge/printer/table_qr.go` | `TableQRStickerData`, `BuildTableQRURL` (`https://<host>/h/{hotelCode}/t/{tableCode}`), `DefaultTableQRLabel`, and `GenerateTableQRSticker` (80mm & 58mm rolls) | `backend/urqr-bridge/printer/table_qr_test.go`, `bridge_test.go` |
| `backend/urqr-bridge/printer/bridge_test.go` | Added `TestTableQRSticker_GeneratesValidESCPOS` and `TestTableQRSticker_RejectsMissingRequiredFields` | Direct Go unit tests |
| `backend/urqr-bridge/cmd/table-qr-generator/main.go` | Standalone CLI to generate 80mm/58mm Table QR ESC/POS binaries, Base64/Hex dumps, and dispatch over TCP (`-printer-host` / `-printer-port`) | `backend/urqr-bridge/cmd/table-qr-generator/main_test.go` |
| `scripts/verify-bharath-tasks.ps1` | Repeatable verification script for `go vet`, `go test -count=1 -p 1 -v ./...`, `go build`, CLI payload generation, live bridge `/health`/`/ready`/`/ws` + TCP dispatch, and optional `k6` | Executed end-to-end |

### 2.2 ESC/POS Sticker Specification Verified
- **QR Target URL:** `https://<host>/h/{hotelCode}/t/{tableCode}` (example: `https://order.urqr.in/h/HTLGRA0001/t/T-04`, URL-path-escaped, validates non-empty/clean segments).
- **Sticker Layout (`80mm` = 48 cols, `58mm` = 32 cols):**
  1. `ESC @` reset + PC437 charset
  2. Centered bold double-HW hotel name (wrapped safely via `WrapText`)
  3. Centered bold table label: `Table T-04 • Scan to Order`
  4. Centered ESC/POS 2D QR symbol (`GS ( k`: Model 2, module size `6` on 80mm / `5` on 58mm, error correction `M`, length-prefixed store + print)
  5. Centered readable fallback URL + footer (`Powered by URQR Platform`) + `ESC d 4` + `GS V 0` full cut (`347` bytes for sample 80mm sticker).

---

## 3. Phase 3 Automated Test & Live Dispatch Results

Executed `powershell -ExecutionPolicy Bypass -File scripts/verify-bharath-tasks.ps1 -IncludeLiveBridge`:

| Package / Step | Result | Details |
|---|---|---|
| `go vet ./...` | **PASS** | 0 warnings/errors |
| `github.com/nelja/urqr-bridge` | **PASS** (`0.561s`) | `TestHealthHandler`, `TestReadyHandler` |
| `github.com/nelja/urqr-bridge/cmd/table-qr-generator` | **PASS** (`0.453s`) | `TestBuildStickerPayload_80mmAnd58mm`, `TestBuildStickerPayload_ValidationError` |
| `github.com/nelja/urqr-bridge/printer` | **PASS** (`10.869s`) | All existing tests + 50 extended vectors + `qr_test.go` + `table_qr_test.go` + `TestTableQRSticker_*` in `bridge_test.go` |
| `github.com/nelja/urqr-bridge/ws` | **PASS** (`1.248s`) | All WebSocket contract & `TestIsAllowedWSOrigin` tests |
| `go build -p 1 ./...` | **PASS** | Clean build across all binaries/packages |
| Live `table-qr-generator` TCP dispatch | **PASS** | Dispatched `347` bytes to `127.0.0.1:9100` (`qa/printer-simulator/printer.py`) |
| Live bridge `/health`, `/ready`, `ws://localhost:9101/ws` | **PASS** | `UP` / `READY` / `PRINTER_READY` + `pong` |

---

## 4. Branch & Git Status Notes
- All Phase 3 changes are committed **locally only** on `phase3/bharath` (no remote push was performed).
- Working tree is clean and no unrelated files outside `backend/urqr-bridge/`, `scripts/verify-bharath-tasks.ps1`, and this report were modified.
