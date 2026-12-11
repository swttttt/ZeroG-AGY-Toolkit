# ZeroG-AGY-Toolkit installer for Windows 10 / 11 (Windows PowerShell 5.1 or PowerShell 7).
#
#   .\install.ps1              install, or update an existing installation (settings and data are kept)
#   .\install.ps1 -Restore     reinstall the most recent backup
#   .\install.ps1 -Rollback    go back to the version that ran before the last update
#   .\install.ps1 -Doctor      check this system and the installation, change nothing
#
# Installs into %USERPROFILE%\.gemini\config\plugins\zerog. Needs no administrator rights.
# It never edits Antigravity's config.json or its install folder, never touches conversations or
# other plugins, and keeps a backup of whatever it replaces in %USERPROFILE%\.zerog\backups.
# If Antigravity is running, the new version is installed next to the running one and the ZeroG
# service is restarted through Antigravity; Antigravity itself keeps running.
param([switch]$Restore, [switch]$Rollback, [switch]$Doctor, [switch]$SkipBuild, [switch]$Json)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$installer = Join-Path $PSScriptRoot 'dist\installer\zerog-install.mjs'
$plugin = Join-Path $PSScriptRoot 'dist\zerog\zerog-manifest.json'
$built = (Test-Path -LiteralPath $installer) -and (Test-Path -LiteralPath $plugin)

function Test-NodeVersion([string]$exe) {
  try {
    $v = (& $exe -p "process.versions.node" 2>$null | Select-Object -First 1)
    if (-not $v) { return $null }
    $p = $v.Trim().Split('.') | ForEach-Object { [int]$_ }
    if ($p[0] -gt 22 -or ($p[0] -eq 22 -and $p[1] -ge 13)) { return $v.Trim() }
  } catch { }
  return $null
}

# A JavaScript runtime: Node.js 22.13+ on PATH, else (for a ready-built package) the runtime
# Antigravity ships and uses for its own sidecars. Antigravity is only read, never changed.
$runtime = $null
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node -and (Test-NodeVersion $node.Source)) { $runtime = $node.Source }
if (-not $runtime -and $built) {
  $candidates = @(
    (Join-Path $env:APPDATA 'Antigravity\bin\agy-node.cmd')
  )
  foreach ($c in $candidates) {
    if ((Test-Path -LiteralPath $c) -and (Test-NodeVersion $c)) {
      $runtime = $c
      Write-Host "Node.js 22.13+ was not found; using Antigravity's own runtime ($c)."
      break
    }
  }
}
if (-not $runtime) {
  if ($built) { Write-Error 'Node.js 22.13 or newer is required (https://nodejs.org), or start Antigravity once so its runtime is available.' }
  else { Write-Error 'Building from source needs Node.js 22.13 or newer: https://nodejs.org' }
  exit 1
}

if (-not $built -and -not $SkipBuild -and -not $Restore -and -not $Rollback -and -not $Doctor) {
  # Only with the exact dependency versions in pnpm-lock.yaml: npm would ignore that file and fetch
  # whatever versions it resolves today. Without pnpm on PATH, corepack runs the pnpm version that
  # package.json names.
  $pnpm = Get-Command pnpm -ErrorAction SilentlyContinue
  if (-not $pnpm -and -not (Get-Command corepack -ErrorAction SilentlyContinue)) {
    Write-Error 'Building from source needs pnpm: https://pnpm.io/installation (or corepack, which runs the version package.json names). The release package needs no build: https://github.com/swttttt/ZeroG-AGY-Toolkit/releases/latest'
    exit 1
  }
  Write-Host 'No ready-built package here: building from source first.'
  if ($pnpm) { & pnpm install --frozen-lockfile } else { & corepack pnpm install --frozen-lockfile }
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
  if ($pnpm) { & pnpm build } else { & corepack pnpm build }
  if ($LASTEXITCODE) { exit $LASTEXITCODE }
}
if (-not (Test-Path -LiteralPath $installer)) { Write-Error "Installer not found: $installer"; exit 1 }

$argsList = @($installer)
if ($Doctor) { $argsList += 'doctor'; if ($Json) { $argsList += '--json' } }
elseif ($Rollback) { $argsList += 'rollback' }
else { $argsList += 'install'; if ($Restore) { $argsList += '--restore' } }
& $runtime @argsList
exit $LASTEXITCODE
