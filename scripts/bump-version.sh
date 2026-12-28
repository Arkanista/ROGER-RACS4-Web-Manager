#!/usr/bin/env bash
# Synchronizuje numer wersji SemVer we wszystkich komponentach projektu:
#   VERSION, package.json, web/server/package.json, web/client/package.json,
#   proxy-tls/main.go, agent/roger_agent.py
#
# Użycie:
#   ./scripts/bump-version.sh 1.1.0
#   ./scripts/bump-version.sh 1.1.0 --tag
set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Użycie: $0 <nowa-wersja-semver> [--tag]" >&2
  exit 1
fi

NEW_VERSION="${1#v}"
CREATE_TAG=false
if [[ "${2:-}" == "--tag" ]]; then
  CREATE_TAG=true
fi

if [[ ! "$NEW_VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?$ ]]; then
  echo "[BŁĄD] Nieprawidłowy format wersji SemVer: '$NEW_VERSION' (np. 1.0.0, 1.2.3, 2.0.0-rc.1)" >&2
  exit 1
fi

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Aktualizacja wersji wszystkich komponentów do: ${NEW_VERSION}"

printf '%s\n' "$NEW_VERSION" > VERSION

python3 - "$NEW_VERSION" <<'PY'
import json
import re
import sys
from pathlib import Path

new_ver = sys.argv[1]

# 1. Pliki package.json
for pkg_rel in ["package.json", "web/server/package.json", "web/client/package.json"]:
    p = Path(pkg_rel)
    if p.exists():
        data = json.loads(p.read_text(encoding="utf-8"))
        data["version"] = new_ver
        p.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"  [OK] {pkg_rel} -> {new_ver}")

# 2. proxy-tls/main.go i proxy-tls/tray/main_windows.go
for go_rel in ["proxy-tls/main.go", "proxy-tls/tray/main_windows.go"]:
    go_file = Path(go_rel)
    go_text = go_file.read_text(encoding="utf-8")
    go_new, count = re.subn(
        r'(appVersion\s*=\s*")[^"]+(")',
        rf'\g<1>{new_ver}\g<2>',
        go_text,
        count=1,
    )
    if count != 1:
        sys.exit(f"[BŁĄD] Nie znaleziono deklaracji appVersion w {go_rel}")
    go_file.write_text(go_new, encoding="utf-8")
    print(f"  [OK] {go_rel} -> {new_ver}")

# 3. agent/roger_agent.py
py_file = Path("agent/roger_agent.py")
py_text = py_file.read_text(encoding="utf-8")
py_new, count = re.subn(
    r'^(__version__\s*=\s*")[^"]+(")',
    rf'\g<1>{new_ver}\g<2>',
    py_text,
    count=1,
    flags=re.MULTILINE,
)
if count != 1:
    sys.exit("[BŁĄD] Nie znaleziono deklaracji __version__ w agent/roger_agent.py")
py_file.write_text(py_new, encoding="utf-8")
print(f"  [OK] agent/roger_agent.py -> {new_ver}")
PY

echo "  [OK] VERSION -> ${NEW_VERSION}"

if [[ "$CREATE_TAG" == "true" ]]; then
  git add VERSION package.json web/server/package.json web/client/package.json proxy-tls/main.go proxy-tls/tray/main_windows.go agent/roger_agent.py
  git commit -m "chore(release): v${NEW_VERSION}"
  git tag -a "v${NEW_VERSION}" -m "Release v${NEW_VERSION}"
  echo ""
  echo "Utworzono commit i tag v${NEW_VERSION}."
  echo "Aby wypchnąć i uruchomić GitHub Actions Release:"
  echo "  git push origin main --tags"
fi
