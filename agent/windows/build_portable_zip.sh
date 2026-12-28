#!/bin/bash
# Tworzy gotowa paczke ZIP dla Windows bez instalatora (Portable)
set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AGENT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
OUT_ZIP="${1:-${SCRIPT_DIR}/roger-rud2-agent-windows-portable.zip}"
STAGE="$(mktemp -d)"

trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/roger-rud2-agent-portable"
cp "${AGENT_DIR}/roger_agent.py" "$STAGE/roger-rud2-agent-portable/"
cp "${AGENT_DIR}/requirements.txt" "$STAGE/roger-rud2-agent-portable/"
cp "${AGENT_DIR}/windows-portable/"* "$STAGE/roger-rud2-agent-portable/"

rm -f "$OUT_ZIP"
(cd "$STAGE" && zip -r "$OUT_ZIP" "roger-rud2-agent-portable" >/dev/null)
echo "Utworzono paczke portable: $OUT_ZIP"
