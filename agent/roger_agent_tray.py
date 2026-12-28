#!/usr/bin/env python3
"""
Roger RUD-2 USB Reader Agent — ikona w zasobniku systemowym Windows (System Tray).
Uruchamia agenta w tle bez okna konsoli, wyświetla status (zielony/żółty/czerwony)
oraz menu kontekstowe z podglądem ostatniej karty, logów, konfiguracji i restartu.
"""

import argparse
import asyncio
import ctypes
import os
import subprocess
import sys
import threading
import time
import urllib.parse
import webbrowser

import pystray
from PIL import Image, ImageDraw

from roger_agent import (
    DEFAULT_CONFIG_PATH,
    IS_WINDOWS,
    RogerAgent,
    __version__,
    hex_to_card_formats,
)

if getattr(sys, "frozen", False):
    BASE_DIR = os.path.dirname(os.path.abspath(sys.executable))
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))

def resolve_log_path():
    primary = os.path.join(BASE_DIR, "roger-agent.log")
    try:
        with open(primary, "a", encoding="utf-8"):
            return primary
    except Exception:
        pass
    fallback_dir = os.path.join(
        os.environ.get("LOCALAPPDATA") or os.path.expanduser("~"),
        "RogerRUD2Agent",
    )
    try:
        os.makedirs(fallback_dir, exist_ok=True)
        return os.path.join(fallback_dir, "roger-agent.log")
    except Exception:
        return primary


LOG_PATH = resolve_log_path()
MAX_LOG_BYTES = 2 * 1024 * 1024  # 2 MB
ERROR_ALREADY_EXISTS = 183


class _RotatingFileStream:
    """Bezpieczny strumień stdout/stderr dla PyInstaller --noconsole."""

    def __init__(self, path):
        self.path = path
        self._lock = threading.Lock()
        self._rotate_if_needed()

    def _rotate_if_needed(self):
        try:
            if os.path.exists(self.path) and os.path.getsize(self.path) > MAX_LOG_BYTES:
                backup = self.path + ".old"
                if os.path.exists(backup):
                    os.remove(backup)
                os.replace(self.path, backup)
        except Exception:
            pass

    def write(self, data):
        if not data:
            return 0
        with self._lock:
            try:
                self._rotate_if_needed()
                with open(self.path, "a", encoding="utf-8", errors="replace") as f:
                    f.write(str(data))
            except Exception:
                pass
        return len(data)

    def flush(self):
        pass


def acquire_single_instance_mutex():
    if not IS_WINDOWS:
        return None
    try:
        mutex = ctypes.windll.kernel32.CreateMutexW(
            None, True, "Local\\RogerRUD2AgentTrayMutex"
        )
        if ctypes.windll.kernel32.GetLastError() == ERROR_ALREADY_EXISTS:
            return False
        return mutex
    except Exception:
        return None


def make_tray_image(dot_rgb):
    """Tworzy ikonę 64x64: karta RFID + kropka statusu (zielona/żółta/czerwona)."""
    size = 64
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Tło (ciemny granat)
    draw.rounded_rectangle([2, 2, 58, 58], radius=14, fill=(15, 23, 42, 255), outline=(56, 189, 248, 210), width=2)

    # Stylizowana karta zbliżeniowa
    draw.rounded_rectangle([9, 19, 49, 45], radius=6, fill=(37, 99, 235, 255))
    draw.rectangle([10, 24, 48, 29], fill=(125, 211, 252, 235))
    draw.rounded_rectangle([14, 32, 23, 39], radius=2, fill=(251, 191, 36, 255))
    draw.line([(27, 34), (43, 34)], fill=(226, 232, 240, 220), width=2)
    draw.line([(27, 39), (38, 39)], fill=(226, 232, 240, 180), width=2)

    # Fale RFID (prawy górny róg karty)
    draw.arc([34, 9, 54, 29], start=295, end=35, fill=(56, 189, 248, 255), width=2)
    draw.arc([30, 5, 58, 33], start=295, end=35, fill=(56, 189, 248, 220), width=2)

    # Kropka statusu w prawym dolnym rogu
    draw.ellipse([38, 38, 62, 62], fill=(15, 23, 42, 255))
    draw.ellipse([41, 41, 59, 59], fill=dot_rgb + (255,))
    return img


def derive_panel_url(server_url):
    try:
        parsed = urllib.parse.urlparse(server_url)
        scheme = "https" if parsed.scheme == "wss" else "http"
        if parsed.netloc:
            return f"{scheme}://{parsed.netloc}"
    except Exception:
        pass
    return ""


def open_path(path):
    try:
        if IS_WINDOWS:
            os.startfile(path)
        else:
            subprocess.Popen(["xdg-open", path])
    except Exception as e:
        print(f"[TRAY] Nie udało się otworzyć {path}: {e}", flush=True)


def open_in_notepad(path):
    try:
        if IS_WINDOWS:
            subprocess.Popen(["notepad.exe", path])
        else:
            open_path(path)
    except Exception as e:
        print(f"[TRAY] Nie udało się otworzyć w edytorze {path}: {e}", flush=True)


class AgentTrayController:
    def __init__(self, config_path):
        self.config_path = config_path
        self.agent = RogerAgent(config_path=config_path)
        self.loop = None
        self.stop_event = threading.Event()
        self.state_key = None

        self.img_ok = make_tray_image((34, 197, 94))     # zielony
        self.img_warn = make_tray_image((245, 158, 11))  # żółty
        self.img_err = make_tray_image((239, 68, 68))    # czerwony

        self.icon = pystray.Icon(
            "RogerRUD2Agent",
            icon=self.img_err,
            title=f"Roger RUD-2 Agent v{__version__} — Uruchamianie...",
            menu=self._build_menu(),
        )

    def _status_text(self, item=None):
        st = self.agent.get_status_snapshot()
        ws = "Połączony" if st["wsConnected"] else "Rozłączony"
        rd = "Aktywny" if st["readerConnected"] else "Brak"
        return f"Serwer: {ws} | Czytnik: {rd}"

    def _last_card_text(self, item=None):
        st = self.agent.get_status_snapshot()
        if not st["lastCardHex"]:
            return "Ostatnia karta: brak"
        fmts = hex_to_card_formats(st["lastCardHex"])
        ts = time.strftime("%H:%M:%S", time.localtime(st["lastCardTime"] or time.time()))
        label = fmts.get("card40") or st["lastCardHex"]
        return f"Ostatnia karta: {label} ({ts})"

    def _build_menu(self):
        return pystray.Menu(
            pystray.MenuItem(f"Roger RUD-2 Agent v{__version__}", None, enabled=False),
            pystray.MenuItem(self._status_text, None, enabled=False),
            pystray.MenuItem(self._last_card_text, None, enabled=False),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Otwórz panel WWW", self._on_open_panel),
            pystray.MenuItem("Edytuj konfigurację (agent_config.json)", self._on_edit_config),
            pystray.MenuItem("Otwórz folder aplikacji", self._on_open_folder),
            pystray.MenuItem("Pokaż log (roger-agent.log)", self._on_open_log),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Połącz ponownie", self._on_reconnect),
            pystray.MenuItem("Zakończ", self._on_exit),
        )

    def _on_open_panel(self, icon=None, item=None):
        url = derive_panel_url(self.agent.get_status_snapshot().get("serverUrl", ""))
        if url:
            webbrowser.open(url)

    def _on_edit_config(self, icon=None, item=None):
        cfg = self.config_path
        if os.path.exists(cfg):
            open_in_notepad(cfg)
        else:
            open_path(os.path.dirname(os.path.abspath(cfg)))

    def _on_open_folder(self, icon=None, item=None):
        open_path(os.path.dirname(os.path.abspath(self.config_path)))

    def _on_open_log(self, icon=None, item=None):
        if not os.path.exists(LOG_PATH):
            try:
                open(LOG_PATH, "a", encoding="utf-8").close()
            except Exception:
                pass
        open_in_notepad(LOG_PATH)

    def _on_reconnect(self, icon=None, item=None):
        if self.loop and not self.loop.is_closed():
            asyncio.run_coroutine_threadsafe(self.agent.reconnect(), self.loop)

    def _on_exit(self, icon=None, item=None):
        self.stop_event.set()
        self.agent.running = False
        if self.loop and not self.loop.is_closed():
            try:
                fut = asyncio.run_coroutine_threadsafe(self.agent.stop(), self.loop)
                fut.result(timeout=2)
            except Exception:
                pass
        self.icon.stop()

    def _run_agent_thread(self):
        self.loop = asyncio.new_event_loop()
        asyncio.set_event_loop(self.loop)
        try:
            self.loop.run_until_complete(self.agent.main())
        except Exception as e:
            print(f"[TRAY] Błąd pętli agenta: {e}", flush=True)
        finally:
            try:
                self.loop.close()
            except Exception:
                pass

    def _update_icon_state(self):
        st = self.agent.get_status_snapshot()
        ws_ok = st["wsConnected"]
        rd_ok = st["readerConnected"]
        if ws_ok and rd_ok:
            status_key = "ok"
            status_txt = "Połączony • Czytnik RUD-2 aktywny"
            img = self.img_ok
        elif ws_ok and not rd_ok:
            status_key = "warn_rd"
            status_txt = "Połączony z serwerem • Brak czytnika USB"
            img = self.img_warn
        elif not ws_ok and rd_ok:
            status_key = "warn_ws"
            status_txt = "Czytnik OK • Łączenie z serwerem..."
            img = self.img_warn
        else:
            status_key = "err"
            status_txt = "Rozłączony"
            img = self.img_err

        key = (status_key, status_txt, st["lastCardHex"], st["lastCardTime"])
        if key != self.state_key:
            self.state_key = key
            self.icon.icon = img
            title = f"Roger RUD-2 Agent v{__version__} — {status_txt}"
            self.icon.title = title[:120]
            try:
                self.icon.update_menu()
            except Exception:
                pass

    def _status_monitor_thread(self):
        while not self.stop_event.is_set():
            try:
                self._update_icon_state()
            except Exception:
                pass
            self.stop_event.wait(2.0)

    def _on_tray_setup(self, icon):
        icon.visible = True
        agent_thread = threading.Thread(target=self._run_agent_thread, daemon=True)
        agent_thread.start()
        monitor_thread = threading.Thread(target=self._status_monitor_thread, daemon=True)
        monitor_thread.start()

    def run(self):
        self.icon.run(setup=self._on_tray_setup)


def parse_args():
    parser = argparse.ArgumentParser(
        description="Roger RUD-2 USB Reader Agent (ikona w zasobniku systemowym)"
    )
    parser.add_argument(
        "-v",
        "--version",
        action="version",
        version=f"roger-rud2-agent {__version__}",
    )
    parser.add_argument(
        "--config",
        default=DEFAULT_CONFIG_PATH,
        help="Ścieżka do pliku agent_config.json",
    )
    return parser.parse_args()


def main():
    # Najpierw przekieruj stdout/stderr, aby tryb PyInstaller --noconsole nigdy nie wywołał AttributeError w argparse
    stream = _RotatingFileStream(LOG_PATH)
    sys.stdout = stream
    sys.stderr = stream

    args = parse_args()
    mutex = acquire_single_instance_mutex()
    if mutex is False:
        return

    print(f"\n[TRAY] Uruchamianie Roger RUD-2 Agent v{__version__} (config={args.config}, log={LOG_PATH})", flush=True)

    config_path = args.config
    if not os.path.isabs(config_path):
        config_path = os.path.join(BASE_DIR, config_path)

    controller = AgentTrayController(config_path=config_path)
    controller.run()


if __name__ == "__main__":
    main()
