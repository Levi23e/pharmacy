@echo off
cd /d "%~dp0"
if exist "runtime\win-x64\node.exe" (
  "runtime\win-x64\node.exe" --disable-warning=ExperimentalWarning server.js
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js is not installed, and the bundled "runtime" folder is missing.
    echo Install Node.js 22.13 or newer from https://nodejs.org and run this file again.
  ) else (
    node --disable-warning=ExperimentalWarning server.js
  )
)
pause
