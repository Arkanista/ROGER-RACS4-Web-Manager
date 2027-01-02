import express from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { generateSecret, generateURI, verifySync } from 'otplib';
import qrcode from 'qrcode';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} from '@simplewebauthn/server';
import { get, run, query } from './db.js';
import { resolveUserPermissions } from './permissions.js';
import {
  authenticateToken,
  requireRole,
  JWT_SECRET,
  authIpRateLimiter,
  clearIpRateLimit,
  cleanIp,
  setSessionCookie,
  getSessionTimeoutDays
} from './auth.js';

const router = express.Router();

const twoFactorRateLimiter = authIpRateLimiter(15, 5 * 60 * 1000, '2fa');
const passkeyLoginRateLimiter = authIpRateLimiter(20, 5 * 60 * 1000, 'passkey_login');

// Bufory anti-replay dla jednorazowych tokenów tymczasowych 2FA i kodów TOTP
const usedTempTokens = new Map();
const usedTotpCodes = new Map();

function cleanupReplayCaches() {
  const now = Date.now();
  for (const [k, exp] of usedTempTokens.entries()) {
    if (exp <= now) usedTempTokens.delete(k);
  }
  for (const [k, exp] of usedTotpCodes.entries()) {
    if (exp <= now) usedTotpCodes.delete(k);
  }
}

// Sanityzacja nazw urządzeń
function cleanDeviceName(val, fallback = 'Urządzenie', maxLen = 80) {
  const cleaned = String(val || '').replace(/[\x00-\x1F<>]/g, '').trim().slice(0, maxLen);
  return cleaned || fallback;
}

// Pobranie RP ID dla WebAuthn (obsługuje reverse proxy Nginx oraz zmienną WEBAUTHN_RP_ID)
export function getRpId(req) {
  const envRpId = String(process.env.WEBAUTHN_RP_ID || '').trim().toLowerCase();
  if (envRpId) return envRpId;

  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = (forwardedHost || req.headers.host || req.hostname || 'localhost').split(':')[0].toLowerCase();
  return host;
}

// Pobranie dozwolonych originów dla WebAuthn
export function getExpectedOrigins(req) {
  const origins = new Set();

  const envOrigins = String(process.env.WEBAUTHN_ORIGIN || '').trim();
  if (envOrigins) {
    envOrigins.split(',').forEach(o => {
      const trimmed = o.trim().replace(/\/+$/, '');
      if (trimmed) origins.add(trimmed);
    });
  }

  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || (req.secure ? 'https' : 'http'))
    .split(',')[0]
    .trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = forwardedHost || req.headers.host || 'localhost';
  const hostNoPort = host.split(':')[0].toLowerCase();

  origins.add(`${proto}://${host}`);
  origins.add(`https://${host}`);
  origins.add(`https://${hostNoPort}`);

  if (hostNoPort === 'localhost' || hostNoPort === '127.0.0.1') {
    origins.add(`http://${host}`);
    origins.add(`http://${hostNoPort}`);
  }

  return Array.from(origins);
}

// Czyszczenie wygasłych wyzwań WebAuthn / TOTP setup
async function cleanExpiredChallenges() {
  try {
    await run("DELETE FROM user_auth_challenges WHERE datetime(expires_at) < datetime('now')");
  } catch (_) {}
}

// Generowanie 8 jednorazowych kodów ratunkowych
function generateBackupCodes() {
  const codes = [];
  for (let i = 0; i < 8; i++) {
    const rawCode = crypto.randomBytes(4).toString('hex').toUpperCase(); // np. "A1B2-C3D4"
    const formatted = `${rawCode.slice(0, 4)}-${rawCode.slice(4, 8)}`;
    codes.push(formatted);
  }
  return codes;
}

// Zapewnienie kodów ratunkowych przy aktywacji pierwszej metody 2FA
async function ensureBackupCodes(userId) {
  const currentUser = await get('SELECT two_factor_backup_codes FROM users WHERE id = ?', [userId]);
  if (currentUser?.two_factor_backup_codes) {
    await run('UPDATE users SET two_factor_enabled = 1 WHERE id = ?', [userId]);
    return null;
  }

  const rawBackupCodes = generateBackupCodes();
  const backupCodesHashed = await Promise.all(
    rawBackupCodes.map(async (c) => {
      const hash = await bcrypt.hash(c, 10);
      return { hash, used: false, prefix: c.slice(0, 4) };
    })
  );

  await run(
    'UPDATE users SET two_factor_enabled = 1, two_factor_backup_codes = ? WHERE id = ?',
    [JSON.stringify(backupCodesHashed), userId]
  );
  return rawBackupCodes;
}

// Obsługa nieudanej próby 2FA / Passkey (blokada po 5 błędnych próbach)
async function handleFailed2faAttempt(user, req, reason) {
  const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
  const now = new Date();
  let attempts = (user.failed_login_attempts || 0) + 1;

  if (user.blocked_until && new Date(user.blocked_until) <= now) {
    attempts = 1;
  }

  if (attempts >= 5) {
    const blockedUntil = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
    await run('UPDATE users SET failed_login_attempts = ?, blocked_until = ? WHERE id = ?', [attempts, blockedUntil, user.id]);
    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'LOGIN_FAILED', ?, ?)",
      [user.id, user.username, `${reason} (próba ${attempts}/5 — konto zablokowane na 15 min)`, ip]
    ).catch(() => {});
    return {
      status: 429,
      error: 'Przekroczono limit 5 nieudanych prób weryfikacji. Konto zostało zablokowane na 15 minut.'
    };
  }

  await run('UPDATE users SET failed_login_attempts = ?, blocked_until = NULL WHERE id = ?', [attempts, user.id]);
  await run(
    "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'LOGIN_FAILED', ?, ?)",
    [user.id, user.username, `${reason} (próba ${attempts}/5)`, ip]
  ).catch(() => {});
  return null;
}

// Wydanie docelowego tokena JWT i zapis audytu
async function issueFinalJwtAndLog(user, req, action = 'LOGIN_2FA', details = 'Logowanie 2FA') {
  await run(
    'UPDATE users SET failed_login_attempts = 0, blocked_until = NULL, last_login = CURRENT_TIMESTAMP WHERE id = ?',
    [user.id]
  );
  clearIpRateLimit(req, 'login');
  clearIpRateLimit(req, '2fa');
  clearIpRateLimit(req, 'passkey_login');

  const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
  await run(
    'INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, ?, ?, ?)',
    [user.id, user.username, action, details, ip]
  ).catch(() => {});

  const timeoutDays = await getSessionTimeoutDays();
  const tokenPayload = {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    avatar: user.avatar || null,
    permissions: resolveUserPermissions(user.role, user.permissions)
  };

  const token = jwt.sign(
    { id: user.id, username: user.username, name: user.name, role: user.role, tv: Number(user.token_version || 0) },
    JWT_SECRET,
    { expiresIn: `${timeoutDays}d` }
  );

  return { token, timeoutDays, user: tokenPayload };
}

// Pomocniczo: parsowanie transports JSON
function parseTransports(raw) {
  if (!raw) return undefined;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch (_) {
    return undefined;
  }
}

// ==============================================================================
// 1. POBRANIE STATUSU 2FA I LISTY URZĄDZEŃ (TOTP + PASSKEY)
// ==============================================================================
router.get('/status', authenticateToken, async (req, res) => {
  try {
    const user = await get(
      'SELECT id, username, role, two_factor_enabled, two_factor_secret, two_factor_backup_codes FROM users WHERE id = ?',
      [req.user.id]
    );
    if (!user) {
      return res.status(404).json({ error: 'Użytkownik nie istnieje' });
    }

    const devices = await query(
      'SELECT id, device_name, created_at, last_used_at FROM user_totp_devices WHERE user_id = ? ORDER BY created_at DESC',
      [user.id]
    );

    const webauthnKeys = await query(
      'SELECT id, credential_id, device_name, transports, created_at, last_used_at FROM user_webauthn_credentials WHERE user_id = ? ORDER BY created_at DESC',
      [user.id]
    );

    let backupCodesCount = 0;
    if (user.two_factor_backup_codes) {
      try {
        const parsed = JSON.parse(user.two_factor_backup_codes);
        backupCodesCount = Array.isArray(parsed) ? parsed.filter(c => !c.used).length : 0;
      } catch (_) {}
    }

    const hasTotp = devices.length > 0 || Boolean(user.two_factor_secret);
    const hasWebAuthn = webauthnKeys.length > 0;

    res.json({
      enabled: Boolean(user.two_factor_enabled && (hasTotp || hasWebAuthn)),
      hasTotp,
      hasWebAuthn,
      backupCodesRemaining: backupCodesCount,
      devices: devices.map(d => ({
        id: d.id,
        deviceName: d.device_name || 'Aplikacja uwierzytelniająca (TOTP)',
        createdAt: d.created_at,
        lastUsedAt: d.last_used_at
      })),
      webauthnKeys: webauthnKeys.map(k => ({
        id: k.id,
        deviceName: k.device_name || 'Klucz Passkey',
        transports: parseTransports(k.transports) || [],
        createdAt: k.created_at,
        lastUsedAt: k.last_used_at
      }))
    });
  } catch (error) {
    console.error('Błąd pobierania statusu 2FA:', error);
    res.status(500).json({ error: 'Błąd podczas pobierania statusu 2FA' });
  }
});

// ==============================================================================
// 2. INICJALIZACJA I REJESTRACJA NOWEGO URZĄDZENIA TOTP
// ==============================================================================

// Krok 1: Generowanie sekretu i kodu QR (sekret zapisany serwerowo w user_auth_challenges)
router.post('/totp/setup', authenticateToken, async (req, res) => {
  try {
    await cleanExpiredChallenges();
    const user = await get('SELECT id, username FROM users WHERE id = ?', [req.user.id]);
    if (!user) return res.status(404).json({ error: 'Użytkownik nie istnieje' });

    const deviceName = cleanDeviceName(req.body?.deviceName, 'Aplikacja uwierzytelniająca');
    const secret = generateSecret({ length: 20 });

    await run("DELETE FROM user_auth_challenges WHERE user_id = ? AND type = 'totp_setup'", [user.id]);
    await run(
      "INSERT INTO user_auth_challenges (user_id, challenge, type, expires_at) VALUES (?, ?, 'totp_setup', datetime('now', '+15 minutes'))",
      [user.id, secret]
    );

    const serviceName = 'Roger RACS 4';
    const otpauth = generateURI({ label: `${user.username} (${deviceName})`, issuer: serviceName, secret });

    const qrCodeDataUrl = await qrcode.toDataURL(otpauth, {
      margin: 2,
      width: 256,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });

    res.json({
      secret,
      qrCode: qrCodeDataUrl,
      otpauth,
      deviceName
    });
  } catch (error) {
    console.error('Błąd generowania konfiguracji TOTP:', error);
    res.status(500).json({ error: 'Błąd podczas generowania konfiguracji TOTP' });
  }
});

// Krok 2: Weryfikacja kodu testowego względem sekretu zapisanego po stronie serwera
router.post('/totp/enable', authenticateToken, async (req, res) => {
  try {
    const { secret, token, code, deviceName } = req.body || {};
    const tokenVal = token || code;
    if (!secret || !tokenVal) {
      return res.status(400).json({ error: 'Wymagany klucz oraz kod weryfikacyjny z aplikacji' });
    }

    const cleanSecret = String(secret).trim();
    const cleanToken = String(tokenVal).trim().replace(/\s/g, '');

    const setupChallenge = await get(
      "SELECT id, challenge FROM user_auth_challenges WHERE user_id = ? AND type = 'totp_setup' AND datetime(expires_at) > datetime('now') ORDER BY id DESC LIMIT 1",
      [req.user.id]
    );
    if (!setupChallenge || setupChallenge.challenge !== cleanSecret) {
      return res.status(400).json({ error: 'Sesja konfiguracji TOTP wygasła lub jest nieprawidłowa. Wygeneruj nowy kod QR.' });
    }

    let verification = null;
    try {
      verification = verifySync({ secret: setupChallenge.challenge, token: cleanToken, epochTolerance: 30 });
    } catch (_) {
      return res.status(400).json({ error: 'Nieprawidłowy format kodu weryfikacyjnego.' });
    }
    if (!verification || !verification.valid) {
      return res.status(400).json({ error: 'Nieprawidłowy kod weryfikacyjny. Sprawdź czas na urządzeniu i spróbuj ponownie.' });
    }

    const nameToSave = cleanDeviceName(deviceName, 'Aplikacja TOTP');

    await run(
      'INSERT INTO user_totp_devices (user_id, device_name, secret, created_at, last_used_at) VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
      [req.user.id, nameToSave, setupChallenge.challenge]
    );
    await run("DELETE FROM user_auth_challenges WHERE user_id = ? AND type = 'totp_setup'", [req.user.id]);

    const rawBackupCodes = await ensureBackupCodes(req.user.id);
    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');

    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, '2FA_DEVICE_ADDED', ?, ?)",
      [req.user.id, req.user.username, `Dodano urządzenie 2FA (TOTP): "${nameToSave}"`, ip]
    );

    res.json({
      success: true,
      message: `Urządzenie "${nameToSave}" zostało pomyślnie powiązane`,
      backupCodes: rawBackupCodes
    });
  } catch (error) {
    console.error('Błąd aktywacji TOTP:', error);
    res.status(500).json({ error: 'Błąd podczas rejestracji urządzenia 2FA' });
  }
});

// Usunięcie wybranego urządzenia TOTP
router.delete('/totp/devices/:deviceId', authenticateToken, async (req, res) => {
  try {
    const deviceId = parseInt(req.params.deviceId, 10);
    if (!Number.isInteger(deviceId) || deviceId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID urządzenia' });
    }

    const device = await get('SELECT * FROM user_totp_devices WHERE id = ? AND user_id = ?', [deviceId, req.user.id]);
    if (!device) {
      return res.status(404).json({ error: 'Urządzenie nie istnieje lub brak uprawnień' });
    }

    await run('DELETE FROM user_totp_devices WHERE id = ?', [deviceId]);

    const remainingTotp = await query('SELECT id FROM user_totp_devices WHERE user_id = ?', [req.user.id]);
    const remainingWebAuthn = await query('SELECT id FROM user_webauthn_credentials WHERE user_id = ?', [req.user.id]);
    const stillHas2FA = remainingTotp.length > 0 || remainingWebAuthn.length > 0;

    if (!stillHas2FA) {
      await run(
        'UPDATE users SET two_factor_enabled = 0, two_factor_secret = NULL, two_factor_backup_codes = NULL WHERE id = ?',
        [req.user.id]
      );
    }

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, '2FA_DEVICE_REMOVED', ?, ?)",
      [req.user.id, req.user.username, `Usunięto urządzenie 2FA (TOTP): "${device.device_name}"`, ip]
    );

    res.json({
      success: true,
      message: `Urządzenie "${device.device_name}" zostało usunięte`,
      remainingDevices: remainingTotp.length,
      twoFactorEnabled: stillHas2FA
    });
  } catch (error) {
    console.error('Błąd usuwania urządzenia 2FA:', error);
    res.status(500).json({ error: 'Błąd podczas usuwania urządzenia 2FA' });
  }
});

// Całkowite wyłączenie 2FA (TOTP + Passkey) — wymaga hasła konta
router.post('/totp/disable', authenticateToken, async (req, res) => {
  try {
    const { password } = req.body || {};
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Podaj hasło konta, aby wyłączyć 2FA' });
    }

    const user = await get('SELECT id, username, password FROM users WHERE id = ?', [req.user.id]);
    if (!user) return res.status(404).json({ error: 'Użytkownik nie istnieje' });

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Nieprawidłowe hasło konta' });
    }

    await run('DELETE FROM user_totp_devices WHERE user_id = ?', [user.id]);
    await run('DELETE FROM user_webauthn_credentials WHERE user_id = ?', [user.id]);
    await run('DELETE FROM user_auth_challenges WHERE user_id = ?', [user.id]);
    await run(
      'UPDATE users SET two_factor_enabled = 0, two_factor_secret = NULL, two_factor_backup_codes = NULL WHERE id = ?',
      [user.id]
    );

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, '2FA_DISABLED', 'Wyłączono uwierzytelnianie dwuskładnikowe 2FA i usunięto klucze Passkey', ?)",
      [user.id, user.username, ip]
    );

    res.json({ success: true, message: 'Uwierzytelnianie dwuskładnikowe 2FA (wraz z kluczami Passkey) zostało wyłączone' });
  } catch (error) {
    console.error('Błąd wyłączania 2FA:', error);
    res.status(500).json({ error: 'Błąd podczas wyłączania 2FA' });
  }
});

// Ponowne wygenerowanie kodów ratunkowych
router.post('/backup-codes/regenerate', authenticateToken, async (req, res) => {
  try {
    const { password } = req.body || {};
    if (typeof password !== 'string' || !password) {
      return res.status(400).json({ error: 'Podaj hasło konta, aby wygenerować nowe kody ratunkowe' });
    }

    const user = await get('SELECT id, password, two_factor_enabled FROM users WHERE id = ?', [req.user.id]);
    if (!user || !user.two_factor_enabled) {
      return res.status(400).json({ error: '2FA nie jest aktywne dla tego konta' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Nieprawidłowe hasło konta' });
    }

    const rawBackupCodes = generateBackupCodes();
    const backupCodesHashed = await Promise.all(
      rawBackupCodes.map(async (c) => {
        const hash = await bcrypt.hash(c, 10);
        return { hash, used: false, prefix: c.slice(0, 4) };
      })
    );

    await run('UPDATE users SET two_factor_backup_codes = ? WHERE id = ?', [JSON.stringify(backupCodesHashed), user.id]);

    res.json({
      success: true,
      backupCodes: rawBackupCodes
    });
  } catch (error) {
    console.error('Błąd regeneracji kodów ratunkowych:', error);
    res.status(500).json({ error: 'Błąd podczas generowania kodów ratunkowych' });
  }
});

// ==============================================================================
// 3. FIDO2 / WEBAUTHN / PASSKEYS — REJESTRACJA I ZARZĄDZANIE KLUCZAMI
// ==============================================================================

// Krok 1: Generowanie opcji rejestracji nowego klucza Passkey
router.post('/webauthn/register-options', authenticateToken, async (req, res) => {
  try {
    await cleanExpiredChallenges();
    const user = await get('SELECT id, username, name FROM users WHERE id = ?', [req.user.id]);
    if (!user) return res.status(404).json({ error: 'Użytkownik nie istnieje' });

    const existingKeys = await query(
      'SELECT credential_id, transports FROM user_webauthn_credentials WHERE user_id = ?',
      [user.id]
    );
    const rpID = getRpId(req);

    const options = await generateRegistrationOptions({
      rpName: 'Roger RACS 4',
      rpID,
      userID: new TextEncoder().encode(`roger_user_${user.id}`),
      userName: user.username,
      userDisplayName: user.name || user.username,
      attestationType: 'none',
      excludeCredentials: existingKeys.map(k => ({
        id: k.credential_id,
        transports: parseTransports(k.transports)
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'preferred'
      }
    });

    await run("DELETE FROM user_auth_challenges WHERE user_id = ? AND type = 'webauthn_reg'", [user.id]);
    await run(
      "INSERT INTO user_auth_challenges (user_id, challenge, type, expires_at) VALUES (?, ?, 'webauthn_reg', datetime('now', '+5 minutes'))",
      [user.id, options.challenge]
    );

    res.json(options);
  } catch (error) {
    console.error('Błąd generowania opcji rejestracji Passkey:', error);
    res.status(500).json({ error: 'Błąd podczas inicjalizacji rejestracji klucza Passkey' });
  }
});

// Krok 2: Weryfikacja i zapis nowego klucza Passkey
router.post('/webauthn/register-verify', authenticateToken, async (req, res) => {
  try {
    const { response, deviceName } = req.body || {};
    if (!response || typeof response !== 'object') {
      return res.status(400).json({ error: 'Brak danych odpowiedzi klucza Passkey' });
    }

    const challengeRow = await get(
      "SELECT * FROM user_auth_challenges WHERE user_id = ? AND type = 'webauthn_reg' AND datetime(expires_at) > datetime('now') ORDER BY id DESC LIMIT 1",
      [req.user.id]
    );
    if (!challengeRow) {
      return res.status(400).json({ error: 'Sesja rejestracji klucza wygasła. Spróbuj ponownie.' });
    }

    const rpID = getRpId(req);
    const expectedOrigins = getExpectedOrigins(req);

    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: expectedOrigins,
        expectedRPID: rpID,
        requireUserVerification: false
      });
    } catch (verifyErr) {
      return res.status(400).json({ error: verifyErr.message || 'Weryfikacja klucza Passkey nie powiodła się' });
    }

    if (!verification.verified || !verification.registrationInfo) {
      return res.status(400).json({ error: 'Weryfikacja klucza Passkey nie powiodła się' });
    }

    const { credential } = verification.registrationInfo;
    const credentialID = credential.id;
    const publicKeyBase64 = Buffer.from(credential.publicKey).toString('base64url');
    const counter = credential.counter || 0;
    const transports = Array.isArray(response.response?.transports)
      ? JSON.stringify(response.response.transports)
      : null;
    const nameToSave = cleanDeviceName(deviceName, 'Klucz Passkey');

    const existingCred = await get(
      'SELECT id FROM user_webauthn_credentials WHERE credential_id = ?',
      [credentialID]
    );
    if (existingCred) {
      return res.status(409).json({ error: 'Ten klucz Passkey jest już zarejestrowany w systemie.' });
    }

    await run(
      `INSERT INTO user_webauthn_credentials (user_id, credential_id, public_key, counter, device_name, transports, created_at)
       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [req.user.id, credentialID, publicKeyBase64, counter, nameToSave, transports]
    );

    await run('DELETE FROM user_auth_challenges WHERE id = ?', [challengeRow.id]);

    const rawBackupCodes = await ensureBackupCodes(req.user.id);
    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');

    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'PASSKEY_ADDED', ?, ?)",
      [req.user.id, req.user.username, `Dodano klucz Passkey / FIDO2: "${nameToSave}"`, ip]
    );

    res.json({
      success: true,
      message: `Klucz Passkey "${nameToSave}" został pomyślnie zarejestrowany`,
      credentialId: credentialID,
      backupCodes: rawBackupCodes
    });
  } catch (error) {
    console.error('Błąd weryfikacji rejestracji Passkey:', error);
    res.status(500).json({ error: 'Błąd podczas weryfikacji klucza Passkey' });
  }
});

// Usunięcie zarejestrowanego klucza Passkey
router.delete('/webauthn/keys/:id', authenticateToken, async (req, res) => {
  try {
    const keyId = parseInt(req.params.id, 10);
    if (!Number.isInteger(keyId) || keyId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID klucza' });
    }

    const key = await get(
      'SELECT * FROM user_webauthn_credentials WHERE id = ? AND user_id = ?',
      [keyId, req.user.id]
    );
    if (!key) {
      return res.status(404).json({ error: 'Klucz nie istnieje lub brak uprawnień' });
    }

    await run('DELETE FROM user_webauthn_credentials WHERE id = ?', [keyId]);

    const remainingKeys = await query('SELECT id FROM user_webauthn_credentials WHERE user_id = ?', [req.user.id]);
    const remainingTotp = await query('SELECT id FROM user_totp_devices WHERE user_id = ?', [req.user.id]);
    const userRow = await get('SELECT two_factor_secret FROM users WHERE id = ?', [req.user.id]);
    const stillHas2FA = remainingKeys.length > 0 || remainingTotp.length > 0 || Boolean(userRow?.two_factor_secret);

    if (!stillHas2FA) {
      await run(
        'UPDATE users SET two_factor_enabled = 0, two_factor_secret = NULL, two_factor_backup_codes = NULL WHERE id = ?',
        [req.user.id]
      );
    }

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'PASSKEY_REMOVED', ?, ?)",
      [req.user.id, req.user.username, `Usunięto klucz Passkey / FIDO2: "${key.device_name}"`, ip]
    );

    res.json({
      success: true,
      message: `Klucz "${key.device_name}" został usunięty`,
      twoFactorEnabled: stillHas2FA
    });
  } catch (error) {
    console.error('Błąd usuwania klucza Passkey:', error);
    res.status(500).json({ error: 'Błąd podczas usuwania klucza Passkey' });
  }
});

// ==============================================================================
// 4. WERYFIKACJA 2FA PODCZAS LOGOWANIA (TOTP / KOD RATUNKOWY)
// ==============================================================================
router.post('/verify-login', twoFactorRateLimiter, async (req, res) => {
  try {
    const { tempToken, code } = req.body || {};
    if (!tempToken || !code) {
      return res.status(400).json({ error: 'Wymagany token sesji oraz kod weryfikacyjny' });
    }

    let decoded;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
      if (!decoded || !decoded.is2faTemp || !decoded.userId) {
        return res.status(401).json({ error: 'Nieprawidłowy token sesji 2FA' });
      }
    } catch (_) {
      return res.status(401).json({ error: 'Sesja logowania wygasła. Zaloguj się ponownie.' });
    }

    cleanupReplayCaches();
    if (usedTempTokens.has(tempToken)) {
      return res.status(401).json({ error: 'Sesja weryfikacji 2FA została już wykorzystana. Zaloguj się ponownie.' });
    }

    const user = await get('SELECT * FROM users WHERE id = ?', [decoded.userId]);
    if (!user) {
      return res.status(401).json({ error: 'Użytkownik nie istnieje' });
    }

    const now = new Date();
    if (user.blocked_until && new Date(user.blocked_until) > now) {
      const waitMinutes = Math.ceil((new Date(user.blocked_until) - now) / 60000);
      return res.status(429).json({
        error: `Konto jest tymczasowo zablokowane z powodu zbyt wielu nieudanych prób. Spróbuj ponownie za ${waitMinutes} min.`
      });
    }

    const cleanCode = String(code).trim().replace(/\s/g, '').toUpperCase();
    let isCodeValid = false;
    let isBackupCodeUsed = false;
    let matchedDeviceId = null;

    // 1. Sprawdzenie 6-cyfrowego kodu TOTP (z ochroną anti-replay)
    if (/^\d{6}$/.test(cleanCode)) {
      const replayKey = `${user.id}:${cleanCode}`;
      if (usedTotpCodes.has(replayKey)) {
        return res.status(400).json({ error: 'Ten kod TOTP został już przed chwilą wykorzystany. Poczekaj na wygenerowanie nowego kodu.' });
      }

      const devices = await query('SELECT id, secret, device_name FROM user_totp_devices WHERE user_id = ?', [user.id]);
      for (const dev of devices) {
        if (dev.secret) {
          const verification = verifySync({
            secret: dev.secret,
            token: cleanCode,
            epochTolerance: 30
          });
          if (verification && verification.valid) {
            isCodeValid = true;
            matchedDeviceId = dev.id;
            usedTotpCodes.set(replayKey, Date.now() + 95 * 1000);
            await run('UPDATE user_totp_devices SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?', [dev.id]);
            break;
          }
        }
      }

      if (!isCodeValid && user.two_factor_secret) {
        const verification = verifySync({
          secret: user.two_factor_secret,
          token: cleanCode,
          epochTolerance: 30
        });
        if (verification && verification.valid) {
          isCodeValid = true;
          usedTotpCodes.set(replayKey, Date.now() + 95 * 1000);
        }
      }
    }

    // 2. Sprawdzenie kodu ratunkowego (z lub bez myślnika)
    if (!isCodeValid && user.two_factor_backup_codes) {
      try {
        const backupCodes = JSON.parse(user.two_factor_backup_codes);
        const formattedCode = cleanCode.includes('-')
          ? cleanCode
          : `${cleanCode.slice(0, 4)}-${cleanCode.slice(4)}`;
        if (Array.isArray(backupCodes)) {
          for (let i = 0; i < backupCodes.length; i++) {
            const entry = backupCodes[i];
            if (!entry.used && entry.hash) {
              const matches = await bcrypt.compare(formattedCode, entry.hash);
              if (matches) {
                isCodeValid = true;
                isBackupCodeUsed = true;
                backupCodes[i].used = true;
                backupCodes[i].usedAt = new Date().toISOString();
                await run('UPDATE users SET two_factor_backup_codes = ? WHERE id = ?', [JSON.stringify(backupCodes), user.id]);
                break;
              }
            }
          }
        }
      } catch (err) {
        console.error('Błąd weryfikacji kodu ratunkowego:', err);
      }
    }

    if (!isCodeValid) {
      const reasonLabel = /^\d{6}$/.test(cleanCode)
        ? 'Nieprawidłowy kod 2FA TOTP'
        : 'Nieprawidłowy lub zużyty kod ratunkowy 2FA';
      const lockError = await handleFailed2faAttempt(user, req, reasonLabel);
      if (lockError) {
        return res.status(lockError.status).json({ error: lockError.error });
      }
      return res.status(400).json({ error: 'Nieprawidłowy kod weryfikacyjny lub kod ratunkowy' });
    }

    usedTempTokens.set(tempToken, Date.now() + 6 * 60 * 1000);

    const details = isBackupCodeUsed
      ? 'Logowanie kodem ratunkowym 2FA'
      : `Logowanie TOTP (urządzenie #${matchedDeviceId || 'legacy'})`;
    const result = await issueFinalJwtAndLog(user, req, 'LOGIN_2FA', details);
    setSessionCookie(res, req, result.token, result.timeoutDays);

    res.json({
      success: true,
      user: result.user,
      usedBackupCode: isBackupCodeUsed
    });
  } catch (error) {
    console.error('Błąd podczas logowania 2FA:', error);
    res.status(500).json({ error: 'Błąd podczas weryfikacji 2FA' });
  }
});

// ==============================================================================
// 5. WERYFIKACJA 2FA KLUCZEM PASSKEY / FIDO2 (PO PODANIU HASŁA)
// ==============================================================================
router.post('/webauthn/auth-options', twoFactorRateLimiter, async (req, res) => {
  try {
    await cleanExpiredChallenges();
    const { tempToken } = req.body || {};
    if (!tempToken) {
      return res.status(400).json({ error: 'Wymagany token tymczasowy' });
    }

    let decoded;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
    } catch (_) {
      return res.status(401).json({ error: 'Sesja logowania wygasła. Zaloguj się ponownie.' });
    }

    if (!decoded || !decoded.is2faTemp || !decoded.userId) {
      return res.status(401).json({ error: 'Nieprawidłowy token weryfikacyjny 2FA' });
    }

    cleanupReplayCaches();
    if (usedTempTokens.has(tempToken)) {
      return res.status(401).json({ error: 'Sesja weryfikacji 2FA została już wykorzystana. Zaloguj się ponownie.' });
    }

    const user = await get('SELECT id, username, blocked_until FROM users WHERE id = ?', [decoded.userId]);
    if (!user) {
      return res.status(401).json({ error: 'Użytkownik nie istnieje' });
    }
    if (user.blocked_until && new Date(user.blocked_until) > new Date()) {
      return res.status(429).json({ error: 'Konto jest tymczasowo zablokowane z powodu zbyt wielu nieudanych prób.' });
    }

    const keys = await query('SELECT credential_id, transports FROM user_webauthn_credentials WHERE user_id = ?', [user.id]);
    if (keys.length === 0) {
      return res.status(400).json({ error: 'Brak zarejestrowanych kluczy Passkey dla tego konta' });
    }

    const options = await generateAuthenticationOptions({
      rpID: getRpId(req),
      allowCredentials: keys.map(k => ({
        id: k.credential_id,
        transports: parseTransports(k.transports)
      })),
      userVerification: 'preferred'
    });

    await run(
      "INSERT INTO user_auth_challenges (user_id, challenge, type, temp_token, expires_at) VALUES (?, ?, 'webauthn_auth', ?, datetime('now', '+5 minutes'))",
      [user.id, options.challenge, tempToken]
    );

    res.json(options);
  } catch (error) {
    console.error('Błąd generowania opcji 2FA Passkey:', error);
    res.status(500).json({ error: 'Błąd podczas inicjalizacji logowania kluczem Passkey' });
  }
});

router.post('/webauthn/auth-verify', twoFactorRateLimiter, async (req, res) => {
  try {
    const { tempToken, response } = req.body || {};
    if (!tempToken || !response || typeof response !== 'object') {
      return res.status(400).json({ error: 'Wymagany token tymczasowy i odpowiedź klucza' });
    }

    let decoded;
    try {
      decoded = jwt.verify(tempToken, JWT_SECRET);
    } catch (_) {
      return res.status(401).json({ error: 'Sesja logowania wygasła. Zaloguj się ponownie.' });
    }

    if (!decoded || !decoded.is2faTemp || !decoded.userId) {
      return res.status(401).json({ error: 'Nieprawidłowy token weryfikacyjny 2FA' });
    }

    cleanupReplayCaches();
    if (usedTempTokens.has(tempToken)) {
      return res.status(401).json({ error: 'Sesja weryfikacji 2FA została już wykorzystana. Zaloguj się ponownie.' });
    }

    const user = await get('SELECT * FROM users WHERE id = ?', [decoded.userId]);
    if (!user) {
      return res.status(401).json({ error: 'Użytkownik nie istnieje' });
    }

    const now = new Date();
    if (user.blocked_until && new Date(user.blocked_until) > now) {
      const waitMinutes = Math.ceil((new Date(user.blocked_until) - now) / 60000);
      return res.status(429).json({
        error: `Konto jest tymczasowo zablokowane. Spróbuj ponownie za ${waitMinutes} min.`
      });
    }

    const challengeRow = await get(
      "SELECT * FROM user_auth_challenges WHERE user_id = ? AND type = 'webauthn_auth' AND temp_token = ? AND datetime(expires_at) > datetime('now') ORDER BY id DESC LIMIT 1",
      [user.id, tempToken]
    );
    if (!challengeRow) {
      return res.status(400).json({ error: 'Sesja uwierzytelniania Passkey wygasła. Spróbuj ponownie.' });
    }

    const dbKey = await get(
      'SELECT * FROM user_webauthn_credentials WHERE credential_id = ? AND user_id = ?',
      [response.id, user.id]
    );
    if (!dbKey) {
      const lockError = await handleFailed2faAttempt(user, req, 'Nierozpoznany klucz Passkey w kroku 2FA');
      if (lockError) return res.status(lockError.status).json({ error: lockError.error });
      return res.status(400).json({ error: 'Nierozpoznany klucz bezpieczeństwa' });
    }

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: getExpectedOrigins(req),
        expectedRPID: getRpId(req),
        credential: {
          id: dbKey.credential_id,
          publicKey: Buffer.from(dbKey.public_key, 'base64url'),
          counter: dbKey.counter || 0
        },
        requireUserVerification: false
      });
    } catch (verifyErr) {
      const lockError = await handleFailed2faAttempt(user, req, 'Błąd weryfikacji podpisu klucza Passkey (2FA)');
      if (lockError) return res.status(lockError.status).json({ error: lockError.error });
      return res.status(400).json({ error: verifyErr.message || 'Nieprawidłowy podpis klucza bezpieczeństwa' });
    }

    if (!verification.verified || !verification.authenticationInfo) {
      const lockError = await handleFailed2faAttempt(user, req, 'Nieprawidłowy podpis klucza Passkey (2FA)');
      if (lockError) return res.status(lockError.status).json({ error: lockError.error });
      return res.status(400).json({ error: 'Nieprawidłowy podpis klucza bezpieczeństwa' });
    }

    await run(
      'UPDATE user_webauthn_credentials SET counter = ?, last_used_at = CURRENT_TIMESTAMP WHERE id = ?',
      [verification.authenticationInfo.newCounter, dbKey.id]
    );
    await run('DELETE FROM user_auth_challenges WHERE id = ?', [challengeRow.id]);
    cleanupReplayCaches();
    usedTempTokens.set(tempToken, Date.now() + 6 * 60 * 1000);

    const result = await issueFinalJwtAndLog(
      user,
      req,
      'LOGIN_2FA',
      `Logowanie 2FA kluczem Passkey ("${dbKey.device_name}")`
    );
    setSessionCookie(res, req, result.token, result.timeoutDays);

    res.json({
      success: true,
      user: result.user
    });
  } catch (error) {
    console.error('Błąd weryfikacji 2FA Passkey:', error);
    res.status(500).json({ error: 'Błąd podczas weryfikacji klucza Passkey' });
  }
});

// ==============================================================================
// 6. BEZHASŁOWE LOGOWANIE KLUCZEM PASSKEY (DISCOVERABLE LUB Z LOGINEM)
// ==============================================================================
router.post('/webauthn/login-options', passkeyLoginRateLimiter, async (req, res) => {
  try {
    await cleanExpiredChallenges();
    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
    let allowCredentials;

    // Jeśli podano login, ogranicz listę kluczy tylko gdy użytkownik faktycznie ma Passkey
    // (w przeciwnym razie tryb discoverable — bez ujawniania czy login istnieje w bazie)
    if (rawUsername) {
      const user = await get('SELECT id FROM users WHERE username = ?', [rawUsername]);
      if (user) {
        const keys = await query(
          'SELECT credential_id, transports FROM user_webauthn_credentials WHERE user_id = ?',
          [user.id]
        );
        if (keys.length > 0) {
          allowCredentials = keys.map(k => ({
            id: k.credential_id,
            transports: parseTransports(k.transports)
          }));
        }
      }
    }

    const options = await generateAuthenticationOptions({
      rpID: getRpId(req),
      userVerification: 'preferred',
      ...(allowCredentials ? { allowCredentials } : {})
    });

    const challengeId = crypto.randomBytes(24).toString('hex');
    await run(
      "INSERT INTO user_auth_challenges (user_id, challenge, type, temp_token, expires_at) VALUES (NULL, ?, 'webauthn_login', ?, datetime('now', '+5 minutes'))",
      [options.challenge, challengeId]
    );

    res.json({ ...options, challengeId });
  } catch (error) {
    console.error('Błąd generowania opcji logowania Passkey:', error);
    res.status(500).json({ error: 'Błąd podczas inicjalizacji logowania Passkey' });
  }
});

router.post('/webauthn/login-verify', passkeyLoginRateLimiter, async (req, res) => {
  try {
    const { challengeId, response } = req.body || {};
    if (!challengeId || typeof challengeId !== 'string' || !response || typeof response !== 'object' || !response.id) {
      return res.status(400).json({ error: 'Brak danych wyzwania lub odpowiedzi klucza Passkey' });
    }

    const challengeRow = await get(
      "SELECT * FROM user_auth_challenges WHERE type = 'webauthn_login' AND temp_token = ? AND datetime(expires_at) > datetime('now') ORDER BY id DESC LIMIT 1",
      [challengeId]
    );
    if (!challengeRow) {
      return res.status(401).json({ error: 'Sesja logowania Passkey wygasła lub została już wykorzystana. Spróbuj ponownie.' });
    }

    // Jednorazowe użycie challenge — usuń natychmiast
    await run('DELETE FROM user_auth_challenges WHERE id = ?', [challengeRow.id]);

    const dbKey = await get(
      'SELECT * FROM user_webauthn_credentials WHERE credential_id = ?',
      [response.id]
    );
    if (!dbKey) {
      const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
      await run(
        "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (NULL, 'unknown', 'LOGIN_FAILED', 'Nieudane logowanie Passkey (nierozpoznany klucz)', ?)",
        [ip]
      ).catch(() => {});
      return res.status(401).json({ error: 'Nie rozpoznano klucza Passkey lub konto nie istnieje.' });
    }

    const user = await get('SELECT * FROM users WHERE id = ?', [dbKey.user_id]);
    if (!user) {
      return res.status(401).json({ error: 'Nie rozpoznano klucza Passkey lub konto nie istnieje.' });
    }

    const now = new Date();
    if (user.blocked_until && new Date(user.blocked_until) > now) {
      const waitMinutes = Math.ceil((new Date(user.blocked_until) - now) / 60000);
      return res.status(429).json({
        error: `Konto jest tymczasowo zablokowane z powodu zbyt wielu nieudanych prób. Spróbuj ponownie za ${waitMinutes} min.`
      });
    }

    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challengeRow.challenge,
        expectedOrigin: getExpectedOrigins(req),
        expectedRPID: getRpId(req),
        credential: {
          id: dbKey.credential_id,
          publicKey: Buffer.from(dbKey.public_key, 'base64url'),
          counter: dbKey.counter || 0
        },
        requireUserVerification: false
      });
    } catch (verifyErr) {
      const lockError = await handleFailed2faAttempt(user, req, 'Nieudana weryfikacja logowania Passkey');
      if (lockError) return res.status(lockError.status).json({ error: lockError.error });
      return res.status(401).json({ error: verifyErr.message || 'Nieprawidłowy podpis klucza Passkey' });
    }

    if (!verification.verified || !verification.authenticationInfo) {
      const lockError = await handleFailed2faAttempt(user, req, 'Nieudana weryfikacja logowania Passkey');
      if (lockError) return res.status(lockError.status).json({ error: lockError.error });
      return res.status(401).json({ error: 'Nieprawidłowy podpis klucza Passkey' });
    }

    await run(
      'UPDATE user_webauthn_credentials SET counter = ?, last_used_at = CURRENT_TIMESTAMP WHERE id = ?',
      [verification.authenticationInfo.newCounter, dbKey.id]
    );

    const result = await issueFinalJwtAndLog(
      user,
      req,
      'LOGIN_PASSKEY',
      `Logowanie bezhasłowe Passkey ("${dbKey.device_name}")`
    );
    setSessionCookie(res, req, result.token, result.timeoutDays);

    res.json({
      success: true,
      user: result.user
    });
  } catch (error) {
    console.error('Błąd weryfikacji logowania Passkey:', error);
    res.status(500).json({ error: 'Błąd podczas weryfikacji logowania Passkey' });
  }
});

// ==============================================================================
// 7. RESET 2FA I PASSKEY DLA UŻYTKOWNIKA PRZEZ ADMINISTRATORA
// ==============================================================================
router.post('/admin/reset-user-2fa', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const targetUserId = parseInt(req.body?.targetUserId || req.body?.userId, 10);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
      return res.status(400).json({ error: 'Wymagane poprawne ID docelowego użytkownika' });
    }

    const targetUser = await get('SELECT id, username FROM users WHERE id = ?', [targetUserId]);
    if (!targetUser) {
      return res.status(404).json({ error: 'Użytkownik nie istnieje' });
    }

    await run('DELETE FROM user_totp_devices WHERE user_id = ?', [targetUserId]);
    await run('DELETE FROM user_webauthn_credentials WHERE user_id = ?', [targetUserId]);
    await run('DELETE FROM user_auth_challenges WHERE user_id = ?', [targetUserId]);
    await run(
      'UPDATE users SET two_factor_enabled = 0, two_factor_secret = NULL, two_factor_backup_codes = NULL, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?',
      [targetUserId]
    );

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'ADMIN_RESET_2FA', ?, ?)",
      [req.user.id, req.user.username, `Zresetowano 2FA (TOTP i Passkey) oraz unieważniono sesje dla użytkownika ${targetUser.username}`, ip]
    );

    res.json({ success: true, message: `Uwierzytelnianie 2FA i klucze Passkey dla użytkownika ${targetUser.username} zostały wyzerowane` });
  } catch (error) {
    console.error('Błąd resetowania 2FA:', error);
    res.status(500).json({ error: 'Błąd podczas resetowania 2FA' });
  }
});

export default router;
