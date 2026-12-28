#!/bin/bash
# ==============================================================================
# Interaktywny instalator: ROGER RACS4 Web Manager
# Obsługiwane systemy: Debian 12/13, Ubuntu 22.04/24.04, kontenery Proxmox LXC
# Konfiguruje: Node.js 22 LTS, build frontendu, systemd, Nginx (HTTPS + WS + SSE)
# ==============================================================================
set -e

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SERVICE_NAME="roger-web-manager"
ENV_DIR="/etc/${SERVICE_NAME}"
ENV_FILE="${ENV_DIR}/agent.env"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
NGINX_SITE="/etc/nginx/sites-available/${SERVICE_NAME}"
NGINX_LINK="/etc/nginx/sites-enabled/${SERVICE_NAME}"
SSL_DIR="/etc/nginx/ssl"

echo -e "${BLUE}======================================================================${NC}"
echo -e "${BLUE}   INSTALATOR: ROGER RACS4 Web Manager${NC}"
echo -e "${BLUE}   System: Debian / Ubuntu / Proxmox LXC (Nginx + HTTPS + systemd)${NC}"
echo -e "${BLUE}======================================================================${NC}\n"

if [ "$EUID" -ne 0 ]; then
  echo -e "${RED}[BŁĄD] Uruchom instalator jako root: sudo ./install.sh${NC}"
  exit 1
fi

if ! command -v apt-get >/dev/null 2>&1; then
  echo -e "${RED}[BŁĄD] Ten instalator wymaga menedżera pakietów apt-get (Debian/Ubuntu).${NC}"
  echo -e "Dla innych systemów skorzystaj z instrukcji ręcznej w README.md."
  exit 1
fi

# 1. Pytania konfiguracyjne
DEFAULT_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
DEFAULT_DOMAIN="${DEFAULT_IP:-roger.local}"

read -r -p "Katalog instalacji [/opt/roger-racs4-web-manager]: " INSTALL_DIR
INSTALL_DIR="${INSTALL_DIR:-/opt/roger-racs4-web-manager}"

read -r -p "Domena lub IP serwera panelu [${DEFAULT_DOMAIN}]: " SERVER_HOST
SERVER_HOST="${SERVER_HOST:-$DEFAULT_DOMAIN}"

read -r -p "Port aplikacji Node.js [3005]: " WEB_PORT
WEB_PORT="${WEB_PORT:-3005}"
if ! [[ "$WEB_PORT" =~ ^[0-9]+$ ]]; then
  echo -e "${YELLOW}[UWAGA] Nieprawidłowy port aplikacji — ustawiam domyślny: 3005.${NC}"
  WEB_PORT="3005"
fi

echo ""
echo -e "${YELLOW}--- Konfiguracja połączenia z Roger PR Master ---${NC}"
read -r -p "Adres IP serwera Roger PR Master (np. 192.168.1.100): " ROGER_HOST
read -r -p "Port TCP protokołu Remote Monitor [64181]: " ROGER_PORT
ROGER_PORT="${ROGER_PORT:-64181}"
if ! [[ "$ROGER_PORT" =~ ^[0-9]+$ ]]; then
  echo -e "${YELLOW}[UWAGA] Nieprawidłowy port PR Master — ustawiam domyślny: 64181.${NC}"
  ROGER_PORT="64181"
fi
read -r -p "Login operatora PR Master [ADMIN]: " ROGER_USER
ROGER_USER="${ROGER_USER:-ADMIN}"
read -r -s -p "Hasło operatora PR Master: " ROGER_PASS
echo ""

echo ""
echo -e "${YELLOW}--- Bezpieczeństwo panelu WWW ---${NC}"
read -r -s -p "Początkowe hasło dla konta 'admin' (Enter = wygeneruj losowe): " ADMIN_PASS
echo ""
GENERATED_ADMIN_PASS=false
if [ -z "$ADMIN_PASS" ]; then
  GENERATED_ADMIN_PASS=true
fi

EXISTING_AGENT_TOKEN=""
if [ -f "$ENV_FILE" ]; then
  EXISTING_AGENT_TOKEN="$(grep -E '^AGENT_TOKEN=' "$ENV_FILE" | tail -n 1 | cut -d= -f2- || true)"
fi

GEN_TOKEN_ANS="t"
KEEP_EXISTING_TOKEN=false
if [ -n "$EXISTING_AGENT_TOKEN" ]; then
  read -r -p "Wykryto istniejący AGENT_TOKEN. Zachować go? (t/n) [t]: " KEEP_ANS
  KEEP_ANS="${KEEP_ANS:-t}"
  if [[ "$KEEP_ANS" =~ ^[tTyY]$ ]]; then
    KEEP_EXISTING_TOKEN=true
  else
    read -r -p "Wygenerować nowy token AGENT_TOKEN? (t/n) [t]: " GEN_TOKEN_ANS
    GEN_TOKEN_ANS="${GEN_TOKEN_ANS:-t}"
  fi
else
  read -r -p "Wygenerować token AGENT_TOKEN do zabezpieczenia czytnika USB RUD-2? (t/n) [t]: " GEN_TOKEN_ANS
  GEN_TOKEN_ANS="${GEN_TOKEN_ANS:-t}"
fi

# 2. Instalacja pakietów systemowych i Node.js 22 LTS
echo -e "\n${YELLOW}[1/6] Instalacja pakietów systemowych (curl, nginx, openssl)...${NC}"
apt-get update -y
apt-get install -y curl ca-certificates gnupg nginx openssl

# Generowanie sekretów dopiero po zainstalowaniu openssl
if [ "$GENERATED_ADMIN_PASS" = true ]; then
  ADMIN_PASS="$(openssl rand -base64 15 | tr -d '=+/' | cut -c1-16)"
fi

AGENT_TOKEN=""
GENERATED_NEW_TOKEN=false
if [ "$KEEP_EXISTING_TOKEN" = true ]; then
  AGENT_TOKEN="$EXISTING_AGENT_TOKEN"
elif [[ "$GEN_TOKEN_ANS" =~ ^[tTyY]$ ]]; then
  AGENT_TOKEN="$(openssl rand -hex 32)"
  GENERATED_NEW_TOKEN=true
fi

NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then
  NODE_MAJOR="$(node -v | sed 's/^v//' | cut -d. -f1)"
fi
if [ "${NODE_MAJOR:-0}" -lt 22 ]; then
  echo -e "${YELLOW}[2/6] Instalacja Node.js 22 LTS (wymagany dla node:sqlite)...${NC}"
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
else
  echo -e "${GREEN}[2/6] Wykryto kompatybilną wersję Node.js: $(node -v)${NC}"
fi

# 3. Kopiowanie aplikacji do katalogu docelowego
echo -e "\n${YELLOW}[3/6] Kopiowanie plików aplikacji do ${INSTALL_DIR}...${NC}"
mkdir -p "${INSTALL_DIR}"
TAR_EXCLUDES=(
  --exclude='node_modules'
  --exclude='.git'
  --exclude='web/server/config.json'
  --exclude='web/server/data'
  --exclude='web/server/uploads'
  --exclude='*.sqlite*'
)
if [ -f "${SRC_DIR}/web/client/package.json" ]; then
  TAR_EXCLUDES+=(--exclude='web/client/dist')
fi
if [ "$(realpath "$SRC_DIR")" != "$(realpath "$INSTALL_DIR")" ]; then
  tar -C "$SRC_DIR" "${TAR_EXCLUDES[@]}" -cf - . | tar -C "$INSTALL_DIR" -xf -
fi

mkdir -p "${INSTALL_DIR}/web/server/data" "${INSTALL_DIR}/web/server/uploads/avatars"

# Zapis config.json (tylko jeśli jeszcze nie istnieje lub użytkownik poda host)
CONFIG_FILE="${INSTALL_DIR}/web/server/config.json"
if [ ! -f "$CONFIG_FILE" ] || [ -n "$ROGER_HOST" ]; then
  ROGER_HOST_ESC="$(printf '%s' "$ROGER_HOST" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  ROGER_USER_ESC="$(printf '%s' "$ROGER_USER" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  ROGER_PASS_ESC="$(printf '%s' "$ROGER_PASS" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  umask 077
  cat > "$CONFIG_FILE" << EOF
{
  "webPort": ${WEB_PORT},
  "rogerHost": "${ROGER_HOST_ESC}",
  "rogerPort": ${ROGER_PORT},
  "username": "${ROGER_USER_ESC}",
  "password": "${ROGER_PASS_ESC}"
}
EOF
  chmod 600 "$CONFIG_FILE"
  umask 022
fi

# Plik środowiskowy (AGENT_TOKEN, hasło startowe admina)
mkdir -p "$ENV_DIR"
chmod 700 "$ENV_DIR"
umask 077
{
  echo "NODE_ENV=production"
  echo "PORT=${WEB_PORT}"
  echo "APP_URL=https://${SERVER_HOST}"
  if [ -n "$AGENT_TOKEN" ]; then
    echo "AGENT_TOKEN=${AGENT_TOKEN}"
  fi
  if [ ! -f "${INSTALL_DIR}/web/server/roger.sqlite" ]; then
    echo "ADMIN_INITIAL_PASSWORD=${ADMIN_PASS}"
  fi
} > "$ENV_FILE"
chmod 600 "$ENV_FILE"
umask 022

# 4. Instalacja zależności i budowanie frontendu (lub użycie gotowego buildu z paczki Release)
echo -e "\n${YELLOW}[4/6] Instalacja zależności npm i przygotowanie frontendu...${NC}"
(cd "${INSTALL_DIR}/web/server" && npm install --omit=dev --no-audit --no-fund)
if [ -f "${INSTALL_DIR}/web/client/package.json" ]; then
  (cd "${INSTALL_DIR}/web/client" && npm install --no-audit --no-fund && npm run build)
elif [ -f "${INSTALL_DIR}/web/client/dist/index.html" ]; then
  echo -e "${GREEN}[OK] Wykryto gotowy build frontendu w web/client/dist (paczka Release) — pomijam kompilację Vite.${NC}"
else
  echo -e "${RED}[BŁĄD] Brak źródeł frontendu (web/client/package.json) oraz gotowego buildu (web/client/dist/index.html).${NC}"
  exit 1
fi

# 5. Konfiguracja SSL i Nginx
echo -e "\n${YELLOW}[5/6] Konfiguracja Nginx (HTTPS, WebSocket, SSE)...${NC}"
mkdir -p "$SSL_DIR"
if [ -f "/etc/letsencrypt/live/${SERVER_HOST}/fullchain.pem" ]; then
  CERT_PATH="/etc/letsencrypt/live/${SERVER_HOST}/fullchain.pem"
  KEY_PATH="/etc/letsencrypt/live/${SERVER_HOST}/privkey.pem"
else
  CERT_PATH="${SSL_DIR}/roger.crt"
  KEY_PATH="${SSL_DIR}/roger.key"
  if [ ! -f "$CERT_PATH" ] || [ ! -f "$KEY_PATH" ]; then
    openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
      -keyout "$KEY_PATH" \
      -out "$CERT_PATH" \
      -subj "/CN=${SERVER_HOST}" >/dev/null 2>&1
    chmod 600 "$KEY_PATH"
  fi
fi

LISTEN_80_V6=""
LISTEN_443_V6=""
if [ -f /proc/net/if_inet6 ]; then
  LISTEN_80_V6="    listen [::]:80;"
  LISTEN_443_V6="    listen [::]:443 ssl;"
fi

cat > "$NGINX_SITE" << EOF
server {
    listen 80;
${LISTEN_80_V6}
    server_name ${SERVER_HOST} _;
    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl;
${LISTEN_443_V6}
    server_name ${SERVER_HOST} _;

    ssl_certificate ${CERT_PATH};
    ssl_certificate_key ${KEY_PATH};
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    client_max_body_size 15M;

    # WebSocket dla agenta czytnika kart USB RUD-2
    location /ws/ {
        proxy_pass http://127.0.0.1:${WEB_PORT};
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 86400s;
        proxy_send_timeout 86400s;
    }

    # Server-Sent Events (SSE) bez buforowania
    location /api/events {
        proxy_pass http://127.0.0.1:${WEB_PORT};
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_buffering off;
        proxy_cache off;
        chunked_transfer_encoding off;
        proxy_read_timeout 86400s;
    }

    # Główny ruch aplikacji
    location / {
        proxy_pass http://127.0.0.1:${WEB_PORT};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
EOF

rm -f /etc/nginx/sites-enabled/default
ln -sf "$NGINX_SITE" "$NGINX_LINK"
nginx -t

# 6. Konfiguracja usługi systemd
echo -e "\n${YELLOW}[6/6] Rejestracja i uruchamianie usługi ${SERVICE_NAME}...${NC}"
NODE_BIN="$(command -v node)"
cat > "$SERVICE_FILE" << EOF
[Unit]
Description=ROGER RACS4 Web Manager
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=${INSTALL_DIR}/web/server
EnvironmentFile=-${ENV_FILE}
ExecStart=${NODE_BIN} index.js
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "${SERVICE_NAME}"
systemctl enable nginx
systemctl restart "${SERVICE_NAME}"
systemctl restart nginx

sleep 2

# Po pierwszym utworzeniu bazy usuń hasło startowe z pliku środowiskowego
if [ -f "${INSTALL_DIR}/web/server/roger.sqlite" ]; then
  sed -i '/^ADMIN_INITIAL_PASSWORD=/d' "$ENV_FILE"
fi

if systemctl is-active --quiet "${SERVICE_NAME}"; then
  echo -e "\n${GREEN}======================================================================${NC}"
  echo -e "${GREEN}   INSTALACJA ZAKOŃCZONA POMYŚLNIE!${NC}"
  echo -e "${GREEN}   Adres panelu:    https://${SERVER_HOST}${NC}"
  echo -e "${GREEN}   Katalog:         ${INSTALL_DIR}${NC}"
  echo -e "${GREEN}   Konfiguracja:    ${CONFIG_FILE}${NC}"
  echo -e "${GREEN}   Zmienne/tokeny:  ${ENV_FILE}${NC}"
  echo -e "${GREEN}   Login panelu:    admin${NC}"
  if [ "$GENERATED_ADMIN_PASS" = true ]; then
    echo -e "${YELLOW}   Hasło tymczasowe: ${ADMIN_PASS}  (zapisz i zmień po zalogowaniu!)${NC}"
  fi
  if [ "$GENERATED_NEW_TOKEN" = true ] && [ -n "$AGENT_TOKEN" ]; then
    echo -e "${YELLOW}   AGENT_TOKEN:     ${AGENT_TOKEN}${NC}"
    echo -e "   (wprowadź ten token podczas instalacji agenta czytnika RUD-2)"
  elif [ "$KEEP_EXISTING_TOKEN" = true ]; then
    echo -e "${GREEN}   AGENT_TOKEN:     zachowano dotychczasowy z ${ENV_FILE}${NC}"
  fi
  echo -e "${GREEN}   Logi usługi:     journalctl -u ${SERVICE_NAME} -f${NC}"
  echo -e "${GREEN}======================================================================${NC}\n"
  echo -e "Wskazówka: Aby korzystać z Passkey / FIDO2 bez ostrzeżeń przeglądarki,"
  echo -e "ustaw domenę z certyfikatem SSL Let's Encrypt (np. przez certbot)."
else
  echo -e "\n${RED}[UWAGA] Usługa ${SERVICE_NAME} nie wystartowała. Sprawdź logi:${NC}"
  journalctl -u "${SERVICE_NAME}" -n 25 --no-pager
  exit 1
fi
