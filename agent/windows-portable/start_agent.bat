@echo off
chcp 65001 >nul
title Agent Czytnika Roger RUD-2 (Portable)
cd /d "%~dp0"

if not exist "%~dp0agent_config.json" (
  echo [INFO] Brak agent_config.json - uruchamiam kreator konfiguracji...
  call "%~dp0configure.bat"
)

if exist "%~dp0roger-agent.exe" (
  "%~dp0roger-agent.exe" --config "%~dp0agent_config.json"
  pause
  exit /b %ERRORLEVEL%
)

set "AGENT_PY=%~dp0roger_agent.py"
if not exist "%AGENT_PY%" set "AGENT_PY=%~dp0..\roger_agent.py"
set "REQ_FILE=%~dp0requirements.txt"
if not exist "%REQ_FILE%" set "REQ_FILE=%~dp0..\requirements.txt"

if not exist "%AGENT_PY%" (
  echo [BLAD] Nie znaleziono pliku roger-agent.exe ani roger_agent.py!
  pause
  exit /b 1
)

if not exist "%~dp0.venv\Scripts\python.exe" (
  echo [INFO] Tworzenie lokalnego srodowiska Python (.venv)...
  where py >nul 2>nul && (py -3 -m venv "%~dp0.venv") || (python -m venv "%~dp0.venv")
  if errorlevel 1 (
    echo [BLAD] Nie znaleziono Python 3. Zainstaluj go z https://www.python.org/downloads/
    pause
    exit /b 1
  )
  echo [INFO] Instalacja zaleznosci (hidapi, websockets, requests)...
  "%~dp0.venv\Scripts\python.exe" -m pip install --upgrade pip --quiet
  "%~dp0.venv\Scripts\python.exe" -m pip install -r "%REQ_FILE%" --quiet
)

"%~dp0.venv\Scripts\python.exe" "%AGENT_PY%" --config "%~dp0agent_config.json"
pause
