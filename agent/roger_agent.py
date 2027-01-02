#!/usr/bin/env python3
"""
Roger RUD-2 Card Reader Local Agent (Linux & Windows)
Działa na stacji roboczej z wpiętym czytnikiem USB Roger RUD-2 (VID 0x23E7, PID 0x0006).
Na Linuksie korzysta bezpośrednio z /dev/hidraw*, na Windows z biblioteki hidapi.
Komunikuje się z serwerem ROGER RACS4 Web Manager przez WebSocket (wss://) lub fallback HTTPS.
"""

import os
import sys
import time
import json
import ssl
import socket
import threading
import asyncio
import glob
import inspect
import argparse
import requests
import urllib3

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

__version__ = "1.7.1"

IS_WINDOWS = sys.platform == "win32"
ROGER_VID = 0x23E7
ROGER_PID = 0x0006

if not IS_WINDOWS:
    import select
    hid = None
else:
    select = None
    try:
        import hid
    except ImportError:
        print(
            "[AGENT BŁĄD] Brak modułu hidapi na Windows. Zainstaluj: pip install hidapi",
            file=sys.stderr,
        )
        hid = None

try:
    import websockets
except ImportError:
    websockets = None

if getattr(sys, "frozen", False):
    BASE_DIR = os.path.dirname(os.path.abspath(sys.executable))
else:
    BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CONFIG_PATH = os.path.join(BASE_DIR, "agent_config.json")
AGENT_TOKEN_PATH = os.path.join(BASE_DIR, ".agent_token")


def parse_args():
    parser = argparse.ArgumentParser(
        description="Agent czytnika USB Roger RUD-2 dla ROGER RACS4 Web Manager"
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
    parser.add_argument(
        "--test-reader",
        action="store_true",
        help="Lokalny test odczytu kart z czytnika USB bez łączenia z serwerem",
    )
    return parser.parse_args()


def _read_text_safe(path):
    """Wczytuje plik tekstowy obsługując UTF-8 (również z BOM z PowerShell/Inno Setup) oraz Windows-1250."""
    try:
        with open(path, "r", encoding="utf-8-sig") as f:
            return f.read()
    except UnicodeDecodeError:
        with open(path, "r", encoding="cp1250", errors="replace") as f:
            return f.read()


def load_agent_token(cfg, config_path):
    env_tok = os.environ.get("AGENT_TOKEN", "").strip()
    if env_tok:
        return env_tok
    cfg_tok = str(cfg.get("agentToken", "")).strip()
    if cfg_tok:
        return cfg_tok
    candidates = [
        os.path.join(os.path.dirname(os.path.abspath(config_path)), ".agent_token"),
        AGENT_TOKEN_PATH,
    ]
    for tok_path in candidates:
        if os.path.exists(tok_path):
            try:
                tok = _read_text_safe(tok_path).strip()
                if tok:
                    return tok
            except Exception as e:
                print(f"[AGENT] Błąd odczytu {tok_path}: {e}", flush=True)
    return ""


def load_config(config_path=DEFAULT_CONFIG_PATH):
    default_host = (
        os.environ.get("COMPUTERNAME")
        or (os.uname().nodename if hasattr(os, "uname") else socket.gethostname())
        or "Stanowisko 1"
    )
    cfg = {
        "serverUrl": "wss://roger.twojadomena.pl/ws/reader-agent",
        "serverFallbackHttp": "https://roger.twojadomena.pl/api/reader/push-card",
        "workstationName": default_host,
        "verifySsl": True,
        "device": "auto",
        "alwaysListen": True,
    }
    if os.path.exists(config_path):
        try:
            cfg.update(json.loads(_read_text_safe(config_path)))
        except Exception as e:
            print(f"[AGENT] Błąd odczytu {config_path}: {e}", flush=True)
    return cfg


def find_roger_device_linux():
    for sys_path in glob.glob("/sys/class/hidraw/hidraw*"):
        try:
            uevent = os.path.join(sys_path, "device", "uevent")
            if os.path.exists(uevent):
                with open(uevent, "r", encoding="utf-8", errors="ignore") as f:
                    txt = f.read().lower()
                    if "23e7:0006" in txt or "roger" in txt:
                        dev_name = os.path.basename(sys_path)
                        dev_file = f"/dev/{dev_name}"
                        if os.path.exists(dev_file):
                            return dev_file
        except Exception:
            pass
    if os.path.exists("/dev/hidraw0"):
        return "/dev/hidraw0"
    return None


def find_roger_devices_windows():
    if hid is None:
        return []
    matches = []
    try:
        devices = hid.enumerate(ROGER_VID, ROGER_PID)
        if devices:
            matches = list(devices)
        else:
            # Awaryjnie szukaj po nazwie produktu / producenta
            for d in hid.enumerate():
                prod = str(d.get("product_string") or "").lower()
                mfg = str(d.get("manufacturer_string") or "").lower()
                if "roger" in mfg or "rud-2" in prod or "rud2" in prod:
                    matches.append(d)
    except Exception as e:
        print(f"[AGENT] Błąd skanowania urządzeń HID (Windows): {e}", flush=True)
        return []
    # Priorytet dla interfejsów vendor-defined HID (usage_page >= 0xFF00)
    matches.sort(key=lambda d: (0 if (d.get("usage_page") or 0) >= 0xFF00 else 1, d.get("interface_number") or 0))
    return matches


def find_roger_device_windows():
    devs = find_roger_devices_windows()
    return devs[0] if devs else None


def parse_rud2_response(resp_bytes):
    if not resp_bytes:
        return None
    resp = bytes(resp_bytes)
    # Na Windows hidapi może poprzedzać raport bajtem Report ID (0x00)
    if len(resp) >= 2 and resp[0] == 0x00 and resp[1] == 0x01:
        resp = resp[1:]

    if len(resp) >= 7 and resp[0] == 0x01 and resp[1] == ord("s"):
        stx = resp.find(b"\x02")
        etx = resp.find(b"\x03", stx + 1) if stx != -1 else -1
        if stx != -1 and etx != -1 and etx > stx + 1:
            card_bytes = resp[stx + 1 : etx]
            card_str = card_bytes.decode("latin1", errors="ignore").strip()
            hex_chars = "".join(c for c in card_str if c in "0123456789ABCDEFabcdef")
            if len(hex_chars) >= 10:
                return hex_chars[-10:].upper()
            elif len(hex_chars) == 8:
                return ("00" + hex_chars).upper()
    return None


def hex_to_card_formats(hex_code):
    try:
        val40 = int(hex_code, 16)
        val24 = val40 & 0xFFFFFF
        fac = (val24 >> 16) & 0xFF
        num = val24 & 0xFFFF
        return {
            "hex": hex_code,
            "card40": str(val40).zfill(10),
            "card24": str(val24).zfill(8),
            "wiegand": f"{fac:03d},{num:05d}",
        }
    except Exception:
        return {"hex": hex_code, "card40": "", "card24": "", "wiegand": ""}


class RogerAgent:
    def __init__(self, config_path=DEFAULT_CONFIG_PATH):
        self.config_path = config_path
        self.config = load_config(config_path)
        self.agent_token = load_agent_token(self.config, config_path)
        self.device = None
        self.fd = None
        self.hid_dev = None
        self.ws = None
        self.running = True
        self.scan_active = self.config.get("alwaysListen", True)
        self.scan_until = time.time() + 9999999 if self.scan_active else 0
        self.last_card_hex = None
        self.last_card_time = 0
        self._last_open_warn = 0
        self._hw_lock = threading.Lock()
        self._reconnect_now = False

    def reload_config(self):
        self.config = load_config(self.config_path)
        self.agent_token = load_agent_token(self.config, self.config_path)
        self.scan_active = self.config.get("alwaysListen", True)
        self.scan_until = time.time() + 9999999 if self.scan_active else 0

    def get_status_snapshot(self):
        return {
            "wsConnected": self.ws is not None,
            "readerConnected": (self.hid_dev is not None or self.fd is not None),
            "device": self.device,
            "workstation": self.config.get("workstationName", "Stanowisko 1"),
            "serverUrl": self.config.get("serverUrl", ""),
            "lastCardHex": self.last_card_hex,
            "lastCardTime": self.last_card_time,
        }

    async def reconnect(self):
        self.reload_config()
        self._reconnect_now = True
        ws = self.ws
        if ws is not None:
            try:
                await ws.close()
            except Exception:
                pass
            self.ws = None

    async def stop(self):
        self.running = False
        ws = self.ws
        if ws is not None:
            try:
                await ws.close()
            except Exception:
                pass
            self.ws = None
        self.close_device()

    def open_device(self):
        if IS_WINDOWS:
            return self._open_device_windows()
        return self._open_device_linux()

    def _open_device_linux(self):
        dev = self.config.get("device", "auto")
        if dev == "auto" or not dev:
            dev = find_roger_device_linux()
        if not dev or not os.path.exists(dev):
            return None
        try:
            fd = os.open(dev, os.O_RDWR | os.O_NONBLOCK)
            self.device = dev
            self.fd = fd
            print(f"[AGENT] Otwarto czytnik USB (Linux hidraw): {dev}", flush=True)
            return fd
        except Exception as e:
            now = time.time()
            if now - self._last_open_warn > 10:
                print(f"[AGENT] Błąd otwierania {dev}: {e}", flush=True)
                self._last_open_warn = now
            return None

    def _open_device_windows(self):
        if hid is None:
            now = time.time()
            if now - self._last_open_warn > 15:
                print("[AGENT BŁĄD] Brak biblioteki hidapi (uruchom: pip install hidapi).", flush=True)
                self._last_open_warn = now
            return None
        infos = find_roger_devices_windows()
        if not infos:
            now = time.time()
            if now - self._last_open_warn > 10:
                print("[AGENT] Nie wykryto czytnika USB Roger RUD-2 (VID 23E7 / PID 0006). Oczekiwanie na podłączenie...", flush=True)
                self._last_open_warn = now
            return None
        last_err = None
        for info in infos:
            d = None
            try:
                d = hid.device()
                if info.get("path"):
                    d.open_path(info["path"])
                else:
                    d.open(info.get("vendor_id", ROGER_VID), info.get("product_id", ROGER_PID))
                d.set_nonblocking(False)
                self.hid_dev = d
                self.device = info.get("product_string") or "RUD-2 USB (Windows HID)"
                print(f"[AGENT] Otwarto czytnik USB (Windows hidapi): {self.device}", flush=True)
                return d
            except Exception as e:
                last_err = e
                if d is not None:
                    try:
                        d.close()
                    except Exception:
                        pass
        now = time.time()
        if now - self._last_open_warn > 10:
            print(f"[AGENT] Błąd otwierania czytnika USB na Windows: {last_err}", flush=True)
            self._last_open_warn = now
        return None

    def close_device(self):
        with self._hw_lock:
            self._close_device_unlocked()

    def _close_device_unlocked(self):
        if self.fd is not None:
            try:
                os.close(self.fd)
            except Exception:
                pass
            self.fd = None
        if self.hid_dev is not None:
            try:
                self.hid_dev.close()
            except Exception:
                pass
            self.hid_dev = None

    def poll_hardware(self):
        with self._hw_lock:
            if IS_WINDOWS:
                return self._poll_windows()
            return self._poll_linux()

    def _poll_linux(self):
        if self.fd is None:
            if not self.open_device():
                return None

        cmd = b"\x01S00A1\x02\x03#"
        packet = cmd + b"\x00" * (64 - len(cmd))
        try:
            os.write(self.fd, packet)
        except Exception:
            self._close_device_unlocked()
            return None

        poll = select.poll()
        poll.register(self.fd, select.POLLIN)
        events = poll.poll(80)
        if not events:
            return None

        for _, ev in events:
            if ev & select.POLLIN:
                try:
                    resp = os.read(self.fd, 64)
                except Exception:
                    self._close_device_unlocked()
                    return None
                return parse_rud2_response(resp)
        return None

    def _poll_windows(self):
        if self.hid_dev is None:
            if not self.open_device():
                return None

        cmd = b"\x01S00A1\x02\x03#"
        packet = cmd + b"\x00" * (64 - len(cmd))
        written = -1
        try:
            # Windows hidapi wymaga wiodącego bajtu Report ID (0x00) dla raportów 64-bajtowych
            written = self.hid_dev.write(b"\x00" + packet)
            if written is None or written <= 0:
                written = self.hid_dev.write(packet)
        except Exception:
            try:
                written = self.hid_dev.write(packet)
            except Exception:
                self._close_device_unlocked()
                return None

        if written is None or written <= 0:
            self._close_device_unlocked()
            return None

        try:
            resp = self.hid_dev.read(65, timeout_ms=80)
            if resp:
                return parse_rud2_response(resp)
        except Exception:
            self._close_device_unlocked()
            return None
        return None

    async def send_card_to_server(self, hex_code):
        now = time.time()
        if self.last_card_hex == hex_code and (now - self.last_card_time) < 1.5:
            return

        self.last_card_hex = hex_code
        self.last_card_time = now

        print(f"\n[AGENT] >>> ODCZYTANO KARTĘ: {hex_code} <<<", flush=True)

        payload = {
            "action": "CARD_SCANNED",
            "hex": hex_code,
            "name": self.config.get("workstationName", "Stanowisko 1"),
        }

        sent = False
        if self.ws is not None:
            try:
                await self.ws.send(json.dumps(payload))
                print(f"[AGENT] Przesłano kod {hex_code} przez WebSocket do serwera!", flush=True)
                sent = True
            except Exception as e:
                print(f"[AGENT] Błąd wysyłania przez WebSocket: {e}", flush=True)

        if not sent:
            fallback = self.config.get("serverFallbackHttp")
            if fallback:
                try:
                    req_headers = {}
                    if self.agent_token:
                        req_headers["X-Agent-Token"] = self.agent_token
                    r = await asyncio.to_thread(
                        requests.post,
                        fallback,
                        json=payload,
                        headers=req_headers,
                        timeout=3,
                        verify=self.config.get("verifySsl", True),
                    )
                    if r.status_code == 200:
                        print(f"[AGENT] Przesłano kod {hex_code} przez HTTP fallback do serwera!", flush=True)
                    else:
                        print(f"[AGENT] Serwer HTTP fallback zwrócił kod {r.status_code}", flush=True)
                except Exception as ex:
                    print(f"[AGENT] Błąd fallback HTTP: {ex}", flush=True)

    async def hardware_loop(self):
        while self.running:
            now = time.time()
            if self.config.get("alwaysListen", True) or (self.scan_active and now < self.scan_until):
                try:
                    hex_code = await asyncio.to_thread(self.poll_hardware)
                    if hex_code:
                        await self.send_card_to_server(hex_code)
                except Exception as e:
                    print(f"[AGENT] Błąd sprzętu: {e}", flush=True)
            else:
                if self.scan_active and now >= self.scan_until:
                    self.scan_active = False
                    print("[AGENT] Tryb skanowania na żądanie zakończony (timeout).", flush=True)

            await asyncio.sleep(0.08)

    async def ws_loop(self):
        while self.running:
            self._reconnect_now = False
            server_url = self.config.get("serverUrl", "wss://roger.twojadomena.pl/ws/reader-agent")
            workstation = self.config.get("workstationName", "Stanowisko 1")

            ssl_ctx = None
            if server_url.startswith("wss://"):
                ssl_ctx = ssl.create_default_context()
                if not self.config.get("verifySsl", True):
                    ssl_ctx.check_hostname = False
                    ssl_ctx.verify_mode = ssl.CERT_NONE

            url_with_param = f"{server_url}?name={requests.utils.quote(workstation)}"
            print(f"[AGENT] Łączenie z serwerem: {server_url} ...", flush=True)
            try:
                kwargs = {}
                if ssl_ctx:
                    kwargs["ssl"] = ssl_ctx
                if self.agent_token:
                    connect_params = inspect.signature(websockets.connect).parameters
                    if "additional_headers" in connect_params:
                        kwargs["additional_headers"] = {"X-Agent-Token": self.agent_token}
                    elif "extra_headers" in connect_params:
                        kwargs["extra_headers"] = {"X-Agent-Token": self.agent_token}
                    else:
                        url_with_param += f"&token={requests.utils.quote(self.agent_token)}"

                async with websockets.connect(url_with_param, **kwargs) as ws:
                    self.ws = ws
                    print(f"[AGENT] POŁĄCZONO Z SERWEREM ROGER: {server_url}", flush=True)

                    hello_msg = {
                        "action": "HELLO",
                        "name": workstation,
                        "device": self.device or ("RUD-2 USB (Windows)" if IS_WINDOWS else "RUD-2 USB (Linux)"),
                    }
                    await ws.send(json.dumps(hello_msg))

                    async for message in ws:
                        try:
                            data = json.loads(message)
                            action = data.get("action")
                            if action == "START_SCAN":
                                timeout = data.get("timeout", 30)
                                self.scan_active = True
                                self.scan_until = time.time() + timeout
                                print(f"[AGENT] Serwer zażądał odczytu karty (okno: {timeout}s)...", flush=True)
                            elif action == "STOP_SCAN":
                                if not self.config.get("alwaysListen", True):
                                    self.scan_active = False
                            elif action == "WELCOME":
                                print(f"[AGENT] Serwer zaakceptował rejestrację (Agent ID: {data.get('agentId')})", flush=True)
                            elif action == "PING":
                                await ws.send(json.dumps({"action": "PONG"}))
                        except Exception as e:
                            print(f"[AGENT] Błąd komunikatu serwera: {e}", flush=True)

            except Exception as e:
                if self.running:
                    print(f"[AGENT] Utracono połączenie z serwerem ({e}). Ponawianie...", flush=True)
            finally:
                self.ws = None

            if not self.running:
                break
            await asyncio.sleep(0.3 if self._reconnect_now else 3)

    def run_local_test(self):
        print("=" * 60)
        print("  TEST LOKALNY CZYTNIKA USB ROGER RUD-2")
        print(f"  System: {'Windows (hidapi)' if IS_WINDOWS else 'Linux (hidraw)'}")
        print("  Przyłóż kartę do czytnika. Naciśnij Ctrl+C, aby zakończyć.")
        print("=" * 60, flush=True)
        last_hex = None
        last_ts = 0
        try:
            while True:
                hex_code = self.poll_hardware()
                if hex_code:
                    now = time.time()
                    if hex_code != last_hex or (now - last_ts) >= 1.5:
                        last_hex = hex_code
                        last_ts = now
                        f = hex_to_card_formats(hex_code)
                        print(
                            f"[ODCZYT] HEX: {f['hex']} | 40-bit: {f['card40']} | 24-bit: {f['card24']} | Wiegand: {f['wiegand']}",
                            flush=True,
                        )
                time.sleep(0.08)
        except KeyboardInterrupt:
            print("\n[TEST] Zakończono.")
        finally:
            self.close_device()

    async def main(self):
        print("=" * 60)
        print(f"  ROGER RACS4 RUD-2 AGENT v{__version__}")
        print(f"  System: {'Windows (hidapi)' if IS_WINDOWS else 'Linux (hidraw)'}")
        print(f"  Konfiguracja: {self.config_path}")
        print("=" * 60, flush=True)
        hw_task = asyncio.create_task(self.hardware_loop())
        ws_task = asyncio.create_task(self.ws_loop())
        await asyncio.gather(hw_task, ws_task)


if __name__ == "__main__":
    args = parse_args()
    agent = RogerAgent(config_path=args.config)
    if args.test_reader:
        agent.run_local_test()
        sys.exit(0)

    if websockets is None:
        print("[AGENT BŁĄD] Brak modułu websockets. Zainstaluj: pip install websockets", file=sys.stderr)
        sys.exit(1)

    try:
        asyncio.run(agent.main())
    except KeyboardInterrupt:
        print("\n[AGENT] Zatrzymywanie...")
        agent.running = False
        agent.close_device()
