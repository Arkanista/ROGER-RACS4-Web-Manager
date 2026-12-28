#!/bin/bash
# Kompiluje roger-tls-proxy (Windows + Linux) oraz roger-tls-proxy-tray.exe (ikona zasobnika Windows)
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
DIST_DIR="${SCRIPT_DIR}/dist"
mkdir -p "$DIST_DIR"

if [ -z "${VERSION:-}" ] && [ -f "${ROOT_DIR}/VERSION" ]; then
  VERSION="$(tr -d '[:space:]' < "${ROOT_DIR}/VERSION")"
fi
VERSION="${VERSION:-1.2.0}"
VERSION="${VERSION#v}"
COMMIT="$(git -C "$ROOT_DIR" rev-parse --short HEAD 2>/dev/null || echo dev)"
BUILD_DATE="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"
LDFLAGS="-s -w -X main.appVersion=${VERSION} -X main.buildCommit=${COMMIT} -X main.buildDate=${BUILD_DATE}"

echo "Budowanie roger-tls-proxy v${VERSION} (commit ${COMMIT}, ${BUILD_DATE})"

echo "[1/4] Kompilacja dla Windows (amd64): roger-tls-proxy.exe..."
(cd "$SCRIPT_DIR" && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o "${DIST_DIR}/roger-tls-proxy.exe" .)

echo "[2/4] Kompilacja ikony w zasobniku Windows (amd64 GUI): roger-tls-proxy-tray.exe..."
(cd "$SCRIPT_DIR" && GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="-H=windowsgui $LDFLAGS" -o "${DIST_DIR}/roger-tls-proxy-tray.exe" ./tray)

echo "[3/4] Kompilacja dla Linux (amd64): roger-tls-proxy-linux-amd64..."
(cd "$SCRIPT_DIR" && GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -ldflags="$LDFLAGS" -o "${DIST_DIR}/roger-tls-proxy-linux-amd64" .)

if command -v zip >/dev/null 2>&1; then
  ZIP_NAME="roger-tls-proxy-v${VERSION}-windows-amd64.zip"
  echo "[4/4] Pakowanie paczki Windows (${ZIP_NAME})..."
  STAGE="$(mktemp -d)"
  trap 'rm -rf "$STAGE"' EXIT
  mkdir -p "$STAGE/roger-tls-proxy-windows"
  cp "${DIST_DIR}/roger-tls-proxy.exe" "$STAGE/roger-tls-proxy-windows/"
  cp "${DIST_DIR}/roger-tls-proxy-tray.exe" "$STAGE/roger-tls-proxy-windows/"
  cp "${SCRIPT_DIR}/windows/"* "$STAGE/roger-tls-proxy-windows/"
  cp "${SCRIPT_DIR}/README.md" "$STAGE/roger-tls-proxy-windows/"
  rm -f "${DIST_DIR}/${ZIP_NAME}"
  (cd "$STAGE" && zip -r "${DIST_DIR}/${ZIP_NAME}" "roger-tls-proxy-windows" >/dev/null)
  echo "  -> ${DIST_DIR}/${ZIP_NAME}"
else
  echo "[4/4] Pominięto ZIP (brak polecenia zip)."
fi

ls -lh "$DIST_DIR"
