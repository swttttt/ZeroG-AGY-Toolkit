@echo off
rem Run by ZeroG-AGY-Toolkit-v<version>-windows-setup.exe (an IExpress package) in the temporary
rem folder it unpacked itself into: unpacks the release zip there and runs "Install ZeroG.cmd".
rem IExpress deletes the folder when this script ends. /nopause goes on to "Install ZeroG.cmd".
rem scripts/package/windows.mjs packs this file with CRLF line endings.
setlocal
cd /d "%~dp0"
rem Started from PowerShell 7, the module path lists its modules, which Windows PowerShell 5.1
rem cannot load (Expand-Archive fails): let powershell.exe build its own default path.
set "PSModulePath="
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath 'payload.zip' -DestinationPath 'payload' -Force"
if errorlevel 1 goto unpack_failed
set "ZEROG_DIR="
for /d %%D in ("%~dp0payload\ZeroG-AGY-Toolkit-v*") do set "ZEROG_DIR=%%~fD"
if not defined ZEROG_DIR goto unpack_failed
call "%ZEROG_DIR%\Install ZeroG.cmd" %1
exit /b %ERRORLEVEL%

:unpack_failed
echo The ZeroG-AGY-Toolkit package could not be unpacked into %~dp0
if /i not "%~1"=="/nopause" pause
exit /b 1
