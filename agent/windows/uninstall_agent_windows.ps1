$ErrorActionPreference = "SilentlyContinue"
$InstallDir = Join-Path $env:LOCALAPPDATA "RogerRUD2Agent"
$StartupDir = [Environment]::GetFolderPath("Startup")
$ShortcutPath = Join-Path $StartupDir "RogerRUD2Agent.lnk"

Write-Host "Zatrzymywanie procesu roger_agent.py..." -ForegroundColor Yellow
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*roger_agent.py*" } | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force
}

if (Test-Path $ShortcutPath) {
    Remove-Item -Force $ShortcutPath
    Write-Host "Usunieto skrot z Autostartu." -ForegroundColor Green
}

if (Test-Path $InstallDir) {
    Remove-Item -Recurse -Force $InstallDir
    Write-Host "Usunieto katalog $InstallDir." -ForegroundColor Green
}

Write-Host "Agent Roger RUD-2 zostal odinstalowany." -ForegroundColor Green
