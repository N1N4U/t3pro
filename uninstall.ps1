$ErrorActionPreference = "Stop"

Write-Host ""
Write-Host "  ============================================================" -ForegroundColor DarkGray
Write-Host "   T3 Pro Uninstaller" -ForegroundColor Yellow
Write-Host "  ============================================================" -ForegroundColor DarkGray
Write-Host ""

$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$SourceDir = if (Test-Path (Join-Path $ScriptDir "package.json")) { $ScriptDir } else { Join-Path $HOME ".t3pro\source" }

if (-not (Test-Path (Join-Path $SourceDir "package.json"))) {
  $BundleUrl = "https://github.com/N1N4U/t3pro/releases/download/latest/t3pro-bundle.zip"
  $ZipPath = Join-Path $env:TEMP "t3pro-bundle.zip"
  try {
    Invoke-WebRequest -Uri $BundleUrl -OutFile $ZipPath -UseBasicParsing -ErrorAction Stop
    New-Item -ItemType Directory -Path $SourceDir -Force | Out-Null
    Expand-Archive -Path $ZipPath -DestinationPath $SourceDir -Force
    Remove-Item $ZipPath -Force -ErrorAction SilentlyContinue
  } catch {
    Write-Host "  [X] Could not locate or download T3 Pro uninstaller." -ForegroundColor Red
    exit 1
  }
}

Push-Location $SourceDir
try {
  if (-not (Test-Path "dist/index.js")) {
    npm run build --silent
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  $hasMode = ($args -contains "--keep-config") -or ($args -contains "--purge")
  $extraArgs = @()
  if (-not $hasMode) {
    Write-Host "  Choose uninstall mode:" -ForegroundColor White
    Write-Host "    1) Keep saved config & plugins (~/.t3pro/)" -ForegroundColor Green
    Write-Host "    2) Clean wipe (remove T3 Pro + all saved config & plugins)" -ForegroundColor Yellow
    $choice = Read-Host "  Enter 1 or 2 [1]"
    if ($choice -eq "2") {
      $extraArgs += "--purge"
    } else {
      $extraArgs += "--keep-config"
    }
  }

  $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like "T3 Code*" }
  $t3ExePath = ($running | Select-Object -First 1).Path
  if ($running) {
    Write-Host "  Closing running T3 Code..." -ForegroundColor Yellow
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 800
  }

  Write-Host ""
  node dist/index.js uninstall @extraArgs @args
  if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "  [!] Uninstall failed. See error above." -ForegroundColor Red
    exit $LASTEXITCODE
  }

  Write-Host ""
  if ($t3ExePath -and (Test-Path $t3ExePath)) {
    Write-Host "  Uninstall complete. Relaunching T3 Code..." -ForegroundColor Green
    Start-Process -FilePath $t3ExePath -RedirectStandardOutput "$env:TEMP\t3pro-launch.out" -RedirectStandardError "$env:TEMP\t3pro-launch.err"
  } else {
    Write-Host "  Uninstall complete. Restart T3 Code if it is currently running." -ForegroundColor Green
  }
  Write-Host ""
} finally {
  Pop-Location
}
