@echo off
chcp 65001 >nul
title Instalator Proxy TLS 1.3 / mTLS dla Roger PR Master
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install_proxy_windows.ps1"
pause
