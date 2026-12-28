@echo off
chcp 65001 >nul
title Deinstalator Agenta Roger RUD-2 (Windows)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall_agent_windows.ps1"
pause
