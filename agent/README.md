# Roger RUD-2 USB Reader Agent (Linux i Windows)

Wieloplatformowy agent obsługujący fizyczny czytnik zbliżeniowy USB **Roger RUD-2** (`VID 0x23E7`, `PID 0x0006`).
Odczytuje karty w czasie rzeczywistym i przesyła je do serwera **ROGER RACS4 Web Manager** przez WebSocket (`wss://`) lub fallback HTTP (`POST /api/reader/push-card`).

- **Linux:** bezpośredni odczyt z `/dev/hidraw*` + usługa `systemd`.
- **Windows 10/11:** standardowy sterownik USB HID przez `hidapi` (prosty instalator lub wersja przenośna portable).

## Zawartość katalogu

- `roger_agent.py` — główny skrypt agenta (Linux + Windows, obsługuje `--test-reader` oraz `--config`)
- `requirements.txt` — lista zależności Python (`websockets`, `requests`, `urllib3`, `hidapi` na Windows)
- `agent_config.example.json` — przykładowy plik konfiguracji
- `install_agent_daemon.sh` — interaktywny instalator usługi `systemd` dla Linuksa
- `windows/` — prosty instalator (`install_agent_windows.bat` / `.ps1`), deinstalator, kreator `roger-agent.exe` (`build_exe.ps1`) oraz skrypt pakowania ZIP (`build_portable_zip.sh`)
- `windows-portable/` — wersja przenośna **bez instalatora** (do wypakowania samemu)

---

## Linux — instrukcja krok po kroku

### 1. Podłączenie czytnika i sprawdzenie USB
Wepnij czytnik Roger RUD-2 do portu USB i sprawdź, czy system go widzi:
```bash
lsusb | grep -iE "23e7|roger"
```
Powinien pojawić się wpis z identyfikatorem `23e7:0006`.

### 2. Pobranie `AGENT_TOKEN` z serwera (jeśli włączony)
Jeśli serwer został zainstalowany przez `install.sh` z włączonym tokenem, odczytaj go na serwerze:
```bash
sudo grep '^AGENT_TOKEN=' /etc/roger-web-manager/agent.env
```

### 3. Instalacja agenta jako usługi `systemd`
```bash
cd agent
chmod +x install_agent_daemon.sh
sudo ./install_agent_daemon.sh
```
Instalator:
- zainstaluje `python3`, `python3-websockets`, `python3-requests`,
- utworzy regułę `/etc/udev/rules.d/99-roger-rud2.rules` (dostęp do `/dev/hidraw*` dla `23e7:0006`),
- zapyta o adres URL serwera panelu (np. `https://roger.twojadomena.pl`), nazwę stanowiska, weryfikację SSL (`t` dla Let's Encrypt, `n` dla certyfikatu samopodpisanego) oraz `AGENT_TOKEN`,
- zapisze konfigurację w `/opt/roger-agent/agent_config.json` i token w `/opt/roger-agent/.agent_token` (`chmod 600`),
- uruchomi i włączy przy starcie usługę `roger-agent.service`.

### 4. Weryfikacja i test lokalny
```bash
# Status usługi i ostatnie logi
sudo ./install_agent_daemon.sh --status

# Podgląd logów na żywo
journalctl -u roger-agent -f

# Lokalny test samego czytnika (bez łączenia z serwerem)
python3 /opt/roger-agent/roger_agent.py --test-reader
```

### 5. Zarządzanie usługą
- Restart po edycji `/opt/roger-agent/agent_config.json`: `sudo systemctl restart roger-agent`
- Deinstalacja: `sudo ./install_agent_daemon.sh --uninstall`

### 6. Rozwiązywanie problemów (Linux)
- **Brak urządzenia w `lsusb`:** sprawdź przewód USB lub inny port (unikaj pasywnych hubów USB).
- **`Permission denied` na `/dev/hidraw*`:** przeładuj reguły `sudo udevadm control --reload-rules && sudo udevadm trigger` i przepnij czytnik.
- **Błąd SSL (`CERTIFICATE_VERIFY_FAILED`):** przy certyfikacie samopodpisanym ustaw `"verifySsl": false` w `/opt/roger-agent/agent_config.json` i zrestartuj `roger-agent`.
- **Błąd `401 Unauthorized`:** sprawdź, czy wartość w `/opt/roger-agent/.agent_token` jest identyczna jak `AGENT_TOKEN` na serwerze (bez dodatkowych spacji/znaków nowej linii).

---

## Windows 10 / 11 — instrukcja krok po kroku

Czytnik Roger RUD-2 działa na Windows jako standardowe urządzenie **USB HID** — nie wymaga instalowania żadnych sterowników producenta.

### Opcja A: Prosty instalator (zalecane)
1. Pobierz repozytorium (lub folder `agent/`).
2. Podłącz czytnik USB Roger RUD-2 do komputera.
3. Uruchom dwukrotnie plik **`agent\windows\install_agent_windows.bat`**.
   - Jeśli w systemie brakuje Python 3, instalator zaproponuje automatyczną instalację przez `winget` (lub wskaże link do `python.org`).
4. Odpowiedz na pytania: adres panelu WWW, nazwa stanowiska, weryfikacja SSL (`t`/`n`), `AGENT_TOKEN` oraz autostart przy logowaniu.
5. Agent zostanie zainstalowany w `%LOCALAPPDATA%\RogerRUD2Agent` z izolowanym `.venv` i uruchomiony w tle.

Przydatne pliki w `%LOCALAPPDATA%\RogerRUD2Agent`:
- `test_czytnika.bat` — test lokalny odczytu kart
- `uruchom_konsola.bat` — uruchomienie w oknie z podglądem logów
- `uruchom_w_tle.vbs` — ciche uruchomienie w tle
- Deinstalacja: `agent\windows\uninstall_agent_windows.bat`

### Opcja B: Wersja przenośna bez instalatora (Portable)
Możesz spakować gotową paczkę ZIP poleceniem:
```bash
./agent/windows/build_portable_zip.sh
```
Lub użyć bezpośrednio plików z `agent/windows-portable/` (obok `roger_agent.py` i `requirements.txt`):
1. Wypakuj folder np. do `C:\RogerRUD2Agent\`.
2. Uruchom **`configure.bat`** i wpisz adres serwera, nazwę stanowiska, opcję SSL oraz `AGENT_TOKEN`.
3. *(Opcjonalnie)* uruchom **`test_reader.bat`**, aby sprawdzić odczyt kart lokalnie.
4. Uruchom **`start_agent.bat`** (przy pierwszym starcie utworzy lokalne `.venv` i zainstaluje zależności).
5. Aby działał w tle bez okna konsoli, użyj **`start_agent_background.vbs`** (możesz wkleić skrót do `Win+R` → `shell:startup`).

### Opcja C: Budowanie samodzielnego `roger-agent.exe` (bez Pythona na docelowym PC)
Na komputerze z Windows i Pythonem 3.10–3.12 uruchom w PowerShell:
```powershell
cd agent\windows
.\build_exe.ps1
```
Powstanie pojedynczy plik `agent\windows\dist\roger-agent.exe`, który można skopiować obok `agent_config.json` (i opcjonalnie `.agent_token`).
