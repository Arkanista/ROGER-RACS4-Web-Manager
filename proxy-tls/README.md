# Roger PR Master TLS Proxy (`roger-tls-proxy`)

Lekkie, bez-zależnościowe proxy szyfrujące (napisane w Go — wyłącznie biblioteka standardowa) działające na serwerze **Windows** równolegle z serwerem **Roger PR Master**. Zastępuje nieszyfrowane połączenie TCP (`64181`) szyfrowanym kanałem **TLS 1.3** z opcjonalnym wzajemnym uwierzytelnianiem certyfikatami (**mTLS**).

```
[ROGER RACS4 Web Manager (Linux / LXC)]
        │  TLS 1.3 + mTLS (port 64443)
        ▼
[roger-tls-proxy.exe (usługa Windows)]
        │  TCP lokalnie (127.0.0.1:64181)
        ▼
[Roger PR Master (Windows)]
```

## 1. Graficzny instalator Windows (`setup.exe`, zalecane)

1. Pobierz plik **`roger-tls-proxy-vX.Y.Z-windows-x64-setup.exe`** z [GitHub Releases](https://github.com/Arkanista/ROGER-RACS4-Web-Manager/releases/latest).
2. Uruchom instalator i przejdź przez kreator (Inno Setup 6): port nasłuchu TLS (`64443`), lokalny adres PR Master (`127.0.0.1:64181`), opcjonalne SAN/allowlista IP, wymóg mTLS oraz opcjonalna blokada jawnego portu `64181`.
3. Instalator wygeneruje certyfikaty w `C:\Program Files\RogerTlsProxy\`, zapisze odcisk w `SERVER_FINGERPRINT.txt`, otworzy port w Zaporze Windows, zarejestruje i uruchomi usługę **`RogerTlsProxy`** oraz doda ikonę stanu w zasobniku systemowym (`roger-tls-proxy-tray.exe` — zielona/czerwona kropka, start/stop/restart usługi i kopiowanie odcisku SHA-256 jednym kliknięciem).

## 1b. Instalacja ze skryptu `.bat` (paczka ZIP)

1. Skopiuj `roger-tls-proxy.exe` oraz zawartość `proxy-tls/windows/` do jednego folderu na serwerze Windows z PR Masterem.
2. Kliknij prawym przyciskiem **`install_proxy_windows.bat`** → **Uruchom jako administrator**.
3. Instalator:
   - wygeneruje lokalne certyfikaty **ECDSA P-256** (`ca.crt`, `server.crt`, `server.key`, `client.crt`, `client.key`),
   - utworzy plik `C:\Program Files\RogerTlsProxy\proxy_config.json`,
   - otworzy w Zaporze Windows szyfrowany port (`64443`),
   - opcjonalnie zablokuje zewnętrzny ruch na nieszyfrowanym porcie `64181` (lokalne `127.0.0.1:64181` nadal działa!),
   - zarejestruje i uruchomi natywną usługę systemową **`RogerTlsProxy`** z automatycznym restartem po awarii.

## 2. Tryb przenośny bez instalatora (Portable)

1. Wypakuj `roger-tls-proxy.exe` i `start_proxy_portable.bat` do wybranego folderu.
2. Uruchom **`start_proxy_portable.bat`** — przy pierwszym starcie automatycznie wygeneruje certyfikaty i uruchomi proxy.

## 3. Podłączenie w panelu WWW

1. Zaloguj się do **ROGER RACS4 Web Manager** jako `ADMIN`.
2. Kliknij segment **PR Master** w nagłówku (lub **Opcje → Konfiguruj PR Master**).
3. Zmień port z `64181` na **`64443`**.
4. Zaznacz **Włącz szyfrowanie TLS (proxy na serwerze Windows)**.
5. Wgraj pliki wygenerowane przez proxy:
   - **`ca.crt`** (Certyfikat CA),
   - **`client.crt`** i **`client.key`** (jeśli włączony jest mTLS),
   - *(opcjonalnie)* wklej **Odcisk SHA-256** serwera (Certificate Pinning).
6. Kliknij **Testuj połączenie** (powinien pojawić się napis `TLSv1.3` oraz zielony status), a następnie **Zapisz i połącz**.

## 4. Kompilacja ze źródeł (Go 1.22+)

```bash
cd proxy-tls
chmod +x build.sh
./build.sh
```
Wynik w `proxy-tls/dist/`:
- `roger-tls-proxy.exe` (Windows x64)
- `roger-tls-proxy-linux-amd64` (Linux x64)
- `roger-tls-proxy-windows.zip` (gotowa paczka dla Windows)

## 5. Przydatne komendy

```bash
# Podgląd odcisku SHA-256 certyfikatu serwera
roger-tls-proxy.exe fingerprint --cert "C:\Program Files\RogerTlsProxy\server.crt"

# Ręczne wygenerowanie nowych certyfikatów (nadpisuje stare!)
roger-tls-proxy.exe init --dir "C:\Program Files\RogerTlsProxy" --hosts "192.168.1.100,prmaster.local" --allow "192.168.1.50" --force
```

> **Bezpieczeństwo:** pliki `ca.key` i `server.key` muszą pozostać wyłącznie na serwerze Windows z proxy. Do panelu WWW przesyłasz tylko `ca.crt`, `client.crt` i `client.key`.
