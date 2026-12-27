@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0maia-remote.ps1" %*
if errorlevel 1 (
  echo.
  echo [Maia Remote] Press any key to close...
  pause >nul
)
endlocal
