@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Bot WhatsApp SpecialCar - no cerrar
where node >nul 2>nul || (echo. & echo Falta Node.js: instalelo desde https://nodejs.org (version LTS) y vuelva a abrir este archivo. & pause & exit /b)
if not exist node_modules (
  echo Instalando el bot por primera vez, espere...
  call npm install --omit=dev
)
:inicio
node index.js
echo.
echo El bot se detuvo. Se reinicia en 10 segundos (cierre esta ventana para apagarlo).
timeout /t 10 >nul
goto inicio
