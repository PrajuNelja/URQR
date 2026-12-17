[CmdletBinding()]
param(
    [string]$InstallDirectory = (Join-Path $env:ProgramFiles 'URQR Bridge'),
    [string]$TaskName = 'URQR Bridge AutoStart'
)

$ErrorActionPreference = 'Stop'

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = [Security.Principal.WindowsPrincipal]::new($identity)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Run this installer from an elevated PowerShell session.'
}

$projectDirectory = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$binaryPath = Join-Path $InstallDirectory 'urqr-bridge.exe'
$spoolDirectory = Join-Path $env:ProgramData 'URQR Bridge\spool'
$go = Get-Command go -ErrorAction SilentlyContinue
if (-not $go) {
    throw 'Go is required to build the URQR Bridge Windows executable.'
}

New-Item -ItemType Directory -Path $InstallDirectory -Force | Out-Null
New-Item -ItemType Directory -Path $spoolDirectory -Force | Out-Null
& icacls.exe $spoolDirectory /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) {
    throw "Could not restrict print spool permissions at $spoolDirectory."
}
Push-Location $projectDirectory
try {
    $previousGoos = $env:GOOS
    $previousGoarch = $env:GOARCH
    $previousCgo = $env:CGO_ENABLED
    try {
        $env:GOOS = 'windows'
        $env:GOARCH = 'amd64'
        $env:CGO_ENABLED = '0'
        & $go.Source build -trimpath -ldflags '-s -w' -o $binaryPath .
        if ($LASTEXITCODE -ne 0) {
            throw "Go build failed with exit code $LASTEXITCODE."
        }
    }
    finally {
        $env:GOOS = $previousGoos
        $env:GOARCH = $previousGoarch
        $env:CGO_ENABLED = $previousCgo
    }
}
finally {
    Pop-Location
}

# The Go bridge is a console process, not a Windows Service Control Manager
# service. Register it as a SYSTEM startup task so Windows can launch it at boot.
$action = New-ScheduledTaskAction -Execute $binaryPath -WorkingDirectory $InstallDirectory
$trigger = New-ScheduledTaskTrigger -AtStartup
$taskPrincipal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 10 `
    -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)

Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger `
    -Principal $taskPrincipal -Settings $settings -Description 'URQR Bridge startup task' | Out-Null
Start-ScheduledTask -TaskName $TaskName
Write-Output "Built $binaryPath, secured spool $spoolDirectory, and registered startup task '$TaskName'."
