param(
    [string]$BackendBaseUrl = "http://127.0.0.1:8080",
    [switch]$IncludeLiveNeljaTech,
    [int]$MaxAttempts = 5,
    [int]$RetryDelaySeconds = 3
)

$ErrorActionPreference = "Stop"

$liveNeljaTechUrls = @(
    "https://order.neljatech.in/actuator/health/liveness",
    "https://order.neljatech.in/actuator/health/readiness",
    "https://pos.neljatech.in/actuator/health/liveness",
    "https://pos.neljatech.in/actuator/health/readiness"
)

$probes = @(
    "$BackendBaseUrl/actuator/health/liveness",
    "$BackendBaseUrl/actuator/health/readiness"
)

if ($IncludeLiveNeljaTech) {
  $probes = $probes + $liveNeljaTechUrls
}

Write-Host "`n========== URQR BACKEND PREFLIGHT ==========" -ForegroundColor Cyan

foreach ($url in $probes) {
    $passed = $false

    for ($attempt = 1; $attempt -le $MaxAttempts; $attempt++) {
        try {
            $response = Invoke-RestMethod -Uri $url -Method Get -TimeoutSec 5

            if ($response.status -eq "UP") {
                Write-Host "PASS: $url -> UP" -ForegroundColor Green
                $passed = $true
                break
            }

            Write-Host "Attempt $attempt`: status was $($response.status)" -ForegroundColor Yellow
        }
        catch {
            Write-Host "Attempt $attempt failed: $($_.Exception.Message)" -ForegroundColor Yellow
        }

        if ($attempt -lt $MaxAttempts) {
            Start-Sleep -Seconds $RetryDelaySeconds
        }
    }

    if (-not $passed) {
        Write-Host "FAIL: Backend health check failed: $url" -ForegroundColor Red
        exit 1
    }
}

Write-Host "`nPREFLIGHT PASSED: Liveness and readiness are UP." -ForegroundColor Green
exit 0
