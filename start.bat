@echo off
cd /d "%~dp0"
if not exist .env copy .env.example .env
echo GAMEHUB: http://localhost:3000
node --disable-warning=ExperimentalWarning server.js
pause
