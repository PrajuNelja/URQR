param(
  [switch]$IncludeLiveBridge,
  [switch]$IncludeK6,
  [switch]$IncludeLiveNeljaTech,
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

if ($IncludeLiveNeljaTech) {
  Write-Host "`n=== 4. Live neljatech.in Frontend Smoke (order + pos) ===" -ForegroundColor Cyan
  $liveUrls = @("https://order.neljatech.in", "https://pos.neljatech.in")
  foreach ($url in $liveUrls) {
    try {
      $r = Invoke-RestMethod -Uri $url -TimeoutSec 15 -ErrorAction Stop
      Write-Host "PASS: $url -> HTTP 200 (frontend reachable)" -ForegroundColor Green
    } catch {
      Write-Host "FAIL: $url -> $($_.Exception.Message)" -ForegroundColor Red
      exit 1
    }
  }

  # Verify customer QR menu path resolves (Phase 3 customer flow)
  $menuUrl = "https://order.neljatech.in/h/a0000000-0000-0000-0000-000000000001/t/T01?qr_token=8f9056fe-ca1c-4b76-9ec3-793bb69bf2cb"
  try {
    $r = Invoke-RestMethod -Uri $menuUrl -TimeoutSec 15 -ErrorAction Stop
    Write-Host "PASS: Customer QR menu path reachable on order.neljatech.in" -ForegroundColor Green
  } catch {
    Write-Host "FAIL: Customer QR menu path on order.neljatech.in -> $($_.Exception.Message)" -ForegroundColor Red
    exit 1
  }

  # Verify backend API endpoints exist on live domains (expect 401/403, not connection refused)
  $apiUrls = @(
    "https://order.neljatech.in/api/v1/actuator/health/liveness",
    "https://pos.neljatech.in/api/v1/actuator/health/liveness"
  )
  foreach ($url in $apiUrls) {
    try {
      $r = Invoke-RestMethod -Uri $url -TimeoutSec 15 -ErrorAction Stop
      Write-Host "PASS: $url -> HTTP $($r.StatusCode)" -ForegroundColor Green
    } catch {
      if ($_.Exception.Response.StatusCode.value__ -in @(401, 403)) {
        Write-Host "PASS: $url -> HTTP $($_.Exception.Response.StatusCode.value__) (endpoint exists, auth required)" -ForegroundColor Green
      } else {
        Write-Host "FAIL: $url -> $($_.Exception.Message)" -ForegroundColor Red
        exit 1
      }
    }
  }
}

Write-Host "`nALL REQUESTED CHECKS PASSED." -ForegroundColor Green
