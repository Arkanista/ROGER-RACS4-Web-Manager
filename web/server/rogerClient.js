import net from 'net';
import tls from 'tls';
import fs from 'fs';
import EventEmitter from 'events';
import { saveAccessEvent, getRecentEvents24h, saveUserPin, getAllUserPins } from './db.js';

function normalizeFingerprint(fp) {
  return String(fp || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
}

function loadPemSafe(pemOrPath, inlinePem) {
  if (typeof inlinePem === 'string' && inlinePem.trim()) {
    return inlinePem.trim();
  }
  if (typeof pemOrPath === 'string' && pemOrPath.trim()) {
    try {
      if (fs.existsSync(pemOrPath.trim())) {
        return fs.readFileSync(pemOrPath.trim(), 'utf8');
      }
    } catch (_) {}
  }
  return '';
}

function isIpAddress(host) {
  return net.isIP(String(host || '').trim()) !== 0;
}

function createPrMasterConnection(opts, onConnected) {
  const host = String(opts.host || '').trim();
  const port = Number(opts.port) || 64181;

  if (!opts.tlsEnabled) {
    const sock = net.connect({ host, port }, () => {
      sock.setNoDelay(true);
      onConnected(sock, { enabled: false, protocol: null, cipher: null, fingerprint256: null, authorized: null });
    });
    return sock;
  }

  const caPem = loadPemSafe(opts.tlsCaPath, opts.caPem);
  const clientCertPem = loadPemSafe(opts.tlsClientCertPath, opts.clientCertPem);
  const clientKeyPem = loadPemSafe(opts.tlsClientKeyPath, opts.clientKeyPem);
  const expectedFp = normalizeFingerprint(opts.tlsFingerprint);
  const rejectUnauthorized = opts.tlsRejectUnauthorized !== false;

  const tlsOptions = {
    host,
    port,
    minVersion: 'TLSv1.2',
    rejectUnauthorized
  };

  const servername = String(opts.tlsServerName || '').trim();
  if (servername) {
    tlsOptions.servername = servername;
  } else if (!isIpAddress(host)) {
    tlsOptions.servername = host;
  }

  if (caPem) tlsOptions.ca = caPem;
  if (clientCertPem && clientKeyPem) {
    tlsOptions.cert = clientCertPem;
    tlsOptions.key = clientKeyPem;
  }

  const sock = tls.connect(tlsOptions, () => {
    sock.setNoDelay(true);
    let peerCert = null;
    try {
      peerCert = sock.getPeerCertificate();
    } catch (_) {}
    const actualFp = normalizeFingerprint(peerCert?.fingerprint256 || '');

    if (expectedFp && actualFp !== expectedFp) {
      const err = new Error(
        `Niezgodny odcisk SHA-256 certyfikatu serwera TLS! Oczekiwano: ${expectedFp.slice(0, 16)}..., otrzymano: ${actualFp.slice(0, 16) || 'BRAK'}...`
      );
      err.code = 'TLS_FINGERPRINT_MISMATCH';
      sock.destroy(err);
      return;
    }

    const cipherInfo = sock.getCipher ? sock.getCipher() : null;
    onConnected(sock, {
      enabled: true,
      protocol: sock.getProtocol ? sock.getProtocol() : null,
      cipher: cipherInfo?.name || null,
      fingerprint256: peerCert?.fingerprint256 || null,
      authorized: Boolean(sock.authorized)
    });
  });

  return sock;
}

function formatToDDMMYYYY(dateInput) {
  if (!dateInput) {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(now.getDate())}-${pad(now.getMonth() + 1)}-${now.getFullYear()}`;
  }
  const str = String(dateInput).trim();
  const ymd = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd) return `${ymd[3].padStart(2, '0')}-${ymd[2].padStart(2, '0')}-${ymd[1]}`;
  const dmy = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (dmy) return `${dmy[1].padStart(2, '0')}-${dmy[2].padStart(2, '0')}-${dmy[3]}`;
  const d = new Date(dateInput);
  if (!isNaN(d.getTime())) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
  }
  return str;
}

// Mapowanie znaków standardu Windows-1250 (CP-1250) na Unicode dla języka polskiego
const CP1250_TO_UNICODE = {
  0xa5: 0x0104, 0xb9: 0x0105, // Ą, ą
  0xc6: 0x0106, 0xe6: 0x0107, // Ć, ć
  0xca: 0x0118, 0xea: 0x0119, // Ę, ę
  0xa3: 0x0141, 0xb3: 0x0142, // Ł, ł
  0xd1: 0x0143, 0xf1: 0x0144, // Ń, ń
  0xd3: 0x00d3, 0xf3: 0x00f3, // Ó, ó
  0x8c: 0x015a, 0x9c: 0x015b, // Ś, ś
  0x8f: 0x0179, 0x9f: 0x017a, // Ź, ź
  0xaf: 0x017b, 0xbf: 0x017c  // Ż, ż
};

const UNICODE_TO_CP1250 = {};
for (const [k, v] of Object.entries(CP1250_TO_UNICODE)) {
  UNICODE_TO_CP1250[v] = parseInt(k, 10);
}

/**
 * Dekodowanie bufora CP-1250 do stringa UTF-8
 */
export function decodeCp1250(buffer) {
  let res = '';
  for (let i = 0; i < buffer.length; i++) {
    const b = buffer[i];
    res += CP1250_TO_UNICODE[b] ? String.fromCharCode(CP1250_TO_UNICODE[b]) : String.fromCharCode(b);
  }
  return res;
}

/**
 * Kodowanie stringa UTF-8 do bufora bajtów CP-1250
 */
export function encodeCp1250(str) {
  if (!str) return Buffer.alloc(0);
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    bytes.push(UNICODE_TO_CP1250[code] !== undefined ? UNICODE_TO_CP1250[code] : (code < 256 ? code : 63));
  }
  return Buffer.from(bytes);
}

/**
 * Dekodowanie Base64 zawierającego tekst w CP-1250 do UTF-8
 */
export function fromB64(b64) {
  if (!b64) return '';
  const buf = Buffer.from(b64, 'base64');
  return decodeCp1250(buf);
}

/**
 * Kodowanie tekstu UTF-8 do Base64 w formacie CP-1250 (oczekiwanym przez PR Master)
 */
export function toB64(text) {
  if (!text) return '';
  const buf = encodeCp1250(text);
  return buf.toString('base64');
}

/**
 * Bezpieczne dekodowanie ciągu, który może być zakodowany w Base64 CP-1250 lub być czystym tekstem
 */
export function safeDecodeB64(val) {
  if (!val) return '';
  const str = String(val).trim();
  if (!str) return '';
  if (/^[A-Za-z0-9+/=]+$/.test(str) && str.length % 4 === 0) {
    try {
      const decoded = fromB64(str);
      // Prawidłowy dekodowany tekst nie powinien zawierać znaków kontrolnych (poza spacją, tabulatorem, enterem)
      if (decoded && !/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(decoded)) {
        return decoded;
      }
    } catch {}
  }
  return str;
}

/**
 * Konwersja formatów numerów kart transponderów EM:
 * - Postać 40-bit (dziesiętna Roger, np. 511101745635)
 * - Postać 24-bit (dziesiętna 10 cyfr, np. 0000637411)
 * - Postać 8,16-bit (Wiegand Facility,Card, np. 009,47587)
 */
export function convertCardFormats(code40Str, defaultPrefix = '3c00') {
  if (!code40Str) return { card40: '', card24: '', card8_16: '' };
  const cleaned = String(code40Str).trim();
  if (!cleaned) return { card40: '', card24: '', card8_16: '' };

  try {
    let lower24 = 0;
    let card40 = cleaned;

    // 1. Format Wiegand: np. "031,20263"
    if (cleaned.includes(',')) {
      const parts = cleaned.split(',');
      const fac = parseInt(parts[0].trim(), 10);
      const card = parseInt(parts[1].trim(), 10);
      if (!isNaN(fac) && !isNaN(card)) {
        lower24 = ((fac & 0xFF) << 16) | (card & 0xFFFF);
        const cleanPref = defaultPrefix.toLowerCase().replace('0x', '').padStart(4, '0');
        card40 = BigInt('0x' + cleanPref + lower24.toString(16).padStart(6, '0')).toString();
      }
    } 
    // 2. Format HEX: np. "49001F4F27" lub "0x49001F4F27"
    else if (/^(0x)?[0-9a-fA-F]{8,14}$/i.test(cleaned) && (/[a-fA-F]/i.test(cleaned) || cleaned.startsWith('0x'))) {
      const hexClean = cleaned.toLowerCase().replace(/^0x/, '');
      const hexBig = BigInt('0x' + hexClean);
      card40 = hexBig.toString();
      lower24 = Number(hexBig & 0xFFFFFFn);
    }
    // 3. Format Dziesiętny:
    else if (/^\d+$/.test(cleaned)) {
      const dec = BigInt(cleaned);
      if (dec < 16777216n) {
        // Liczba w zakresie 24-bit (0..16777215)
        lower24 = Number(dec);
        const cleanPref = defaultPrefix.toLowerCase().replace('0x', '').padStart(4, '0');
        card40 = BigInt('0x' + cleanPref + lower24.toString(16).padStart(6, '0')).toString();
      } else {
        // Liczba 40-bit dziesiętna (Roger)
        lower24 = Number(dec & 0xFFFFFFn);
        card40 = cleaned;
      }
    } else {
      return { card40: cleaned, card24: '', card8_16: '' };
    }

    const card24 = String(lower24).padStart(10, '0');
    const facility8 = (lower24 >> 16) & 0xFF;
    const card16 = lower24 & 0xFFFF;
    const card8_16 = `${String(facility8).padStart(3, '0')},${String(card16).padStart(5, '0')}`;
    return {
      card40,
      card24,
      card8_16
    };
  } catch (e) {
    return { card40: cleaned, card24: '', card8_16: '' };
  }
}

export class RogerClient extends EventEmitter {
  constructor(options = {}) {
    super();
    this.host = options.host || '';
    this.port = options.port || 64181;
    this.username = options.username || 'ADMIN';
    this.password = options.password || '';

    // Konfiguracja szyfrowania TLS 1.3 / mTLS (opcjonalne proxy na serwerze Windows)
    this.tlsEnabled = Boolean(options.tlsEnabled);
    this.tlsServerName = options.tlsServerName || '';
    this.tlsFingerprint = options.tlsFingerprint || '';
    this.tlsRejectUnauthorized = options.tlsRejectUnauthorized !== false;
    this.tlsCaPath = options.tlsCaPath || '';
    this.tlsClientCertPath = options.tlsClientCertPath || '';
    this.tlsClientKeyPath = options.tlsClientKeyPath || '';
    this.tlsProtocol = null;

    this.socket = null;
    this.isConnected = false;
    this.isLoggedIn = false;
    this.buffer = '';
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.destroyed = false;

    // Kolejka komend do synchronicznego wykonywania (PR Master przetwarza żądania po kolei)
    this.commandQueue = [];
    this.activeCommand = null;

    // Pamięć podręczna czytników i drzwi
    this.doorCache = new Map();

    // Pamięć podręczna użytkowników i kart (TTL 10s)
    this.usersCache = null;
    this.usersCacheExpiry = 0;

    // Bufor ostatnich zdarzeń na żywo (ostatnie 100 zdarzeń)
    this.recentEvents = [];
  }

  /**
   * Inicjalizacja połączenia z PR Masterem
   */
  connect() {
    if (this.destroyed) return;
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }

    const modeLabel = this.tlsEnabled ? 'TLS/mTLS' : 'TCP';
    console.log(`[ROGER CLIENT] Łączenie (${modeLabel}) z PR Master ${this.host}:${this.port}...`);
    this.socket = createPrMasterConnection(
      {
        host: this.host,
        port: this.port,
        tlsEnabled: this.tlsEnabled,
        tlsServerName: this.tlsServerName,
        tlsFingerprint: this.tlsFingerprint,
        tlsRejectUnauthorized: this.tlsRejectUnauthorized,
        tlsCaPath: this.tlsCaPath,
        tlsClientCertPath: this.tlsClientCertPath,
        tlsClientKeyPath: this.tlsClientKeyPath
      },
      (_sock, tlsMeta) => {
        this.isConnected = true;
        this.tlsProtocol = tlsMeta?.protocol || null;
        if (tlsMeta?.enabled) {
          console.log(`[ROGER CLIENT] Połączono ${tlsMeta.protocol || 'TLS'} z ${this.host}:${this.port} (${tlsMeta.cipher || 'szyfrowane'})`);
        } else {
          console.log(`[ROGER CLIENT] Połączono TCP z ${this.host}:${this.port}`);
        }
      }
    );

    this.socket.on('data', (chunk) => this._onData(chunk));

    this.socket.on('close', () => {
      console.log('[ROGER CLIENT] Rozłączono z PR Master.');
      this._cleanupConnection();
      this._scheduleReconnect();
    });

    this.socket.on('error', (err) => {
      console.error(`[ROGER CLIENT BŁĄD] ${err.message}`);
    });
  }

  disconnect() {
    this.destroyed = true;
    this._cleanupConnection();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
    }
  }

  reconfigure({
    host,
    port,
    username,
    password,
    tlsEnabled,
    tlsServerName,
    tlsFingerprint,
    tlsRejectUnauthorized,
    tlsCaPath,
    tlsClientCertPath,
    tlsClientKeyPath
  }) {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.removeAllListeners();
        this.socket.destroy();
      } catch (_) {}
      this.socket = null;
    }
    this.buffer = '';
    this.doorCache.clear();
    this.usersCache = null;
    this.usersCacheExpiry = 0;
    this._cleanupConnection();

    this.host = String(host || '').trim();
    this.port = Number(port) || 64181;
    this.username = String(username || 'ADMIN').trim();
    if (password !== undefined) {
      this.password = String(password);
    }
    if (tlsEnabled !== undefined) this.tlsEnabled = Boolean(tlsEnabled);
    if (tlsServerName !== undefined) this.tlsServerName = String(tlsServerName || '').trim();
    if (tlsFingerprint !== undefined) this.tlsFingerprint = String(tlsFingerprint || '').trim();
    if (tlsRejectUnauthorized !== undefined) this.tlsRejectUnauthorized = tlsRejectUnauthorized !== false;
    if (tlsCaPath !== undefined) this.tlsCaPath = String(tlsCaPath || '').trim();
    if (tlsClientCertPath !== undefined) this.tlsClientCertPath = String(tlsClientCertPath || '').trim();
    if (tlsClientKeyPath !== undefined) this.tlsClientKeyPath = String(tlsClientKeyPath || '').trim();
    this.tlsProtocol = null;
    this.destroyed = false;

    if (this.host) {
      this.connect();
    }
  }

  _cleanupConnection() {
    this.isConnected = false;
    this.isLoggedIn = false;
    this.tlsProtocol = null;
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.activeCommand) {
      this.activeCommand.reject(new Error('Połączenie z serwerem Roger zostało zerwane'));
      this.activeCommand = null;
    }
    while (this.commandQueue.length > 0) {
      const cmd = this.commandQueue.shift();
      cmd.reject(new Error('Połączenie z serwerem Roger zostało zerwane'));
    }
    this.emit('status_change', { isConnected: false, isLoggedIn: false, tlsEnabled: this.tlsEnabled, tlsProtocol: null });
  }

  _scheduleReconnect() {
    if (this.destroyed) return;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, 3000);
  }

  _startKeepalive() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (this.isConnected && this.isLoggedIn && !this.activeCommand) {
        this.socket.write('PING\r\n');
      }
    }, 4000);
  }

  _onData(chunk) {
    const text = chunk.toString('latin1');
    this.buffer += text;

    // 1. Sprawdzenie powitania i autoryzacji
    if (!this.isLoggedIn) {
      if (this.buffer.includes('PRMaster: IP=')) {
        this.buffer = '';
        this.socket.write('GET_PRMasterVersion\r\n');
        return;
      }
      if (this.buffer.includes('PRMASTER_VERSION')) {
        this.buffer = '';
        this.socket.write(`LOGIN ${this.username} ${this.password}\r\n`);
        return;
      }
      if (this.buffer.includes('LOGIN_OK')) {
        this.buffer = '';
        this.isLoggedIn = true;
        console.log('[ROGER CLIENT] Zalogowano pomyślnie do PR Master!');
        this._startKeepalive();
        this.emit('ready');
        this.emit('status_change', {
          isConnected: true,
          isLoggedIn: true,
          tlsEnabled: this.tlsEnabled,
          tlsProtocol: this.tlsProtocol
        });
        this._processQueue();
        // Uwaga stabilnościowa: nie wywołujemy tu GET_DoorsStatesXML — PR Master sam wysyła
        // asynchroniczne ramki DOOR_STATE_EVENT zaraz po LOGIN_OK.
        setTimeout(() => {
          this.getUsers().catch(e => console.warn('[ROGER CLIENT] Inicjalne pobranie użytkowników/kart w tle:', e.message));
        }, 1500);
        return;
      }
      if (this.buffer.includes('LOGIN_FAILED') || (this.buffer.includes('<type>Error</type>') && !this.isLoggedIn)) {
        console.error('[ROGER CLIENT] Błąd logowania do PR Master!');
        this.emit('error', new Error('Błąd logowania do PR Master'));
        return;
      }
    }

    // 2. Obsługa asynchronicznych zdarzeń drzwi i podsystemów (DOOR_STATE_EVENT, SUBS_EVENT)
    this._extractUnsolicitedEvents();

    // 3. Sprawdzenie, czy bieżąca aktywna komenda otrzymała pełną odpowiedź
    if (this.activeCommand) {
      this._checkActiveCommandResponse();
    }
  }

  _extractUnsolicitedEvents() {
    // 1. Wyciąganie zdarzeń drzwi (DOOR_EVENT)
    while (this.buffer.includes('DOOR_EVENT')) {
      const idx = this.buffer.indexOf('DOOR_EVENT');
      const endIdx = this.buffer.indexOf('</tables>', idx);
      if (endIdx === -1) break;

      const eventXml = this.buffer.slice(idx, endIdx + 9);
      this.buffer = this.buffer.slice(0, idx) + this.buffer.slice(endIdx + 9);
      this._parseDoorEvent(eventXml);
    }

    // 2. Wyciąganie zdarzeń monitoringu (MON_EVENT)
    while (this.buffer.includes('MON_EVENT')) {
      const idx = this.buffer.indexOf('MON_EVENT');
      const endIdx = this.buffer.indexOf('</monEvent>', idx);
      if (endIdx === -1) break;

      const monXml = this.buffer.slice(idx, endIdx + 11);
      this.buffer = this.buffer.slice(0, idx) + this.buffer.slice(endIdx + 11);
      this._parseMonEvent(monXml);
    }

    // 3. Wyciąganie zmian stanu przejść (DOOR_STATE_EVENT)
    while (this.buffer.includes('DOOR_STATE_EVENT')) {
      const idx = this.buffer.indexOf('DOOR_STATE_EVENT');
      const endIdx = this.buffer.indexOf('</tables>', idx);
      if (endIdx === -1) break;

      const eventXml = this.buffer.slice(idx, endIdx + 9);
      this.buffer = this.buffer.slice(0, idx) + this.buffer.slice(endIdx + 9);
      this._parseDoorStateEvent(eventXml);
    }

    // 4. Wyciąganie zdarzeń podsystemów (SUBS_EVENT)
    while (this.buffer.includes('SUBS_EVENT')) {
      const idx = this.buffer.indexOf('SUBS_EVENT');
      const endIdx = this.buffer.indexOf('</subs>', idx);
      if (endIdx === -1) break;

      const subsXml = this.buffer.slice(idx, endIdx + 7);
      this.buffer = this.buffer.slice(0, idx) + this.buffer.slice(endIdx + 7);
      this._parseSubsEvent(subsXml);
    }

    // 5. Wyciąganie asynchronicznych komunikatów MESSAGE (tylko gdy brak aktywnej komendy czekającej na odpowiedź)
    if (!this.activeCommand) {
      while (this.buffer.includes('MESSAGE')) {
        const idx = this.buffer.indexOf('MESSAGE');
        const endIdx = this.buffer.indexOf('</message>', idx);
        if (endIdx === -1) break;

        const msgXml = this.buffer.slice(idx, endIdx + 10);
        this.buffer = this.buffer.slice(0, idx) + this.buffer.slice(endIdx + 10);

        try {
          const typeMatch = msgXml.match(/<type>(.*?)<\/type>/);
          const strMatch = msgXml.match(/<str>(.*?)<\/str>/);
          const msgType = typeMatch ? typeMatch[1] : 'Info';
          const rawText = strMatch ? fromB64(strMatch[1]) : '';
          const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

          console.log(`[ROGER ASYNC MESSAGE ${msgType}]:`, rawText.replace(/\r?\n/g, ' '));
          this.emit('transmission_log', {
            command: 'ASYNC',
            isFinished: true,
            msgType,
            hasWarnings: msgType === 'Error',
            log: rawText,
            lines,
            timestamp: new Date().toISOString()
          });
        } catch (e) {
          console.error('[ROGER MESSAGE PARSE ERROR]', e.message);
        }
      }
    }
  }

  _findUserInCache(userId, userName) {
    if (!this.usersCache || this.usersCache.length === 0) return null;
    if (userId !== undefined && userId !== null && userId > 0 && userId < 500000) {
      const byId = this.usersCache.find(u => u.id === userId);
      if (byId) return byId;
    }
    if (userName && userName !== '-' && userName !== 'Użytkownik nieznany') {
      const norm = userName.toLowerCase().trim();
      const byName = this.usersCache.find(u => u.name && u.name.toLowerCase().trim() === norm);
      if (byName) return byName;
    }
    return null;
  }

  _enrichEventWithUserCards(event, userIdCandidate, userNameCandidate) {
    const descLower = (event.description || '').toLowerCase();
    const isPinEvent = descLower.includes('pin') || descLower.includes('[045]') || descLower.includes('[046]');
    const isSystemName = !userNameCandidate || 
                         userNameCandidate === '-' || 
                         userNameCandidate.startsWith('Linia wejściowa') || 
                         userNameCandidate.startsWith('Harmonogram') || 
                         userNameCandidate.startsWith('Zdalna komenda') || 
                         userNameCandidate === 'System';

    if (isPinEvent || isSystemName) {
      event.card40 = '';
      event.card24 = '';
      event.card8_16 = '';
      event.cards = [];
      return;
    }

    const user = this._findUserInCache(userIdCandidate, userNameCandidate);
    if (user) {
      event.userId = user.id;
      event.card40 = user.card40 || event.card40 || '';
      event.card24 = user.card24 || event.card24 || '';
      event.card8_16 = user.card8_16 || event.card8_16 || '';
      event.cards = (user.cards && user.cards.length > 0) ? user.cards : (event.cards || []);
      if (!event.userName || event.userName === '-' || event.userName === 'Użytkownik nieznany') {
        event.userName = user.name;
      }
      if (!event.groupName || event.groupName === '-') {
        event.groupName = user.group;
      }
    } else {
      if (userIdCandidate && userIdCandidate > 0 && userIdCandidate < 500000) {
        event.userId = userIdCandidate;
      }
      // Odrzuć ewentualne maski bitowe kontrolera Roger (np. 268435456, 301989888, 318767104)
      const fakeCards = ['268435456', '301989888', '318767104', '0'];
      if (fakeCards.includes(String(event.card40 || '').trim())) {
        event.card40 = '';
        event.card24 = '';
        event.card8_16 = '';
        event.cards = [];
      } else {
        event.card40 = event.card40 || '';
        event.card24 = event.card24 || '';
        event.card8_16 = event.card8_16 || '';
        event.cards = event.cards || [];
      }
    }
  }

  _addLiveEvent(event) {
    const now = Date.now();
    // Sprawdzenie czy zdarzenie nie jest duplikatem w oknie 4 sekund
    // PR Master wysyła jednocześnie DOOR_EVENT oraz MON_EVENT dla tego samego przejścia.
    // Dwie różne osoby przykładające kartę w odstępie <4 s NIE mogą być scalane.
    const isUnknownName = (n) => !n || n === '-' || n === 'Użytkownik nieznany';
    const existing = this.recentEvents.find(existing => {
      const timeDiff = Math.abs(now - new Date(existing.timestamp).getTime());
      if (timeDiff > 4000) return false;
      const sameUserOrMissing =
        existing.userName === event.userName ||
        isUnknownName(existing.userName) ||
        isUnknownName(event.userName);
      return (
        sameUserOrMissing &&
        existing.doorName === event.doorName &&
        existing.description === event.description &&
        (existing.time === event.time || !existing.time || !event.time)
      );
    });

    if (existing) {
      // Scalanie danych w istniejącym zdarzeniu (jeśli nowe niesie np. userId lub karty)
      let updated = false;
      if (!existing.userId && event.userId) { existing.userId = event.userId; updated = true; }
      if (!existing.card40 && event.card40) {
        existing.card40 = event.card40;
        existing.card24 = event.card24;
        existing.card8_16 = event.card8_16;
        existing.cards = event.cards;
        updated = true;
      }
      if ((!existing.userName || existing.userName === '-') && event.userName && event.userName !== '-') {
        existing.userName = event.userName;
        updated = true;
      }
      if ((!existing.groupName || existing.groupName === '-') && event.groupName && event.groupName !== '-') {
        existing.groupName = event.groupName;
        updated = true;
      }
      if (updated) {
        saveAccessEvent(existing).catch(e => console.warn('[ROGER DB UPDATE ERROR]', e.message));
      }
      return;
    }

    // Dodanie do bufora pamięci podręcznej RAM (do 10 000 zdarzeń bez ucinania)
    event.isTail = false;
    this.recentEvents.unshift(event);
    if (this.recentEvents.length > 10000) {
      this.recentEvents.pop();
    }

    // Trwały zapis do bazy danych SQLite
    saveAccessEvent(event).catch(e => console.warn('[ROGER DB INSERT ERROR]', e.message));
    this.emit('live_event', event);
  }

  async initRecentEvents() {
    try {
      const tail = await getRecentEvents24h();
      if (tail && tail.length > 0) {
        this.recentEvents = [...tail];
        console.log(`[ROGER CLIENT] Załadowano ${tail.length} zdarzeń z bazy danych (ostatnie 24h) do bufora pamięci.`);
      }
    } catch (e) {
      console.warn('[ROGER CLIENT] Nie udało się zainicjować ogona 24h z bazy:', e.message);
    }
  }

  getRecentEvents() {
    return this.recentEvents;
  }

  _parseDoorEvent(xml) {
    try {
      const rows = xml.match(/<row>[\s\S]*?<\/row>/g) || [];
      const cols = rows.map(r => {
        const m = r.match(/<col>(.*?)<\/col>/);
        return m ? fromB64(m[1]) : '';
      });
      if (cols.length >= 7) {
        const desc = cols[5] || 'Zdarzenie kontroli dostępu';
        const descLower = desc.toLowerCase();
        const userName = cols[6] || '-';
        const doorName = cols[3] || 'Przejście';
        const groupName = cols[7] || '-';

        // Wykrywanie zdarzeń systemowych / technicznych / linii
        const isSystemDesc = desc.includes('[143]') || 
                             desc.includes('[142]') || 
                             desc.includes('[008]') || 
                             desc.includes('[006]') || 
                             desc.includes('[007]') || 
                             desc.includes('[038]') || 
                             desc.includes('[065]') || 
                             desc.includes('[069]') || 
                             desc.includes('[501]') || 
                             desc.includes('[004]') || 
                             desc.includes('[005]');

        const isSystemUser = !userName || 
                             userName === '-' || 
                             userName.startsWith('Linia wejściowa') || 
                             userName.startsWith('Harmonogram') || 
                             userName.startsWith('Zdalna komenda') || 
                             userName === 'System';

        const isPinEvent = desc.includes('[045]') || desc.includes('[046]') || descLower.includes('kod pin');
        const isUnknownCard = desc.includes('[044]') || descLower.includes('nieznana karta');
        const isAccessGranted = desc.includes('[001]');
        const isAccessDenied = !isAccessGranted && !isSystemDesc && (
          isUnknownCard ||
          isPinEvent ||
          descLower.includes('odmow') || 
          descLower.includes('brak') || 
          descLower.includes('zablok') ||
          desc.startsWith('[002]')
        );

        let eventType = 'ACCESS_GRANTED';
        let badge = 'success';
        if (isSystemDesc || isSystemUser) {
          eventType = 'SYSTEM';
          badge = 'secondary';
        } else if (isAccessDenied) {
          eventType = 'ACCESS_DENIED';
          badge = 'danger';
        }

        let rawUid = parseInt(cols[2], 10);
        // ID użytkownika w Roger to zakres 1..499999
        const userId = (!isSystemDesc && !isSystemUser && !isNaN(rawUid) && rawUid > 0 && rawUid < 500000) ? rawUid : null;

        if (isPinEvent && userId) {
          saveUserPin(userId, 1).catch(() => {});
        }

        const fakeCards = ['268435456', '301989888', '318767104', '536870914', '0', '-1'];
        const isCandidateCardString = (str) => {
          if (!str) return false;
          const s = String(str).trim();
          if (fakeCards.includes(s)) return false;
          if (/^\d{6,14}$/.test(s)) return true;
          if (/^\d{1,3},\d{1,5}$/.test(s)) return true;
          if (/^(0x)?[0-9a-fA-F]{8,14}$/i.test(s) && (/[a-fA-F]/i.test(s) || s.startsWith('0x'))) return true;
          return false;
        };

        let candidateCard = '';
        // Szukaj numeru karty TYLKO jeśli zdarzenie dotyczy nieznanej karty!
        if (isUnknownCard && !isSystemDesc && !isPinEvent) {
          // 1. Sprawdź cols[2] - gdy karta nieznana, Roger umieszcza kod karty w cols[2] lub parametrze
          if (isCandidateCardString(cols[2])) {
            candidateCard = cols[2].trim();
          } else {
            // 2. Sprawdź pozostałe kolumny (pomijając kody systemowe, daty i czasy)
            for (let i = 0; i < cols.length; i++) {
              if (i === 0 || i === 1 || i === 4 || i === 9 || i === 10) continue;
              const val = cols[i] ? cols[i].trim() : '';
              if (isCandidateCardString(val)) {
                candidateCard = val;
                break;
              }
            }
          }
        }

        const liveEvent = {
          id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          time: cols[4] || new Date().toLocaleTimeString(),
          date: formatToDDMMYYYY(cols[9]),
          type: eventType,
          badge: badge,
          doorName: doorName,
          userName: userName,
          groupName: groupName,
          description: desc,
          userId: userId,
          card40: '',
          card24: '',
          card8_16: '',
          cards: []
        };

        if (candidateCard) {
          const comp = convertCardFormats(candidateCard);
          liveEvent.card40 = comp.card40;
          liveEvent.card24 = comp.card24;
          liveEvent.card8_16 = comp.card8_16;
          liveEvent.cards = [comp];
        }

        if (!isSystemDesc && !isSystemUser && !isPinEvent) {
          this._enrichEventWithUserCards(liveEvent, userId, liveEvent.userName);
        }

        this._addLiveEvent(liveEvent);
        this.emit('door_event', liveEvent);
      }
    } catch (e) {
      console.error('[ROGER DOOR_EVENT ERROR]', e.message);
    }
  }

  _parseMonEvent(xml) {
    try {
      const strMatch = xml.match(/<str>(.*?)<\/str>/);
      if (!strMatch) return;
      const decoded = fromB64(strMatch[1]);
      const parts = decoded.split(';').map(p => p.trim());
      if (parts.length >= 5) {
        const date = parts[1] || '';
        const time = parts[2] || '';
        const desc = parts[3] || 'Zdarzenie monitoringu';
        const doorName = parts[4] || '';
        const userName = parts[5] || '';
        const groupName = parts[6] || '';
        const descLower = desc.toLowerCase();

        // Ignorujemy zdarzenia czysto techniczne / stanowe, rejestrujemy tylko przejścia osób i próby dostępu
        const isAccessRelated = descLower.includes('dost') || 
                                descLower.includes('przej') || 
                                descLower.includes('karta') || 
                                descLower.includes('kod') || 
                                descLower.includes('odmow') || 
                                descLower.includes('nieznan') || 
                                (userName && userName !== '-' && !userName.startsWith('Harmonogram') && !userName.startsWith('Zdalna komenda'));
        if (!isAccessRelated) {
          return;
        }

        const isSystemDesc = desc.includes('[143]') || 
                             desc.includes('[142]') || 
                             desc.includes('[008]') || 
                             desc.includes('[006]') || 
                             desc.includes('[007]') || 
                             desc.includes('[038]') || 
                             desc.includes('[065]') || 
                             desc.includes('[069]') || 
                             desc.includes('[501]') || 
                             desc.includes('[004]') || 
                             desc.includes('[005]');

        const isSystemUser = !userName || 
                             userName === '-' || 
                             userName.startsWith('Linia wejściowa') || 
                             userName.startsWith('Harmonogram') || 
                             userName.startsWith('Zdalna komenda') || 
                             userName === 'System';

        const isPinEvent = desc.includes('[045]') || desc.includes('[046]') || descLower.includes('kod pin');
        const isUnknownCard = desc.includes('[044]') || descLower.includes('nieznana karta');
        const isAccessGranted = desc.includes('[001]');
        const isAccessDenied = !isAccessGranted && !isSystemDesc && (
          isUnknownCard ||
          isPinEvent ||
          descLower.includes('odmow') || 
          descLower.includes('brak') || 
          descLower.includes('zablok') ||
          desc.startsWith('[002]')
        );

        let eventType = 'ACCESS_GRANTED';
        let badge = 'success';
        if (isSystemDesc || isSystemUser) {
          eventType = 'SYSTEM';
          badge = 'secondary';
        } else if (isAccessDenied) {
          eventType = 'ACCESS_DENIED';
          badge = 'danger';
        }

        let parUid = null;
        let candidateCard = '';
        const parMatch = xml.match(/<par>(.*?)<\/par>/);
        const parVal = parMatch ? parMatch[1].trim() : '';

        const fakeCards = ['268435456', '301989888', '318767104', '536870914', '0', '-1'];
        const isCandidateCardString = (str) => {
          if (!str) return false;
          const s = String(str).trim();
          if (fakeCards.includes(s)) return false;
          if (/^\d{6,14}$/.test(s)) return true;
          if (/^\d{1,3},\d{1,5}$/.test(s)) return true;
          if (/^(0x)?[0-9a-fA-F]{8,14}$/i.test(s) && (/[a-fA-F]/i.test(s) || s.startsWith('0x'))) return true;
          return false;
        };

        if (parVal && !isSystemDesc && !isSystemUser) {
          const p = parseInt(parVal, 10);
          if (!isNaN(p) && p > 0 && p < 500000) {
            parUid = p;
          } else if (isUnknownCard && !isPinEvent && isCandidateCardString(parVal)) {
            candidateCard = parVal;
          }
        }

        if (isPinEvent && parUid) {
          saveUserPin(parUid, 1).catch(() => {});
        }

        if (isUnknownCard && !isSystemDesc && !isPinEvent && !candidateCard) {
          for (const p of parts) {
            if (isCandidateCardString(p)) {
              candidateCard = p;
              break;
            }
          }
        }

        const liveEvent = {
          id: `mon_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          time: time || new Date().toLocaleTimeString(),
          date: formatToDDMMYYYY(date),
          type: eventType,
          badge: badge,
          doorName: doorName || 'System',
          userName: userName || '-',
          groupName: groupName || '-',
          description: desc,
          userId: parUid,
          card40: '',
          card24: '',
          card8_16: '',
          cards: []
        };

        if (candidateCard) {
          const comp = convertCardFormats(candidateCard);
          liveEvent.card40 = comp.card40;
          liveEvent.card24 = comp.card24;
          liveEvent.card8_16 = comp.card8_16;
          liveEvent.cards = [comp];
        }

        if (!isSystemDesc && !isSystemUser && !isPinEvent) {
          this._enrichEventWithUserCards(liveEvent, parUid, userName);
        }

        this._addLiveEvent(liveEvent);
      }
    } catch (e) {
      console.error('[ROGER MON_EVENT ERROR]', e.message);
    }
  }

  _parseDoorStateEvent(xml) {
    try {
      const rows = xml.match(/<row>[\s\S]*?<\/row>/g) || [];
      const cols = rows.map(r => {
        const m = r.match(/<col>(.*?)<\/col>/);
        return m ? fromB64(m[1]) : '';
      });
      if (cols.length >= 7) {
        const doorEvent = {
          name: cols[0],
          mode: cols[1],
          identMethod: cols[2],
          alarmStatus: cols[3],
          counter: cols[4],
          doorStatus: cols[5],
          commStatus: cols[6],
          cprStatus: cols[7] || '',
          armedStatus: cols[8] || '',
          timestamp: new Date().toISOString()
        };
        // Aktualizacja stanu zamka w cache i emisja stanu drzwi (nie jako przejście osoby)
        this.doorCache.set(doorEvent.name, doorEvent);
        this.emit('door_state', doorEvent);
      }
    } catch (e) {
      console.error('[ROGER EVENT ERROR]', e.message);
    }
  }

  _parseSubsEvent(xml) {
    try {
      const subs = [...xml.matchAll(/<sub nr="(\d+)"[^>]*>[\s\S]*?<dt>(.*?)<\/dt>/g)];
      for (const m of subs) {
        const nr = m[1];
        const dt = fromB64(m[2]);
        this.emit('subs_event', { nr, datetime: dt, timestamp: new Date().toISOString() });
        if (this.activeCommand && this.activeCommand.isTransmission && dt === '...') {
          this.emit('transmission_progress', {
            message: `Trwa transmisja do podsystemu ${nr} (magistrala RS485 zajęta)...`,
            timestamp: new Date().toISOString()
          });
        }
      }
    } catch (e) {
      console.error('[ROGER SUBS ERROR]', e.message);
    }
  }

  /**
   * Wykonanie polecenia typu Akcja (PR Master nie wysyła odpowiedzi tekstowej w razie sukcesu)
   */
  executeAction(commandStr, gracePeriodMs = 450) {
    return new Promise((resolve, reject) => {
      const cmdItem = {
        commandStr,
        isAction: true,
        resolve,
        reject,
        timeoutMs: gracePeriodMs,
        sent: false,
        timer: null
      };
      this.commandQueue.push(cmdItem);
      this._processQueue();
    });
  }

  /**
   * Wykonanie polecenia transmisji (dodanie / edycja / usunięcie użytkownika),
   * oczekującego na pełny raport z PR Master i kontrolerów.
   * Domyślny timeout 180s - czekanie do skutku na zakończenie transmisji RS485.
   */
  executeTransmissionCommand(commandStr, timeoutMs = 180000) {
    return new Promise((resolve, reject) => {
      const cmdItem = {
        commandStr,
        isTransmission: true,
        resolve,
        reject,
        timeoutMs,
        sent: false,
        timer: null
      };
      this.commandQueue.push(cmdItem);
      this._processQueue();
    });
  }

  /**
   * Kolejkowanie i wysyłanie polecenia do PR Master (z domyślnym limitem 45s na awarie RS485)
   */
  executeCommand(commandStr, responseValidator, timeoutMs = 45000) {
    return new Promise((resolve, reject) => {
      const cmdItem = {
        commandStr,
        isAction: false,
        responseValidator,
        resolve,
        reject,
        timeoutMs,
        sent: false,
        timer: null
      };
      this.commandQueue.push(cmdItem);
      this._processQueue();
    });
  }

  _processQueue() {
    if (!this.isLoggedIn || this.activeCommand || this.commandQueue.length === 0) {
      return;
    }

    const cmd = this.commandQueue.shift();
    this.activeCommand = cmd;
    cmd.sent = true;

    if (cmd.isAction) {
      // Dla prostych komend akcji: wysyłamy i czekamy krótki gracePeriodMs na ewentualny <type>Error</type>.
      cmd.timer = setTimeout(() => {
        if (this.activeCommand === cmd) {
          this.activeCommand = null;
          cmd.resolve({ success: true });
          this._processQueue();
        }
      }, cmd.timeoutMs);
    } else if (cmd.isCheckDoor) {
      // Dla testu komunikacji z kontrolerem zamka: czekamy na MESSAGE lub timeout
      cmd.startTime = Date.now();
      cmd.timer = setTimeout(() => {
        if (this.activeCommand === cmd) {
          this.activeCommand = null;
          cmd.resolve({
            success: false,
            doorId: cmd.doorId,
            commStatus: 'Brak odpowiedzi',
            message: 'Kontroler nie odpowiedział w limicie czasu',
            responseTimeMs: Date.now() - cmd.startTime,
            timestamp: new Date().toISOString()
          });
          this._processQueue();
        }
      }, cmd.timeoutMs);
    } else if (cmd.isTransmission) {
      // Dla operacji transmisji: czekamy do skutku (do 180s) na pakiet MESSAGE z raportem
      cmd.timer = setTimeout(() => {
        if (this.activeCommand === cmd) {
          this.activeCommand = null;
          cmd.reject(new Error(`Timeout oczekiwania na zakończenie programowania kontrolerów przez PR Master (180s)`));
          this._processQueue();
        }
      }, cmd.timeoutMs);
    } else {
      // Dla zapytań danych: czekamy do timeoutMs (45s) na odpowiedź z magistrali RS485
      cmd.timer = setTimeout(() => {
        if (this.activeCommand === cmd) {
          this.activeCommand = null;
          cmd.reject(new Error(`Timeout oczekiwania na odpowiedź dla: ${cmd.commandStr.slice(0, 40)}`));
          this._processQueue();
        }
      }, cmd.timeoutMs);
    }

    this.socket.write(cmd.commandStr + '\r\n');
  }

  _checkActiveCommandResponse() {
    const cmd = this.activeCommand;
    if (!cmd) return;

    // 0. Obsługa testu komunikacji z kontrolerem zamka (Controller_CheckDoorMode)
    if (cmd.isCheckDoor) {
      const msgStart = this.buffer.indexOf('MESSAGE');
      if (msgStart !== -1) {
        const msgEnd = this.buffer.indexOf('</message>', msgStart);
        if (msgEnd !== -1) {
          const msgXml = this.buffer.slice(msgStart, msgEnd + 10);
          this.buffer = this.buffer.slice(0, msgStart) + this.buffer.slice(msgEnd + 10);

          const typeMatch = msgXml.match(/<type>(.*?)<\/type>/);
          const strMatch = msgXml.match(/<str>(.*?)<\/str>/);
          const msgType = typeMatch ? typeMatch[1] : 'Info';
          const rawText = strMatch ? fromB64(strMatch[1]) : '';
          const durationMs = Date.now() - cmd.startTime;

          clearTimeout(cmd.timer);
          this.activeCommand = null;

          const isError = msgType === 'Error' || rawText.toLowerCase().includes('błąd') || rawText.toLowerCase().includes('brak odpowiedzi');
          const isNormal = /normalny/i.test(rawText);
          const isUnlocked = /odblokow/i.test(rawText);

          cmd.resolve({
            success: !isError,
            doorId: cmd.doorId,
            commStatus: isError ? 'Błąd' : 'OK',
            mode: isUnlocked ? 'Odblokowane' : (isNormal ? 'Normalny' : rawText),
            message: rawText,
            responseTimeMs: durationMs,
            timestamp: new Date().toISOString()
          });
          this._processQueue();
          return;
        }
      }
      return;
    }

    // 1. Obsługa operacji transmisji użytkownika (czekamy na MESSAGE z PR Master)
    if (cmd.isTransmission) {
      const msgStart = this.buffer.indexOf('MESSAGE');
      if (msgStart !== -1) {
        const msgEnd = this.buffer.indexOf('</message>', msgStart);
        if (msgEnd !== -1) {
          const msgXml = this.buffer.slice(msgStart, msgEnd + 10);
          this.buffer = this.buffer.slice(0, msgStart) + this.buffer.slice(msgEnd + 10);

          const typeMatch = msgXml.match(/<type>(.*?)<\/type>/);
          const strMatch = msgXml.match(/<str>(.*?)<\/str>/);
          const msgType = typeMatch ? typeMatch[1] : 'Info';
          const rawText = strMatch ? fromB64(strMatch[1]) : '';
          const lines = rawText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
          const hasWarnings = msgType === 'Error' || lines.some(l => l.toLowerCase().includes('nie powiodła się') || l.toLowerCase().includes('błąd'));

          console.log(`[ROGER TRANSMISSION FINISHED (${msgType})]:\n${rawText}`);

          this.emit('transmission_log', {
            command: cmd.commandStr.split(' ')[0],
            isFinished: true,
            msgType,
            hasWarnings,
            log: rawText,
            lines,
            timestamp: new Date().toISOString()
          });

          clearTimeout(cmd.timer);
          this.activeCommand = null;
          cmd.resolve({
            success: true,
            msgType,
            hasWarnings,
            log: rawText,
            lines
          });
          this._processQueue();
          return;
        }
      }
      return;
    }

    // 2. Sprawdzenie, czy serwer nie odesłał błędu MESSAGE <type>Error</type> dla zwykłych zapytań
    if (this.buffer.includes('<type>Error</type>')) {
      const errMatch = this.buffer.match(/<str>(.*?)<\/str>/);
      const errMsg = errMatch ? fromB64(errMatch[1]) : 'Błąd wykonania operacji przez PR Master';
      
      const errStart = this.buffer.indexOf('MESSAGE');
      const errEnd = this.buffer.indexOf('</message>', errStart);
      if (errEnd !== -1) {
        this.buffer = this.buffer.slice(errEnd + 10);
      } else {
        this.buffer = '';
      }

      clearTimeout(cmd.timer);
      this.activeCommand = null;
      cmd.reject(new Error(errMsg));
      this._processQueue();
      return;
    }

    if (cmd.isAction) {
      // Dla operacji typu akcja brak błędu = sukces wywoływany przez timer
      return;
    }

    // Walidator odpowiedzi dla zapytań
    const result = cmd.responseValidator(this.buffer);
    if (result.matched) {
      this.buffer = result.remainingBuffer !== undefined ? result.remainingBuffer : '';
      clearTimeout(cmd.timer);
      this.activeCommand = null;
      cmd.resolve(result.data);
      this._processQueue();
    }
  }

  // =========================================================================
  // METODY BIZNESOWE (UŻYTKOWNICY, KARTY, PINY, PRZEJŚCIA)
  // =========================================================================

  /**
   * Pobranie powiązań kart transponderów z użytkownikami z bazy CardBox PR Master
   * Obsługuje 3 formaty kart: 40-bit (Roger), 24-bit (dec) oraz 8,16-bit (Wiegand)
   */
  async getCards() {
    const userCardsMap = new Map();

    const parseBox = (xml, defaultColForUserId = 4) => {
      const rows = xml.match(/<row>[\s\S]*?<\/row>/g) || [];
      for (const r of rows) {
        const cols = [...r.matchAll(/<col>(.*?)<\/col>/g)].map(m => fromB64(m[1]));
        if (cols.length >= 4) {
          // W subsystemie 1 cols[4] to userId, a cols[0] to ID rekordu w CardBox
          // W subsystemie 0 cols[4] bywa puste, a cols[0] to userId
          let rawUid = (cols[4] && cols[4].trim() !== '') ? cols[4].trim() : (defaultColForUserId === 0 ? cols[0].trim() : '');
          if (!rawUid && defaultColForUserId === 0) rawUid = cols[0].trim();
          const userId = parseInt(rawUid, 10);
          if (!isNaN(userId) && userId >= 0) {
            const card40 = cols[1] ? cols[1].trim() : '';
            let card24 = cols[2] ? cols[2].trim() : '';
            let card8_16 = cols[3] ? cols[3].trim() : '';

            // Jeśli PR Master nie wypełnił 24-bit lub 8,16-bit, a mamy 40-bit:
            if (card40 && (!card24 || !card8_16)) {
              const comp = convertCardFormats(card40);
              if (!card24) card24 = comp.card24;
              if (!card8_16) card8_16 = comp.card8_16;
            }

            const cardObj = { card40, card24, card8_16 };
            if (!userCardsMap.has(userId)) {
              userCardsMap.set(userId, {
                card40,
                card24,
                card8_16,
                allCards: [cardObj]
              });
            } else {
              const existing = userCardsMap.get(userId);
              if (card40 && !existing.card40) {
                existing.card40 = card40;
                existing.card24 = card24;
                existing.card8_16 = card8_16;
              }
              if (card40 && !existing.allCards.some(c => c.card40 === card40)) {
                existing.allCards.push(cardObj);
              }
            }
          }
        }
      }
    };

    // 1. Główny CardBox podsystemu 1 (zawiera wszystkich ~305 aktywnych użytkowników z kartami)
    try {
      await this.executeCommand('GET_CardBoxXML 1 1', (buf) => {
        const start = buf.indexOf('TABLE <tables>');
        if (start === -1) return { matched: false };
        const end = buf.indexOf('</tables>', start);
        if (end === -1) return { matched: false };
        parseBox(buf.slice(start, end + 9), 4);
        return { matched: true, remainingBuffer: buf.slice(end + 9) };
      }, 45000);
    } catch (e) {
      console.warn('[ROGER] Błąd pobierania CardBox 1 1:', e.message);
    }

    // 2. Dodatkowo CardBox podsystemu 0 (dla ewentualnych kart w podsystemie 0)
    try {
      await this.executeCommand('GET_CardBoxXML 0 1', (buf) => {
        const start = buf.indexOf('TABLE <tables>');
        if (start === -1) return { matched: false };
        const end = buf.indexOf('</tables>', start);
        if (end === -1) return { matched: false };
        parseBox(buf.slice(start, end + 9), 0);
        return { matched: true, remainingBuffer: buf.slice(end + 9) };
      }, 10000);
    } catch (e) {
      // Ignorujemy brak podsystemu 0
    }

    return userCardsMap;
  }

  /**
   * Pobranie listy wszystkich użytkowników z systemu PR Master wraz z 3 formatami kart i cache
   */
  async getUsers(forceRefresh = false) {
    if (!forceRefresh && this.usersCache && Date.now() < this.usersCacheExpiry) {
      return this.usersCache;
    }

    const users = await this.executeCommand('GET_UsersXML', (buf) => {
      const start = buf.indexOf('TABLE <tables>');
      if (start === -1) return { matched: false };
      const end = buf.indexOf('</tables>', start);
      if (end === -1) return { matched: false };

      const xml = buf.slice(start, end + 9);
      const rows = xml.match(/<row>[\s\S]*?<\/row>/g) || [];
      const list = [];

      for (const r of rows) {
        const cols = [...r.matchAll(/<col>(.*?)<\/col>/g)].map(m => fromB64(m[1]));
        if (cols.length >= 7 && cols[1] !== undefined && cols[1] !== '') {
          list.push({
            active: cols[0] === 'True',
            id: parseInt(cols[1], 10),
            name: cols[2] || '',
            official: cols[3] === 'True',
            status: cols[4] || '',
            group: cols[6] || 'Bez grupy',
            validSince: cols[8] || '',
            validUntil: cols[9] || '',
            card40: '',
            card24: '',
            card8_16: '',
            cards: [],
            cardNumbers: []
          });
        }
      }

      return {
        matched: true,
        data: list,
        remainingBuffer: buf.slice(end + 9)
      };
    }, 45000);

    // Scalanie z 3 postaciami numerów kart z CardBox
    try {
      const cardsMap = await this.getCards();
      for (const u of users) {
        const cardInfo = cardsMap.get(u.id);
        if (cardInfo) {
          u.card40 = cardInfo.card40 || '';
          u.card24 = cardInfo.card24 || '';
          u.card8_16 = cardInfo.card8_16 || '';
          u.cards = cardInfo.allCards || [{ card40: u.card40, card24: u.card24, card8_16: u.card8_16 }];
          u.cardNumbers = u.cards.map(c => c.card40).filter(Boolean);
        }
      }
    } catch (e) {
      console.warn('[ROGER CARDBOX WARN]', e.message);
    }

    this.usersCache = users;
    this.usersCacheExpiry = Date.now() + 10000;

    // Uruchomienie łagodnej synchronizacji PIN-ów w tle dla nieznanych użytkowników
    this.syncUserPinsInBackground(users).catch(() => {});

    return users;
  }

  /**
   * Łagodna synchronizacja statusu PIN w tle (sekwencyjna z przerwami, nieobciążająca)
   */
  async syncUserPinsInBackground(usersList) {
    if (this._syncingPins || !usersList || usersList.length === 0) return;
    this._syncingPins = true;
    try {
      const knownPins = await getAllUserPins();
      const missingUsers = usersList.filter(u => u.id && !knownPins.has(u.id));
      if (missingUsers.length === 0) {
        this._syncingPins = false;
        return;
      }

      for (const u of missingUsers) {
        if (!this.isConnected || (this.activeCommand && this.activeCommand.isTransmission)) {
          await new Promise(r => setTimeout(r, 2000));
          continue;
        }
        while (this.commandQueue.length > 0 || this.activeCommand) {
          await new Promise(r => setTimeout(r, 200));
        }
        try {
          await this.getUser(u.id);
        } catch (err) {
          await saveUserPin(u.id, 0);
        }
        await new Promise(r => setTimeout(r, 150));
      }
    } catch (e) {
      // Ignorujemy błędy synchronizacji w tle
    } finally {
      this._syncingPins = false;
    }
  }

  /**
   * Pobranie pełnych szczegółów pojedynczego użytkownika (w tym kod karty w 3 formatach i PIN)
   */
  async getUser(userId) {
    const userData = await this.executeCommand(`GET_UserXML ${userId}`, (buf) => {
      const start = buf.indexOf('USER <user>');
      if (start === -1) return { matched: false };
      const end = buf.indexOf('</user>', start);
      if (end === -1) return { matched: false };

      const xml = buf.slice(start, end + 7);

      const getTag = (tag) => {
        const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
        return m ? m[1] : '';
      };

      const groupMatch = xml.match(/<group[^>]*selName="([^"]*)"/);
      const selGroupName = groupMatch ? fromB64(groupMatch[1]) : '';

      const groups = [...xml.matchAll(/<name>(.*?)<\/name>/g)].map(m => fromB64(m[1]));
      const transponderCode = getTag('transponderCode') || '';
      const formats = convertCardFormats(transponderCode);

      const uData = {
        id: parseInt(getTag('userId'), 10),
        firstName: safeDecodeB64(getTag('firstName')),
        lastName: safeDecodeB64(getTag('lastName')),
        userName: fromB64(getTag('userName')),
        official: getTag('official') === 'True',
        active: getTag('active') === 'True',
        status: fromB64(getTag('status')),
        custom1: safeDecodeB64(getTag('custom1')),
        custom2: safeDecodeB64(getTag('custom2')),
        custom3: safeDecodeB64(getTag('custom3')),
        custom4: safeDecodeB64(getTag('custom4')),
        evidence: safeDecodeB64(getTag('evidence')),
        transponderCode, // Kod karty zbliżeniowej
        card40: formats.card40,
        card24: formats.card24,
        card8_16: formats.card8_16,
        keyboardCode: getTag('keyboardCode') || '', // Kod PIN
        group: selGroupName,
        availableGroups: groups,
        activitySince: getTag('activitySince'),
        activityUntil: getTag('activityUntil')
      };

      return {
        matched: true,
        data: uData,
        remainingBuffer: buf.slice(end + 7)
      };
    }, 45000);

    if (userData && userData.id) {
      saveUserPin(userData.id, userData.keyboardCode ? 1 : 0).catch(() => {});
    }

    return userData;
  }

  /**
   * Dodanie nowego użytkownika wraz z kartą, PIN-em i polami dodatkowymi
   */
  async addUser({ firstName = '', lastName = '', transponderCode = '', keyboardCode = '', group = 'Bez grupy', active = true, evidence = '', custom1 = '', custom2 = '', custom3 = '', custom4 = '' }) {
    this.usersCache = null; // Unieważnienie pamięci podręcznej
    const fnB64 = toB64(firstName);
    const lnB64 = toB64(lastName);
    const grpB64 = toB64(group);
    const statusB64 = toB64('NORMAL (100..999)');
    const c1B64 = toB64(custom1);
    const c2B64 = toB64(custom2);
    const c3B64 = toB64(custom3);
    const c4B64 = toB64(custom4);
    const evB64 = toB64(evidence);

    const safeCard = String(transponderCode || '').replace(/[\r\n<>]/g, '').trim();
    const safePin = String(keyboardCode || '').replace(/[\r\n<>]/g, '').trim();
    const userXml = `<user><userId>-1</userId><firstName>${fnB64}</firstName><lastName>${lnB64}</lastName><official>True</official><active>${active ? 'True' : 'False'}</active><custom1>${c1B64}</custom1><custom2>${c2B64}</custom2><custom3>${c3B64}</custom3><custom4>${c4B64}</custom4><evidence>${evB64}</evidence><status>${statusB64}</status><transponderCode>${safeCard}</transponderCode><keyboardCode>${safePin}</keyboardCode><photo></photo><group selName="${grpB64}"/><activityPeriodOn>False</activityPeriodOn><activitySince>1899/12/30</activitySince><activityUntil>1899/12/30</activityUntil></user>`;

    const cmdStr = `Tools_AddNewUserXML 48 True ${userXml}`;
    this.emit('transmission_progress', {
      message: `Wysłano polecenie dodania użytkownika ${firstName} ${lastName} do PR Master...`,
      timestamp: new Date().toISOString()
    });
    return this.executeTransmissionCommand(cmdStr, 180000);
  }

  /**
   * Aktualizacja danych, numeru karty, kodu PIN i pól dodatkowych istniejącego użytkownika
   */
  async updateUser(userId, { firstName = '', lastName = '', transponderCode = '', keyboardCode = '', group = 'Bez grupy', active = true, evidence = '', custom1 = '', custom2 = '', custom3 = '', custom4 = '' }) {
    const uid = parseInt(userId, 10);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new Error('Nieprawidłowe ID użytkownika');
    }
    this.usersCache = null; // Unieważnienie pamięci podręcznej
    saveUserPin(uid, keyboardCode ? 1 : 0).catch(() => {});
    const fnB64 = toB64(firstName);
    const lnB64 = toB64(lastName);
    const grpB64 = toB64(group);
    const statusB64 = toB64('NORMAL (100..999)');
    const c1B64 = toB64(custom1);
    const c2B64 = toB64(custom2);
    const c3B64 = toB64(custom3);
    const c4B64 = toB64(custom4);
    const evB64 = toB64(evidence);
    const safeCard = String(transponderCode || '').replace(/[\r\n<>]/g, '').trim();
    const safePin = String(keyboardCode || '').replace(/[\r\n<>]/g, '').trim();

    const userXml = `<user><userId>${uid}</userId><firstName>${fnB64}</firstName><lastName>${lnB64}</lastName><official>True</official><active>${active ? 'True' : 'False'}</active><custom1>${c1B64}</custom1><custom2>${c2B64}</custom2><custom3>${c3B64}</custom3><custom4>${c4B64}</custom4><evidence>${evB64}</evidence><status>${statusB64}</status><transponderCode>${safeCard}</transponderCode><keyboardCode>${safePin}</keyboardCode><photo></photo><group selName="${grpB64}"/><activityPeriodOn>False</activityPeriodOn><activitySince>2000/1/1</activitySince><activityUntil>2099/12/31</activityUntil></user>`;

    const cmdStr = `Tools_UpdateUserXML ${uid} True ${userXml}`;
    this.emit('transmission_progress', {
      message: `Wysłano polecenie aktualizacji użytkownika ${firstName} ${lastName} (ID: ${uid}) do PR Master...`,
      timestamp: new Date().toISOString()
    });
    return this.executeTransmissionCommand(cmdStr, 180000);
  }

  /**
   * Usunięcie użytkownika z systemu
   */
  async deleteUser(userId) {
    const uid = parseInt(userId, 10);
    if (!Number.isInteger(uid) || uid <= 0) {
      throw new Error('Nieprawidłowe ID użytkownika');
    }
    this.usersCache = null; // Unieważnienie pamięci podręcznej
    const cmdStr = `Tools_DeleteUser ${uid} True`;
    this.emit('transmission_progress', {
      message: `Wysłano polecenie usunięcia użytkownika ID: ${uid} do PR Master...`,
      timestamp: new Date().toISOString()
    });
    return this.executeTransmissionCommand(cmdStr, 180000);
  }

  /**
   * Pobranie bieżących stanów wszystkich drzwi jednym zapytaniem (GET_DoorsStatesXML).
   * Format XML identyczny jak DOOR_STATE_EVENT (9 kolumn Base64 CP-1250).
   * Nie nadpisuje bogatszych wpisów w doorCache wartościami zastępczymi ('-', 'Brak', '???').
   */
  async getDoorsStates() {
    return this.executeCommand('GET_DoorsStatesXML', (buf) => {
      const start = buf.indexOf('TABLE <tables>');
      if (start === -1) return { matched: false };
      const end = buf.indexOf('</tables>', start);
      if (end === -1) return { matched: false };

      const xml = buf.slice(start, end + 9);
      const rows = xml.match(/<row>[\s\S]*?<\/row>/g) || [];
      const states = [];

      rows.forEach((r) => {
        const cols = [...r.matchAll(/<col>(.*?)<\/col>/g)].map(m => fromB64(m[1]));
        if (cols.length >= 7 && cols[0]) {
          const entry = {
            name: cols[0],
            mode: cols[1] || '',
            identMethod: cols[2] || '',
            alarmStatus: cols[3] || '',
            counter: cols[4] || '',
            doorStatus: cols[5] || '',
            commStatus: cols[6] || '',
            cprStatus: cols[7] || '',
            armedStatus: cols[8] || '',
            timestamp: new Date().toISOString()
          };
          states.push(entry);

          const existing = this.doorCache.get(entry.name);
          const isPlaceholder = (!entry.mode || entry.mode === '-') && (!entry.commStatus || entry.commStatus === 'Brak');
          if (!existing) {
            this.doorCache.set(entry.name, entry);
          } else if (!isPlaceholder || (!existing.commStatus || existing.commStatus === 'Brak')) {
            this.doorCache.set(entry.name, entry);
          }
        }
      });

      return {
        matched: true,
        data: states,
        remainingBuffer: buf.slice(end + 9)
      };
    }, 10000);
  }

  /**
   * Pobranie listy czytników / drzwi skonfigurowanych w systemie.
   * Lista nazw i ID z GET_ReaderNamesXML jest buforowana przez 24h (do ręcznego odświeżenia),
   * aby nie obciążać starego Delphi IdTCPServer w PR Master cyklicznymi zapytaniami w tle.
   * Bieżący stan (mode, doorStatus, armedStatus, commStatus...) zawsze pochodzi na żywo z this.doorCache (RAM).
   */
  async getDoors(forceRefresh = false) {
    const TOPOLOGY_TTL_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    let doorDefs = null;

    if (!forceRefresh && this._doorDefsCache && (now - this._doorDefsCache.ts < TOPOLOGY_TTL_MS)) {
      doorDefs = this._doorDefsCache.data;
    } else {
      doorDefs = await this.executeCommand('GET_ReaderNamesXML', (buf) => {
        const start = buf.indexOf('TABLE <tables>');
        if (start === -1) return { matched: false };
        const end = buf.indexOf('</tables>', start);
        if (end === -1) return { matched: false };

        const xml = buf.slice(start, end + 9);
        const rows = xml.match(/<row>[\s\S]*?<\/row>/g) || [];
        const list = [];

        rows.forEach((r, idx) => {
          const cols = [...r.matchAll(/<col>(.*?)<\/col>/g)].map(m => fromB64(m[1]));
          const controllerId = idx + 1;
          list.push({
            id: controllerId,
            name: cols[1] || `Przejście ${controllerId}`,
            group: cols[0] || ''
          });
        });

        return {
          matched: true,
          data: list,
          remainingBuffer: buf.slice(end + 9)
        };
      }, 45000);

      this._doorDefsCache = { ts: now, data: doorDefs };
    }

    return doorDefs.map((def) => {
      const cached = this.doorCache.get(def.name) || {};
      return {
        id: def.id,
        name: def.name,
        group: def.group,
        mode: (cached.mode && cached.mode !== '-') ? cached.mode : 'Normalny',
        doorStatus: (cached.doorStatus && cached.doorStatus !== '-') ? cached.doorStatus : '—',
        commStatus: cached.commStatus || '',
        armedStatus: (cached.armedStatus && cached.armedStatus !== '-') ? cached.armedStatus : '',
        identMethod: (cached.identMethod && cached.identMethod !== '- / -') ? cached.identMethod : '',
        alarmStatus: (cached.alarmStatus && cached.alarmStatus !== '- / -') ? cached.alarmStatus : '',
        cprStatus: (cached.cprStatus && cached.cprStatus !== '???') ? cached.cprStatus : '',
        lastUpdate: cached.timestamp || null
      };
    });
  }

  /**
   * Natywne impulsowe otwarcie drzwi (czas otwarcia kontroluje bezpośrednio kontroler RACS 4).
   * Uwaga: Controller_SwitchToON / Controller_SwitchToOFF to rozbrojenie [006] / uzbrojenie [007],
   * dlatego nie wolno ich używać do otwierania drzwi.
   */
  async pulseDoor(doorId) {
    const id = parseInt(doorId, 10);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Nieprawidłowe ID drzwi');
    await this.executeAction(`Controller_OpenDoor ${id}`, 500);
    return { success: true, doorId: id, command: 'Controller_OpenDoor' };
  }

  /**
   * Uzbrojenie lub rozbrojenie pojedynczego kontrolera drzwi.
   * Uwaga do protokołu PR Master:
   * - Controller_SwitchToOFF <id> -> [007]: Uzbrojenie kontrolera (armed = true)
   * - Controller_SwitchToON <id>  -> [006]: Rozbrojenie kontrolera (armed = false)
   */
  async setDoorArmed(doorId, armed) {
    const id = parseInt(doorId, 10);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Nieprawidłowe ID drzwi');
    const cmdStr = armed ? `Controller_SwitchToOFF ${id}` : `Controller_SwitchToON ${id}`;
    await this.executeAction(cmdStr, 500);
    return { success: true, doorId: id, armed: Boolean(armed), command: cmdStr };
  }

  /**
   * Globalne uzbrojenie lub rozbrojenie wszystkich kontrolerów w obiekcie.
   * Entire_AllControllersToOFF -> uzbrojenie, Entire_AllControllersToON -> rozbrojenie.
   */
  async setEntireDoorsArmed(armed) {
    const cmdStr = armed ? 'Entire_AllControllersToOFF' : 'Entire_AllControllersToON';
    await this.executeAction(cmdStr, 500);
    return { success: true, armed: Boolean(armed), command: cmdStr };
  }

  /**
   * Kasowanie alarmu pojedynczego kontrolera drzwi (Controller_CancelControllerAlarm)
   */
  async cancelDoorAlarm(doorId) {
    const id = parseInt(doorId, 10);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Nieprawidłowe ID drzwi');
    await this.executeAction(`Controller_CancelControllerAlarm ${id}`, 500);
    return { success: true, doorId: id, command: 'Controller_CancelControllerAlarm' };
  }

  /**
   * Kasowanie wszystkich aktywnych alarmów w systemie (Command_CancelAllAlarms)
   */
  async cancelAllAlarms() {
    await this.executeAction('Command_CancelAllAlarms', 500);
    return { success: true, command: 'Command_CancelAllAlarms' };
  }

  /**
   * Zdalna synchronizacja zegarów wszystkich kontrolerów z serwerem PR Master (Command_SetSystemClocks)
   */
  async syncSystemClocks() {
    await this.executeAction('Command_SetSystemClocks', 800);
    return { success: true, command: 'Command_SetSystemClocks' };
  }

  /**
   * Pobranie listy grup dostępu (GET_UserXML -1) z 24-godzinnym cache,
   * aby odświeżanie strony w przeglądarce nie wysyłało zbędnych zapytań XML do PR Master.
   */
  async getGroups(forceRefresh = false) {
    const TOPOLOGY_TTL_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    if (!forceRefresh && this._groupsCache && (now - this._groupsCache.ts < TOPOLOGY_TTL_MS)) {
      return this._groupsCache.data;
    }
    const tpl = await this.getUser(-1);
    const groups = tpl.availableGroups || [];
    this._groupsCache = { ts: now, data: groups };
    return groups;
  }

  /**
   * Pobranie mapy dostępu (GET_AccessMapXML) z 24-godzinnym cache.
   * Format XML z PR Master:
   *   Row 0 (nagłówek): ["", zone1, zone2, ...]
   *   Row 1..N:         [groupName, scheduleZone1, scheduleZone2, ...] (pusty ciąg = brak dostępu)
   */
  async getAccessMap(forceRefresh = false) {
    const TOPOLOGY_TTL_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    if (!forceRefresh && this._accessMapCache && (now - this._accessMapCache.ts < TOPOLOGY_TTL_MS)) {
      return this._accessMapCache.data;
    }

    const data = await this.executeCommand('GET_AccessMapXML', (buf) => {
      const start = buf.indexOf('TABLE <tables>');
      if (start === -1) return { matched: false };
      const end = buf.indexOf('</tables>', start);
      if (end === -1) return { matched: false };

      const xml = buf.slice(start, end + 9);
      const rows = xml.match(/<row>[\s\S]*?<\/row>/g) || [];
      if (rows.length === 0) {
        return {
          matched: true,
          data: { zones: [], groups: [], byGroup: {} },
          remainingBuffer: buf.slice(end + 9)
        };
      }

      const decodeRow = (rowXml) => [...rowXml.matchAll(/<col>([^<]*)<\/col>/g)].map(m => fromB64(m[1]));
      const headerCols = decodeRow(rows[0]);
      const zones = headerCols.slice(1).map(z => String(z || '').trim());
      const groups = [];
      const byGroup = {};

      for (let i = 1; i < rows.length; i++) {
        const cols = decodeRow(rows[i]);
        const groupName = String(cols[0] || '').trim();
        if (!groupName) continue;
        const allowedZones = [];
        for (let z = 0; z < zones.length; z++) {
          const schedule = String(cols[z + 1] || '').trim();
          const zoneName = zones[z];
          if (zoneName && schedule) {
            allowedZones.push({ zone: zoneName, schedule });
          }
        }
        groups.push({ name: groupName, zones: allowedZones });
        byGroup[groupName] = allowedZones;
      }

      return {
        matched: true,
        data: { zones: zones.filter(Boolean), groups, byGroup },
        remainingBuffer: buf.slice(end + 9)
      };
    }, 15000);

    this._accessMapCache = { ts: now, data };
    return data;
  }

  /**
   * Pobranie topologii stref wraz z przypisanymi czytnikami (GET_ZonesWithReadersXML) z 24-godzinnym cache.
   * Format XML z PR Master:
   *   <row><col>{zoneNameB64}</col><table/></row>
   *   <row><col>{zoneNameB64}</col><table><row><col>{readerNameB64}</col></row>...</table></row>
   */
  async getZonesWithReaders(forceRefresh = false) {
    const TOPOLOGY_TTL_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    if (!forceRefresh && this._zonesCache && (now - this._zonesCache.ts < TOPOLOGY_TTL_MS)) {
      return this._zonesCache.data;
    }

    const data = await this.executeCommand('GET_ZonesWithReadersXML', (buf) => {
      const start = buf.indexOf('TABLE <tables>');
      if (start === -1) return { matched: false };
      const end = buf.indexOf('</tables>', start);
      if (end === -1) return { matched: false };

      const xml = buf.slice(start, end + 9);
      const innerStart = xml.indexOf('<table>');
      const innerEnd = xml.lastIndexOf('</table>');
      const body = (innerStart !== -1 && innerEnd !== -1)
        ? xml.slice(innerStart + 7, innerEnd)
        : xml;

      const zones = [];
      const rowRegex = /<row><col>([^<]*)<\/col>(<table\/>|<table>[\s\S]*?<\/table>)<\/row>/g;
      let m;
      let idx = 0;
      while ((m = rowRegex.exec(body)) !== null) {
        idx += 1;
        const zoneName = fromB64(m[1]).trim();
        const nestedXml = m[2] || '';
        const readers = [];
        if (nestedXml.startsWith('<table>')) {
          const cols = [...nestedXml.matchAll(/<col>([^<]*)<\/col>/g)].map(cm => fromB64(cm[1]).trim());
          for (const rName of cols) {
            if (rName) readers.push(rName);
          }
        }
        zones.push({
          id: idx,
          name: zoneName,
          readers
        });
      }

      return {
        matched: true,
        data: zones,
        remainingBuffer: buf.slice(end + 9)
      };
    }, 15000);

    this._zonesCache = { ts: now, data };
    return data;
  }

  /**
   * Ustawienie trybu pracy dla całej strefy (Zone_Set*)
   * Uwaga: serwer PR Master używa oryginalnej pisowni 'SetBarriedMode' (literówka producenta).
   */
  async setZoneMode(zoneId, mode) {
    const id = parseInt(zoneId, 10);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Nieprawidłowe ID strefy');
    const cmdMap = {
      normal: `Zone_SetNormalMode ${id}`,
      unlock: `Zone_SetUnlockMode ${id}`,
      conditional_unlock: `Zone_SetConditionalUnlockMode ${id}`,
      lock: `Zone_SetBarriedMode ${id}`
    };
    const cmdStr = cmdMap[mode];
    if (!cmdStr) throw new Error(`Nieprawidłowy tryb strefy: ${mode}`);
    await this.executeAction(cmdStr, 500);
    return { success: true, zoneId: id, mode, command: cmdStr };
  }

  /**
   * Uzbrojenie (armed = true -> Zone_SwitchZoneToOFF) lub rozbrojenie (armed = false -> Zone_SwitchZoneToON) strefy
   */
  async setZoneArmed(zoneId, armed) {
    const id = parseInt(zoneId, 10);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Nieprawidłowe ID strefy');
    const cmdStr = armed ? `Zone_SwitchZoneToOFF ${id}` : `Zone_SwitchZoneToON ${id}`;
    await this.executeAction(cmdStr, 500);
    return { success: true, zoneId: id, armed: Boolean(armed), command: cmdStr };
  }

  /**
   * Ustawienie trybu pracy drzwi: 'normal', 'unlock', 'conditional_unlock' lub 'lock'
   * Uwaga: serwer PR Master używa oryginalnej pisowni 'SetBarriedMode' (literówka producenta).
   */
  async setDoorMode(doorId, mode) {
    const id = parseInt(doorId, 10);
    if (!Number.isInteger(id) || id <= 0) throw new Error('Nieprawidłowe ID drzwi');
    const cmdMap = {
      normal: `Controller_SetNormalMode ${id}`,
      unlock: `Controller_SetUnlockMode ${id}`,
      conditional_unlock: `Controller_SetConditionalUnlockMode ${id}`,
      lock: `Controller_SetBarriedMode ${id}`
    };
    const cmdStr = cmdMap[mode];
    if (!cmdStr) throw new Error(`Nieprawidłowy tryb drzwi: ${mode}`);

    return this.executeAction(cmdStr, 500);
  }

  /**
   * Globalna zmiana trybu wszystkich drzwi w obiekcie: 'normal', 'unlock', 'conditional_unlock' lub 'lock'
   */
  async setEntireDoorsMode(mode) {
    const cmdMap = {
      normal: 'Entire_SetNormalMode',
      unlock: 'Entire_SetUnlockMode',
      conditional_unlock: 'Entire_SetConditionalUnlockMode',
      lock: 'Entire_SetBarriedMode'
    };
    const cmdStr = cmdMap[mode];
    if (!cmdStr) throw new Error(`Nieprawidłowy tryb globalny drzwi: ${mode}`);

    return this.executeAction(cmdStr, 500);
  }

  /**
   * Wykonanie zapytania diagnostycznego o stan i łączność z kontrolerem (Controller_CheckDoorMode)
   */
  executeCheckDoor(doorId, timeoutMs = 3500) {
    const id = parseInt(doorId, 10);
    if (!Number.isInteger(id) || id <= 0) {
      return Promise.reject(new Error('Nieprawidłowe ID drzwi'));
    }
    return new Promise((resolve, reject) => {
      const cmdItem = {
        commandStr: `Controller_CheckDoorMode ${id}`,
        isCheckDoor: true,
        doorId: id,
        resolve,
        reject,
        timeoutMs,
        sent: false,
        timer: null
      };
      this.commandQueue.push(cmdItem);
      this._processQueue();
    });
  }

  /**
   * Test komunikacji z pojedynczym kontrolerem drzwi / zamkiem
   */
  async testDoor(doorId) {
    const res = await this.executeCheckDoor(doorId, 3500);
    const doors = await this.getDoors().catch(() => []);
    const matched = doors.find(d => d.id === Number(doorId));
    const cached = (matched && this.doorCache.get(matched.name)) || {};

    return {
      success: res.success,
      doorId: Number(doorId),
      doorName: matched ? matched.name : `Kontroler #${doorId}`,
      commStatus: res.success ? (cached.commStatus || 'OK') : (res.commStatus || 'Brak odpowiedzi'),
      doorStatus: cached.doorStatus || 'OK',
      mode: res.mode || cached.mode || 'Normalny',
      responseTimeMs: res.responseTimeMs,
      message: res.message,
      timestamp: res.timestamp
    };
  }

  /**
   * Sekwencyjny test komunikacji ze wszystkimi zamkami
   */
  async testAllDoors() {
    const doors = await this.getDoors();
    const results = [];
    for (const d of doors) {
      try {
        const r = await this.testDoor(d.id);
        results.push(r);
      } catch (err) {
        results.push({
          success: false,
          doorId: d.id,
          doorName: d.name,
          commStatus: 'Błąd',
          doorStatus: 'Nieznany',
          mode: 'Nieznany',
          responseTimeMs: null,
          message: err.message,
          timestamp: new Date().toISOString()
        });
      }
    }
    const successCount = results.filter(r => r.success).length;
    return {
      success: successCount === results.length,
      total: results.length,
      successCount,
      failCount: results.length - successCount,
      results
    };
  }
}

// Eksport domyślnej instancji singleton
export const rogerClient = new RogerClient();

/**
 * Izolowany test połączenia TCP lub TLS/mTLS i logowania do serwera Roger PR Master.
 * Nie przerywa aktywnego połączenia produkcyjnego.
 */
export function testPrMasterConnection({
  host,
  port = 64181,
  username = 'ADMIN',
  password = '',
  timeoutMs = 6000,
  tlsEnabled = false,
  tlsServerName = '',
  tlsFingerprint = '',
  tlsRejectUnauthorized = true,
  tlsCaPath = '',
  tlsClientCertPath = '',
  tlsClientKeyPath = '',
  caPem = '',
  clientCertPem = '',
  clientKeyPem = ''
}) {
  return new Promise((resolve) => {
    const cleanHost = String(host || '').trim();
    const cleanPort = Number(port) || 64181;
    const cleanUser = String(username || '').trim();
    const cleanPass = String(password || '');

    if (!cleanHost || /[\r\n\s]/.test(cleanHost)) {
      return resolve({ success: false, stage: 'validation', error: 'Nieprawidłowy adres IP lub nazwa hosta PR Master.' });
    }
    if (!Number.isInteger(cleanPort) || cleanPort < 1 || cleanPort > 65535) {
      return resolve({ success: false, stage: 'validation', error: 'Port TCP musi mieścić się w zakresie 1–65535.' });
    }
    if (!cleanUser || /[\r\n]/.test(cleanUser) || /[\r\n]/.test(cleanPass)) {
      return resolve({ success: false, stage: 'validation', error: 'Login lub hasło zawiera niedozwolone znaki.' });
    }

    const startTime = Date.now();
    let settled = false;
    let buffer = '';
    let stage = tlsEnabled ? 'tls' : 'tcp';
    let version = '';
    let tlsMeta = { enabled: Boolean(tlsEnabled), protocol: null, cipher: null, fingerprint256: null, authorized: null };
    let socket = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (socket) {
        try { socket.destroy(); } catch (_) {}
      }
      resolve({ ...result, tls: tlsMeta, latencyMs: Date.now() - startTime });
    };

    const timer = setTimeout(() => {
      finish({
        success: false,
        stage,
        error: stage === 'tcp' || stage === 'tls'
          ? `Przekroczono limit czasu połączenia (${stage.toUpperCase()}) z ${cleanHost}:${cleanPort} (${timeoutMs} ms).`
          : `Przekroczono limit czasu podczas uwierzytelniania w PR Master (etap: ${stage}).`
      });
    }, timeoutMs);

    try {
      socket = createPrMasterConnection(
        {
          host: cleanHost,
          port: cleanPort,
          tlsEnabled: Boolean(tlsEnabled),
          tlsServerName,
          tlsFingerprint,
          tlsRejectUnauthorized,
          tlsCaPath,
          tlsClientCertPath,
          tlsClientKeyPath,
          caPem,
          clientCertPem,
          clientKeyPem
        },
        (_sock, meta) => {
          tlsMeta = meta;
          stage = 'greeting';
        }
      );
    } catch (initErr) {
      return finish({
        success: false,
        stage: 'tls',
        error: `Błąd konfiguracji TLS: ${initErr.message}`
      });
    }

    socket.on('error', (err) => {
      finish({
        success: false,
        stage,
        error: err.code === 'TLS_FINGERPRINT_MISMATCH'
          ? err.message
          : `Błąd połączenia (${stage.toUpperCase()}) z ${cleanHost}:${cleanPort}: ${err.message}`
      });
    });

    socket.on('close', () => {
      if (!settled) {
        finish({
          success: false,
          stage,
          error: 'Serwer zamknął połączenie przed zakończeniem testu.'
        });
      }
    });

    socket.on('data', (chunk) => {
      buffer += chunk.toString('latin1');

      if (stage === 'greeting' && buffer.includes('PRMaster: IP=')) {
        buffer = '';
        stage = 'version';
        socket.write('GET_PRMasterVersion\r\n');
        return;
      }

      if (stage === 'version' && buffer.includes('PRMASTER_VERSION')) {
        const match = buffer.match(/<version[^>]*>([^<]+)<\/version>/i) || buffer.match(/PRMASTER_VERSION\s+([^\r\n<]+)/i);
        if (match && match[1]) {
          version = match[1].trim();
        }
        buffer = '';
        stage = 'login';
        socket.write(`LOGIN ${cleanUser} ${cleanPass}\r\n`);
        return;
      }

      if (stage === 'login') {
        if (buffer.includes('LOGIN_OK')) {
          finish({
            success: true,
            stage: 'ready',
            version: version || null,
            message: tlsMeta.enabled
              ? `Połączono szyfrowanym kanałem ${tlsMeta.protocol || 'TLS'} i zalogowano do ${cleanHost}:${cleanPort}.`
              : `Połączono i zalogowano pomyślnie do ${cleanHost}:${cleanPort}.`
          });
          return;
        }
        if (buffer.includes('LOGIN_FAILED') || buffer.includes('<type>Error</type>')) {
          finish({
            success: false,
            stage: 'login',
            version: version || null,
            error: 'Logowanie odrzucone przez PR Master (nieprawidłowy login lub hasło operatora).'
          });
        }
      }
    });
  });
}
