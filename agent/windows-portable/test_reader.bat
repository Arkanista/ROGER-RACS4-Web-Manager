@echo off
chcp 65001 >nul
title Test lokalny czytnika USB Roger RUD-2
cd /d "%~dp0"

if exist "%~dp0roger-agent.exe" (
  "%~dp0roger-agent.exe" --test-reader
  pause
  exit /b %ERRORLEVEL%
)

set "AGENT_PY=%~dp0roger_agent.py"
if not exist "%AGENT_PY%" set "AGENT_PY=%~dp0..\roger_agent.py"
set "REQ_FILE=%~dp0requirements.txt"
if not exist "%REQ_FILE%" set "REQ_FILE=%~dp0..\requirements.txt"

if not exist "%~dp0.venv\Scripts\python.exe" (
  echo [INFO] Tworzenie lokalnego srodowiska Python (.venv)...
  where py >nul 2>nul && (py -3 -m venv "%~dp0.venv") || (python -m venv "%~dp0.venv")
  "%~dp0.venv\Scripts\python.exe" -m pip install -r "%REQ_FILE%" --quiet
)

"%~dp0.venv\Scripts\python.exe" "%AGENT_PY%" --test-reader
pause
