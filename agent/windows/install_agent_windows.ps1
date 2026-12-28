# ==============================================================================
# Prosty instalator Agenta Czytnika USB Roger RUD-2 dla Windows 10 / 11
# Tworzy izolowane środowisko Python (.venv), konfiguruje połączenie i autostart
# ==============================================================================
$ErrorActionPreference = "Stop"

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "   INSTALATOR AGENTA CZYTNIKA USB ROGER RUD-2 (WINDOWS)" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host ""

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$AgentSrc = Join-Path $ScriptDir "roger_agent.py"
if (-not (Test-Path $AgentSrc)) {
    $AgentSrc = Join-Path (Split-Path -Parent $ScriptDir) "roger_agent.py"
}
$ReqSrc = Join-Path $ScriptDir "requirements.txt"
if (-not (Test-Path $ReqSrc)) {
    $ReqSrc = Join-Path (Split-Path -Parent $ScriptDir) "requirements.txt"
}
$InstallDir = Join-Path $env:LOCALAPPDATA "RogerRUD2Agent"
$StartupDir = [Environment]::GetFolderPath("Startup")
$ShortcutPath = Join-Path $StartupDir "RogerRUD2Agent.lnk"

if (-not (Test-Path $AgentSrc)) {
    Write-Host "[BLAD] Nie znaleziono pliku roger_agent.py: $AgentSrc" -ForegroundColor Red
    exit 1
}

function Find-Python {
    foreach ($cmd in @("py", "python", "python3")) {
        try {
            if ($cmd -eq "py") {
                $ver = & py -3 --version 2>&1
                if ($LASTEXITCODE -eq 0 -and $ver -match "Python 3") {
                    return @("py", "-3")
                }
            } else {
                $ver = & $cmd --version 2>&1
                if ($LASTEXITCODE -eq 0 -and $ver -match "Python 3") {
                    return @($cmd)
                }
            }
        } catch {}
    }
    return $null
}

$PyCmd = Find-Python
if (-not $PyCmd) {
    Write-Host "[UWAGA] Nie wykryto Python 3 w systemie." -ForegroundColor Yellow
    $ans = Read-Host "Zainstalowac Python 3.12 automatycznie przez winget? (t/n) [t]"
    if ([string]::IsNullOrWhiteSpace($ans) -or $ans -match "^[tTyY]") {
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            winget install -e --id Python.Python.3.12 --accept-source-agreements --accept-package-agreements
            $env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")
            $PyCmd = Find-Python
        } else {
            Write-Host "[BLAD] Brak narzedzia winget. Pobierz Python 3 ze strony https://www.python.org/downloads/ (zaznacz 'Add Python to PATH')." -ForegroundColor Red
            exit 1
        }
    }
}

if (-not $PyCmd) {
    Write-Host "[BLAD] Nadal nie wykryto Python 3. Uruchom ponownie terminal lub instalator po instalacji Pythona." -ForegroundColor Red
    exit 1
}

Write-Host "[OK] Wykryto Python: $($PyCmd -join ' ')" -ForegroundColor Green
Write-Host ""

# Pytania konfiguracyjne
$DefaultUrl = "https://roger.twojadomena.pl"
$ServerBase = Read-Host "Adres serwera panelu WWW (np. https://roger.twojadomena.pl) [$DefaultUrl]"
if ([string]::IsNullOrWhiteSpace($ServerBase)) { $ServerBase = $DefaultUrl }
$ServerBase = $ServerBase.TrimEnd("/")

if ($ServerBase -match "^https://") {
    $WsBase = $ServerBase -replace "^https://", "wss://"
} elseif ($ServerBase -match "^http://") {
    $WsBase = $ServerBase -replace "^http://", "ws://"
} else {
    $ServerBase = "https://$ServerBase"
    $WsBase = $ServerBase -replace "^https://", "wss://"
}

$DefaultStation = $env:COMPUTERNAME
$StationName = Read-Host "Nazwa tego stanowiska [$DefaultStation]"
if ([string]::IsNullOrWhiteSpace($StationName)) { $StationName = $DefaultStation }

$VerifyAns = Read-Host "Weryfikowac certyfikat SSL? (t = Let's Encrypt, n = samopodpisany) [t]"
$VerifySsl = $true
if ($VerifyAns -match "^[nN]") { $VerifySsl = $false }

$TokenSecure = Read-Host "Token agenta (AGENT_TOKEN z serwera, Enter = pomin)" -AsSecureString
$Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($TokenSecure)
$AgentToken = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)
[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)

$AutoStartAns = Read-Host "Uruchamiac automatycznie w tle przy logowaniu do Windows? (t/n) [t]"
$EnableAutoStart = [string]::IsNullOrWhiteSpace($AutoStartAns) -or ($AutoStartAns -match "^[tTyY]")

# 1. Kopiowanie plików
Write-Host ""
Write-Host "[1/5] Kopiowanie plikow do $InstallDir..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item -Force $AgentSrc (Join-Path $InstallDir "roger_agent.py")
if (Test-Path $ReqSrc) {
    Copy-Item -Force $ReqSrc (Join-Path $InstallDir "requirements.txt")
}

# 2. Tworzenie .venv i instalacja pakietów
Write-Host "[2/5] Tworzenie srodowiska Python (.venv) i instalacja pakietow (hidapi, websockets, requests)..." -ForegroundColor Yellow
$VenvDir = Join-Path $InstallDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$VenvPythonW = Join-Path $VenvDir "Scripts\pythonw.exe"
if (-not (Test-Path $VenvPython)) {
    if ($PyCmd.Count -eq 2) {
        & $PyCmd[0] $PyCmd[1] -m venv $VenvDir
    } else {
        & $PyCmd[0] -m venv $VenvDir
    }
}
& $VenvPython -m pip install --upgrade pip --quiet
& $VenvPython -m pip install hidapi websockets requests urllib3 --quiet

# 3. Zapis konfiguracji i tokena
Write-Host "[3/5] Zapisywanie konfiguracji..." -ForegroundColor Yellow
$ConfigObj = [ordered]@{
    serverUrl = "$WsBase/ws/reader-agent"
    serverFallbackHttp = "$ServerBase/api/reader/push-card"
    workstationName = $StationName
    verifySsl = $VerifySsl
    device = "auto"
    alwaysListen = $true
}
$ConfigPath = Join-Path $InstallDir "agent_config.json"
$ConfigObj | ConvertTo-Json -Depth 4 | Set-Content -Path $ConfigPath -Encoding UTF8

$TokenPath = Join-Path $InstallDir ".agent_token"
if (-not [string]::IsNullOrWhiteSpace($AgentToken)) {
    Set-Content -Path $TokenPath -Value $AgentToken.Trim() -NoNewline -Encoding ASCII
}

# 4. Skrypty pomocnicze
Write-Host "[4/5] Tworzenie skryptow uruchamiania..." -ForegroundColor Yellow
$StartBat = @"
@echo off
chcp 65001 >nul
cd /d "%~dp0"
"%~dp0.venv\Scripts\python.exe" "%~dp0roger_agent.py"
pause
"@
Set-Content -Path (Join-Path $InstallDir "uruchom_konsola.bat") -Value $StartBat -Encoding ASCII

$TestBat = @"
@echo off
chcp 65001 >nul
cd /d "%~dp0"
"%~dp0.venv\Scripts\python.exe" "%~dp0roger_agent.py" --test-reader
pause
"@
Set-Content -Path (Join-Path $InstallDir "test_czytnika.bat") -Value $TestBat -Encoding ASCII

$StartVbs = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "$InstallDir"
WshShell.Run """$VenvPythonW"" ""$InstallDir\roger_agent.py""", 0, False
"@
$VbsPath = Join-Path $InstallDir "uruchom_w_tle.vbs"
Set-Content -Path $VbsPath -Value $StartVbs -Encoding ASCII

# 5. Autostart i uruchomienie
Write-Host "[5/5] Konfiguracja autostartu i uruchamianie agenta..." -ForegroundColor Yellow
if ($EnableAutoStart) {
    $WshShell = New-Object -ComObject WScript.Shell
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = "wscript.exe"
    $Shortcut.Arguments = "`"$VbsPath`""
    $Shortcut.WorkingDirectory = $InstallDir
    $Shortcut.Description = "Roger RUD-2 USB Reader Agent"
    $Shortcut.Save()
}

# Zatrzymaj poprzedni proces jeśli działa
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*roger_agent.py*" } | ForEach-Object {
    try { Stop-Process -Id $_.ProcessId -Force } catch {}
}

Start-Process -FilePath "wscript.exe" -ArgumentList "`"$VbsPath`"" -WorkingDirectory $InstallDir

Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "   SUKCES! AGENT ROGER RUD-2 ZOSTAŁ ZAINSTALOWANY I URUCHOMIONY!" -ForegroundColor Green
Write-Host "   Folder:       $InstallDir" -ForegroundColor Green
Write-Host "   Konfiguracja: $ConfigPath" -ForegroundColor Green
Write-Host "   Test lokalny: $InstallDir\test_czytnika.bat" -ForegroundColor Green
Write-Host "   Logi w oknie: $InstallDir\uruchom_konsola.bat" -ForegroundColor Green
if ($EnableAutoStart) {
    Write-Host "   Autostart:    WLACZONY ($ShortcutPath)" -ForegroundColor Green
}
Write-Host "======================================================================" -ForegroundColor Green
