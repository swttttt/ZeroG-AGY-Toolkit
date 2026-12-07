@echo off
rem ZeroG-AGY-Toolkit for Windows: double-click this file to install ZeroG, or to update it.
rem It runs install.ps1 from this folder for the current user; no administrator rights are needed.
rem   "Install ZeroG.cmd" /nopause   the same, without waiting for a key press at the end
rem The release package stores this file with CRLF line endings (scripts/release.mjs).
setlocal
cd /d "%~dp0"
rem Started from PowerShell 7, the module path lists its modules, which Windows PowerShell 5.1
rem cannot load (Expand-Archive fails): let powershell.exe build its own default path.
set "PSModulePath="
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1"
set "ZEROG_EXIT=%ERRORLEVEL%"
echo.
if "%ZEROG_EXIT%"=="0" echo ZeroG-AGY-Toolkit is installed. In Antigravity open Customizations and turn on the ZeroG-AGY-Toolkit plugin and its sidecar.
if not "%ZEROG_EXIT%"=="0" echo The installer stopped with exit code %ZEROG_EXIT%. See docs\TROUBLESHOOTING.md in this folder.
if /i not "%~1"=="/nopause" pause
exit /b %ZEROG_EXIT%
