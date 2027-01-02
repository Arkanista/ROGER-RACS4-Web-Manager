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

**ROGER RACS4 Web Manager** to nowoczesny, lekki panel WWW (Node.js + React + SQLite) do codziennego zarządzania systemem kontroli dostępu **Roger RACS 4 (PR Master)** z przeglądarki — z wbudowanym konfiguratorem połączenia z PR Master, **proxy szyfrującym TLS 1.3 / mTLS** (ponieważ fabryczny protokół PR Master ↔ Remote Monitor **nie ma żadnego szyfrowania**) oraz agentem do obsługi czytnika biurkowego USB **Roger RUD-2** (Linux i Windows).

---

## Dlaczego powstał ten projekt?

Powód jest prosty: fabryczny **Roger Remote Monitor** jest po prostu tragicznym oprogramowaniem do codziennej pracy. To przestarzała, toporna aplikacja desktopowa przywiązana wyłącznie do Windows, z nieergonomicznym interfejsem rodem sprzed dwóch dekad, bez sensownej wyszukiwarki, bez sprawdzania duplikatów kart na żywo, bez wygodnego eksportu i filtrowania historii, bez dostępu z przeglądarki czy z innych systemów (Linux / macOS) oraz bez współczesnych zabezpieczeń takich jak **2FA** czy **Passkey**.

**ROGER RACS4 Web Manager** powstał po to, aby całkowicie zastąpić Remote Monitor w codziennej administracji:
- działa w dowolnej przeglądarce — niezależnie od systemu operacyjnego,
- komunikuje się bezpośrednio z serwerem **PR Master** przez ten sam protokół TCP,
- pozwala szybko i bez błędów zarządzać użytkownikami oraz kartami (także z fizycznego czytnika USB **RUD-2**),
- daje czytelny podgląd zdarzeń na żywo (SSE), trwałą historię w SQLite, dziennik audytu oraz role i nowoczesne uwierzytelnianie (2FA TOTP + Passkey/FIDO2).

### Jak powstał ten projekt (AI & Reverse Engineering)

Cały kod źródłowy projektu — panel WWW (React + Node.js + SQLite), proxy szyfrujące TLS 1.3 / mTLS (Go), wieloplatformowy agent czytnika USB RUD-2 (Python), ikony w zasobniku systemowym, instalatory Windows (Inno Setup 6) oraz pipeline CI/CD — został **w całości napisany przez AI** pod kierunkiem autora (definiowanie wymagań, przeglądy i testy na żywym sprzęcie).

Również sama komunikacja z systemem **Roger RACS 4** — zarówno binarny protokół TCP serwera **PR Master** (`64181`), jak i protokół USB HID czytnika biurkowego **Roger RUD-2** (`VID 0x23E7 / PID 0x0006`) — została **w całości rozpracowana metodą inżynierii wstecznej (reverse engineering) przez AI**, bez dostępu do oficjalnego SDK ani zamkniętej dokumentacji producenta (wyłącznie na podstawie przechwyconych przez autora zrzutów ruchu sieciowego i testów na fizycznym sprzęcie).

> **Uwaga:** ponieważ protokół PR Master jest nieudokumentowany, przed użyciem w środowisku produkcyjnym zweryfikuj działanie na własnej instalacji i utrzymuj regularne kopie zapasowe bazy PR Master.

---

## Zrzuty ekranu

<p align="center">
  <a href="https://arkanista.github.io/ROGER-RACS4-Web-Manager/" target="_blank">
    <img src="https://img.shields.io/badge/Interaktywna%20galeria-Karuzela%20%2B%20powi%C4%99kszanie%201%3A1-0284c7?style=for-the-badge" alt="Otwórz interaktywną galerię" />
  </a>
</p>

*(Wszystkie zrzuty ekranu wykonano z użyciem wbudowanego **Trybu demo** — dane osobowe, karty, nazwy przejść, grupy, adresy IP oraz czasy zostały zanonimizowane po stronie przeglądarki. Kliknij dowolny obrazek, aby otworzyć go w natywnym powiększeniu GitHuba, albo użyj **[interaktywnej galerii z karuzelą i zoomem 1:1](https://arkanista.github.io/ROGER-RACS4-Web-Manager/)**.)*

<p align="center">
  <img src="docs/screenshots/01-users.jpg" alt="Użytkownicy i karty — ROGER RACS4 Web Manager" width="100%" />
  <br />
  <em>Użytkownicy i karty — lista posiadaczy z przeliczonymi formatami 40-bit / 24-bit / 8,16, grupami i ostatnią aktywnością</em>
</p>

<p align="center">
  <img src="docs/screenshots/10-live-events.jpg" alt="Zdarzenia na żywo (SSE) i trwała historia przejść" width="100%" />
  <br />
  <em>Zdarzenia na żywo (SSE) i trwała historia przejść w bazie SQLite</em>
</p>

<details>
<summary><strong>Zobacz pozostałe zrzuty ekranu (9) — przejścia i zamki, audyt, konfiguracja TLS, opcje programu, 2FA/Passkey</strong></summary>

<br />

<p align="center">
  <img src="docs/screenshots/04-doors.png" alt="Przejścia i zamki" width="100%" />
  <br />
  <em>Przejścia i zamki — sterowanie ryglami, trybami pracy i test łączności RS485</em>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/11-audit-log.jpg" alt="Dziennik operacji i audyt zmian" width="100%" /><br />
      <em>Dziennik operacji i audyt zmian</em>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/03-user-history.jpg" alt="Historia przejść użytkownika" width="100%" /><br />
      <em>Historia przejść użytkownika z filtrowaniem i eksportem CSV</em>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/02-add-user.png" alt="Dodawanie posiadacza karty" width="100%" /><br />
      <em>Dodawanie posiadacza karty z odczytem z czytnika USB RUD-2</em>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/05-prmaster-config.jpg" alt="Konfiguracja połączenia z PR Master" width="100%" /><br />
      <em>Konfiguracja połączenia z PR Master (proxy TLS 1.3 / mTLS)</em>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/06-settings.jpg" alt="Opcje programu i diagnostyka serwera" width="100%" /><br />
      <em>Opcje programu, Tryb demo i diagnostyka serwera LXC</em>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/07-usb-reader.png" alt="Diagnostyka czytnika USB RUD-2" width="100%" /><br />
      <em>Diagnostyka czytnika biurkowego USB Roger RUD-2</em>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/08-security-2fa.png" alt="Bezpieczeństwo logowania 2FA i Passkey" width="100%" /><br />
      <em>Bezpieczeństwo logowania — 2FA (TOTP) i klucze Passkey / FIDO2</em>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/screenshots/09-my-account.png" alt="Moje konto" width="100%" /><br />
      <em>Moje konto, awatar profilu i zmiana hasła</em>
    </td>
  </tr>
</table>

</details>

---

## Najważniejsze funkcje

- **Proxy szyfrujące TLS 1.3 / mTLS (`roger-tls-proxy`):**
  - **PR Master nie szyfruje komunikacji z Remote Monitor wcale** — fabryczny protokół TCP (`64181`) przesyła hasło operatora, kody PIN, numery kart i zdarzenia otwartym tekstem,
  - dołączone lekkie proxy w Go (instalator Windows `setup.exe` jako usługa systemowa + ikona w zasobniku) szyfruje cały ruch między PR Master a serwerem WWW przez **TLS 1.3 + mTLS** (z opcjonalnym przypięciem odcisku SHA-256).
- **Konfigurator połączenia z Roger PR Master w panelu WWW:**
  - dedykowane okno konfiguracji (adres IP/host, port TCP `64443` przez proxy TLS lub `64181` nieszyfrowany, login, zamaskowane hasło operatora oraz wgrywanie certyfikatów `ca.crt`/`client.crt`/`client.key`),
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
  - role dostępu: `ADMIN`, `OPERATOR`, `VIEWER` oraz **szczegółowa macierz 17 uprawnień** per konto (osobno odczyt / dodawanie / edycja / usuwanie / historia / eksport dla użytkowników, impuls / tryb / test RS485 / globalna zmiana trybu dla drzwi, zdarzenia na żywo, historia SQLite, audyt oraz czytnik USB RUD-2) z 4 gotowymi szablonami i pełnym egzekwowaniem po stronie API (`403`) oraz strumienia SSE,
  - ochrona przed brute-force (blokada konta i limitowanie prób po IP), nagłówki `helmet`, sanityzacja wejścia i zabezpieczenie agenta USB tokenem `AGENT_TOKEN`.
- **Profile, awatary, Opcje programu i Tryb demo:**
  - okno **Moje konto** (wgrywanie/skalowanie zdjęcia, losowanie awatara, zmiana hasła, zarządzanie 2FA/Passkey),
  - okno **Opcje programu** (czas trwania sesji, retencja dziennika i historii przejść z ręcznym czyszczeniem),
  - wbudowany **Tryb demo (anonimizacja podglądu)** działający wyłącznie w przeglądarce (`localStorage`) — podmienia dane osobowe, karty, PIN-y, nazwy przejść, grupy, adresy IP/SSL i czasy zdarzeń oraz blokuje zapisy na czas prezentacji lub wykonywania zrzutów ekranu,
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
4. Zapisze `web/server/config.json` (`chmod 600`) oraz `/etc/roger-web-manager/agent.env` (`chmod 600`).
5. Zainstaluje zależności `npm` i zbuduje produkcyjny frontend (`vite build`).
6. Skonfiguruje Nginx (HTTPS, przekierowanie z portu 80, WebSocket `/ws/`, SSE `/api/events`) oraz usługę `systemd` `roger-web-manager.service`.

### Pierwsze logowanie do panelu WWW

Po zakończeniu instalacji otwórz w przeglądarce `https://<domena-lub-IP-serwera>` i zaloguj się na konto administratora:

- **Login:** `admin`
- **Hasło (zależnie od sposobu instalacji):**
  - **Instalacja automatyczna (`sudo ./install.sh`):** hasło wpisane w kreatorze albo losowe 16-znakowe hasło wygenerowane przez `openssl` i **wyświetlone na ekranie w podsumowaniu instalacji** (po utworzeniu bazy SQLite zmienna `ADMIN_INITIAL_PASSWORD` jest automatycznie usuwana z `/etc/roger-web-manager/agent.env`).
  - **Uruchomienie ręczne bez ustawionej zmiennej `ADMIN_INITIAL_PASSWORD`:** domyślne tymczasowe hasło to **`admin123`**.

> **Uwaga:** konto `admin` z powyższym hasłem jest tworzone tylko przy pierwszym starcie (gdy w bazie `web/server/roger.sqlite` nie ma jeszcze użytkownika `admin`). **Od razu po pierwszym zalogowaniu zmień hasło** w oknie **Moje konto**, a następnie włącz **2FA (TOTP)** lub zarejestruj klucz **Passkey / FIDO2**.

---

## Konfiguracja połączenia z serwerem Roger PR Master (krok po kroku)

> **WAŻNE (bezpieczeństwo):** Fabryczny **Roger PR Master** **wcale nie szyfruje** połączenia z aplikacją **Remote Monitor** (port TCP `64181`) — login, hasło operatora, numery kart i zdarzenia przechodzą przez sieć **otwartym tekstem**. W sieci produkcyjnej **zdecydowanie zalecamy zainstalowanie dołączonego proxy szyfrującego `roger-tls-proxy`** (TLS 1.3 + mTLS na serwerze Windows z PR Masterem) i łączenie panelu WWW przez szyfrowany port **`64443`** zamiast jawnego `64181` — patrz sekcja [Szyfrowanie połączenia z PR Master (Proxy TLS 1.3 / mTLS na Windows)](#szyfrowanie-połączenia-z-pr-master-proxy-tls-13--mtls-na-windows).

### Krok 1: Przygotowanie po stronie systemu Roger RACS 4
1. Upewnij się, że usługa/program **PR Master** działa i ma włączony serwer zdalnego monitora TCP (**Remote Monitor**, domyślnie port `64181`).
2. Sprawdź lub utwórz konto operatora w PR Master (np. `ADMIN` lub dedykowane konto z uprawnieniami do zarządzania użytkownikami i drzwiami).
3. *(Zalecane)* Zainstaluj na tym samym serwerze Windows proxy szyfrujące **[`roger-tls-proxy`](#szyfrowanie-połączenia-z-pr-master-proxy-tls-13--mtls-na-windows)** — otwórz w zaporze wyłącznie szyfrowany port **`64443`**, a po teście połączenia zablokuj zewnętrzny dostęp do jawnego portu `64181` (lokalne `127.0.0.1:64181` nadal będzie działać). *(Tylko do szybkiego testu w odizolowanej sieci możesz tymczasowo otworzyć `64181` dla IP serwera WWW.)*

### Krok 2: Konfiguracja w panelu WWW (zalecane)
1. Zaloguj się do panelu na konto z rolą **ADMIN**.
2. Kliknij segment statusu **PR Master** w górnym nagłówku *(lub otwórz **Opcje → Konfiguruj PR Master**)*.
3. Wypełnij pola formularza:
   - **Adres IP lub nazwa hosta serwera PR Master** (np. `192.168.1.100`),
   - **Port TCP** (`64443` przez szyfrowane proxy TLS — **zalecane**, lub nieszyfrowany `64181`),
   - **Login operatora PR Master** (np. `ADMIN`),
   - **Hasło operatora PR Master** (domyślnie zasłonięte; puste przy edycji zachowuje dotychczasowe hasło),
   - *(dla proxy TLS)* zaznacz **Włącz szyfrowanie TLS** i wgraj pliki `ca.crt`, `client.crt` oraz `client.key` z `C:\Program Files\RogerTlsProxy\`.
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

#### Opcja A (zalecane): Graficzny instalator Windows (`setup.exe`)
1. Podłącz czytnik USB Roger RUD-2 do komputera.
2. Pobierz plik **`roger-rud2-agent-vX.Y.Z-windows-x64-setup.exe`** z [GitHub Releases](https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases/latest) i uruchom go.
3. Kreator (Inno Setup 6, nie wymaga Pythona ani praw administratora) poprowadzi krok po kroku:
   - adres panelu WWW (np. `https://roger.twojadomena.pl`),
   - nazwa stanowiska widoczna w panelu,
   - opcjonalny token `AGENT_TOKEN`,
   - weryfikacja certyfikatu SSL (`t`/zaznaczone dla Let's Encrypt, odznacz przy samopodpisanym),
   - autostart w tle przy logowaniu do Windows oraz opcjonalny skrót na pulpicie.
4. Po zakończeniu agent uruchomi się automatycznie w zasobniku systemowym (System Tray) obok zegara — kolor kropki pokazuje stan na żywo (**zielony**: serwer i czytnik OK, **żółty**: jedno z nich niedostępne, **czerwony**: rozłączony). Menu PPM pozwala otworzyć panel WWW, edytować `agent_config.json`, podejrzeć `roger-agent.log` lub wymusić ponowne połączenie.

#### Opcja B: Wersja przenośna bez instalatora (Portable)
1. Pobierz gotowe archiwum `roger-rud2-agent-vX.Y.Z-windows-portable.zip` z [GitHub Releases](https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases/latest) (zawiera skompilowane **`roger-agent.exe`** — nie wymaga instalowania Pythona!) albo wygeneruj lokalnie `./agent/windows/build_portable_zip.sh`.
2. Wypakuj folder np. do `C:\RogerRUD2Agent\`.
3. Uruchom **`configure.bat`** (utworzy `agent_config.json` i `.agent_token`).
4. *(Opcjonalnie)* sprawdź odczyt kart uruchamiając **`test_reader.bat`**.
5. Uruchom **`start_agent.bat`** — jeśli obok jest `roger-agent.exe`, zostanie uruchomiony bezpośrednio; w przeciwnym razie skrypt utworzy lokalne `.venv` i zainstaluje zależności z `requirements.txt`.
6. Do cichego uruchamiania w tle użyj **`start_agent_background.vbs`** (skrót możesz wkleić do `Win+R` → `shell:startup`).

#### Opcja C: Samodzielny plik `roger-agent.exe`
Na komputerze z Windows i Pythonem uruchom w PowerShell `agent\windows\build_exe.ps1` — utworzy `agent\windows\dist\roger-agent.exe` gotowy do uruchomienia bez Pythona na docelowej stacji.

Pełny opis agenta znajduje się w [agent/README.md](agent/README.md).

---

## Szyfrowanie połączenia z PR Master (Proxy TLS 1.3 / mTLS na Windows)

Domyślnie protokół TCP **Roger PR Master** (`64181`) przesyła dane (hasło operatora, numery kart, zdarzenia) **bez szyfrowania**. Aby zabezpieczyć ruch w sieci LAN, repozytorium zawiera lekkie, bez-zależnościowe proxy napisane w Go (`proxy-tls/`), które działa na serwerze Windows równolegle z PR Masterem jako natywna usługa systemowa:

```
[ROGER RACS4 Web Manager] ── TLS 1.3 + mTLS (64443) ──> [roger-tls-proxy.exe (Windows)] ── TCP 127.0.0.1:64181 ──> [Roger PR Master]
```

### Krok 1 (Opcja A — zalecane): Graficzny instalator Windows (`setup.exe`)

1. Na serwerze Windows, na którym działa **Roger PR Master**, pobierz plik **`roger-tls-proxy-vX.Y.Z-windows-x64-setup.exe`** ze strony [GitHub Releases](https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases/latest) (sumy kontrolne znajdziesz w `SHA256SUMS.txt`).
2. Uruchom instalator — kreator (Inno Setup 6) poprosi o uprawnienia administratora i zapyta o:
   - **Port nasłuchu szyfrowanego TLS** `[64443]` — port, na którym proxy wystawi szyfrowany kanał dla panelu WWW.
   - **Lokalny adres Roger PR Master** `[127.0.0.1:64181]` — docelowy adres PR Mastera na tym samym serwerze Windows.
   - **Dodatkowe IP lub domena serwera (SAN)** — pozostaw puste (autowykrywanie) albo wpisz np. `192.168.1.100,prmaster.local`.
   - **Dozwolone IP serwera WWW (allowlista)** — opcjonalny filtr adresów źródłowych (np. `192.168.1.50`).
   - **Opcje bezpieczeństwa:** wymóg certyfikatu klienta **mTLS** (domyślnie włączony), opcjonalna blokada zewnętrznego ruchu TCP `64181` w Zaporze Windows (zalecamy zaznaczyć dopiero po teście TLS), automatyczny start usługi **`RogerTlsProxy`** oraz otwarcie folderu z certyfikatami po zakończeniu.
3. Instalator automatycznie wygeneruje certyfikaty **ECDSA P-256** (`ca.crt`, `ca.key`, `server.crt`, `server.key`, `client.crt`, `client.key`), zapisze odcisk SHA-256 w `SERVER_FINGERPRINT.txt`, otworzy port w Zaporze Windows, zarejestruje i uruchomi usługę **`RogerTlsProxy`** (z autorestartem po awarii) oraz uruchomi **ikonę stanu w zasobniku systemowym** (`roger-tls-proxy-tray.exe`, zielona/czerwona kropka + menu PPM: start/stop/restart usługi, **Kopiuj odcisk SHA-256**, folder certyfikatów, logi i konfiguracja).
4. *(Aktualizacja)* Przy ponownym uruchomieniu nowszej wersji instalatora istniejące certyfikaty i plik `proxy_config.json` zostaną zachowane. Deinstalacja odbywa się standardowo przez **Ustawienia → Aplikacje** lub skrót w Menu Start.

### Krok 1 (Opcja B): Paczka ZIP / skrypt `.bat` lub kompilacja ze źródeł

- **Gotowy ZIP (skrypty instalacyjne + tryb portable):** pobierz `roger-tls-proxy-vX.Y.Z-windows-amd64.zip` z [GitHub Releases](https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases/latest) i uruchom **`install_proxy_windows.bat`** jako Administrator (lub **`start_proxy_portable.bat`** w trybie przenośnym).
- **Kompilacja ze źródeł (Go 1.22+):**
  ```bash
  # Na Linux / macOS (tworzy binarki Windows + Linux oraz gotowy ZIP)
  cd proxy-tls
  chmod +x build.sh
  ./build.sh
  ```
  Lub bezpośrednio na Windows (PowerShell):
  ```powershell
  cd proxy-tls
  go build -trimpath -ldflags="-s -w" -o roger-tls-proxy.exe .
  ```

**Zarządzanie usługą w PowerShell (Administrator):**
```powershell
# Sprawdzenie statusu
Get-Service RogerTlsProxy

# Restart usługi (np. po zmianie proxy_config.json)
Restart-Service RogerTlsProxy

# Podgląd ostatnich 50 linii logów
Get-Content "C:\Program Files\RogerTlsProxy\roger-tls-proxy.log" -Tail 50

# Podgląd odcisku SHA-256 certyfikatu serwera
& "C:\Program Files\RogerTlsProxy\roger-tls-proxy.exe" fingerprint --cert "C:\Program Files\RogerTlsProxy\server.crt"
```
Aby odinstalować usługę i usunąć reguły Zapory Windows, uruchom **`uninstall_proxy_windows.bat`** jako Administrator (kreator zapyta dodatkowo, czy usunąć katalog z certyfikatami).

### Krok 2 (Opcja B): Tryb przenośny bez instalatora (Portable)

1. Wypakuj **`roger-tls-proxy.exe`** i **`start_proxy_portable.bat`** do wybranego folderu na serwerze Windows (np. `C:\RogerTlsProxy\`).
2. Uruchom dwukrotnie **`start_proxy_portable.bat`**. Przy pierwszym starcie automatycznie wygeneruje certyfikaty oraz `proxy_config.json`, po czym uruchomi proxy w oknie konsoli.
3. Przydatne komendy ręczne:
   ```powershell
   # Wersja programu (z commitem i datą buildu)
   .\roger-tls-proxy.exe version

   # Ręczna inicjalizacja z parametrami
   .\roger-tls-proxy.exe init --dir . --listen "0.0.0.0:64443" --target "127.0.0.1:64181" --hosts "192.168.1.100" --allow "192.168.1.50"

   # Uruchomienie z konkretnym plikiem konfiguracji
   .\roger-tls-proxy.exe run --config .\proxy_config.json

   # Odcisk SHA-256 certyfikatu serwera
   .\roger-tls-proxy.exe fingerprint --cert .\server.crt
   ```

### Krok 3: Podłączenie szyfrowanego kanału w panelu WWW

1. Zaloguj się do **ROGER RACS4 Web Manager** jako `ADMIN`.
2. Kliknij segment **PR Master** w nagłówku (lub **Opcje → Konfiguruj PR Master**).
3. Zmień port z `64181` na **`64443`**.
4. Zaznacz **Włącz szyfrowanie TLS (proxy na serwerze Windows)**.
5. Wgraj pliki wygenerowane w `C:\Program Files\RogerTlsProxy\` (lub w folderze portable):
   - **`ca.crt`** — certyfikat lokalnego Urzędu Certyfikacji (CA),
   - **`client.crt`** i **`client.key`** — certyfikat i klucz klienta dla mTLS (wymagane, gdy mTLS jest włączony),
   - *(opcjonalnie)* wklej **Odcisk SHA-256** certyfikatu serwera (dodatkowe zabezpieczenie Certificate Pinning).
6. Kliknij **Testuj połączenie** — oczekuj zielonego komunikatu z potwierdzeniem protokołu **`TLSv1.3`**.
7. Kliknij **Zapisz i połącz** — przy segmencie PR Master w nagłówku pojawi się ikona zielonej kłódki potwierdzająca szyfrowanie.

### Krok 4: Zabezpieczenie po wdrożeniu i rozwiązywanie problemów

- **Ochrona kluczy prywatnych:** pliki `ca.key` oraz `server.key` muszą pozostać **wyłącznie** na serwerze Windows z uruchomionym proxy. Do panelu WWW kopiujesz wyłącznie `ca.crt`, `client.crt` i `client.key`.
- **Zamknięcie jawnego portu `64181`:** po potwierdzeniu stabilnego działania TLS zablokuj zdalny dostęp do TCP `64181` w Zaporze Windows (lokalne połączenie `127.0.0.1:64181` na samym serwerze Windows nadal działa):
  ```powershell
  netsh advfirewall firewall add rule name="Roger PR Master Block Plain TCP 64181" dir=in action=block protocol=TCP localport=64181 remoteip=Any
  ```
- **Zmiana IP serwera WWW lub serwera Windows:** sprawdź listę `allowedIps` w `C:\Program Files\RogerTlsProxy\proxy_config.json` i zrestartuj usługę `RogerTlsProxy`. Jeśli zmienił się adres IP/domena samego serwera Windows, wygeneruj nowe certyfikaty:
  ```powershell
  & "C:\Program Files\RogerTlsProxy\roger-tls-proxy.exe" init --dir "C:\Program Files\RogerTlsProxy" --hosts "NOWE_IP,nowa-domena.local" --force
  Restart-Service RogerTlsProxy
  ```
  Po regeneracji wgraj nowe `ca.crt`, `client.crt`, `client.key` (oraz zaktualizuj odcisk SHA-256) w panelu WWW.

Szczegółowa dokumentacja techniczna znajduje się w [proxy-tls/README.md](proxy-tls/README.md).

---

## Gotowe binarki (GitHub Releases) i wersjonowanie

Wszystkie komponenty projektu (`VERSION`, `package.json`, `web/server/package.json`, `web/client/package.json`, `proxy-tls/main.go`, `agent/roger_agent.py`) są spójnie wersjonowane według **SemVer**. Każde wypchnięcie tagu `v*` uruchamia pipeline **GitHub Actions** (`.github/workflows/release.yml`), który kompiluje binarki na natywnych runnerach, generuje sumy kontrolne `SHA256SUMS.txt` i publikuje je w [GitHub Releases](https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases):

| Artefakt | Opis |
| --- | --- |
| `roger-tls-proxy-vX.Y.Z-windows-x64-setup.exe` | **Zalecane:** graficzny instalator usługi **Roger PR Master TLS Proxy** (Windows x64, Inno Setup 6) |
| `roger-rud2-agent-vX.Y.Z-windows-x64-setup.exe` | **Zalecane:** graficzny instalator **Roger RUD-2 USB Reader Agent** (Windows x64, bez Pythona, Inno Setup 6) |
| `roger-tls-proxy-vX.Y.Z-windows-amd64.zip` | Proxy TLS 1.3 / mTLS na Windows (skrypty instalacyjne + tryb portable + `roger-tls-proxy.exe`) |
| `roger-tls-proxy-vX.Y.Z-windows-amd64.exe` | Samodzielna binarka proxy TLS 1.3 (Windows x64) |
| `roger-tls-proxy-vX.Y.Z-linux-amd64` / `-arm64` | Samodzielne binarki proxy TLS 1.3 (Linux x64 / ARM64) |
| `roger-rud2-agent-vX.Y.Z-windows-portable.zip` | Agent czytnika USB RUD-2 dla Windows (wersja przenośna z `roger-agent.exe`, bez Pythona) |
| `roger-rud2-agent-vX.Y.Z-windows-installer.zip` | Agent czytnika USB RUD-2 dla Windows (skrypt instalacyjny + `roger-agent.exe`) |
| `roger-rud2-agent-vX.Y.Z-windows-amd64.exe` | Samodzielna binarka agenta RUD-2 (Windows x64) |
| `roger-rud2-agent-vX.Y.Z-linux.tar.gz` | Agent czytnika USB RUD-2 dla Linux (binarka + instalator `systemd`) |
| `roger-rud2-agent-vX.Y.Z-linux-amd64` | Samodzielna binarka agenta RUD-2 (Linux x64) |
| `roger-racs4-web-manager-vX.Y.Z-web.tar.gz` | Paczka produkcyjna panelu WWW (backend + zbudowany frontend) |
| `SHA256SUMS.txt` | Sumy kontrolne SHA-256 wszystkich plików wydania |

Aby przygotować i opublikować nową wersję wszystkich aplikacji naraz:
```bash
./scripts/bump-version.sh 1.1.0 --tag
git push origin main --tags
```
Wersję uruchomionego serwera WWW można także sprawdzić przez endpoint `GET /api/health` oraz w stopce okna **Opcje programu**.

---

## Bezpieczeństwo po pierwszym uruchomieniu

- [ ] **Zainstaluj proxy szyfrujące [`roger-tls-proxy`](#szyfrowanie-połączenia-z-pr-master-proxy-tls-13--mtls-na-windows)** na serwerze Windows z PR Masterem i po potwierdzeniu połączenia **TLS 1.3** zablokuj zewnętrzny dostęp do nieszyfrowanego portu TCP `64181` (PR Master nie szyfruje ruchu z Remote Monitor wcale).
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
