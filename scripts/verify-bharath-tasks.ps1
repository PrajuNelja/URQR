param(
  [switch]$IncludeLiveBridge,
  [switch]$IncludeK6,
  [string]$OutBin = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$BridgeDir = Join-Path $RepoRoot "backend\urqr-bridge"

if (-not $env:GOPATH -or $env:GOPATH -like "*Program Files*") {
  $env:GOPATH = Join-Path $env:TEMP "go-path"
}
if (-not $env:GOMODCACHE -or $env:GOMODCACHE -like "*Program Files*") {
  $env:GOMODCACHE = Join-Path $env:GOPATH "pkg\mod"
}
if (-not $env:GOCACHE) {
  $env:GOCACHE = Join-Path $env:TEMP "go-cache"
}

Write-Host "=== 1. Go Bridge Vet, Unit Tests & Build ===" -ForegroundColor Cyan
Push-Location $BridgeDir
try {
  go vet ./...
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  go test -count=1 -p 1 -v ./...
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  go build -p 1 ./...
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  $genArgs = @("./cmd/table-qr-generator", "-host=order.urqr.in", "-hotel=HTLGRA0001", "-table=T-04", "-name=GRAND HORIZON HOTEL & RESTAURANT")
  if ($OutBin -ne "") {
    $genArgs += "-out=$OutBin"
  }
  go run @genArgs
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  Pop-Location
}

if ($IncludeLiveBridge) {
  Write-Host "`n=== 2. Live Bridge Health, WebSocket Ping & Table QR TCP Dispatch ===" -ForegroundColor Cyan
  $health = Invoke-RestMethod -Uri "http://127.0.0.1:9090/health" -TimeoutSec 5
  $ready = Invoke-RestMethod -Uri "http://127.0.0.1:9090/ready" -TimeoutSec 5
  Write-Host ("Health: " + ($health | ConvertTo-Json -Compress))
  Write-Host ("Ready : " + ($ready | ConvertTo-Json -Compress))

  node -e "const ws = new WebSocket('ws://localhost:9101/ws'); const frames = []; ws.addEventListener('open', () => ws.send(JSON.stringify({action:'ping'}))); ws.addEventListener('message', (e) => { frames.push(e.data); if (frames.length >= 2) { console.log('WS:', frames.join(' | ')); ws.close(); process.exit(0); } }); setTimeout(() => process.exit(1), 4000);"
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

  Push-Location $BridgeDir
  try {
    go run ./cmd/table-qr-generator "-printer-host=127.0.0.1" "-printer-port=9100"
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }
}

if ($IncludeK6) {
  Write-Host "`n=== 3. Live 50-VU k6 Centrifugo + Backend Sanity ===" -ForegroundColor Cyan
  $env:K6_LIVE_BACKEND = "true"
  Push-Location $RepoRoot
  try {
    k6 run qa/k6-tests/day10-centrifugo-50vu.js
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  } finally {
    Pop-Location
  }
}

Write-Host "`nALL REQUESTED CHECKS PASSED." -ForegroundColor Green
