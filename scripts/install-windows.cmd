@echo off
rem Double-click me to install dsh-purge-tank for DeepSeek Harness Desktop on Windows.
setlocal enabledelayedexpansion
cd /d "%~dp0"
where pwsh >nul 2>nul
if %errorlevel%==0 (
  pwsh -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1"
  set "RC=!errorlevel!"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-windows.ps1"
  set "RC=!errorlevel!"
)
echo.
pause
exit /b !RC!
