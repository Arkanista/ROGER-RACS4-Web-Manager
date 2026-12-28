#!/bin/bash
# Kompiluje roger-tls-proxy dla Windows (amd64 .exe) oraz Linux (amd64)
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST_DIR="${SCRIPT_DIR}/dist"
mkdir -p "$DIST_DIR"

echo "[1/3] Kompilacja dla Windows (amd64): roger-tls-proxy.exe..."
(cd "$SCRIPT_DIR" && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -ldflags="-s -w" -o "${DIST_DIR}/roger-tls-proxy.exe" .)

echo "[2/3] Kompilacja dla Linux (amd64): roger-tls-proxy-linux-amd64..."
(cd "$SCRIPT_DIR" && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -ldflags="-s -w" -o "${DIST_DIR}/roger-tls-proxy-linux-amd64" .)

if command -v zip >/dev/null 2>&1; then
  echo "[3/3] Pakowanie paczki Windows (portable + instalator usługi)..."
  STAGE="$(mktemp -d)"
  trap 'rm -rf "$STAGE"' EXIT
  mkdir -p "$STAGE/roger-tls-proxy-windows"
  cp "${DIST_DIR}/roger-tls-proxy.exe" "$STAGE/roger-tls-proxy-windows/"
  cp "${SCRIPT_DIR}/windows/"* "$STAGE/roger-tls-proxy-windows/"
  cp "${SCRIPT_DIR}/README.md" "$STAGE/roger-tls-proxy-windows/"
  rm -f "${DIST_DIR}/roger-tls-proxy-windows.zip"
  (cd "$STAGE" && zip -r "${DIST_DIR}/roger-tls-proxy-windows.zip" "roger-tls-proxy-windows" >/dev/null)
  echo "  -> ${DIST_DIR}/roger-tls-proxy-windows.zip"
else
  echo "[3/3] Pominięto ZIP (brak polecenia zip)."
fi

ls -lh "$DIST_DIR"
