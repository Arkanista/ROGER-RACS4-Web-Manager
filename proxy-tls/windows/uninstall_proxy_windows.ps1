$ErrorActionPreference = "SilentlyContinue"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "[BLAD] Uruchom deinstalator jako Administrator." -ForegroundColor Red
    exit 1
}

$ServiceName = "RogerTlsProxy"
$InstallDir = "C:\Program Files\RogerTlsProxy"

Stop-Service -Name $ServiceName -Force
sc.exe delete $ServiceName | Out-Null

netsh advfirewall firewall delete rule name="Roger PR Master Block Plain TCP 64181" | Out-Null
Get-NetFirewallRule -DisplayName "Roger TLS Proxy*" | Remove-NetFirewallRule

$ans = Read-Host "Usunac takze katalog z certyfikatami ($InstallDir)? (t/n) [n]"
if ($ans -match "^[tTyY]" -and (Test-Path $InstallDir)) {
    Remove-Item -Recurse -Force $InstallDir
    Write-Host "Usunieto $InstallDir." -ForegroundColor Green
}

Write-Host "Usluga $ServiceName zostala odinstalowana." -ForegroundColor Green
