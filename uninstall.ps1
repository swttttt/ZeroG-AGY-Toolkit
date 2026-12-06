# ZeroG-AGY-Toolkit uninstaller for Windows 10 / 11.
#
#   .\uninstall.ps1               remove ZeroG, keep its settings and data
#   .\uninstall.ps1 -RemoveData   also delete ZeroG's own settings and data
#
# A backup copy of the plugin folder is always kept in %USERPROFILE%\.orbitx\backups.
# Antigravity shortcuts ZeroG changed for enhanced mode are restored, and the sign-ins ZeroG
# saved for account switching are removed from the Windows Credential Manager. Your Antigravity
# conversations, settings, its own sign-in and other plugins are never touched.
param([switch]$RemoveData)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

$installer = Join-Path $PSScriptRoot 'dist\installer\zerog-install.mjs'
if (-not (Test-Path -LiteralPath $installer)) { Write-Error "Installer not found: $installer (run this from the release package, or build first)"; exit 1 }

$runtime = $null
$node = Get-Command node -ErrorAction SilentlyContinue
if ($node) { $runtime = $node.Source }
else {
  $agy = Join-Path $env:APPDATA 'Antigravity\bin\agy-node.cmd'
  if (Test-Path -LiteralPath $agy) { $runtime = $agy; Write-Host "Node.js was not found; using Antigravity's own runtime." }
}
if (-not $runtime) { Write-Error 'Node.js is required to run the uninstaller: https://nodejs.org'; exit 1 }

$argsList = @($installer, 'uninstall')
if ($RemoveData) { $argsList += '--remove-data' }
& $runtime @argsList
exit $LASTEXITCODE
