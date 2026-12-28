@echo off
chcp 65001 >nul
title Roger PR Master TLS Proxy (Portable)
cd /d "%~dp0"

set "PROXY_EXE=%~dp0roger-tls-proxy.exe"
if not exist "%PROXY_EXE%" set "PROXY_EXE=%~dp0..\dist\roger-tls-proxy.exe"
if not exist "%PROXY_EXE%" (
  echo [BLAD] Nie znaleziono pliku roger-tls-proxy.exe!
  pause
  exit /b 1
)

if not exist "%~dp0proxy_config.json" (
  echo [INFO] Pierwsze uruchomienie - generowanie certyfikatow TLS 1.3 / mTLS...
  "%PROXY_EXE%" init --dir "%~dp0" --listen "0.0.0.0:64443" --target "127.0.0.1:64181"
  echo.
  echo Zapisz powyższe pliki (ca.crt, client.crt, client.key) i odcisk SHA-256!
  echo.
)

"%PROXY_EXE%" run --config "%~dp0proxy_config.json"
pause
