@echo off
rem Double-click this file to start Keyspace Lab on Windows.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js is missing. Please install it from https://nodejs.org ^(the version marked LTS^).
  echo Then double-click this file again.
  echo.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing. This happens only once and needs the internet...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo The installation did not work. The messages above say why.
    pause
    exit /b 1
  )
)
echo.
echo Starting. Your browser opens by itself. If it doesn't, open http://localhost:3000
echo Keep this window open. To stop the site, close it.
echo.
call npm run open
pause
