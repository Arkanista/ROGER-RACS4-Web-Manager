import http from 'http';
import { WebSocketServer } from 'ws';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import multer from 'multer';
import { fileURLToPath } from 'url';
import { rogerClient } from './rogerClient.js';
import { rudReader } from './rudReader.js';
import { router as apiRouter } from './routes/api.js';
import authRouter, { authenticateToken } from './auth.js';
import twoFactorRouter from './twoFactor.js';
import { initDb, cleanupOldRecords } from './db.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readAppVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
    if (pkg.version) return String(pkg.version).trim();
  } catch (_) {}
  try {
    const ver = fs.readFileSync(path.join(__dirname, '../../VERSION'), 'utf8').trim();
    if (ver) return ver;
  } catch (_) {}
  return '1.0.0';
}
const APP_VERSION = readAppVersion();

// Inicjalizacja bazy danych SQLite i konta admin
await initDb();
await rogerClient.initRecentEvents();

// Wczytanie konfiguracji (plik config.json oraz nadpisanie przez zmienne środowiskowe)
let config = {
  webPort: 3005,
  rogerHost: '',
  rogerPort: 64181,
  username: 'ADMIN',
  password: '',
  tlsEnabled: false,
  tlsServerName: '',
  tlsFingerprint: '',
  tlsRejectUnauthorized: true,
  tlsCaPath: '',
  tlsClientCertPath: '',
  tlsClientKeyPath: ''
};

const configPath = path.join(__dirname, 'config.json');
if (fs.existsSync(configPath)) {
  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    config = { ...config, ...JSON.parse(raw) };
  } catch (e) {
    console.error('[CONFIG] Błąd odczytu config.json, używam wartości domyślnych / zmiennych środowiskowych.');
  }
} else {
  console.warn('[CONFIG] Brak pliku web/server/config.json. Skopiuj config.example.json do config.json lub ustaw zmienne ROGER_HOST, ROGER_PORT, ROGER_USERNAME, ROGER_PASSWORD.');
}

if (process.env.ROGER_HOST) config.rogerHost = String(process.env.ROGER_HOST).trim();
if (process.env.ROGER_PORT) config.rogerPort = Number(process.env.ROGER_PORT) || 64181;
if (process.env.ROGER_USERNAME) config.username = String(process.env.ROGER_USERNAME).trim();
if (process.env.ROGER_PASSWORD !== undefined && process.env.ROGER_PASSWORD !== '') {
  config.password = String(process.env.ROGER_PASSWORD);
}
if (process.env.ROGER_TLS_ENABLED !== undefined) {
  config.tlsEnabled = /^(1|true|yes)$/i.test(String(process.env.ROGER_TLS_ENABLED).trim());
}
if (process.env.ROGER_TLS_SERVERNAME) config.tlsServerName = String(process.env.ROGER_TLS_SERVERNAME).trim();
if (process.env.ROGER_TLS_FINGERPRINT) config.tlsFingerprint = String(process.env.ROGER_TLS_FINGERPRINT).trim();
if (process.env.ROGER_TLS_REJECT_UNAUTHORIZED !== undefined) {
  config.tlsRejectUnauthorized = !/^(0|false|no)$/i.test(String(process.env.ROGER_TLS_REJECT_UNAUTHORIZED).trim());
}
if (process.env.ROGER_TLS_CA_PATH) config.tlsCaPath = String(process.env.ROGER_TLS_CA_PATH).trim();
if (process.env.ROGER_TLS_CLIENT_CERT_PATH) config.tlsClientCertPath = String(process.env.ROGER_TLS_CLIENT_CERT_PATH).trim();
if (process.env.ROGER_TLS_CLIENT_KEY_PATH) config.tlsClientKeyPath = String(process.env.ROGER_TLS_CLIENT_KEY_PATH).trim();

// Konfiguracja klienta Roger
rogerClient.host = config.rogerHost;
rogerClient.port = config.rogerPort;
rogerClient.username = config.username;
rogerClient.password = config.password;
rogerClient.tlsEnabled = Boolean(config.tlsEnabled);
rogerClient.tlsServerName = config.tlsServerName || '';
rogerClient.tlsFingerprint = config.tlsFingerprint || '';
rogerClient.tlsRejectUnauthorized = config.tlsRejectUnauthorized !== false;
rogerClient.tlsCaPath = config.tlsCaPath || '';
rogerClient.tlsClientCertPath = config.tlsClientCertPath || '';
rogerClient.tlsClientKeyPath = config.tlsClientKeyPath || '';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'same-origin' },
  hsts: false
}));

const extraCorsOrigins = new Set(
  String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);

app.use((req, res, next) => {
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const corsMiddleware = cors({
    origin: (reqOrigin, callback) => {
      if (!reqOrigin) return callback(null, true);
      if (extraCorsOrigins.has(reqOrigin)) return callback(null, true);
      try {
        const parsed = new URL(reqOrigin);
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
          return callback(null, true);
        }
        if (hostHeader && (parsed.host === hostHeader || parsed.hostname === hostHeader.split(':')[0])) {
          return callback(null, true);
        }
      } catch (_) {}
      return callback(null, false);
    },
    credentials: true
  });
  corsMiddleware(req, res, next);
});

app.use(express.json({ limit: '1mb' }));

// Katalog i obsługa przesyłania awatarów
const uploadsDir = path.join(__dirname, 'uploads');
const avatarsDir = path.join(uploadsDir, 'avatars');
fs.mkdirSync(avatarsDir, { recursive: true });

app.use('/uploads', express.static(uploadsDir, {
  maxAge: '7d',
  setHeaders: (res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }
}));

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

const avatarStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, avatarsDir),
  filename: (_req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_IMAGE_EXT.has(rawExt) ? rawExt : '.jpg';
    cb(null, `avatar-${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  }
});

const uploadAvatar = multer({
  storage: avatarStorage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!ALLOWED_IMAGE_MIME.has(file.mimetype) || (ext && !ALLOWED_IMAGE_EXT.has(ext))) {
      return cb(new Error('Dozwolone formaty obrazów: JPG, PNG, WebP lub GIF.'));
    }
    cb(null, true);
  }
});

app.post('/api/upload', authenticateToken, (req, res) => {
  uploadAvatar.single('image')(req, res, (err) => {
    if (err) {
      const message = err.code === 'LIMIT_FILE_SIZE'
        ? 'Plik jest zbyt duży (maksymalny rozmiar to 5 MB).'
        : (err.message || 'Błąd przesyłania pliku obrazu.');
      return res.status(400).json({ error: message });
    }
    if (!req.file) {
      return res.status(400).json({ error: 'Nie przesłano pliku obrazu.' });
    }
    return res.json({
      success: true,
      url: `/uploads/avatars/${req.file.filename}`
    });
  });
});

// Trasy autoryzacji i uwierzytelniania dwuskładnikowego (2FA)
app.use('/api/auth', authRouter);
app.use('/api/2fa', twoFactorRouter);
app.use('/api/auth/2fa', twoFactorRouter);

// Trasy REST API Roger
app.use('/api', apiRouter);

// Serwowanie plików statycznych zbudowanego frontendu
const clientDistPath = path.join(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
} else {
  app.get('/', (req, res) => {
    res.send(`
      <div style="font-family: sans-serif; max-width: 600px; margin: 40px auto; padding: 20px; background: #f4f4f5; border-radius: 8px;">
        <h2>Roger Web Manager API działa na porcie ${config.webPort}</h2>
        <p>Status PR Master: <strong>${rogerClient.isLoggedIn ? 'Połączono i zalogowano' : 'Łączenie...'}</strong></p>
        <p>Frontend jest obecnie w trakcie budowy.</p>
      </div>
    `);
  });
}

// Start serwera HTTP oraz WebSocket dla agentów czytnika
const PORT = process.env.PORT || config.webPort || 3005;
const server = http.createServer(app);

const wss = new WebSocketServer({ server, path: '/ws/reader-agent' });
rudReader.attachWebSocketServer(wss);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n======================================================`);
  console.log(`   ROGER RACS4 WEB MANAGER v${APP_VERSION}`);
  console.log(`   Panel Web:     http://localhost:${PORT}`);
  console.log(`   Nasłuch:       http://0.0.0.0:${PORT}`);
  console.log(`   Serwer Roger:  ${config.rogerHost ? `${config.rogerHost}:${config.rogerPort}` : '(nie skonfigurowano)'}`);
  console.log(`======================================================\n`);

  // Automatyczne nawiązanie połączenia z serwerem Roger PR Master (jeśli skonfigurowano host)
  if (rogerClient.host) {
    rogerClient.connect();
  } else {
    console.warn('[ROGER] Nie skonfigurowano adresu rogerHost — panel działa w trybie oczekiwania na konfigurację.');
  }

  // Uruchomienie nasłuchu czytnika USB Roger RUD-2
  rudReader.start();

  // Okresowe czyszczenie starych wpisów audytu i zdarzeń zgodnie z retencją
  setTimeout(() => cleanupOldRecords().catch(() => {}), 15000);
  setInterval(() => cleanupOldRecords().catch(() => {}), 12 * 60 * 60 * 1000).unref();
});

// Bezpieczne zamykanie
process.on('SIGINT', () => {
  console.log('\nZamykanie serwera...');
  rogerClient.disconnect();
  process.exit(0);
});

process.on('SIGTERM', () => {
  rogerClient.disconnect();
  process.exit(0);
});
