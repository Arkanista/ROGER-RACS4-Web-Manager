#!/usr/bin/env python3
import os
import sys
import select
import time
import re

LOG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'rud_debug.log')

def find_roger_device():
    if os.path.exists('/dev/hidraw0'):
        return '/dev/hidraw0'
    try:
        for d in os.listdir('/sys/class/hidraw'):
            uevent = f'/sys/class/hidraw/{d}/device/uevent'
            if os.path.exists(uevent):
                with open(uevent, 'r') as f:
                    content = f.read().lower()
                    if '23e7:0006' in content or 'roger' in content:
                        return f'/dev/{d}'
    except Exception:
        pass
    return None

def main():
    dev_path = find_roger_device()
    if not dev_path:
        print('[RUD-2 BRIDGE] Nie znaleziono urządzenia Roger RUD-2 USB', flush=True)
        sys.exit(1)

    print(f'[RUD-2 BRIDGE] Otwieranie {dev_path}...', flush=True)
    try:
        fd = os.open(dev_path, os.O_RDWR | os.O_NONBLOCK)
    except Exception as e:
        print(f'[RUD-2 BRIDGE] Błąd otwarcia {dev_path}: {e}', flush=True)
        sys.exit(1)

    cmd = b'\x01S00A1\x02\x03#'
    packet = cmd + b'\x00' * (64 - len(cmd))

    poll = select.poll()
    poll.register(fd, select.POLLIN | select.POLLERR | select.POLLHUP)
    print(f'[RUD-2 BRIDGE] Połączono z czytnikiem {dev_path}, nasłuchiwanie...', flush=True)

    last_card = None
    last_card_time = 0

    while True:
        try:
            # Wyślij zapytanie A1 (polling) do czytnika
            try:
                os.write(fd, packet)
            except Exception as we:
                print(f'[RUD-2 BRIDGE WRITE ERROR] {we}', file=sys.stderr, flush=True)

            events = poll.poll(120)
            for f, ev in events:
                if ev & (select.POLLERR | select.POLLHUP):
                    print(f'[RUD-2 BRIDGE] Urządzenie rozłączone (event {ev})', flush=True)
                    os.close(fd)
                    sys.exit(2)
                if ev & select.POLLIN:
                    data = os.read(fd, 64)
                    if data and len(data) >= 7 and data[0] == 0x01 and data[1] == ord('s'):
                        # Zaloguj każdą odpowiedź inną niż pusta (brak karty)
                        if data[:9] != b'\x01s00A1\x02\x03#':
                            try:
                                with open(LOG_PATH, 'a') as df:
                                    df.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")} RAW: {data.hex()}\n')
                                    df.write(f'  ASCII: {repr(data)}\n')
                            except Exception:
                                pass
                        
                        stx = data.find(b'\x02')
                        etx = data.find(b'\x03', stx + 1) if stx != -1 else -1
                        if stx != -1 and etx != -1 and etx > stx + 1:
                            card_bytes = data[stx+1:etx]
                            card_str = card_bytes.decode('latin1', errors='ignore').strip()
                            
                            try:
                                with open(LOG_PATH, 'a') as df:
                                    df.write(f'  CARD_BYTES: {card_bytes.hex()} (len={len(card_bytes)}) latin1={repr(card_str)}\n')
                            except Exception:
                                pass
                            
                            # Ignoruj powtórzenia w oknie 1.5 sekundy
                            now = time.time()
                            if card_str and (card_str != last_card or (now - last_card_time) > 1.5):
                                last_card = card_str
                                last_card_time = now
                                print(f'[RUD-2 BRIDGE] ODCZYTANO RAMKĘ: {card_str}', file=sys.stderr, flush=True)
                                
                                # Zgodnie z oficjalną procedurą Roger (RogerRM / PR Master):
                                # Ramka czytnika RUD-2 ma postać np. 'R000000490015571E'.
                                # Usuwamy prefiksy i bierzemy dokładnie OSTATNIE 10 znaków HEX (40-bitowy kod transpondera).
                                hex_chars = ''.join(c for c in card_str if c in '0123456789ABCDEFabcdef')
                                if len(hex_chars) >= 10:
                                    hex_code = hex_chars[-10:].upper()
                                    print(f'CARD:{hex_code}', flush=True)
                                    print(f'DATA:{hex_code}', flush=True)
                                elif len(hex_chars) == 8:
                                    hex_code = '00' + hex_chars.upper()
                                    print(f'CARD:{hex_code}', flush=True)
                                    print(f'DATA:{hex_code}', flush=True)
                                else:
                                    print(f'DATA:{card_bytes.hex()}', flush=True)

            time.sleep(0.08)
        except Exception as e:
            print(f'[RUD-2 BRIDGE ERROR] {e}', flush=True)
            time.sleep(1)

if __name__ == '__main__':
    main()
