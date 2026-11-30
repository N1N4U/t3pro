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

function Test-IsT3ProSource([string]$Path) {
  $pkg = Join-Path $Path "package.json"
  if (-not (Test-Path $pkg)) { return $false }
  try {
    $content = Get-Content $pkg -Raw -ErrorAction SilentlyContinue
    return ($content -match '"name"\s*:\s*"t3pro"')
  } catch {
    return $false
  }
}

$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$SourceDir = if (Test-IsT3ProSource $ScriptDir) { $ScriptDir } else { Join-Path $HOME ".t3pro\source" }

if (-not (Test-IsT3ProSource $SourceDir)) {
  $Channel = if ($env:T3PRO_CHANNEL -eq "dev") { "dev" } else { "main" }
  $ReleaseTag = if ($Channel -eq "dev") { "dev-latest" } else { "latest" }

  $RepoArg = $null
  for ($i = 0; $i -lt $args.Count; $i++) {
    if ($args[$i] -like "--repo=*") {
      $RepoArg = $args[$i].Substring(7)
    } elseif ($args[$i] -eq "--repo" -and ($i + 1 -lt $args.Count)) {
      $RepoArg = $args[$i + 1]
    }
  }

  $RepoSlug = if ($RepoArg) {
    $RepoArg
  } elseif ($env:T3PRO_REPO) {
    $env:T3PRO_REPO
  } else {
    "N1N4U/t3pro"
  }

  $BundleUrl = if ($env:T3PRO_BUNDLE_URL) { $env:T3PRO_BUNDLE_URL } else { "https://github.com/$RepoSlug/releases/download/$ReleaseTag/t3pro-bundle.zip" }
  $ZipPath = Join-Path $env:TEMP "t3pro-bundle.zip"
  try {
    Invoke-WebRequest -Uri $BundleUrl -OutFile $ZipPath -UseBasicParsing -ErrorAction Stop
    New-Item -ItemType Directory -Path $SourceDir -Force | Out-Null
    Expand-Archive -Path $ZipPath -DestinationPath $SourceDir -Force
    Remove-Item $ZipPath -Force -ErrorAction SilentlyContinue
  } catch {
    Write-Host "  [X] Could not locate or download T3 Pro uninstaller from $RepoSlug." -ForegroundColor Red
    exit 1
  }
}

Push-Location $SourceDir
try {
  if ((Test-Path "src") -or (-not (Test-Path "dist/index.js"))) {
    if (-not (Test-Path "node_modules")) {
      if ((Test-Path "src") -and (Get-Command pnpm -ErrorAction SilentlyContinue)) {
        pnpm install --silent
      } elseif (Test-Path "src") {
        npm install --silent
      } else {
        npm install --omit=dev --silent
      }
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
    if ((Test-Path "src") -and (-not (Test-Path "dist/index.js"))) {
      npm run build --silent
      if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }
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
    Write-Host "  [!] Uninstall failed. See error above." -ForegroundColor Red
    exit $LASTEXITCODE
  }

  if ($t3ExePath -and (Test-Path $t3ExePath)) {
    Start-Process -FilePath $t3ExePath -RedirectStandardOutput "$env:TEMP\t3pro-launch.out" -RedirectStandardError "$env:TEMP\t3pro-launch.err"
  }
} finally {
  Pop-Location
}
