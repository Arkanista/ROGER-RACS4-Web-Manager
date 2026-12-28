# ==============================================================================
# Instalator natywnej uslugi Windows: RogerTlsProxy (TLS 1.3 / mTLS)
# Szyfruje ruch TCP miedzy serwerem Roger PR Master a ROGER RACS4 Web Manager
# ==============================================================================
$ErrorActionPreference = "Stop"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "[BLAD] Uruchom instalator jako Administrator (prawy przycisk -> Uruchom jako administrator)." -ForegroundColor Red
    exit 1
}

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host "   INSTALATOR PROXY TLS 1.3 / mTLS DLA ROGER PR MASTER (WINDOWS)" -ForegroundColor Cyan
Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host ""

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ExeSrc = Join-Path $ScriptDir "roger-tls-proxy.exe"
if (-not (Test-Path $ExeSrc)) {
    $ExeSrc = Join-Path (Split-Path -Parent $ScriptDir) "dist\roger-tls-proxy.exe"
}
if (-not (Test-Path $ExeSrc)) {
    Write-Host "[BLAD] Nie znaleziono pliku roger-tls-proxy.exe!" -ForegroundColor Red
    Write-Host "Uruchom najpierw build.sh lub pobierz gotowa paczke z Releases." -ForegroundColor Yellow
    exit 1
}

$InstallDir = "C:\Program Files\RogerTlsProxy"
$ServiceName = "RogerTlsProxy"

$ListenPort = Read-Host "Port nasluchu szyfrowanego TLS [64443]"
if ([string]::IsNullOrWhiteSpace($ListenPort)) { $ListenPort = "64443" }

$TargetAddr = Read-Host "Lokalny adres Roger PR Master [127.0.0.1:64181]"
if ([string]::IsNullOrWhiteSpace($TargetAddr)) { $TargetAddr = "127.0.0.1:64181" }

$ExtraHosts = Read-Host "Dodatkowe IP/domena tego serwera Windows do certyfikatu (Enter = wykryj automatycznie)"
$AllowIps = Read-Host "Dozwolone IP serwera panelu WWW (allowlista, np. 192.168.1.50, Enter = wszystkie)"

$MtlsAns = Read-Host "Wymagac certyfikatu klienta mTLS? (t/n, zalecane: t) [t]"
$UseMtls = [string]::IsNullOrWhiteSpace($MtlsAns) -or ($MtlsAns -match "^[tTyY]")

$BlockPlainAns = Read-Host "Zablokowac w Zaporze Windows zewnetrzny dostep do jawnego portu 64181? (t/n) [n]"
$BlockPlain = $BlockPlainAns -match "^[tTyY]"

# 1. Kopiowanie pliku wykonywalnego
Write-Host ""
Write-Host "[1/4] Instalacja plikow w $InstallDir..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
$ExistingSvc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
if ($ExistingSvc) {
    Stop-Service -Name $ServiceName -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 1
}
$ExeDst = Join-Path $InstallDir "roger-tls-proxy.exe"
Copy-Item -Force $ExeSrc $ExeDst

# 2. Generowanie certyfikatów i konfiguracji
Write-Host "[2/4] Konfiguracja certyfikatow TLS 1.3 / mTLS..." -ForegroundColor Yellow
$CfgPath = Join-Path $InstallDir "proxy_config.json"
if (-not (Test-Path $CfgPath)) {
    $InitArgs = @("init", "--dir", $InstallDir, "--listen", "0.0.0.0:$ListenPort", "--target", $TargetAddr)
    if (-not [string]::IsNullOrWhiteSpace($ExtraHosts)) { $InitArgs += @("--hosts", $ExtraHosts) }
    if (-not [string]::IsNullOrWhiteSpace($AllowIps)) { $InitArgs += @("--allow", $AllowIps) }
    if (-not $UseMtls) { $InitArgs += "--no-mtls" }
    & $ExeDst @InitArgs
} else {
    Write-Host "[INFO] Wykryto istniejacy plik $CfgPath — zachowano obecne certyfikaty." -ForegroundColor Cyan
}

# 3. Zapora Windows
Write-Host "[3/4] Konfiguracja Zapory Windows..." -ForegroundColor Yellow
netsh advfirewall firewall delete rule name="Roger TLS Proxy (TCP $ListenPort)" | Out-Null
netsh advfirewall firewall add rule name="Roger TLS Proxy (TCP $ListenPort)" dir=in action=allow protocol=TCP localport=$ListenPort | Out-Null

if ($BlockPlain) {
    netsh advfirewall firewall delete rule name="Roger PR Master Block Plain TCP 64181" | Out-Null
    netsh advfirewall firewall add rule name="Roger PR Master Block Plain TCP 64181" dir=in action=block protocol=TCP localport=64181 remoteip=Any | Out-Null
    Write-Host "[OK] Zablokowano zewnetrzny dostep do jawnego portu TCP 64181 (lokalne 127.0.0.1 nadal dziala)." -ForegroundColor Green
}

# 4. Rejestracja usługi Windows
Write-Host "[4/4] Rejestracja i uruchamianie uslugi Windows ($ServiceName)..." -ForegroundColor Yellow
$BinPath = "`"$ExeDst`" run --config `"$CfgPath`""
if ($ExistingSvc) {
    sc.exe config $ServiceName binPath= $BinPath start= auto | Out-Null
} else {
    sc.exe create $ServiceName binPath= $BinPath start= auto DisplayName= "Roger PR Master TLS Proxy" | Out-Null
}
sc.exe description $ServiceName "Szyfrujace proxy TLS 1.3 / mTLS dla serwera kontroli dostepu Roger PR Master" | Out-Null
sc.exe failure $ServiceName reset= 86400 actions= restart/3000/restart/5000/restart/10000 | Out-Null

Start-Service -Name $ServiceName
Start-Sleep -Seconds 1
$Svc = Get-Service -Name $ServiceName
Write-Host ""
Write-Host "======================================================================" -ForegroundColor Green
Write-Host "   STATUS USLUGI: $($Svc.Status)" -ForegroundColor Green
Write-Host "   Katalog:       $InstallDir" -ForegroundColor Green
Write-Host "   Port TLS:      $ListenPort -> $TargetAddr" -ForegroundColor Green
Write-Host "   Certyfikaty dla panelu WWW:" -ForegroundColor Green
Write-Host "     - $InstallDir\ca.crt" -ForegroundColor Cyan
if ($UseMtls) {
    Write-Host "     - $InstallDir\client.crt" -ForegroundColor Cyan
    Write-Host "     - $InstallDir\client.key" -ForegroundColor Cyan
}
$Fp = & $ExeDst fingerprint --cert (Join-Path $InstallDir "server.crt")
Write-Host "   Odcisk SHA-256 serwera: $Fp" -ForegroundColor Yellow
Write-Host "======================================================================" -ForegroundColor Green
