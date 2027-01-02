import { DatabaseSync } from 'node:sqlite';
import path from 'path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dbPath = path.join(__dirname, 'roger.sqlite');
export const db = new DatabaseSync(dbPath);
try {
  db.exec('PRAGMA foreign_keys = ON;');
} catch (_) {}

// ==============================================================================
// ASYNCHRONICZNE WRAPPERY SQLITE
// ==============================================================================

export const query = (sql, params = []) => {
  try {
    const stmt = db.prepare(sql);
    const rows = stmt.all(...params);
    return Promise.resolve(rows || []);
  } catch (err) {
    return Promise.reject(err);
  }
};

export const get = (sql, params = []) => {
  try {
    const stmt = db.prepare(sql);
    const row = stmt.get(...params);
    return Promise.resolve(row || null);
  } catch (err) {
    return Promise.reject(err);
  }
};

export const run = (sql, params = []) => {
  try {
    const stmt = db.prepare(sql);
    const info = stmt.run(...params);
    return Promise.resolve({
      id: Number(info.lastInsertRowid),
      changes: info.changes
    });
  } catch (err) {
    return Promise.reject(err);
  }
};

// ==============================================================================
// INICJALIZACJA STRUKTURY BAZY DANYCH
// ==============================================================================

export const initDb = async () => {
  // 1. Tabela kont użytkowników panelu webowego z obsługą 2FA
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'ADMIN',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_login DATETIME,
      two_factor_enabled INTEGER DEFAULT 0,
      two_factor_secret TEXT,
      two_factor_backup_codes TEXT
    )
  `);

  // Migracje idempotentne dla bezpieczeństwa logowania, unieważniania sesji i awatarów
  for (const colSql of [
    'ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER DEFAULT 0',
    'ALTER TABLE users ADD COLUMN blocked_until DATETIME DEFAULT NULL',
    'ALTER TABLE users ADD COLUMN token_version INTEGER DEFAULT 0',
    'ALTER TABLE users ADD COLUMN avatar TEXT DEFAULT NULL',
    'ALTER TABLE users ADD COLUMN permissions TEXT DEFAULT NULL'
  ]) {
    try { await run(colSql); } catch (_) {}
  }

  // Tabela ustawień programu (klucz-wartość)
  await run(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    )
  `);

  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await run('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)', [k, String(v)]);
  }

  // 2. Tabela urządzeń TOTP (wielu aplikacji uwierzytelniających)
  await run(`
    CREATE TABLE IF NOT EXISTS user_totp_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      device_name TEXT NOT NULL,
      secret TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME
    )
  `);

  // 2b. Tabela kluczy sprzętowych i Passkey (WebAuthn / FIDO2)
  await run(`
    CREATE TABLE IF NOT EXISTS user_webauthn_credentials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      credential_id TEXT UNIQUE NOT NULL,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      device_name TEXT NOT NULL DEFAULT 'Klucz Passkey',
      transports TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME DEFAULT NULL,
      FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_webauthn_user_id ON user_webauthn_credentials(user_id)`);

  // 2c. Tabela jednorazowych wyzwań (WebAuthn / TOTP setup)
  await run(`
    CREATE TABLE IF NOT EXISTS user_auth_challenges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      challenge TEXT NOT NULL,
      type TEXT NOT NULL,
      temp_token TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      expires_at DATETIME NOT NULL
    )
  `);
  await run(`CREATE INDEX IF NOT EXISTS idx_auth_challenges_expires ON user_auth_challenges(expires_at)`);

  // 3. Tabela audytu i dziennika aktywności
  await run(`
    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      action TEXT NOT NULL,
      target_id TEXT,
      details TEXT,
      ip TEXT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 4. Tabela trwałej historii zdarzeń kontroli dostępu (przejścia, odmowy, karty)
  await run(`
    CREATE TABLE IF NOT EXISTS access_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_uuid TEXT UNIQUE,
      timestamp TEXT NOT NULL,
      event_date TEXT,
      event_time TEXT,
      door_name TEXT,
      user_id INTEGER,
      user_name TEXT,
      group_name TEXT,
      card40 TEXT,
      card24 TEXT,
      card8_16 TEXT,
      event_type TEXT NOT NULL,
      badge TEXT,
      description TEXT,
      raw_json TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`CREATE INDEX IF NOT EXISTS idx_access_events_ts ON access_events(timestamp DESC)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_access_events_user ON access_events(user_name)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_access_events_door ON access_events(door_name)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_access_events_card40 ON access_events(card40)`);
  await run(`CREATE INDEX IF NOT EXISTS idx_access_events_type ON access_events(event_type)`);

  // 5. Tabela pól dodatkowych i notatek posiadaczy kart Roger PR Master
  await run(`
    CREATE TABLE IF NOT EXISTS roger_cardholder_notes (
      user_id INTEGER PRIMARY KEY,
      evidence TEXT DEFAULT '',
      custom1 TEXT DEFAULT '',
      custom2 TEXT DEFAULT '',
      custom3 TEXT DEFAULT '',
      custom4 TEXT DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 6. Tabela obecności kodu PIN posiadaczy kart
  await run(`
    CREATE TABLE IF NOT EXISTS user_pins (
      user_id INTEGER PRIMARY KEY,
      has_pin INTEGER DEFAULT 0,
      pin_code TEXT DEFAULT '',
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // 7. Tabela ustawień czujników dla poszczególnych przejść/zamków
  await run(`
    CREATE TABLE IF NOT EXISTS door_settings (
      door_id INTEGER PRIMARY KEY,
      door_name TEXT DEFAULT '',
      sensor_enabled INTEGER DEFAULT 1,
      sensor_inverted INTEGER DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  try {
    await run("ALTER TABLE door_settings ADD COLUMN door_name TEXT DEFAULT ''");
  } catch (_) {}

  // Poprawka bezpieczeństwa: wyczyszczenie ewentualnych jawnych kodów PIN drzwi z lokalnej bazy SQLite
  await run("UPDATE user_pins SET pin_code = '' WHERE pin_code != ''");

  // Domyślne konto administratora tworzone przy pierwszym uruchomieniu
  const adminUser = await get("SELECT id FROM users WHERE username = 'admin'");
  if (!adminUser) {
    const initialPassword = (process.env.ADMIN_INITIAL_PASSWORD || '').trim() || 'admin123';
    const hashed = await bcrypt.hash(initialPassword, 10);
    await run(
      "INSERT INTO users (username, password, name, role) VALUES ('admin', ?, 'Administrator', 'ADMIN')",
      [hashed]
    );
    if (process.env.ADMIN_INITIAL_PASSWORD) {
      console.log('[DB] Utworzono domyślne konto: admin (hasło pobrane ze zmiennej ADMIN_INITIAL_PASSWORD).');
    } else {
      console.warn('[DB] Utworzono domyślne konto: admin (hasło tymczasowe: admin123). NATYCHMIAST ZMIEŃ HASŁO po pierwszym logowaniu!');
    }
  }
};

export function formatDateDDMMYYYY(dateInput, timestampInput) {
  if (dateInput && /^\d{2}-\d{2}-\d{4}$/.test(String(dateInput).trim())) {
    return String(dateInput).trim();
  }
  const str = String(dateInput || '').trim();
  const ymd = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymd) {
    return `${ymd[3].padStart(2, '0')}-${ymd[2].padStart(2, '0')}-${ymd[1]}`;
  }
  const dmy = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (dmy) {
    return `${dmy[1].padStart(2, '0')}-${dmy[2].padStart(2, '0')}-${dmy[3]}`;
  }
  let d = null;
  if (timestampInput) {
    const t = new Date(timestampInput);
    if (!isNaN(t.getTime())) d = t;
  }
  if (!d) d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}

/**
 * Zapis zdarzenia do trwałej historii w bazie danych
 */
export async function saveAccessEvent(ev) {
  try {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const defaultTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;

    let isoTimestamp;
    if (typeof ev.timestamp === 'number') {
      isoTimestamp = new Date(ev.timestamp).toISOString();
    } else if (ev.timestamp && String(ev.timestamp).includes('T')) {
      isoTimestamp = String(ev.timestamp);
    } else if (ev.timestamp && !isNaN(Number(ev.timestamp))) {
      isoTimestamp = new Date(Number(ev.timestamp)).toISOString();
    } else {
      isoTimestamp = now.toISOString();
    }

    const eventDate = formatDateDDMMYYYY(ev.date, isoTimestamp);
    const eventTime = ev.time || defaultTime;

    // Sprawdzenie czy nie istnieje już taki sam wpis z ostatnich 10 sekund
    // (PR Master wysyła jednocześnie DOOR_EVENT oraz MON_EVENT dla tego samego przejścia,
    // natomiast event_time w RACS 4 ma rozdzielczość 10-sekundową — bez warunku daty i okna czasu
    // po kilku miesiącach nowe przejścia kolidowały z wpisami z poprzednich dni!).
    const incomingUser = ev.userName || '-';
    const existing = await get(
      `SELECT id, user_id, user_name, card40 FROM access_events 
       WHERE event_date = ?
         AND door_name = ?
         AND description = ?
         AND event_time = ?
         AND ABS(strftime('%s', timestamp) - strftime('%s', ?)) <= 10
         AND (
           user_name = ?
           OR user_name IS NULL OR user_name = '' OR user_name = '-'
           OR ? = '' OR ? = '-'
         )
       ORDER BY id DESC LIMIT 1`,
      [
        eventDate,
        ev.doorName || '',
        ev.description || '',
        eventTime,
        isoTimestamp,
        incomingUser,
        incomingUser,
        incomingUser
      ]
    );

    if (existing) {
      // Uzupełnienie brakujących danych (np. jeśli kolejne zdarzenie przyniosło dane użytkownika lub karty)
      if ((!existing.card40 && ev.card40) || (!existing.user_name && ev.userName && ev.userName !== '-')) {
        await run(
          `UPDATE access_events 
           SET user_id = COALESCE(user_id, ?),
               user_name = CASE WHEN user_name IS NULL OR user_name = '-' THEN ? ELSE user_name END,
               group_name = CASE WHEN group_name IS NULL OR group_name = '-' THEN ? ELSE group_name END,
               card40 = COALESCE(NULLIF(card40, ''), ?),
               card24 = COALESCE(NULLIF(card24, ''), ?),
               card8_16 = COALESCE(NULLIF(card8_16, ''), ?),
               raw_json = ?
           WHERE id = ?`,
          [
            ev.userId || null,
            ev.userName || '-',
            ev.groupName || '-',
            ev.card40 || '',
            ev.card24 || '',
            ev.card8_16 || '',
            JSON.stringify(ev),
            existing.id
          ]
        );
      }
      return existing.id;
    }

    const res = await run(
      `INSERT INTO access_events 
       (event_uuid, timestamp, event_date, event_time, door_name, user_id, user_name, group_name, card40, card24, card8_16, event_type, badge, description, raw_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ev.id || `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        isoTimestamp,
        eventDate,
        eventTime,
        ev.doorName || '',
        ev.userId || null,
        ev.userName || '-',
        ev.groupName || '-',
        ev.card40 || '',
        ev.card24 || '',
        ev.card8_16 || '',
        ev.type || 'ACCESS_GRANTED',
        ev.badge || 'success',
        ev.description || '',
        JSON.stringify(ev)
      ]
    );
    return res.id;
  } catch (err) {
    console.error('[DB SAVE EVENT ERROR]', err.message);
  }
}

/**
 * Pobranie historii zdarzeń z bazy danych z filtrami i paginacją
 */
export async function getAccessEvents({ limit = 100, offset = 0, search = '', type = 'ALL', dateFrom = '', dateTo = '', door = '', excludeSensorDoors = [] } = {}) {
  try {
    const conditions = [];
    const params = [];

    if (Array.isArray(excludeSensorDoors) && excludeSensorDoors.length > 0) {
      const cleanDoors = excludeSensorDoors.map(d => String(d || '').trim()).filter(Boolean);
      if (cleanDoors.length > 0) {
        const placeholders = cleanDoors.map(() => '?').join(', ');
        conditions.push(`NOT (door_name IN (${placeholders}) AND (description LIKE '%[004]%' OR description LIKE '%[005]%' OR description LIKE '%[501]%' OR description LIKE '%[502]%'))`);
        params.push(...cleanDoors);
      }
    }

    if (type && type !== 'ALL') {
      conditions.push('event_type = ?');
      params.push(type);
    }

    if (door) {
      conditions.push('door_name = ?');
      params.push(door);
    }

    if (dateFrom) {
      conditions.push('date(timestamp) >= date(?)');
      params.push(dateFrom);
    }

    if (dateTo) {
      conditions.push('date(timestamp) <= date(?)');
      params.push(dateTo);
    }

    if (search) {
      const s = `%${search}%`;
      conditions.push(`(
        door_name LIKE ? OR 
        user_name LIKE ? OR 
        group_name LIKE ? OR 
        card40 LIKE ? OR 
        card24 LIKE ? OR 
        card8_16 LIKE ? OR 
        description LIKE ?
      )`);
      params.push(s, s, s, s, s, s, s);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRow = await get(`SELECT COUNT(*) as total FROM access_events ${whereClause}`, params);
    const total = countRow ? countRow.total : 0;

    const queryParams = [...params, Number(limit), Number(offset)];
    const rows = await query(`
      SELECT * FROM access_events 
      ${whereClause} 
      ORDER BY id DESC 
      LIMIT ? OFFSET ?
    `, queryParams);

    const events = rows.map(r => ({
      id: r.event_uuid || `db_${r.id}`,
      dbId: r.id,
      timestamp: r.timestamp,
      date: formatDateDDMMYYYY(r.event_date, r.timestamp),
      time: r.event_time,
      doorName: r.door_name,
      userId: r.user_id,
      userName: r.user_name,
      groupName: r.group_name,
      card40: r.card40 || '',
      card24: r.card24 || '',
      card8_16: r.card8_16 || '',
      type: r.event_type,
      badge: r.badge,
      description: r.description
    }));

    return { events, total, limit: Number(limit), offset: Number(offset) };
  } catch (err) {
    console.error('[DB GET EVENTS ERROR]', err.message);
    return { events: [], total: 0, limit: Number(limit), offset: Number(offset) };
  }
}

/**
 * Pobranie listy wszystkich unikalnych przejść i kontrolerów z bazy zdarzeń
 */
export async function getUniqueDoors() {
  try {
    const rows = await query(`
      SELECT DISTINCT door_name 
      FROM access_events 
      WHERE door_name IS NOT NULL AND door_name != '' AND door_name != 'System'
      ORDER BY door_name ASC
    `);
    return rows.map(r => r.door_name).filter(Boolean);
  } catch (err) {
    console.error('[DB GET UNIQUE DOORS ERROR]', err.message);
    return [];
  }
}

/**
 * Pobranie zdarzeń kontroli dostępu z bazy danych z ostatnich 24 godzin ("ogon" bufora).
 * Zwraca zdarzenia z ostatnich 24h oznaczone flagą isTail: true.
 * Jeśli zdarzeń z 24h jest mniej niż 50, doładowuje do 100 ostatnich wpisów, by bufor nie był pusty.
 */
export async function getRecentEvents24h() {
  try {
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    let rows = await query(`
      SELECT * FROM access_events 
      WHERE timestamp >= ? 
      ORDER BY id DESC
      LIMIT 2000
    `, [sinceIso]);

    if (!rows || rows.length < 50) {
      rows = await query(`
        SELECT * FROM access_events 
        ORDER BY id DESC 
        LIMIT 100
      `);
    }

    return (rows || []).map(r => ({
      id: r.event_uuid || `db_${r.id}`,
      dbId: r.id,
      timestamp: r.timestamp,
      date: formatDateDDMMYYYY(r.event_date, r.timestamp),
      time: r.event_time,
      doorName: r.door_name,
      userId: r.user_id,
      userName: r.user_name,
      groupName: r.group_name,
      card40: r.card40 || '',
      card24: r.card24 || '',
      card8_16: r.card8_16 || '',
      type: r.event_type,
      badge: r.badge,
      description: r.description,
      isTail: true
    }));
  } catch (err) {
    console.error('[DB GET 24H EVENTS ERROR]', err.message);
    return [];
  }
}

/**
 * Pobranie pełnej historii użycia dla użytkownika lub karty z trwałej bazy danych SQLite
 */
export async function getUserUsageHistory({ userId = null, card40 = '', card24 = '', card8_16 = '', userName = '', limit = 1000 } = {}) {
  try {
    const idConds = [];
    const params = [];

    if (userId !== null && userId !== undefined && Number(userId) > 0) {
      idConds.push('user_id = ?');
      params.push(Number(userId));
    }
    if (card40 && String(card40).trim()) {
      idConds.push('card40 = ?');
      params.push(String(card40).trim());
    }
    if (card24 && String(card24).trim()) {
      idConds.push('card24 = ?');
      params.push(String(card24).trim());
    }
    if (card8_16 && String(card8_16).trim()) {
      idConds.push('card8_16 = ?');
      params.push(String(card8_16).trim());
    }
    if (userName && String(userName).trim().length > 1) {
      idConds.push('user_name LIKE ?');
      params.push(`%${String(userName).trim()}%`);
    }

    if (idConds.length === 0) {
      return [];
    }

    const whereClause = `WHERE (${idConds.join(' OR ')})`;
    const sql = `
      SELECT * FROM access_events 
      ${whereClause} 
      ORDER BY timestamp DESC, id DESC 
      LIMIT ?
    `;
    params.push(Number(limit));

    const rows = await query(sql, params);

    return (rows || []).map(r => ({
      id: r.event_uuid || `db_${r.id}`,
      dbId: r.id,
      timestamp: r.timestamp,
      date: formatDateDDMMYYYY(r.event_date, r.timestamp),
      time: r.event_time,
      doorName: r.door_name || '',
      userId: r.user_id,
      userName: r.user_name || '',
      groupName: r.group_name || '',
      card40: r.card40 || '',
      card24: r.card24 || '',
      card8_16: r.card8_16 || '',
      type: r.event_type || 'ACCESS_GRANTED',
      badge: r.badge || '',
      description: r.description || '',
      source: 'sqlite'
    }));
  } catch (err) {
    console.error('[DB GET USER USAGE HISTORY ERROR]', err.message);
    return [];
  }
}

/**
 * Zapis zdarzenia do dziennika audytu
 */
export async function logAudit(action, targetId, details = {}, performedBy = 'admin', ip = '') {
  try {
    await run(
      `INSERT INTO activity_logs (username, action, target_id, details, ip)
       VALUES (?, ?, ?, ?, ?)`,
      [performedBy, action, String(targetId || ''), JSON.stringify(details), String(ip || '')]
    );
  } catch (err) {
    console.error('[DB AUDIT ERROR]', err.message);
  }
}

/**
 * Pobranie wpisów z dziennika audytu
 */
export async function getAuditLogs(limit = 2000) {
  try {
    const rows = await query(`
      SELECT * FROM activity_logs
      ORDER BY id DESC
      LIMIT ?
    `, [limit]);

    return rows.map(row => ({
      ...row,
      details: row.details ? (() => { try { return JSON.parse(row.details); } catch(_) { return row.details; } })() : {}
    }));
  } catch (err) {
    console.error('[DB AUDIT QUERY ERROR]', err.message);
    return [];
  }
}

/**
 * Pobranie pól dodatkowych i notatek pojedynczego użytkownika
 */
export async function getCardholderNotes(userId) {
  try {
    return await get(`SELECT * FROM roger_cardholder_notes WHERE user_id = ?`, [userId]);
  } catch (err) {
    console.error('[DB GET CARDHOLDER NOTES ERROR]', err.message);
    return null;
  }
}

/**
 * Pobranie mapy wszystkich notatek użytkowników (klucz: user_id)
 */
export async function getAllCardholderNotes() {
  try {
    const rows = await query(`SELECT * FROM roger_cardholder_notes`);
    const map = new Map();
    for (const r of rows) {
      map.set(r.user_id, r);
    }
    return map;
  } catch (err) {
    console.error('[DB GET ALL CARDHOLDER NOTES ERROR]', err.message);
    return new Map();
  }
}

/**
 * Zapis pól dodatkowych i notatek użytkownika
 */
export async function saveCardholderNotes(userId, { evidence = '', custom1 = '', custom2 = '', custom3 = '', custom4 = '' }) {
  try {
    await run(`
      INSERT INTO roger_cardholder_notes (user_id, evidence, custom1, custom2, custom3, custom4, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
      ON CONFLICT(user_id) DO UPDATE SET
        evidence = excluded.evidence,
        custom1 = excluded.custom1,
        custom2 = excluded.custom2,
        custom3 = excluded.custom3,
        custom4 = excluded.custom4,
        updated_at = CURRENT_TIMESTAMP
    `, [userId, evidence || '', custom1 || '', custom2 || '', custom3 || '', custom4 || '']);
  } catch (err) {
    console.error('[DB SAVE CARDHOLDER NOTES ERROR]', err.message);
  }
}

/**
 * Usunięcie pól dodatkowych użytkownika
 */
export async function deleteCardholderNotes(userId) {
  try {
    await run(`DELETE FROM roger_cardholder_notes WHERE user_id = ?`, [userId]);
  } catch (err) {
    console.error('[DB DELETE CARDHOLDER NOTES ERROR]', err.message);
  }
}

/**
 * Zapis lub aktualizacja stanu posiadania PIN-u użytkownika
 * (Ze względów bezpieczeństwa sam kod PIN nie jest przechowywany jawnie w SQLite)
 */
export async function saveUserPin(userId, hasPin) {
  try {
    const uid = Number(userId);
    if (isNaN(uid) || uid <= 0) return;
    await run(
      `INSERT INTO user_pins (user_id, has_pin, pin_code, updated_at)
       VALUES (?, ?, '', CURRENT_TIMESTAMP)
       ON CONFLICT(user_id) DO UPDATE SET
         has_pin = excluded.has_pin,
         pin_code = '',
         updated_at = CURRENT_TIMESTAMP`,
      [uid, hasPin ? 1 : 0]
    );
  } catch (err) {
    console.error('[DB SAVE USER PIN ERROR]', err.message);
  }
}

/**
 * Pobranie mapy obecności PIN-u dla wszystkich użytkowników
 */
export async function getAllUserPins() {
  try {
    const rows = await query(`SELECT user_id, has_pin, pin_code FROM user_pins`);
    const map = new Map();
    for (const r of rows) {
      map.set(r.user_id, { hasPin: Boolean(r.has_pin), pinCode: r.pin_code || '' });
    }
    return map;
  } catch (err) {
    console.error('[DB GET ALL USER PINS ERROR]', err.message);
    return new Map();
  }
}

/**
 * Pobranie danych PIN pojedynczego użytkownika
 */
export async function getUserPin(userId) {
  try {
    const row = await get(`SELECT user_id, has_pin, pin_code FROM user_pins WHERE user_id = ?`, [Number(userId)]);
    return row ? { hasPin: Boolean(row.has_pin), pinCode: row.pin_code || '' } : null;
  } catch (err) {
    console.error('[DB GET USER PIN ERROR]', err.message);
    return null;
  }
}

/**
 * Pobranie daty i czasu ostatniej aktywności (karty lub PIN-u) dla każdego użytkownika
 */
export async function getLastUserActivities() {
  try {
    // 1. Ostatnia aktywność wg user_id
    const userSql = `
      SELECT 
        ae.user_id,
        ae.timestamp,
        ae.event_date,
        ae.event_time,
        ae.door_name,
        ae.description,
        ae.card40,
        ae.event_type
      FROM access_events ae
      INNER JOIN (
        SELECT user_id, MAX(timestamp) as max_ts
        FROM access_events
        WHERE user_id IS NOT NULL AND user_id > 0
        GROUP BY user_id
      ) latest ON ae.user_id = latest.user_id AND ae.timestamp = latest.max_ts
    `;
    const userRows = await query(userSql);
    const byUserId = new Map();
    for (const r of userRows) {
      byUserId.set(r.user_id, {
        timestamp: r.timestamp,
        date: r.event_date,
        time: r.event_time,
        doorName: r.door_name || '',
        description: r.description || '',
        card40: r.card40 || '',
        eventType: r.event_type || ''
      });
    }

    // 2. Ostatnia aktywność wg card40
    const cardSql = `
      SELECT 
        ae.card40,
        ae.timestamp,
        ae.event_date,
        ae.event_time,
        ae.door_name,
        ae.description,
        ae.event_type
      FROM access_events ae
      INNER JOIN (
        SELECT card40, MAX(timestamp) as max_ts
        FROM access_events
        WHERE card40 IS NOT NULL AND card40 != ''
        GROUP BY card40
      ) latest ON ae.card40 = latest.card40 AND ae.timestamp = latest.max_ts
    `;
    const cardRows = await query(cardSql);
    const byCard40 = new Map();
    for (const r of cardRows) {
      byCard40.set(r.card40, {
        timestamp: r.timestamp,
        date: r.event_date,
        time: r.event_time,
        doorName: r.door_name || '',
        description: r.description || '',
        card40: r.card40 || '',
        eventType: r.event_type || ''
      });
    }

    return { byUserId, byCard40 };
  } catch (err) {
    console.error('[DB GET LAST USER ACTIVITIES ERROR]', err.message);
    return { byUserId: new Map(), byCard40: new Map() };
  }
}

// ==============================================================================
// USTAWIENIA PROGRAMU I RETENCJA DANYCH
// ==============================================================================

export const DEFAULT_SETTINGS = {
  session_timeout_days: '7',
  audit_log_retention_days: '180',
  access_events_retention_days: '365',
  app_url: process.env.APP_URL || '',
  hide_disabled_sensor_events: 'false'
};

const ALLOWED_SETTING_KEYS = new Set(Object.keys(DEFAULT_SETTINGS));

export async function getSettings() {
  try {
    const rows = await query('SELECT key, value FROM settings');
    const result = { ...DEFAULT_SETTINGS };
    for (const row of rows) {
      if (row && row.key && ALLOWED_SETTING_KEYS.has(row.key)) {
        result[row.key] = row.value !== null && row.value !== undefined ? String(row.value) : DEFAULT_SETTINGS[row.key];
      }
    }
    return result;
  } catch (err) {
    console.error('[DB GET SETTINGS ERROR]', err.message);
    return { ...DEFAULT_SETTINGS };
  }
}

export async function getSetting(key, fallback = null) {
  try {
    const row = await get('SELECT value FROM settings WHERE key = ?', [key]);
    if (row && row.value !== null && row.value !== undefined) {
      return String(row.value);
    }
    return fallback !== null ? fallback : (DEFAULT_SETTINGS[key] ?? null);
  } catch (_) {
    return fallback !== null ? fallback : (DEFAULT_SETTINGS[key] ?? null);
  }
}

export async function saveSettings(updates = {}) {
  for (const [key, value] of Object.entries(updates)) {
    if (!ALLOWED_SETTING_KEYS.has(key)) continue;
    await run(
      `INSERT INTO settings (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, String(value)]
    );
  }
  return getSettings();
}

export async function cleanupOldRecords() {
  let deletedAuditLogs = 0;
  let deletedAccessEvents = 0;
  try {
    const settings = await getSettings();
    const auditDays = parseInt(settings.audit_log_retention_days, 10);
    const eventsDays = parseInt(settings.access_events_retention_days, 10);

    if (Number.isFinite(auditDays) && auditDays > 0) {
      const res = await run(
        `DELETE FROM activity_logs WHERE datetime(timestamp) < datetime('now', '-' || ? || ' days')`,
        [auditDays]
      );
      deletedAuditLogs = res.changes || 0;
    }

    if (Number.isFinite(eventsDays) && eventsDays > 0) {
      const res = await run(
        `DELETE FROM access_events WHERE datetime(timestamp) < datetime('now', '-' || ? || ' days')`,
        [eventsDays]
      );
      deletedAccessEvents = res.changes || 0;
    }

    if (deletedAuditLogs > 0 || deletedAccessEvents > 0) {
      console.log(`[RETENTION] Usunięto starsze rekordy — audyt: ${deletedAuditLogs}, zdarzenia: ${deletedAccessEvents}`);
    }
  } catch (err) {
    console.error('[DB CLEANUP ERROR]', err.message);
  }
  return { deletedAuditLogs, deletedAccessEvents };
}

// ==============================================================================
// USTAWIENIA CZUJNIKÓW PRZEJŚĆ / ZAMKÓW
// ==============================================================================

export function isDoorSensorEventDescription(desc) {
  const s = String(desc || '');
  return /\[(004|005|501|502)\]/.test(s);
}

export async function getAllDoorSettings() {
  try {
    const rows = await query('SELECT door_id, door_name, sensor_enabled, sensor_inverted FROM door_settings');
    const map = {};
    for (const row of rows) {
      map[Number(row.door_id)] = {
        doorName: row.door_name || '',
        sensorEnabled: row.sensor_enabled !== 0,
        sensorInverted: Boolean(row.sensor_inverted)
      };
    }
    return map;
  } catch (err) {
    console.error('[DB GET DOOR SETTINGS ERROR]', err.message);
    return {};
  }
}

export async function getDisabledSensorDoorNames() {
  try {
    const rows = await query("SELECT door_name FROM door_settings WHERE sensor_enabled = 0 AND door_name IS NOT NULL AND door_name != ''");
    return rows.map(r => String(r.door_name).trim()).filter(Boolean);
  } catch (err) {
    console.error('[DB GET DISABLED SENSOR DOORS ERROR]', err.message);
    return [];
  }
}

export async function saveDoorSettings(doorId, { sensorEnabled = true, sensorInverted = false, doorName = '' } = {}) {
  const id = parseInt(doorId, 10);
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error('Nieprawidłowe ID drzwi');
  }
  const enabledVal = sensorEnabled ? 1 : 0;
  const invertedVal = sensorInverted ? 1 : 0;
  const cleanName = String(doorName || '').trim();
  await run(
    `INSERT INTO door_settings (door_id, door_name, sensor_enabled, sensor_inverted, updated_at)
     VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(door_id) DO UPDATE SET
       door_name = CASE WHEN excluded.door_name != '' THEN excluded.door_name ELSE door_settings.door_name END,
       sensor_enabled = excluded.sensor_enabled,
       sensor_inverted = excluded.sensor_inverted,
       updated_at = CURRENT_TIMESTAMP`,
    [id, cleanName, enabledVal, invertedVal]
  );
  return {
    doorId: id,
    doorName: cleanName,
    sensorEnabled: Boolean(enabledVal),
    sensorInverted: Boolean(invertedVal)
  };
}

