@echo off
chcp 65001 >nul
echo ==========================================
echo   GAMEHUB - Auto Setup and Start Server
echo ==========================================

if not exist ".env" (
  copy .env.example .env >nul
  echo [OK] Created .env from .env.example
)

if not exist "node_modules" (
  echo [..] Installing packages (first time only)...
  call npm install
)

echo [OK] Starting GAMEHUB on http://localhost:3000
call npm start
pause
