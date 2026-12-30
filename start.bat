@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Karman Breach Launcher

rem Usage:
rem   start.bat            Start dev server and open browser
rem   start.bat preview    Build production bundle and start preview (PWA)
rem   start.bat noopen     Start dev server without opening browser
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found. Please install Node.js 18 or newer.
  echo Download: https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\vite\bin\vite.js" (
  echo [First run] Installing dependencies, please wait...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install failed. Check your network or npm config.
    pause
    exit /b 1
  )
)

if /i "%~1"=="noopen" goto dev_noopen
if /i "%~1"=="preview" goto preview

:dev
echo Starting dev server. The browser will open automatically in a few seconds...
echo Press Ctrl+C or close this window to stop the server.
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:5173"
call npm run dev
goto end

:dev_noopen
call npm run dev
goto end

:preview
echo Building production bundle and starting preview server...
call npm run build
if errorlevel 1 (
  echo [ERROR] Build failed. Check the output above.
  pause
  exit /b 1
)
echo The browser will open automatically in a few seconds...
start "" /min cmd /c "timeout /t 3 /nobreak >nul & start http://localhost:4173"
call npm run preview
goto end

:end
if errorlevel 1 (
  echo.
  echo The server exited with an error. See the messages above.
  pause
)
endlocal
