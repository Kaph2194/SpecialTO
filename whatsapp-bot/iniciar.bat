@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Bot WhatsApp SpecialCar - no cerrar

rem --- Node.js instalado? ---
where node >nul 2>nul
if errorlevel 1 goto sinnode

rem --- Primera vez: instalar dependencias ---
if exist node_modules goto inicio
echo Instalando el bot por primera vez, espere 1 o 2 minutos...
call npm install --omit=dev
if errorlevel 1 goto errornpm

:inicio
node index.js
echo.
echo El bot se detuvo. Se reinicia en 10 segundos. Para apagarlo cierre esta ventana.
timeout /t 10 >nul
goto inicio

:sinnode
echo.
echo  FALTA NODE.JS en este PC.
echo  1. Instalelo desde https://nodejs.org  - boton LTS -  siguiente, siguiente, finalizar.
echo     O en PowerShell:  winget install OpenJS.NodeJS.LTS
echo  2. Cierre esta ventana y vuelva a abrir iniciar.bat
echo.
pause
exit /b

:errornpm
echo.
echo  No se pudo instalar el bot. Revise que el PC tenga internet y vuelva a abrir iniciar.bat
echo.
pause
exit /b
