param(
  [string]$OutDir = "p:\URQR\dist-hotel-pos",
  [switch]$SkipTauri
)

$ErrorActionPreference = "Stop"
$root = "p:\URQR"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
New-Item -ItemType Directory -Force -Path "$OutDir\bridge" | Out-Null

Write-Host "==> Building urqr-bridge.exe (Windows thermal printer bridge)..."
Push-Location "$root\backend\urqr-bridge"
try {
  $env:GOOS = "windows"
  $env:GOARCH = "amd64"
  go build -ldflags="-s -w" -o "$OutDir\bridge\urqr-bridge.exe" .
  if ($LASTEXITCODE -ne 0) { throw "go build failed" }
  Copy-Item -Force "install-windows-service.ps1" "$OutDir\bridge\install-windows-service.ps1"
} finally {
  Pop-Location
}

Write-Host "==> Building manager-pos production bundle..."
$env:NODE_OPTIONS = "--max-old-space-size=1024"
pnpm --dir "$root\frontend" --filter manager-pos build
if ($LASTEXITCODE -ne 0) { throw "manager-pos build failed" }

if (-not $SkipTauri) {
  $cargo = Get-Command cargo -ErrorAction SilentlyContinue
  if ($cargo) {
    Write-Host "==> Building Tauri desktop installer (.exe/.msi)..."
    Push-Location "$root\frontend"
    try {
      pnpm exec tauri build
      if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
      $bundleDir = "$root\frontend\src-tauri\target\release\bundle"
      if (Test-Path $bundleDir) {
        Copy-Item -Recurse -Force $bundleDir "$OutDir\installer"
      }
    } finally {
      Pop-Location
    }
  } else {
    Write-Host "INFO: Rust/cargo not found on PATH; skipped Tauri native .exe/.msi build."
  }
}

Write-Host "==> Done. Hotel POS package ready at: $OutDir"
