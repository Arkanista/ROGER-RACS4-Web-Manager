import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { run, get, query, getSetting } from './db.js';
import {
  resolveUserPermissions,
  serializePermissionsForDb,
  getDefaultPermissionsForRole,
  permissionsEqual,
  countEnabledPermissions,
  ALL_PERMISSION_KEYS
} from './permissions.js';

// Słuchacze unieważnienia sesji (np. zamykanie aktywnych połączeń SSE po zmianie uprawnień/roli/hasła)
const sessionRevocationListeners = new Set();

export function registerSessionRevocationListener(fn) {
  if (typeof fn === 'function') sessionRevocationListeners.add(fn);
  return () => sessionRevocationListeners.delete(fn);
}

export function notifySessionRevoked(userId) {
  const numId = Number(userId);
  if (!Number.isFinite(numId)) return;
  for (const fn of sessionRevocationListeners) {
    try { fn(numId); } catch (_) {}
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveJwtSecret() {
  const envSecret = String(process.env.JWT_SECRET || '').trim();
  if (envSecret.length >= 32) {
    return envSecret;
  }
  const dataDir = path.join(__dirname, 'data');
  const secretFile = path.join(dataDir, '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const fileSecret = fs.readFileSync(secretFile, 'utf8').trim();
      if (fileSecret.length >= 32) {
        return fileSecret;
      }
    }
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const generated = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch (err) {
    console.warn('[AUTH] Nie udało się zapisać trwałego .jwt_secret, używam klucza tymczasowego:', err.message);
    return crypto.randomBytes(48).toString('hex');
  }
}

const router = express.Router();
export const JWT_SECRET = resolveJwtSecret();
export const COOKIE_NAME = 'roger_session';

function parseCookies(cookieHeader) {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of String(cookieHeader).split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawVal);
    } catch (_) {
      cookies[key] = rawVal;
    }
  }
  return cookies;
}

function isLocalHttpRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || (req.secure ? 'https' : 'http'))
    .split(',')[0]
    .trim()
    .toLowerCase();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .split(':')[0]
    .toLowerCase();
  return proto !== 'https' && (host === 'localhost' || host === '127.0.0.1');
}

export async function getSessionTimeoutDays() {
  try {
    const raw = await getSetting('session_timeout_days', '7');
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return 7;
    return Math.min(Math.max(parsed, 1), 90);
  } catch (_) {
    return 7;
  }
}

export function sanitizeAvatarUrl(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') {
    return null;
  }
  const str = String(raw).trim();
  if (str.length > 500) {
    return { invalid: true };
  }
  if (/^\/uploads\/avatars\/[a-zA-Z0-9._-]+$/.test(str)) {
    return str;
  }
  try {
    const parsed = new URL(str);
    if (parsed.protocol === 'https:' && parsed.hostname === 'api.dicebear.com') {
      return parsed.toString();
    }
  } catch (_) {}
  return { invalid: true };
}

export function setSessionCookie(res, req, token, timeoutDays = 7) {
  const days = Math.min(Math.max(parseInt(timeoutDays, 10) || 7, 1), 90);
  const securePart = isLocalHttpRequest(req) ? '' : '; Secure';
  const cookieStr = `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${days * 24 * 60 * 60}${securePart}`;
  res.append('Set-Cookie', cookieStr);
}

export function clearSessionCookie(res, req) {
  const securePart = isLocalHttpRequest(req) ? '' : '; Secure';
  const cookieStr = `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${securePart}`;
  res.append('Set-Cookie', cookieStr);
}

export const cleanIp = (ip) => {
  if (!ip) return '';
  let str = String(ip).trim();
  if (str.includes(',')) {
    str = str.split(',')[0].trim();
  }
  str = str.replace(/^::ffff:/i, '');
  if (str === '::1' || str === '127.0.0.1') {
    return '127.0.0.1';
  }
  return str;
};

// Rate limiter oparty na IP dla endpointów logowania i 2FA (ochrona brute-force)
const ipAttempts = new Map(); // `${scope}:${ip}` -> { count, resetTime }

export const clearIpRateLimit = (req, scope = 'login') => {
  const ip = cleanIp(req?.ip || req?.socket?.remoteAddress || '');
  if (ip) ipAttempts.delete(`${scope}:${ip}`);
};

export const authIpRateLimiter = (maxAttempts = 20, windowMs = 5 * 60 * 1000, scope = 'login') => {
  return (req, res, next) => {
    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '') || 'unknown';
    const rateKey = `${scope}:${ip}`;
    const now = Date.now();
    const entry = ipAttempts.get(rateKey);

    if (entry && entry.resetTime > now) {
      if (entry.count >= maxAttempts) {
        const remainingSec = Math.ceil((entry.resetTime - now) / 1000);
        return res.status(429).json({
          error: `Zbyt wiele prób z tego adresu IP. Spróbuj ponownie za ${remainingSec} s.`
        });
      }
      entry.count += 1;
    } else {
      ipAttempts.set(rateKey, {
        count: 1,
        resetTime: now + windowMs
      });
    }

    if (ipAttempts.size > 5000) {
      for (const [k, v] of ipAttempts.entries()) {
        if (v.resetTime <= now) ipAttempts.delete(k);
      }
    }

    next();
  };
};

// Middleware uwierzytelniania JWT z ochroną przed obejściem 2FA i obsługą unieważniania sesji
export const authenticateToken = async (req, res, next) => {
  const cookies = parseCookies(req.headers['cookie']);
  let token = cookies[COOKIE_NAME] || null;

  if (!token) {
    const authHeader = req.headers['authorization'];
    token = authHeader && authHeader.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ error: 'Brak tokenu autoryzacji', sessionExpired: true });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch (err) {
    return res.status(401).json({ error: 'Nieprawidłowy lub wygasły token sesji', sessionExpired: true });
  }

  // Odrzuć tokeny tymczasowe 2FA (nie mogą mieć dostępu do API)
  if (!decoded || decoded.is2faTemp || !decoded.id) {
    return res.status(401).json({ error: 'Token tymczasowy 2FA nie uprawnia do dostępu do zasobów API', sessionExpired: true });
  }

  try {
    const dbUser = await get(
      'SELECT id, username, name, role, avatar, permissions, COALESCE(token_version, 0) as token_version, blocked_until FROM users WHERE id = ?',
      [decoded.id]
    );

    if (!dbUser) {
      return res.status(401).json({ error: 'Konto użytkownika nie istnieje', sessionExpired: true });
    }

    if (dbUser.blocked_until && new Date(dbUser.blocked_until) > new Date()) {
      return res.status(401).json({ error: 'Konto użytkownika jest tymczasowo zablokowane', sessionExpired: true });
    }

    if (Number(decoded.tv ?? 0) !== Number(dbUser.token_version || 0)) {
      return res.status(401).json({ error: 'Sesja została unieważniona po zmianie ustawień bezpieczeństwa. Zaloguj się ponownie.', sessionExpired: true });
    }

    req.user = {
      id: dbUser.id,
      username: dbUser.username,
      name: dbUser.name,
      role: dbUser.role,
      avatar: dbUser.avatar || null,
      permissions: resolveUserPermissions(dbUser.role, dbUser.permissions),
      token_version: Number(dbUser.token_version || 0)
    };
    next();
  } catch (dbErr) {
    console.error('[AUTH DB ERROR]', dbErr.message);
    return res.status(500).json({ error: 'Błąd weryfikacji sesji użytkownika' });
  }
};

// Middleware uprawnień / ról (zwraca 403 bez wylogowania użytkownika)
export const requireRole = (allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Brak uprawnień do wykonania tej operacji' });
    }
    next();
  };
};

// ==============================================================================
// 1. LOGOWANIE HASŁEM
// ==============================================================================
router.post('/login', authIpRateLimiter(20, 5 * 60 * 1000, 'login'), async (req, res) => {
  try {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
      return res.status(400).json({ error: 'Podaj login i hasło' });
    }

    const cleanLogin = username.trim().toLowerCase();
    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');

    const user = await get('SELECT * FROM users WHERE username = ?', [cleanLogin]);
    if (!user) {
      await run(
        "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (NULL, ?, 'LOGIN_FAILED', 'Nieudana próba logowania (nieznany login)', ?)",
        [cleanLogin.slice(0, 50), ip]
      ).catch(() => {});
      return res.status(401).json({ error: 'Nieprawidłowy login lub hasło' });
    }

    // Sprawdzenie tymczasowej blokady konta
    const now = new Date();
    let expiredBlockCleared = false;
    if (user.blocked_until) {
      const blockTime = new Date(user.blocked_until);
      if (blockTime > now) {
        const waitMinutes = Math.ceil((blockTime - now) / 60000);
        await run(
          "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'LOGIN_FAILED', ?, ?)",
          [user.id, user.username, `Próba logowania na zablokowane konto (pozostało ${waitMinutes} min)`, ip]
        ).catch(() => {});
        return res.status(429).json({
          error: `Konto jest tymczasowo zablokowane z powodu zbyt wielu nieudanych prób. Spróbuj ponownie za ${waitMinutes} min.`
        });
      }
      expiredBlockCleared = true;
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      const baseAttempts = expiredBlockCleared ? 0 : (user.failed_login_attempts || 0);
      const newAttempts = baseAttempts + 1;

      if (newAttempts >= 5) {
        const blockedUntil = new Date(now.getTime() + 15 * 60 * 1000).toISOString();
        await run(
          'UPDATE users SET failed_login_attempts = ?, blocked_until = ? WHERE id = ?',
          [newAttempts, blockedUntil, user.id]
        );
        await run(
          "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'LOGIN_FAILED', ?, ?)",
          [user.id, user.username, `Nieprawidłowe hasło — konto zablokowane na 15 min (próba ${newAttempts}/5)`, ip]
        ).catch(() => {});
        return res.status(429).json({
          error: 'Zbyt wiele nieudanych prób logowania. Konto zostało zablokowane na 15 minut.'
        });
      }

      await run(
        'UPDATE users SET failed_login_attempts = ?, blocked_until = NULL WHERE id = ?',
        [newAttempts, user.id]
      );
      await run(
        "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'LOGIN_FAILED', ?, ?)",
        [user.id, user.username, `Nieprawidłowe hasło (próba ${newAttempts}/5)`, ip]
      ).catch(() => {});
      return res.status(401).json({
        error: `Nieprawidłowy login lub hasło. Pozostało prób: ${5 - newAttempts}.`
      });
    }

    // Sprawdzenie faktycznie skonfigurowanych metod 2FA (TOTP oraz Passkey/WebAuthn)
    const totpDevices = await query('SELECT id FROM user_totp_devices WHERE user_id = ?', [user.id]);
    const webauthnKeys = await query('SELECT id FROM user_webauthn_credentials WHERE user_id = ?', [user.id]);
    const hasTotp = totpDevices.length > 0 || Boolean(user.two_factor_secret);
    const hasWebAuthn = webauthnKeys.length > 0;
    const hasActive2FA = Boolean(user.two_factor_enabled === 1 && (hasTotp || hasWebAuthn));

    if (hasActive2FA) {
      const tempToken = jwt.sign(
        { userId: user.id, is2faTemp: true },
        JWT_SECRET,
        { expiresIn: '5m' }
      );

      return res.json({
        requires2FA: true,
        tempToken,
        methods: {
          totp: hasTotp,
          webauthn: hasWebAuthn
        },
        user: {
          id: user.id,
          username: user.username,
          name: user.name,
          role: user.role,
          avatar: user.avatar || null,
          permissions: resolveUserPermissions(user.role, user.permissions)
        }
      });
    }

    // Aktualizacja daty ostatniego logowania i wyzerowanie licznika błędów
    await run(
      'UPDATE users SET failed_login_attempts = 0, blocked_until = NULL, last_login = CURRENT_TIMESTAMP WHERE id = ?',
      [user.id]
    );
    clearIpRateLimit(req, 'login');

    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'LOGIN', 'Logowanie do panelu Roger', ?)",
      [user.id, user.username, ip]
    );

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

    setSessionCookie(res, req, token, timeoutDays);
    res.json({
      user: tokenPayload
    });
  } catch (err) {
    console.error('[AUTH ERROR]', err);
    res.status(500).json({ error: 'Błąd serwera podczas logowania' });
  }
});

// Wylogowanie (czyszczenie ciasteczka sesyjnego HttpOnly)
router.post('/logout', (req, res) => {
  clearSessionCookie(res, req);
  res.json({ success: true });
});

// ==============================================================================
// 2. PROFIL ZALOGOWANEGO UŻYTKOWNIKA
// ==============================================================================
router.get('/me', authenticateToken, async (req, res) => {
  try {
    const user = await get(
      `SELECT id, username, name, role, avatar, permissions, last_login, created_at,
              COALESCE(two_factor_enabled, 0) as two_factor_enabled,
              two_factor_secret,
              (SELECT COUNT(*) FROM user_totp_devices WHERE user_id = users.id) as totp_devices_count,
              (SELECT COUNT(*) FROM user_webauthn_credentials WHERE user_id = users.id) as webauthn_keys_count
       FROM users WHERE id = ?`,
      [req.user.id]
    );
    if (!user) return res.status(404).json({ error: 'Użytkownik nie istnieje' });

    const hasActive2FA = Boolean(
      Number(user.two_factor_enabled) === 1 &&
      (Number(user.totp_devices_count) > 0 || Boolean(user.two_factor_secret) || Number(user.webauthn_keys_count) > 0)
    );
    delete user.two_factor_secret;
    user.two_factor_enabled = hasActive2FA ? 1 : 0;
    user.permissions = resolveUserPermissions(user.role, user.permissions);

    res.json(user);
  } catch (err) {
    res.status(500).json({ error: 'Błąd pobierania profilu' });
  }
});

// Aktualizacja własnego awatara profilu
router.put('/me/avatar', authenticateToken, async (req, res) => {
  try {
    const cleanAvatar = sanitizeAvatarUrl(req.body?.avatar);
    if (cleanAvatar && typeof cleanAvatar === 'object' && cleanAvatar.invalid) {
      return res.status(400).json({ error: 'Nieprawidłowy adres lub format awatara.' });
    }

    await run('UPDATE users SET avatar = ? WHERE id = ?', [cleanAvatar, req.user.id]);
    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await run(
      "INSERT INTO activity_logs (user_id, username, action, details, ip) VALUES (?, ?, 'AVATAR_UPDATED', ?, ?)",
      [req.user.id, req.user.username, cleanAvatar ? 'Zaktualizowano awatar profilu' : 'Usunięto awatar profilu', ip]
    ).catch(() => {});

    res.json({ success: true, avatar: cleanAvatar });
  } catch (err) {
    console.error('[AUTH AVATAR ERROR]', err);
    res.status(500).json({ error: 'Błąd aktualizacji awatara' });
  }
});

// Zmiana hasła własnego konta (unieważnia pozostałe sesje i zwraca nowy token)
router.post('/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || newPassword.length < 6 || newPassword.length > 128) {
      return res.status(400).json({ error: 'Nowe hasło musi mieć od 6 do 128 znaków' });
    }

    const user = await get('SELECT id, username, name, role, password FROM users WHERE id = ?', [req.user.id]);
    if (!user) return res.status(404).json({ error: 'Użytkownik nie istnieje' });

    const match = await bcrypt.compare(currentPassword, user.password);
    if (!match) {
      return res.status(400).json({ error: 'Aktualne hasło jest niepoprawne' });
    }

    const hashed = await bcrypt.hash(newPassword, 10);
    await run(
      'UPDATE users SET password = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?',
      [hashed, req.user.id]
    );
    notifySessionRevoked(req.user.id);

    const updated = await get('SELECT COALESCE(token_version, 0) as token_version FROM users WHERE id = ?', [req.user.id]);
    const timeoutDays = await getSessionTimeoutDays();
    const refreshedToken = jwt.sign(
      {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
        tv: Number(updated?.token_version || 0)
      },
      JWT_SECRET,
      { expiresIn: `${timeoutDays}d` }
    );

    setSessionCookie(res, req, refreshedToken, timeoutDays);
    res.json({
      success: true,
      message: 'Hasło zostało pomyślnie zmienione'
    });
  } catch (err) {
    res.status(500).json({ error: 'Błąd zmiany hasła' });
  }
});

// ==============================================================================
// 3. ZARZĄDZANIE UŻYTKOWNIKAMI PANELU (TYLKO DLA ROLI ADMIN)
// ==============================================================================

// Lista użytkowników
router.get('/users', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const users = await query(`
      SELECT id, username, name, role, avatar, permissions, last_login, created_at,
             COALESCE(two_factor_enabled, 0) as two_factor_enabled,
             (SELECT COUNT(*) FROM user_totp_devices WHERE user_id = users.id) as totp_devices_count,
             (SELECT COUNT(*) FROM user_webauthn_credentials WHERE user_id = users.id) as webauthn_keys_count,
             CASE WHEN username = 'admin' OR id = 1 THEN 1 ELSE 0 END as is_system_account
      FROM users 
      ORDER BY id ASC
    `);
    const mapped = users.map((u) => {
      const resolved = resolveUserPermissions(u.role, u.permissions);
      return {
        ...u,
        permissions: resolved,
        has_custom_permissions: u.role !== 'ADMIN' && !permissionsEqual(resolved, getDefaultPermissionsForRole(u.role))
      };
    });
    res.json(mapped);
  } catch (err) {
    res.status(500).json({ error: 'Błąd pobierania listy użytkowników' });
  }
});

// Dodanie nowego użytkownika panelu
router.post('/users', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const { username, password, name, role, avatar, permissions } = req.body || {};
    if (!username || !password || !name) {
      return res.status(400).json({ error: 'Wypełnij wszystkie wymagane pola' });
    }

    const cleanAvatar = sanitizeAvatarUrl(avatar);
    if (cleanAvatar && typeof cleanAvatar === 'object' && cleanAvatar.invalid) {
      return res.status(400).json({ error: 'Nieprawidłowy adres lub format awatara.' });
    }

    const cleanUsername = String(username).trim().toLowerCase().slice(0, 50);
    if (!/^[a-z0-9_.-]+$/.test(cleanUsername)) {
      return res.status(400).json({ error: 'Login może zawierać wyłącznie litery, cyfry, kropki, myślniki i podkreślenia (bez spacji).' });
    }

    if (String(password).length < 6 || String(password).length > 128) {
      return res.status(400).json({ error: 'Hasło musi mieć od 6 do 128 znaków.' });
    }

    const cleanName = String(name).replace(/[<>]/g, '').trim().slice(0, 100);
    if (!cleanName) {
      return res.status(400).json({ error: 'Imię i nazwisko nie może być puste.' });
    }
    const validRole = ['ADMIN', 'OPERATOR', 'VIEWER'].includes(role) ? role : 'OPERATOR';
    const permissionsJson = validRole === 'ADMIN'
      ? null
      : (permissions !== undefined ? serializePermissionsForDb(validRole, permissions) : null);
    const resolvedPerms = resolveUserPermissions(validRole, permissionsJson);

    const existing = await get('SELECT id FROM users WHERE username = ?', [cleanUsername]);
    if (existing) {
      return res.status(400).json({ error: 'Użytkownik o takim loginie już istnieje' });
    }

    const hashed = await bcrypt.hash(String(password), 10);
    const result = await run(
      'INSERT INTO users (username, password, name, role, avatar, permissions) VALUES (?, ?, ?, ?, ?, ?)',
      [cleanUsername, hashed, cleanName, validRole, cleanAvatar, permissionsJson]
    );

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await run(
      "INSERT INTO activity_logs (user_id, username, action, target_id, details, ip) VALUES (?, ?, 'PANEL_USER_CREATED', ?, ?, ?)",
      [
        req.user.id,
        req.user.username,
        String(result.id),
        JSON.stringify({
          username: cleanUsername,
          role: validRole,
          enabledCount: countEnabledPermissions(resolvedPerms),
          totalCount: ALL_PERMISSION_KEYS.length,
          customPermissions: Boolean(permissionsJson)
        }),
        ip
      ]
    ).catch(() => {});

    res.json({
      success: true,
      id: result.id,
      permissions: resolvedPerms,
      message: 'Użytkownik utworzony'
    });
  } catch (err) {
    res.status(500).json({ error: 'Błąd tworzenia użytkownika' });
  }
});

// Edycja użytkownika
router.put('/users/:id', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID użytkownika' });
    }
    const { name, role, password, avatar, permissions } = req.body || {};

    const user = await get('SELECT id, username, role, avatar, permissions FROM users WHERE id = ?', [targetId]);
    if (!user) return res.status(404).json({ error: 'Użytkownik nie istnieje' });

    let nextAvatar = user.avatar || null;
    if (avatar !== undefined) {
      const cleanAvatar = sanitizeAvatarUrl(avatar);
      if (cleanAvatar && typeof cleanAvatar === 'object' && cleanAvatar.invalid) {
        return res.status(400).json({ error: 'Nieprawidłowy adres lub format awatara.' });
      }
      nextAvatar = cleanAvatar;
    }

    // Ochrona roli konta admin
    if ((user.username === 'admin' || user.id === 1) && role && role !== 'ADMIN') {
      return res.status(400).json({ error: 'Główne konto administratora musi zachować rolę ADMIN.' });
    }

    const cleanName = String(name || '').replace(/[<>]/g, '').trim().slice(0, 100);
    if (!cleanName) {
      return res.status(400).json({ error: 'Imię i nazwisko nie może być puste.' });
    }
    const validRole = ['ADMIN', 'OPERATOR', 'VIEWER'].includes(role) ? role : user.role;
    const roleChanged = validRole !== user.role;

    const prevResolved = resolveUserPermissions(user.role, user.permissions);
    let nextPermissionsJson;
    if (validRole === 'ADMIN') {
      nextPermissionsJson = null;
    } else if (permissions !== undefined) {
      nextPermissionsJson = serializePermissionsForDb(validRole, permissions);
    } else if (roleChanged) {
      nextPermissionsJson = null;
    } else {
      nextPermissionsJson = user.permissions ?? null;
    }
    const nextResolved = resolveUserPermissions(validRole, nextPermissionsJson);
    const permissionsChanged = !permissionsEqual(prevResolved, nextResolved);

    const hasPasswordInput = typeof password === 'string' && password.trim().length > 0;
    if (hasPasswordInput) {
      const trimmedPwd = password.trim();
      if (trimmedPwd.length < 6 || trimmedPwd.length > 128) {
        return res.status(400).json({ error: 'Nowe hasło musi mieć od 6 do 128 znaków.' });
      }
      const hashed = await bcrypt.hash(trimmedPwd, 10);
      await run(
        'UPDATE users SET name = ?, role = ?, avatar = ?, permissions = ?, password = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?',
        [cleanName, validRole, nextAvatar, nextPermissionsJson, hashed, targetId]
      );
    } else if (roleChanged || permissionsChanged) {
      await run(
        'UPDATE users SET name = ?, role = ?, avatar = ?, permissions = ?, token_version = COALESCE(token_version, 0) + 1 WHERE id = ?',
        [cleanName, validRole, nextAvatar, nextPermissionsJson, targetId]
      );
    } else {
      await run(
        'UPDATE users SET name = ?, role = ?, avatar = ?, permissions = ? WHERE id = ?',
        [cleanName, validRole, nextAvatar, nextPermissionsJson, targetId]
      );
    }

    const sessionRevoked = Boolean(hasPasswordInput || roleChanged || permissionsChanged);
    if (sessionRevoked) {
      notifySessionRevoked(targetId);
    }

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    const changedKeys = permissionsChanged
      ? ALL_PERMISSION_KEYS.filter((k) => Boolean(prevResolved[k]) !== Boolean(nextResolved[k]))
      : [];
    await run(
      "INSERT INTO activity_logs (user_id, username, action, target_id, details, ip) VALUES (?, ?, 'PANEL_USER_UPDATED', ?, ?, ?)",
      [
        req.user.id,
        req.user.username,
        String(targetId),
        JSON.stringify({
          username: user.username,
          role: validRole,
          roleChanged,
          permissionsChanged,
          changedPermissions: changedKeys,
          passwordChanged: hasPasswordInput,
          enabledCount: countEnabledPermissions(nextResolved),
          totalCount: ALL_PERMISSION_KEYS.length
        }),
        ip
      ]
    ).catch(() => {});

    res.json({
      success: true,
      permissions: nextResolved,
      sessionRevoked: Boolean(hasPasswordInput || roleChanged || permissionsChanged),
      message: 'Dane użytkownika zaktualizowane'
    });
  } catch (err) {
    res.status(500).json({ error: 'Błąd edycji użytkownika' });
  }
});

// Usunięcie użytkownika
router.delete('/users/:id', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (!Number.isInteger(targetId) || targetId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID użytkownika' });
    }

    if (targetId === req.user.id) {
      return res.status(400).json({ error: 'Nie możesz usunąć aktualnie zalogowanego konta.' });
    }

    const targetUser = await get('SELECT id, username FROM users WHERE id = ?', [targetId]);
    if (!targetUser) {
      return res.status(404).json({ error: 'Użytkownik nie istnieje.' });
    }

    if (targetUser.username === 'admin' || targetUser.id === 1) {
      return res.status(400).json({
        error: 'Główne konto administratora systemu jest chronione i nie może zostać usunięte.'
      });
    }

    await run('DELETE FROM user_totp_devices WHERE user_id = ?', [targetId]);
    await run('DELETE FROM user_webauthn_credentials WHERE user_id = ?', [targetId]);
    await run('DELETE FROM user_auth_challenges WHERE user_id = ?', [targetId]);
    await run('DELETE FROM users WHERE id = ?', [targetId]);
    notifySessionRevoked(targetId);

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await run(
      "INSERT INTO activity_logs (user_id, username, action, target_id, details, ip) VALUES (?, ?, 'PANEL_USER_DELETED', ?, ?, ?)",
      [
        req.user.id,
        req.user.username,
        String(targetId),
        JSON.stringify({ username: targetUser.username }),
        ip
      ]
    ).catch(() => {});

    res.json({ success: true, message: 'Użytkownik został usunięty' });
  } catch (err) {
    res.status(500).json({ error: 'Błąd usuwania użytkownika' });
  }
});

export default router;
