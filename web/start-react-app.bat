@echo off
title ScholarGrid React Frontend
cd /d "%~dp0"

if not exist ".env" (
  if exist ".env.example" (
    copy ".env.example" ".env" >nul
  )
)

if not exist "node_modules" (
  echo Installing React frontend dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies. Make sure Node.js and npm are installed.
    pause
    exit /b 1
  )
)

echo.
echo ===================================================
echo  ScholarGrid React Frontend
echo  Frontend URL: http://localhost:5173
echo ===================================================
echo.

start "" cmd /c "timeout /t 2 /nobreak >nul && (start "" chrome "http://localhost:5173" 2>nul || start "" "http://localhost:5173")"
call npx vite --port 5173

echo.
echo Frontend server stopped.
pause
