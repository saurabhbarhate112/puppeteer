@echo off
rem Hearth CRM for Windows: installs what is missing, starts the CRM and opens it in your browser.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Hearth CRM needs Node.js, version 22.18 or newer.
  echo   Install it from https://nodejs.org and start this file again.
  echo.
  pause
  exit /b 1
)
node scripts\complete.mjs
if errorlevel 1 (
  echo.
  echo   Installing. This happens once, and after some updates. It needs the internet...
  echo.
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node scripts\start.mjs --open
if errorlevel 1 pause
