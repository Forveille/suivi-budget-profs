@echo off
rem Installe (ou met a jour) le site "Suivi budget" sur cet ordinateur.
rem Double-cliquez sur ce fichier : Windows demande l'autorisation d'administrateur, acceptez.
chcp 65001 >nul

rem fltmc ne reussit qu'avec les droits d'administrateur (contrairement a "net session", il ne depend d'aucun service).
fltmc >nul 2>&1
if not errorlevel 1 goto :droits
rem Le chemin passe par une variable : une apostrophe dans le chemin ne casse rien.
set "INSTALLEUR=%~f0"
powershell -NoProfile -Command "Start-Process -FilePath $env:INSTALLEUR -Verb RunAs"
exit /b

:droits
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installation\installer.ps1"
echo.
pause
