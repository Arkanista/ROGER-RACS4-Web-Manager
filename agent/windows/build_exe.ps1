# Opcjonalny skrypt budujacy samodzielny plik roger-agent.exe na Windows (bez potrzeby instalowania Pythona)
# Uruchom w PowerShell na komputerze z Windows i Pythonem 3.10-3.12:
#   .\build_exe.ps1
$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AgentDir = Split-Path -Parent $ScriptDir
$AgentPy = Join-Path $AgentDir "roger_agent.py"
$ExePath = Join-Path $ScriptDir "dist\roger-agent.exe"

Write-Host "Instalacja PyInstaller i zaleznosci..." -ForegroundColor Yellow
py -3 -m pip install --upgrade pip pyinstaller hidapi websockets requests urllib3

Write-Host "Budowanie roger-agent.exe..." -ForegroundColor Yellow
py -3 -m PyInstaller --onefile --clean --name "roger-agent" --distpath (Join-Path $ScriptDir "dist") --workpath (Join-Path $ScriptDir "build") --specpath (Join-Path $ScriptDir "build") $AgentPy

Write-Host "Weryfikacja wersji..." -ForegroundColor Yellow
& $ExePath --version

Write-Host ""
Write-Host "Gotowe! Plik wykonywalny: $ExePath" -ForegroundColor Green
Write-Host "Skopiuj roger-agent.exe obok pliku agent_config.json (i opcjonalnie .agent_token)." -ForegroundColor Cyan
