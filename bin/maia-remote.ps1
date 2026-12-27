# Maia Remote - 1-click launcher for Windows (zero compilation on client machines)
# Usage:
#   .\bin\maia-remote.bat                              # Double-click or run with bin\server.conf / default
#   .\bin\maia-remote.bat wss://remote.example/ws      # Connect to a specific signaling server
#   .\bin\maia-remote.bat --server                     # Start the signaling server
param(
  [string]$Arg1 = ''
)

$ErrorActionPreference = 'Stop'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = (Resolve-Path (Join-Path $ScriptDir '..')).Path

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error '[Maia Remote] Node.js 20+ is required. Download the LTS installer from https://nodejs.org/'
  exit 1
}

# Load optional bin\server.conf if MAIA_REMOTE_SERVER is not set
$ServerConf = Join-Path $ScriptDir 'server.conf'
if (-not $env:MAIA_REMOTE_SERVER -and (Test-Path $ServerConf)) {
  Get-Content $ServerConf | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith('#') -and $line.Contains('=')) {
      $kv = $line.Split('=', 2)
      if ($kv[0].Trim() -eq 'MAIA_REMOTE_SERVER') {
        $env:MAIA_REMOTE_SERVER = $kv[1].Trim().Trim('"').Trim("'")
      }
    }
  }
}

if ($Arg1 -eq '--server' -or $Arg1 -eq '-server') {
  $ServerModules = Join-Path $RootDir 'server\node_modules'
  if (-not (Test-Path $ServerModules)) {
    Write-Host '[Maia Remote] Installing signaling server dependencies (first run only)...'
    & npm --prefix (Join-Path $RootDir 'server') install --no-audit --no-fund
  }
  $EnvFile = Join-Path $RootDir '.env'
  $EnvExample = Join-Path $RootDir '.env.example'
  if (-not (Test-Path $EnvFile) -and (Test-Path $EnvExample)) {
    Copy-Item $EnvExample $EnvFile
  }
  Write-Host '[Maia Remote] Starting signaling server...'
  & npm --prefix (Join-Path $RootDir 'server') start
  exit $LASTEXITCODE
}

if ($Arg1) {
  $env:MAIA_REMOTE_SERVER = $Arg1
}

$DesktopModules = Join-Path $RootDir 'desktop\node_modules'
if (-not (Test-Path $DesktopModules)) {
  Write-Host '[Maia Remote] Preparing desktop runtime (first run only, no compilation needed)...'
  & npm --prefix (Join-Path $RootDir 'desktop') install --no-audit --no-fund
}

$TargetServer = if ($env:MAIA_REMOTE_SERVER) { $env:MAIA_REMOTE_SERVER } else { 'ws://127.0.0.1:3091/ws' }
Write-Host "[Maia Remote] Launching desktop client (server: $TargetServer)..."
& npm --prefix (Join-Path $RootDir 'desktop') start
exit $LASTEXITCODE
