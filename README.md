# ROGER RACS4 Web Manager

<p align="center">
  <img src="https://img.shields.io/badge/Licencja-MIT-blue.svg" alt="Licencja MIT" />
  <img src="https://img.shields.io/badge/Node.js-22%2B-339933.svg?logo=node.js&logoColor=white" alt="Node.js 22+" />
  <img src="https://img.shields.io/badge/Frontend-React%20%2B%20Vite-61DAFB.svg?logo=react&logoColor=black" alt="React + Vite" />
  <img src="https://img.shields.io/badge/System-Roger%20RACS%204-0f172a.svg" alt="Roger RACS 4" />
  <a href="https://buymeacoffee.com/arkanis" target="_blank">
    <img src="https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=flat&logo=buy-me-a-coffee&logoColor=black" alt="Buy Me a Coffee" />
  </a>
</p>

> **Projekt Ci pomógł i oszczędził czas?** Postaw mi kawę, aby wesprzeć dalszy rozwój:
> **[buymeacoffee.com/arkanis](https://buymeacoffee.com/arkanis)** — dziękuję za wsparcie!

**ROGER RACS4 Web Manager** to nowoczesny, lekki panel WWW (Node.js + React + SQLite) do codziennego zarządzania systemem kontroli dostępu **Roger RACS 4 (PR Master)** z przeglądarki — z wbudowanym konfiguratorem połączenia z PR Master oraz agentem do obsługi czytnika biurkowego USB **Roger RUD-2** (Linux i Windows).

---

## Dlaczego powstał ten projekt?

Powód jest prosty: fabryczny **Roger Remote Monitor** jest po prostu tragicznym oprogramowaniem do codziennej pracy. To przestarzała, toporna aplikacja desktopowa przywiązana wyłącznie do Windows, z nieergonomicznym interfejsem rodem sprzed dwóch dekad, bez sensownej wyszukiwarki, bez sprawdzania duplikatów kart na żywo, bez wygodnego eksportu i filtrowania historii, bez dostępu z przeglądarki czy z innych systemów (Linux / macOS) oraz bez współczesnych zabezpieczeń takich jak **2FA** czy **Passkey**.

**ROGER RACS4 Web Manager** powstał po to, aby całkowicie zastąpić Remote Monitor w codziennej administracji:
- działa w dowolnej przeglądarce — niezależnie od systemu operacyjnego,
- komunikuje się bezpośrednio z serwerem **PR Master** przez ten sam protokół TCP,
- pozwala szybko i bez błędów zarządzać użytkownikami oraz kartami (także z fizycznego czytnika USB **RUD-2**),
- daje czytelny podgląd zdarzeń na żywo (SSE), trwałą historię w SQLite, dziennik audytu oraz role i nowoczesne uwierzytelnianie (2FA TOTP + Passkey/FIDO2).

---

## Najważniejsze funkcje

- **Konfigurator połączenia z Roger PR Master w panelu WWW:**
  - dedykowane okno konfiguracji (adres IP/host, port TCP `64181`, login i zamaskowane hasło operatora),
  - przycisk **Testuj połączenie** z pomiarem czasu odpowiedzi (`ms`) i odczytem wersji PR Master bez przerywania aktywnego połączenia,
  - zapis do `web/server/config.json` (`chmod 600`) i natychmiastowe ponowne połączenie bez restartu serwera.
- **Użytkownicy i karty zbliżeniowe:**
  - dodawanie, edycja, blokowanie i usuwanie posiadaczy kart bezpośrednio w Roger PR Master,
  - automatyczne przeliczanie formatów kart (`40-bit`, `24-bit`, `Wiegand 8,16-bit`),
  - sprawdzanie dostępności karty na żywo w trakcie wpisywania (blokada duplikatów + szybki link do profilu właściciela karty),
  - domyślnie zamaskowane pole kodu PIN z przyciskiem podglądu (SVG),
  - podgląd pełnej historii przejść danej osoby/karty, eksport CSV i wydruk raportów.
- **Przejścia i zamki:**
  - podgląd statusu kontrolerów, otwarcie impulsowe, blokada/odblokowanie stałe i tryb normalny,
  - globalne sterowanie wszystkimi przejściami oraz test łączności RS485 (pojedynczy i zbiorczy).
- **Zdarzenia na żywo i trwała historia:**
  - strumień zdarzeń w czasie rzeczywistym przez **Server-Sent Events (SSE)**,
  - trwały zapis zdarzeń w lokalnej bazie **SQLite** z filtrowaniem, paginacją, eksportem CSV i wydrukiem.
- **Dziennik audytu:**
  - rejestracja zmian użytkowników, kart, ustawień, prób logowania i operacji sterowania zamkami.
- **Bezpieczeństwo klasy produkcyjnej:**
  - logowanie oparte na ciasteczku sesyjnym `HttpOnly; Secure; SameSite=Strict` (bez JWT w `localStorage`),
  - dwuskładnikowe uwierzytelnianie **2FA (TOTP)** + kody ratunkowe,
  - obsługa kluczy **Passkey / WebAuthn / FIDO2** (jako 2FA oraz logowanie bezhasłowe),
  - role dostępu: `ADMIN`, `OPERATOR`, `VIEWER`,
  - ochrona przed brute-force (blokada konta i limitowanie prób po IP), nagłówki `helmet`, sanityzacja wejścia i zabezpieczenie agenta USB tokenem `AGENT_TOKEN`.
- **Profile, awatary i Opcje programu:**
  - okno **Moje konto** (wgrywanie/skalowanie zdjęcia, losowanie awatara, zmiana hasła, zarządzanie 2FA/Passkey),
  - okno **Opcje programu** (czas trwania sesji, retencja dziennika i historii przejść z ręcznym czyszczeniem),
  - podgląd stanu serwera na żywo: zajętość dysku, rozmiar bazy SQLite, RAM, uptime, ważność certyfikatu SSL oraz status PR Master i czytnika RUD-2.
- **Czytnik biurkowy USB Roger RUD-2 (Linux i Windows):**
  - agent Python z obsługą Linux (`hidraw` + `systemd`) oraz Windows (`hidapi` — prosty instalator, wersja przenośna **portable** bez instalatora oraz opcjonalny skrypt do zbudowania `.exe`).

---

## Wymagania

- **Serwer aplikacji:** Linux (Debian 12/13, Ubuntu 22.04/24.04 lub kontener Proxmox LXC).
- **Node.js:** wersja **22 LTS lub nowsza** (wymagane ze względu na wbudowany moduł `node:sqlite`).
- **System Roger RACS 4:** dostęp sieciowy TCP do serwera **PR Master** z włączonym protokołem zdalnego monitora (domyślnie port `64181`).
- **Reverse proxy HTTPS:** Nginx (wymagany m.in. dla bezpiecznych ciasteczek `Secure` oraz **Passkey / WebAuthn**).
- *(Opcjonalnie)* fizyczny czytnik USB **Roger RUD-2** na stanowisku z systemem **Linux** lub **Windows 10/11**.

---

## Szybka instalacja (automatyczna — Debian / Ubuntu / Proxmox LXC)

```bash
git clone https://github.com/Arkanista/ROGER-RACS4-Web-Manager.git
cd ROGER-RACS4-Web-Manager
chmod +x install.sh
sudo ./install.sh
```

Instalator `install.sh` automatycznie:
1. Zapyta o katalog instalacji, domenę/IP, dane połączenia do PR Master oraz hasło startowe konta `admin`.
2. Opcjonalnie wygeneruje bezpieczny token `AGENT_TOKEN` dla czytnika USB RUD-2.
3. Zainstaluje pakiety systemowe (`nginx`, `openssl`, `curl`) i **Node.js 22 LTS** (jeśli brak).
4. Zapisze `web/server/config.json` (`chmod 600`) oraz `/etc/roger-racs4-web-manager/agent.env` (`chmod 600`).
5. Zainstaluje zależności `npm` i zbuduje produkcyjny frontend (`vite build`).
6. Skonfiguruje Nginx (HTTPS, przekierowanie z portu 80, WebSocket `/ws/`, SSE `/api/events`) oraz usługę `systemd` `roger-web-manager.service`.

---

## Konfiguracja połączenia z serwerem Roger PR Master (krok po kroku)

### Krok 1: Przygotowanie po stronie systemu Roger RACS 4
1. Upewnij się, że usługa/program **PR Master** działa i ma włączony serwer zdalnego monitora TCP (**Remote Monitor**, domyślnie port `64181`).
2. Sprawdź lub utwórz konto operatora w PR Master (np. `ADMIN` lub dedykowane konto z uprawnieniami do zarządzania użytkownikami i drzwiami).
3. W zaporze sieciowej (Windows Firewall / router) zezwól na ruch przychodzący TCP na port `64181` z adresu IP serwera, na którym działa **ROGER RACS4 Web Manager**.

### Krok 2: Konfiguracja w panelu WWW (zalecane)
1. Zaloguj się do panelu na konto z rolą **ADMIN**.
2. Kliknij segment statusu **PR Master** w górnym nagłówku *(lub otwórz **Opcje → Konfiguruj PR Master**)*.
3. Wypełnij pola formularza:
   - **Adres IP lub nazwa hosta serwera PR Master** (np. `192.168.1.100`),
   - **Port TCP** (domyślnie `64181`),
   - **Login operatora PR Master** (np. `ADMIN`),
   - **Hasło operatora PR Master** (domyślnie zasłonięte; puste przy edycji zachowuje dotychczasowe hasło).
4. Kliknij **Testuj połączenie**, aby sprawdzić łączność TCP, wersję PR Master oraz poprawność loginu i hasła (czas odpowiedzi w `ms`).
5. Kliknij **Zapisz i połącz** — konfiguracja trafi do `web/server/config.json` (`chmod 600`), a backend natychmiast nawiąże nowe połączenie.

### Krok 3: Alternatywnie przez plik `config.json` lub zmienne środowiskowe
```bash
cp web/server/config.example.json web/server/config.json
chmod 600 web/server/config.json
nano web/server/config.json
```
```json
{
  "webPort": 3005,
  "rogerHost": "192.168.1.100",
  "rogerPort": 64181,
  "username": "ADMIN",
  "password": "TWOJE_HASLO_PR_MASTER"
}
```
Zmienne środowiskowe nadpisujące plik `config.json`:
- `PORT` — port backendu (domyślnie `3005`)
- `ROGER_HOST`, `ROGER_PORT`, `ROGER_USERNAME`, `ROGER_PASSWORD`
- `ADMIN_INITIAL_PASSWORD` — hasło konta `admin` przy pierwszym uruchomieniu bazy SQLite (jeśli brak, tworzone jest tymczasowe `admin123` — zmień je od razu po zalogowaniu)
- `AGENT_TOKEN` — wspólny sekret autoryzujący agenta czytnika USB RUD-2
- `APP_URL`, `CORS_ORIGINS`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGIN`, `JWT_SECRET`, `SSL_CERT_PATH`

---

## Instalacja ręczna serwera (krok po kroku)

```bash
git clone https://github.com/Arkanista/ROGER-RACS4-Web-Manager.git
cd ROGER-RACS4-Web-Manager

cd web/server && npm install --omit=dev
cd ../client && npm install && npm run build
cd ../..

cp web/server/config.example.json web/server/config.json
chmod 600 web/server/config.json
cd web/server && node index.js
```

### Konfiguracja Nginx (fragment dla HTTPS, WebSocket i SSE)
```nginx
location /ws/ {
    proxy_pass http://127.0.0.1:3005;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 86400s;
}

location /api/events {
    proxy_pass http://127.0.0.1:3005;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto https;
    proxy_buffering off;
    proxy_cache off;
    chunked_transfer_encoding off;
    proxy_read_timeout 86400s;
}

location / {
    proxy_pass http://127.0.0.1:3005;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
}
```

### Certyfikat Let's Encrypt i Passkey (FIDO2)
Przeglądarki wymagają **prawidłowego certyfikatu HTTPS na nazwie domenowej** (nie na gołym adresie IP) do rejestracji i logowania kluczami Passkey.
Jeśli serwer działa wyłącznie w sieci LAN, możesz użyć wyzwania **DNS-01** w `certbot` (np. przez Cloudflare lub API swojego rejestratora DNS).

---

## Czytnik biurkowy USB Roger RUD-2 — instrukcja krok po kroku

### Na stacji roboczej Linux (Debian / Ubuntu / Mint / Fedora / Arch)

1. **Podłącz czytnik RUD-2** do portu USB i sprawdź, czy system go wykrywa:
   ```bash
   lsusb | grep -iE "23e7|roger"
   ```
   Oczekiwany identyfikator urządzenia: `23e7:0006`.
2. **Odczytaj `AGENT_TOKEN` z serwera** (jeśli włączony przez `install.sh`):
   ```bash
   sudo grep '^AGENT_TOKEN=' /etc/roger-web-manager/agent.env
   ```
3. **Uruchom instalator usługi `systemd`:**
   ```bash
   cd agent
   chmod +x install_agent_daemon.sh
   sudo ./install_agent_daemon.sh
   ```
   Instalator doda reguły `udev` (`/etc/udev/rules.d/99-roger-rud2.rules`), zainstaluje zależności Python, zapyta o URL serwera, nazwę stanowiska, opcję weryfikacji SSL (`t` dla Let's Encrypt, `n` dla samopodpisanego) oraz `AGENT_TOKEN`, a następnie uruchomi `roger-agent.service`.
4. **Sprawdź działanie:**
   ```bash
   sudo ./install_agent_daemon.sh --status
   journalctl -u roger-agent -f
   # Lokalny test samego czytnika bez łączenia z serwerem:
   python3 /opt/roger-agent/roger_agent.py --test-reader
   ```
5. W panelu WWW kliknij segment **Czytnik USB** w nagłówku i przyłóż kartę — powinna pojawić się natychmiast wraz ze wszystkimi formatami (`40-bit`, `24-bit`, `8,16-bit`).

> **Rozwiązywanie problemów (Linux):** przy błędzie `Permission denied` na `/dev/hidraw*` wykonaj `sudo udevadm control --reload-rules && sudo udevadm trigger` i przepnij kabel USB. Przy certyfikacie samopodpisanym ustaw `"verifySsl": false` w `/opt/roger-agent/agent_config.json` i zrestartuj `sudo systemctl restart roger-agent`.

### Na stacji roboczej Windows 10 / 11

Roger RUD-2 działa na Windows jako standardowe urządzenie **USB HID** (nie wymaga sterowników producenta). Masz do wyboru dwie gotowe opcje:

#### Opcja A: Prosty instalator
1. Podłącz czytnik USB Roger RUD-2 do komputera.
2. Uruchom dwukrotnie **`agent\windows\install_agent_windows.bat`**.
3. Jeśli brakuje Python 3, instalator zaproponuje automatyczną instalację przez `winget`.
4. Podaj adres panelu WWW, nazwę stanowiska, weryfikację SSL (`t`/`n`), `AGENT_TOKEN` oraz wybierz autostart w tle.
5. Agent zostanie zainstalowany w `%LOCALAPPDATA%\RogerRUD2Agent` (z lokalnym `.venv` i skrótami `test_czytnika.bat` oraz `uruchom_konsola.bat`). Deinstalacja: `agent\windows\uninstall_agent_windows.bat`.

#### Opcja B: Wersja przenośna bez instalatora (Portable)
1. Wygeneruj gotowy ZIP (`./agent/windows/build_portable_zip.sh`) albo skopiuj zawartość `agent\windows-portable\` razem z `roger_agent.py` i `requirements.txt`.
2. Wypakuj folder np. do `C:\RogerRUD2Agent\`.
3. Uruchom **`configure.bat`** (utworzy `agent_config.json` i `.agent_token`).
4. *(Opcjonalnie)* sprawdź odczyt kart uruchamiając **`test_reader.bat`**.
5. Uruchom **`start_agent.bat`** (przy pierwszym starcie utworzy lokalne `.venv` i zainstaluje `hidapi`, `websockets`, `requests`).
6. Do cichego uruchamiania w tle użyj **`start_agent_background.vbs`** (skrót możesz wkleić do `Win+R` → `shell:startup`).

#### Opcja C: Samodzielny plik `roger-agent.exe`
Na komputerze z Windows i Pythonem uruchom w PowerShell `agent\windows\build_exe.ps1` — utworzy `agent\windows\dist\roger-agent.exe` gotowy do uruchomienia bez Pythona na docelowej stacji.

Pełny opis agenta znajduje się w [agent/README.md](agent/README.md).

---

## Szyfrowanie połączenia z PR Master (Proxy TLS 1.3 / mTLS na Windows)

Domyślnie protokół TCP **Roger PR Master** (`64181`) przesyła dane (hasło operatora, numery kart, zdarzenia) **bez szyfrowania**. Aby zabezpieczyć ruch w sieci LAN, repozytorium zawiera lekkie proxy w Go (`proxy-tls/`), które działa na serwerze Windows równolegle z PR Masterem jako natywna usługa systemowa:

```
[ROGER RACS4 Web Manager] ── TLS 1.3 + mTLS (64443) ──> [roger-tls-proxy.exe (Windows)] ── TCP 127.0.0.1:64181 ──> [Roger PR Master]
```

1. Skompiluj binarki (`cd proxy-tls && ./build.sh`) — otrzymasz `roger-tls-proxy.exe` (Windows) oraz gotowy ZIP `roger-tls-proxy-windows.zip`.
2. Na serwerze Windows uruchom jako Administrator **`install_proxy_windows.bat`** (lub przenośnie `start_proxy_portable.bat`).
3. Instalator wygeneruje lokalne certyfikaty **ECDSA P-256** (`ca.crt`, `client.crt`, `client.key`), skonfiguruje Zaporę Windows i uruchomi usługę **`RogerTlsProxy`**.
4. W panelu WWW otwórz **PR Master** w nagłówku, zmień port na `64443`, zaznacz **Włącz szyfrowanie TLS**, wgraj `ca.crt`, `client.crt`, `client.key`, kliknij **Testuj połączenie** i **Zapisz i połącz**.

Szczegółowa instrukcja znajduje się w [proxy-tls/README.md](proxy-tls/README.md).

---

## Bezpieczeństwo po pierwszym uruchomieniu

- [ ] Zaloguj się na konto `admin` i **zmień hasło** w oknie **Moje konto**.
- [ ] Aktywuj **2FA (TOTP)** lub zarejestruj klucz **Passkey** i zapisz kody ratunkowe w bezpiecznym miejscu.
- [ ] Dla użytkowników pracujących na co dzień utwórz osobne konta z rolą `OPERATOR` lub `VIEWER`.
- [ ] Upewnij się, że `AGENT_TOKEN` jest ustawiony na serwerze i u agenta czytnika RUD-2.
- [ ] W **Opcjach programu** ustaw odpowiednią retencję dziennika operacji i historii przejść.

---

## Przydatne polecenia (instalacja automatyczna)

```bash
# Status usługi
systemctl status roger-web-manager

# Logi na żywo
journalctl -u roger-web-manager -f

# Restart po zmianie konfiguracji
sudo systemctl restart roger-web-manager
```

---

## Wsparcie projektu

Jeśli **ROGER RACS4 Web Manager** ułatwia Ci codzienną pracę z kontrolą dostępu, możesz wesprzeć rozwój projektu symboliczną kawą:

<p align="center">
  <a href="https://buymeacoffee.com/arkanis" target="_blank">
    <img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me A Coffee" height="50" />
  </a>
</p>

## Licencja i zastrzeżenie prawne

Projekt udostępniany jest na licencji [MIT](LICENSE).
Jest to niezależne narzędzie open-source i **nie jest** oficjalnym produktem firmy Roger sp. z o.o. sp. k. Wszelkie nazwy handlowe (Roger, RACS 4, PR Master, RUD-2) należą do ich właścicieli i zostały użyte wyłącznie w celach informacyjnych.
