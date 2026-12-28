@echo off
chcp 65001 >nul
title Deinstalator Proxy TLS 1.3 / mTLS (RogerTlsProxy)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall_proxy_windows.ps1"
pause
