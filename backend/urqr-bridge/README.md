# URQR Bridge
> Local Thermal Print & Table QR WebSocket Bridge | Go 1.27.4 | Nelja Tech

## Purpose
`urqr-bridge` receives POS receipt print jobs and Phase 3 Table QR sticker print jobs from the local browser/Tauri frontend over WebSocket and dispatches ESC/POS byte streams (with optional cash drawer kick) to the thermal printer.

## Architecture constraint
Single-process, no Kafka, no Kubernetes, no service mesh — consistent with the URQR stack policy enforced by `.github/workflows/stack-compliance.yml`.

## Module structure
```
backend/urqr-bridge/
├── main.go                 ← HTTP health/ready/status (:9090) & WS bridge (:9101)
├── cmd/table-qr-generator/ ← CLI tool for Phase 3 Table QR stickers
├── printer/                ← ESC/POS receipt & Table QR sticker builders
├── ws/                     ← WebSocket contract & loopback server
├── go.mod / go.sum         ← Go 1.27.4 pinned dependencies
└── Makefile                ← build / test / vet / verify targets
```

## Running locally
```bash
# Defaults: BRIDGE_PORT=9090 (HTTP), WS_PORT=9101 (WebSocket), PRINTER_HOST=127.0.0.1, PRINTER_PORT=9100
go run .

# Health check
curl http://localhost:9090/health
# → {"status":"UP","service":"urqr-bridge"}
```

## Offline printer recovery

The bridge keeps `/health` as a process liveness check. `/ready` returns `503` while the printer is disconnected, and `/status` reports `printerConnected` and `pendingJobs` so the manager POS can show the degraded state. WebSocket clients also receive `PRINTER_OFFLINE` / `PRINTER_READY` status events with the pending queue count.

If a print cannot reach the printer, the bridge stores the ESC/POS job in its local durable spool and replies with `success: false`, `queued: true`, and a `queueId`. It retries queued jobs after reconnect and after a restart. A pending job is deduplicated by order ID until it is delivered. Do not send a manual reprint while `pendingJobs` is nonzero; ESC/POS over raw TCP has no printer acknowledgement, so an interrupted write can leave an uncertain partial receipt.

On Windows, the installer stores jobs under `%ProgramData%\URQR Bridge\spool`, limits access to SYSTEM and Administrators, and registers a startup task with automatic restart. For recovery, check `http://127.0.0.1:9090/status`, confirm the printer is powered and reachable on its configured TCP address, then wait for `pendingJobs` to reach zero and verify the last receipt before reprinting. `BRIDGE_SPOOL_DIR` can override the default location for local or managed deployments.

## Local desktop WebSocket (`ws://127.0.0.1:9101/ws`)
The POS frontend connects to `ws://127.0.0.1:9101/ws` (loopback origins only). Supported actions:
- `{"action":"ping"}` → `{"event":"pong","timestamp":...,"status":"PRINTER_READY"}`
- `{"action":"print", ...}` / `{"action":"reprint", ...}` → ESC/POS receipt print (`openCashDrawer: true` kicks drawer on `CASH`, `false` for `UPI`/`CARD`/reprints)
- `{"action":"table_qr","scheme":"http","host":"localhost:4174","hotelCode":"...","tableCode":"T04","qrToken":"...","hotelName":"..."}` → ESC/POS Table QR sticker print

## Make targets
```bash
make build    # compile to bin/urqr-bridge
make test     # unit tests with race detector + coverage
make vet      # go vet ./...
make verify   # go mod verify (checks go.sum integrity)
make tidy     # go mod tidy (keep go.sum current)
```

## Dependency pinning policy
All dependencies are pinned in `go.mod`. Run `go mod tidy` after any update and commit both `go.mod` and `go.sum`. The CI workflow (`bridge-verify` job) fails if `go mod tidy` produces uncommitted changes.
