@echo off
chcp 65001 >nul
title Instalator Agenta Roger RUD-2 (Windows)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install_agent_windows.ps1"
pause
