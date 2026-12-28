import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { spawn } from 'child_process';
import { EventEmitter } from 'events';
import { convertCardFormats } from './rogerClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

class RudReaderService extends EventEmitter {
  constructor() {
    super();
    this.devicePath = '/dev/hidraw0';
    this.child = null;
    this.isConnected = false;
    this.lastCard = null;
    this.reconnectTimer = null;
    this.buffer = Buffer.alloc(0);
    this.connectedAgents = new Map(); // id -> { ws, id, name, ip, device, connectedAt }
    this.wss = null;
  }

  start() {
    const hasLocalDevice = fs.existsSync('/dev/hidraw0') || this._checkSysHidraw();
    if (hasLocalDevice) {
      console.log('[RUD-2 READER] Wykryto lokalny czytnik USB, uruchamianie mostka lokalnego...');
      this._connect();
    } else {
      console.log('[RUD-2 READER] Tryb kontenera / brak lokalnego /dev/hidraw0. Serwer gotowy do odbioru danych z lokalnego Agenta przez WebSocket (/ws/reader-agent) lub HTTP.');
    }
  }

  _checkSysHidraw() {
    try {
      if (fs.existsSync('/sys/class/hidraw')) {
        const dirs = fs.readdirSync('/sys/class/hidraw');
        for (const d of dirs) {
          const uevent = `/sys/class/hidraw/${d}/device/uevent`;
          if (fs.existsSync(uevent)) {
            const txt = fs.readFileSync(uevent, 'utf8').toLowerCase();
            if (txt.includes('23e7:0006') || txt.includes('roger')) return true;
          }
        }
      }
    } catch (e) {}
    return false;
  }

  attachWebSocketServer(wss) {
    this.wss = wss;
    wss.on('connection', (ws, req) => {
      const url = new URL(req.url, 'http://localhost');
      const expectedToken = String(process.env.AGENT_TOKEN || '').trim();
      if (expectedToken) {
        const providedToken = String(req.headers['x-agent-token'] || url.searchParams.get('token') || '');
        const a = Buffer.from(providedToken, 'utf8');
        const b = Buffer.from(expectedToken, 'utf8');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          ws.close(1008, 'Unauthorized');
          return;
        }
      }
      if (this.connectedAgents.size >= 20) {
        ws.close(1013, 'Too many agents');
        return;
      }

      const rawName = url.searchParams.get('name') || 'Komputer lokalny';
      const name = String(rawName).replace(/[\x00-\x1F<>]/g, '').trim().slice(0, 80) || 'Komputer lokalny';
      const ip = req.socket.remoteAddress || 'unknown';
      const agentId = 'agent_' + Math.random().toString(36).substring(2, 9);

      const agentInfo = {
        ws,
        id: agentId,
        name,
        ip,
        device: 'RUD-2 USB',
        connectedAt: new Date().toISOString(),
        lastPing: Date.now()
      };

      this.connectedAgents.set(agentId, agentInfo);
      console.log(`[RUD-2 AGENT] Połączono nowego Agenta czytnika: "${name}" (${ip}, id: ${agentId})`);
      this.emit('status', this.getStatus());

      try {
        ws.send(JSON.stringify({
          action: 'WELCOME',
          agentId,
          serverTime: new Date().toISOString()
        }));
      } catch (e) {}

      ws.on('message', (message) => {
        try {
          const data = JSON.parse(message.toString());
          agentInfo.lastPing = Date.now();

          if (data.action === 'HELLO') {
            if (data.name) agentInfo.name = String(data.name).replace(/[\x00-\x1F<>]/g, '').trim().slice(0, 80) || agentInfo.name;
            if (data.device) agentInfo.device = String(data.device).replace(/[\x00-\x1F<>]/g, '').trim().slice(0, 80) || agentInfo.device;
            console.log(`[RUD-2 AGENT] Zarejestrowano stację: ${agentInfo.name} [urządzenie: ${agentInfo.device}]`);
            this.emit('status', this.getStatus());
          } else if (data.action === 'CARD_SCANNED') {
            const hex = String(data.hex || '').trim().toUpperCase();
            if (/^[0-9A-F]{8,14}$/.test(hex)) {
              console.log(`[RUD-2 AGENT] Odebrano kartę z Agenta "${agentInfo.name}": HEX=${hex}`);
              this._processCardHex(hex);
            }
          } else if (data.action === 'PING') {
            ws.send(JSON.stringify({ action: 'PONG', timestamp: Date.now() }));
          }
        } catch (err) {
          console.warn('[RUD-2 AGENT] Błąd parsowania wiadomości od agenta:', err.message);
        }
      });

      ws.on('close', () => {
        this.connectedAgents.delete(agentId);
        console.log(`[RUD-2 AGENT] Rozłączono Agenta czytnika: "${name}" (id: ${agentId})`);
        this.emit('status', this.getStatus());
      });

      ws.on('error', (err) => {
        console.warn(`[RUD-2 AGENT] Błąd połączenia agenta ${name}:`, err.message);
      });
    });
  }

  triggerScan(timeout = 30) {
    let sentCount = 0;
    const payload = JSON.stringify({
      action: 'START_SCAN',
      timeout
    });

    for (const [id, agent] of this.connectedAgents.entries()) {
      try {
        if (agent.ws && agent.ws.readyState === 1) {
          agent.ws.send(payload);
          sentCount++;
        }
      } catch (e) {}
    }

    return {
      triggered: true,
      agentsNotified: sentCount,
      localReaderActive: this.isConnected
    };
  }

  receiveCardFromHttp(body) {
    if (!body || typeof body !== 'object') return null;
    const hex = String(body.hex || body.cardHex || '').trim().toUpperCase();
    if (hex) {
      if (!/^[0-9A-F]{8,14}$/.test(hex)) return null;
      return this._processCardHex(hex);
    }
    if (body.card40) {
      const card40Str = String(body.card40).trim();
      if (!/^\d{1,15}$/.test(card40Str)) return null;
      const formats = convertCardFormats(card40Str);
      const cardData = {
        hex: BigInt(formats.card40).toString(16).toUpperCase().padStart(10, '0'),
        card40: formats.card40,
        card24: formats.card24,
        card8_16: formats.card8_16,
        prefixHex: formats.card40 ? BigInt(formats.card40).toString(16).toUpperCase().padStart(10, '0').slice(0, 4) : '',
        scannedAt: new Date().toISOString()
      };
      this.lastCard = cardData;
      this.emit('card', cardData);
      return cardData;
    }
    return null;
  }

  _connect() {
    if (this.child) {
      try { this.child.kill(); } catch (e) {}
      this.child = null;
    }

    const scriptPath = path.join(__dirname, 'rud_bridge.py');
    try {
      this.child = spawn('python3', ['-u', scriptPath], { stdio: ['ignore', 'pipe', 'inherit'] });

      this.child.stdout.on('data', (buf) => {
        const text = buf.toString('utf8');
        const lines = text.split('\n');
        for (const line of lines) {
          const trimmed = line.trim();
          if (trimmed.includes('Połączono z czytnikiem')) {
            this.isConnected = true;
            console.log(`[RUD-2 READER] ${trimmed}`);
            this.emit('status', this.getStatus());
          } else if (trimmed.startsWith('CARD:')) {
            const hex10 = trimmed.slice(5).trim().toUpperCase();
            this._processCardHex(hex10);
          } else if (trimmed.startsWith('DATA:')) {
            const hexData = trimmed.slice(5).trim();
            if (/^[0-9A-Fa-f]{10}$/.test(hexData)) {
              this._processCardHex(hexData.toUpperCase());
            } else {
              const chunk = Buffer.from(hexData, 'hex');
              this._handleData(chunk);
            }
          }
        }
      });

      this.child.on('error', (err) => {
        console.warn('[RUD-2 READER] Błąd mostka Python:', err.message);
        this.isConnected = false;
        this.emit('status', this.getStatus());
        this._scheduleReconnect(3000);
      });

      this.child.on('close', (code) => {
        this.isConnected = false;
        this.child = null;
        this.emit('status', this.getStatus());
        this._scheduleReconnect(3000);
      });
    } catch (err) {
      this.isConnected = false;
      this._scheduleReconnect(5000);
    }
  }

  _scheduleReconnect(delayMs) {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this._connect();
    }, delayMs);
  }

  _handleData(chunk) {
    if (!chunk || chunk.length === 0) return;
    const text = chunk.toString('latin1');
    const hexMatch = text.match(/[0-9A-Fa-f]{10}/);
    if (hexMatch) {
      this._processCardHex(hexMatch[0].toUpperCase());
    }
  }

  _processCardHex(hex10) {
    try {
      const card40 = BigInt('0x' + hex10).toString(10);
      const formats = convertCardFormats(card40);
      
      const cardData = {
        hex: hex10,
        card40: formats.card40,
        card24: formats.card24,
        card8_16: formats.card8_16,
        prefixHex: hex10.slice(0, 4),
        scannedAt: new Date().toISOString()
      };

      if (this.lastCard && this.lastCard.hex === cardData.hex) {
        const diff = Date.now() - new Date(this.lastCard.scannedAt).getTime();
        if (diff < 1500) {
          return cardData;
        }
      }

      this.lastCard = cardData;
      console.log(`[RUD-2 READER] ODCZYTANO KARTĘ: 40-bit=${cardData.card40} (HEX: ${cardData.hex}) -> Nadruk 24-bit=${cardData.card24}, Wiegand=${cardData.card8_16}`);
      this.emit('card', cardData);
      return cardData;
    } catch (e) {
      console.warn('[RUD-2 READER] Błąd przetwarzania HEX karty:', e.message);
      return null;
    }
  }

  getStatus() {
    const agentsList = Array.from(this.connectedAgents.values()).map(a => ({
      id: a.id,
      name: a.name,
      ip: a.ip,
      device: a.device,
      connectedAt: a.connectedAt
    }));

    return {
      connected: this.isConnected || agentsList.length > 0,
      mode: this.isConnected ? 'local' : (agentsList.length > 0 ? 'agent' : 'none'),
      devicePath: this.isConnected ? this.devicePath : null,
      agentsCount: agentsList.length,
      agents: agentsList,
      lastCard: this.lastCard
    };
  }

  clearLastCard() {
    this.lastCard = null;
  }
}

export const rudReader = new RudReaderService();
