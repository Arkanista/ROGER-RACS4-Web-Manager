@echo off
chcp 65001 >nul
title Konfigurator Agenta Roger RUD-2 (Portable)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$dir = '%~dp0'.TrimEnd('\');" ^
  "$url = Read-Host 'Adres serwera panelu (np. https://roger.twojadomena.pl)';" ^
  "if ([string]::IsNullOrWhiteSpace($url)) { $url = 'https://roger.twojadomena.pl' };" ^
  "$url = $url.TrimEnd('/');" ^
  "if ($url -match '^https://') { $ws = $url -replace '^https://', 'wss://' } elseif ($url -match '^http://') { $ws = $url -replace '^http://', 'ws://' } else { $url = 'https://' + $url; $ws = $url -replace '^https://', 'wss://' };" ^
  "$name = Read-Host ('Nazwa stanowiska [' + $env:COMPUTERNAME + ']');" ^
  "if ([string]::IsNullOrWhiteSpace($name)) { $name = $env:COMPUTERNAME };" ^
  "$v = Read-Host 'Weryfikowac certyfikat SSL? (t/n) [t]';" ^
  "$verify = -not ($v -match '^[nN]');" ^
  "$cfg = [ordered]@{ serverUrl = $ws + '/ws/reader-agent'; serverFallbackHttp = $url + '/api/reader/push-card'; workstationName = $name; verifySsl = $verify; device = 'auto'; alwaysListen = $true };" ^
  "$cfg | ConvertTo-Json -Depth 4 | Set-Content -Path (Join-Path $dir 'agent_config.json') -Encoding UTF8;" ^
  "$tok = Read-Host 'Token agenta (AGENT_TOKEN, Enter = pomin)' -AsSecureString;" ^
  "$b = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($tok);" ^
  "$plain = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($b);" ^
  "[System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b);" ^
  "if (-not [string]::IsNullOrWhiteSpace($plain)) { Set-Content -Path (Join-Path $dir '.agent_token') -Value $plain.Trim() -NoNewline -Encoding ASCII };" ^
  "Write-Host 'Zapisano agent_config.json!' -ForegroundColor Green;"
pause
