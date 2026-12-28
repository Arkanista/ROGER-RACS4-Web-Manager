#!/bin/bash
# ==============================================================================
# Instalator Daemona Systemd dla Czytnika USB Roger RUD-2 (Roger Agent)
# Działa na stacjach roboczych Linux (np. Debian/Ubuntu/Mint/Arch/Fedora)
# ==============================================================================
set -e

GREEN='\033[0;32m'
BLUE='\033[0;34m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
NC='\033[0m'

INSTALL_DIR="/opt/roger-agent"
SERVICE_NAME="roger-agent"
SERVICE_FILE="/etc/systemd/system/${SERVICE_NAME}.service"
UDEV_RULE_FILE="/etc/udev/rules.d/99-roger-rud2.rules"
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

function print_banner() {
    echo -e "${BLUE}======================================================================${NC}"
    echo -e "${BLUE}   INSTALATOR DAEMONA CZYTNIKA ROGER RUD-2 USB (SYSTEMD)${NC}"
    echo -e "${BLUE}======================================================================${NC}"
}

function check_root() {
    if [ "$EUID" -ne 0 ]; then
        echo -e "${RED}[BŁĄD] Skrypt musi być uruchomiony z uprawnieniami roota (użyj: sudo $0)${NC}"
        exit 1
    fi
}

function do_status() {
    echo -e "${BLUE}Status usługi ${SERVICE_NAME}:${NC}"
    systemctl status ${SERVICE_NAME} --no-pager || true
    echo ""
    echo -e "${BLUE}Ostatnie logi:${NC}"
    journalctl -u ${SERVICE_NAME} -n 15 --no-pager || true
}

function do_uninstall() {
    print_banner
    check_root
    echo -e "${YELLOW}[1/3] Zatrzymywanie i wyłączanie usługi ${SERVICE_NAME}...${NC}"
    systemctl stop ${SERVICE_NAME} 2>/dev/null || true
    systemctl disable ${SERVICE_NAME} 2>/dev/null || true

    echo -e "${YELLOW}[2/3] Usuwanie plików usługi systemd i reguł udev...${NC}"
    rm -f "${SERVICE_FILE}"
    rm -f "${UDEV_RULE_FILE}"
    systemctl daemon-reload
    udevadm control --reload-rules 2>/dev/null || true

    echo -e "${YELLOW}[3/3] Usuwanie katalogu instalacji ${INSTALL_DIR}...${NC}"
    rm -rf "${INSTALL_DIR}"

    echo -e "${GREEN}✓ Daemon ${SERVICE_NAME} został całkowicie usunięty.${NC}"
}

function do_install() {
    print_banner
    check_root

    echo -e "${BLUE}[1/5] Sprawdzanie i instalowanie zależności (Python3, websockets, requests)...${NC}"
    if command -v apt-get &>/dev/null; then
        apt-get update -y
        apt-get install -y python3 python3-pip python3-requests python3-urllib3 2>/dev/null || true
        # Instalacja websockets (przez apt lub pip)
        apt-get install -y python3-websockets 2>/dev/null || pip3 install websockets requests urllib3 --break-system-packages 2>/dev/null || pip3 install websockets requests urllib3 2>/dev/null || true
    elif command -v dnf &>/dev/null; then
        dnf install -y python3 python3-pip python3-requests
        pip3 install websockets requests urllib3 2>/dev/null || true
    else
        python3 -m pip install websockets requests urllib3 2>/dev/null || true
    fi

    echo -e "${BLUE}[2/5] Kopiowanie plików do ${INSTALL_DIR}...${NC}"
    mkdir -p "${INSTALL_DIR}"
    cp "${SRC_DIR}/roger_agent.py" "${INSTALL_DIR}/roger_agent.py"
    chmod +x "${INSTALL_DIR}/roger_agent.py"

    # Jeśli nie ma konfiguracji w miejscu docelowym, zapytaj użytkownika lub skopiuj przykład
    if [ ! -f "${INSTALL_DIR}/agent_config.json" ]; then
        if [ -f "${SRC_DIR}/agent_config.json" ]; then
            cp "${SRC_DIR}/agent_config.json" "${INSTALL_DIR}/agent_config.json"
        else
            read -r -p "Podaj adres serwera panelu (np. https://roger.twojadomena.pl): " SERVER_BASE
            SERVER_BASE="${SERVER_BASE%/}"
            SERVER_BASE="${SERVER_BASE%/ws/reader-agent}"
            SERVER_BASE="${SERVER_BASE%/}"
            if [ -z "$SERVER_BASE" ]; then
                SERVER_BASE="https://roger.twojadomena.pl"
            fi
            if [[ ! "$SERVER_BASE" =~ ^(https?|wss?):// ]]; then
                SERVER_BASE="https://${SERVER_BASE}"
            fi
            HTTP_BASE="${SERVER_BASE/wss:\/\//https://}"
            HTTP_BASE="${HTTP_BASE/ws:\/\//http://}"
            WS_BASE="${HTTP_BASE/https:\/\//wss://}"
            WS_BASE="${WS_BASE/http:\/\//ws://}"

            read -r -p "Nazwa tego stanowiska [Stanowisko 1]: " WS_NAME
            WS_NAME="${WS_NAME:-Stanowisko 1}"
            WS_NAME_ESC="$(printf '%s' "$WS_NAME" | sed 's/\\/\\\\/g; s/"/\\"/g')"

            read -r -p "Weryfikować certyfikat SSL? (t/n) [t]: " VERIFY_SSL_ANS
            if [[ "$VERIFY_SSL_ANS" =~ ^[nN]$ ]]; then
                VERIFY_SSL_JSON="false"
            else
                VERIFY_SSL_JSON="true"
            fi

            read -r -s -p "Token agenta (AGENT_TOKEN z instalatora serwera, Enter = pomiń): " AGENT_TOK
            echo ""
            if [ -n "$AGENT_TOK" ]; then
                umask 077
                printf "%s" "$AGENT_TOK" > "${INSTALL_DIR}/.agent_token"
                chmod 600 "${INSTALL_DIR}/.agent_token"
                umask 022
            fi

            cat > "${INSTALL_DIR}/agent_config.json" << CONF
{
  "serverUrl": "${WS_BASE}/ws/reader-agent",
  "serverFallbackHttp": "${HTTP_BASE}/api/reader/push-card",
  "workstationName": "${WS_NAME_ESC}",
  "verifySsl": ${VERIFY_SSL_JSON},
  "device": "auto",
  "alwaysListen": true
}
CONF
            chmod 600 "${INSTALL_DIR}/agent_config.json"
        fi
    fi

    echo -e "${BLUE}[3/5] Konfigurowanie reguł udev dla czytnika USB Roger RUD-2...${NC}"
    cat > "${UDEV_RULE_FILE}" << 'UDEV'
# Roger RUD-2 USB Reader permissions
SUBSYSTEM=="hidraw", ATTRS{idVendor}=="23e7", ATTRS{idProduct}=="0006", MODE="0666", TAG+="uaccess"
SUBSYSTEM=="usb", ATTRS{idVendor}=="23e7", ATTRS{idProduct}=="0006", MODE="0666", TAG+="uaccess"
UDEV
    udevadm control --reload-rules 2>/dev/null || true
    udevadm trigger 2>/dev/null || true

    echo -e "${BLUE}[4/5] Instalacja jednostki systemd ${SERVICE_FILE}...${NC}"
    cat > "${SERVICE_FILE}" << EOF2
[Unit]
Description=Roger RUD-2 USB Reader Local Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=root
WorkingDirectory=${INSTALL_DIR}
ExecStart=/usr/bin/python3 ${INSTALL_DIR}/roger_agent.py
Restart=always
RestartSec=3
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
EOF2

    echo -e "${BLUE}[5/5] Przeładowanie systemd i uruchomienie usługi...${NC}"
    systemctl daemon-reload
    systemctl enable "${SERVICE_NAME}"
    systemctl restart "${SERVICE_NAME}"

    sleep 2
    if systemctl is-active --quiet "${SERVICE_NAME}"; then
        echo -e "${GREEN}======================================================================${NC}"
        echo -e "${GREEN}   SUKCES! DAEMON ${SERVICE_NAME} ZOSTAŁ POMYŚLNIE ZAINSTALOWANY I DZIAŁA!${NC}"
        echo -e "${GREEN}   Folder:       ${INSTALL_DIR}${NC}"
        echo -e "${GREEN}   Konfiguracja: ${INSTALL_DIR}/agent_config.json${NC}"
        echo -e "${GREEN}   Komendy:${NC}"
        echo -e "${GREEN}     - Sprawdzenie logów:   journalctl -u ${SERVICE_NAME} -f${NC}"
        echo -e "${GREEN}     - Status usługi:       systemctl status ${SERVICE_NAME}${NC}"
        echo -e "${GREEN}     - Restart po edycji:   systemctl restart ${SERVICE_NAME}${NC}"
        echo -e "${GREEN}======================================================================${NC}"
    else
        echo -e "${YELLOW}[OSTRZEŻENIE] Usługa została utworzona, lecz nie jest jeszcze aktywna.${NC}"
        echo -e "Sprawdź logi: journalctl -u ${SERVICE_NAME} -n 20 --no-pager"
    fi
}

case "$1" in
    --uninstall|-u)
        do_uninstall
        ;;
    --status|-s)
        do_status
        ;;
    --help|-h)
        echo "Użycie: sudo $0 [OPCJA]"
        echo "  --install (lub brak opcji) : Instaluje i uruchamia daemona systemd"
        echo "  --uninstall                : Zatrzymuje i odinstalowuje daemona"
        echo "  --status                   : Wyświetla bieżący stan i logi usługi"
        ;;
    *)
        do_install
        ;;
esac
