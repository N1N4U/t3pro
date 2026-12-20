$ErrorActionPreference = "Stop"

$esc = [char]27
Write-Host ""
Write-Host "  $esc[1mT3 Pro Uninstaller$esc[0m" -ForegroundColor White
Write-Host "  $esc[2mUnofficial Mod for T3 Code$esc[0m" -ForegroundColor DarkGray
Write-Host ""
Write-Host "  $esc[1m[IMPORTANT] Disclaimer$esc[0m" -ForegroundColor Yellow
Write-Host "  $esc[2mNot affiliated with or endorsed by T3 Tools, Inc.$esc[0m" -ForegroundColor DarkYellow
Write-Host "  ------------------------------------------------------------" -ForegroundColor DarkGray
Write-Host ""

$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$LocalPkgPath = Join-Path $ScriptDir "package.json"
$IsT3ProDir = (Test-Path $LocalPkgPath) -and ((Get-Content $LocalPkgPath -Raw -ErrorAction SilentlyContinue) -match '"name"\s*:\s*"t3pro"')
$SourceDir = if ($IsT3ProDir) { $ScriptDir } else { Join-Path $HOME ".t3pro\source" }
$SourcePkgPath = Join-Path $SourceDir "package.json"
$HasSource = (Test-Path $SourcePkgPath) -and ((Get-Content $SourcePkgPath -Raw -ErrorAction SilentlyContinue) -match '"name"\s*:\s*"t3pro"')

if (-not $HasSource) {
  $BundleUrl = "https://github.com/N1N4U/t3pro/releases/download/latest/t3pro.zip"
  $ZipPath = Join-Path $env:TEMP "t3pro.zip"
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
  if (-not (Test-Path "node_modules")) {
    Write-Host "  Installing dependencies..." -ForegroundColor DarkGray
    npm install --omit=dev --silent
    if ($LASTEXITCODE -ne 0) { throw "Dependency install failed (exit $LASTEXITCODE)." }
  }

  if (-not (Test-Path "dist/index.js")) {
    npm run build --silent
    if ($LASTEXITCODE -ne 0) { throw "Build failed (exit $LASTEXITCODE)." }
  }

  $hasMode = ($args -contains "--keep-config") -or ($args -contains "--purge")
  $extraArgs = @()
  if (-not $hasMode) {
    Write-Host "  Choose uninstall mode:" -ForegroundColor White
    Write-Host "    1) Keep saved config & plugins (~/.t3pro/)" -ForegroundColor Green
    Write-Host "    2) Clean wipe (remove T3 Pro + all saved config & plugins)" -ForegroundColor Yellow
    Write-Host ""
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
    Write-Host "  [!] Uninstall failed (exit $LASTEXITCODE). See error above." -ForegroundColor Red
    if ($PSScriptRoot) { exit $LASTEXITCODE } else { return }
  }

  if ($t3ExePath -and (Test-Path $t3ExePath)) {
    Start-Process -FilePath $t3ExePath -RedirectStandardOutput "$env:TEMP\t3pro-launch.out" -RedirectStandardError "$env:TEMP\t3pro-launch.err"
  }
} finally {
  Pop-Location
}
