$ErrorActionPreference = "Stop"

function Show-StepBar([int]$Percent, [string]$Label) {
  $width = 28
  $filled = [math]::Round(($Percent / 100) * $width)
  $empty = $width - $filled
  $bar = ([string]::new([char]0x2588, $filled)) + ([string]::new([char]0x2591, $empty))
  $padded = $Label.PadRight(42)
  Write-Host -NoNewline ("`r  [")
  Write-Host -NoNewline $bar -ForegroundColor Green
  Write-Host -NoNewline ("] {0,3}%  {1}" -f $Percent, $padded)
}

Write-Host ""
Write-Host "  ============================================================" -ForegroundColor DarkGray
Write-Host "   T3 Pro Installer / Updater (Unofficial Mod for T3 Code)" -ForegroundColor Green
Write-Host "   Not affiliated with or endorsed by T3 Tools, Inc." -ForegroundColor DarkGray
Write-Host "  ============================================================" -ForegroundColor DarkGray
Write-Host ""

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "  [X] Node.js v20+ is required." -ForegroundColor Red
  exit 1
}

$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$SourceDir = $ScriptDir

if (-not (Test-Path (Join-Path $SourceDir "package.json"))) {
  $RepoUrl = if ($env:T3PRO_REPO_URL) { $env:T3PRO_REPO_URL } else { "https://github.com/N1N4U/t3pro.git" }
  $BundleUrl = "https://github.com/N1N4U/t3pro/releases/download/latest/t3pro-bundle.zip"
  $SourceDir = Join-Path $HOME ".t3pro\source"
  $ZipPath = Join-Path $env:TEMP "t3pro-bundle.zip"
  $DownloadedBundle = $false
  Show-StepBar 15 "Downloading T3 Pro release bundle..."
  try {
    Invoke-WebRequest -Uri $BundleUrl -OutFile $ZipPath -UseBasicParsing -ErrorAction Stop
    if (Test-Path $SourceDir) { Remove-Item $SourceDir -Recurse -Force -ErrorAction SilentlyContinue }
    New-Item -ItemType Directory -Path $SourceDir -Force | Out-Null
    Expand-Archive -Path $ZipPath -DestinationPath $SourceDir -Force
    Remove-Item $ZipPath -Force -ErrorAction SilentlyContinue
    $DownloadedBundle = $true
  } catch {
    Show-StepBar 15 "Cloning T3 Pro from GitHub..."
    if (Test-Path (Join-Path $SourceDir ".git")) {
      git -C $SourceDir pull --ff-only | Out-Null
    } else {
      git clone --depth 1 $RepoUrl $SourceDir | Out-Null
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }
}

Push-Location $SourceDir
try {
  if (-not (Test-Path "node_modules")) {
    Show-StepBar 30 "Installing dependencies..."
    if ((Test-Path "src") -and (Get-Command pnpm -ErrorAction SilentlyContinue)) {
      pnpm install --silent
    } elseif (Test-Path "src") {
      npm install --silent
    } else {
      npm install --omit=dev --silent
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  if (Test-Path "src") {
    Show-StepBar 55 "Building T3 Pro..."
    npm run build --silent
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
  }

  $running = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -like "T3 Code*" }
  $t3ExePath = ($running | Select-Object -First 1).Path
  if (-not $t3ExePath) {
    $fallbackExe = Join-Path $env:LOCALAPPDATA "Programs\t3code\T3 Code (Beta).exe"
    if (Test-Path $fallbackExe) { $t3ExePath = $fallbackExe }
  }
  if ($running) {
    Show-StepBar 65 "Closing running T3 Code..."
    $running | Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 800
  }

  Show-StepBar 70 "Starting T3 Pro patcher..."
  node dist/index.js install @args
  if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "  [!] Install did not complete. See error above." -ForegroundColor Red
    exit $LASTEXITCODE
  }

  if ($t3ExePath -and (Test-Path $t3ExePath)) {
    Write-Host "  Launching T3 Code..." -ForegroundColor Green
    Start-Process -FilePath $t3ExePath -RedirectStandardOutput "$env:TEMP\t3pro-launch.out" -RedirectStandardError "$env:TEMP\t3pro-launch.err"
  } else {
    Write-Host "  Restart T3 Code once for the core patch to take effect." -ForegroundColor Green
  }
  Write-Host "  (Plugins hot-reload after this without restarting T3 Code.)" -ForegroundColor DarkGray
  Write-Host ""
} finally {
  Pop-Location
}
