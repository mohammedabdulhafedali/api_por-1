@echo off
chcp 65001 >nul
title API Governance Portal Launcher

set "ROOT=%~dp0"
set "DOTNET=%LOCALAPPDATA%\Microsoft\dotnet\dotnet.exe"
if not exist "%DOTNET%" set "DOTNET=dotnet"

echo ========================================================
echo   Starting API Governance Portal (Backend + Frontend)
echo ========================================================

:: 1. Start Backend on http://localhost:5080
echo [1/3] Starting Backend Server (http://localhost:5080)...
start "API Governance Backend (5080)" cmd /k "cd /d "%ROOT%backend" && "%DOTNET%" run -c Release --project src\ApiGovernance.Host\ApiGovernance.Host.csproj --launch-profile http"

:: 2. Start Frontend on http://localhost:5173
echo [2/3] Starting Frontend Dev Server (http://localhost:5173)...
start "API Governance Frontend (5173)" cmd /k "cd /d "%ROOT%frontend" && npm run dev"

:: 3. Wait briefly and open browser
echo [3/3] Waiting for servers to warm up...
timeout /t 5 /nobreak >nul
start "" "http://localhost:5173"

echo.
echo Done! You can close this launcher window (keep the Backend & Frontend windows open).
timeout /t 3 /nobreak >nul
