@echo off
title Conferente de Notas Fiscais
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "conferente.ps1" -Launcher
exit
