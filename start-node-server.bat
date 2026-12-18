@echo off
title ScholarGrid Node.js API Server
cd /d "%~dp0"

if not exist ".env" (
  if exist ".env.example" (
    copy ".env.example" ".env" >nul
    echo Created .env from .env.example. Please add your MONGO_URI in node\.env.
  )
)

if not exist "node_modules" (
  echo Installing Node.js backend dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies. Make sure Node.js and npm are installed.
    pause
    exit /b 1
  )
)

echo.
echo ===================================================
echo  ScholarGrid Node.js API Server
echo  API URL: http://localhost:5000
echo ===================================================
echo.

node server.js
echo.
echo Server stopped.
pause
