import express from 'express';
import crypto from 'crypto';
import os from 'os';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import { rogerClient, convertCardFormats, testPrMasterConnection } from '../rogerClient.js';
import { 
  get,
  logAudit, 
  getAuditLogs, 
  getAccessEvents, 
  getRecentEvents24h, 
  getCardholderNotes, 
  getAllCardholderNotes, 
  saveCardholderNotes, 
  deleteCardholderNotes,
  getAllUserPins,
  getLastUserActivities,
  getUserUsageHistory,
  getUniqueDoors,
  getSettings,
  getSetting,
  saveSettings,
  cleanupOldRecords,
  getAllDoorSettings,
  getDisabledSensorDoorNames,
  isDoorSensorEventDescription,
  saveDoorSettings
} from '../db.js';

const execFileAsync = promisify(execFile);
const __apiFilename = fileURLToPath(import.meta.url);
const __apiDirname = path.dirname(__apiFilename);
const SERVER_ROOT = path.resolve(__apiDirname, '..');
const APP_ROOT = path.resolve(SERVER_ROOT, '../..');

function readAppVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(SERVER_ROOT, 'package.json'), 'utf8'));
    if (pkg.version) return String(pkg.version).trim();
  } catch (_) {}
  try {
    const ver = fs.readFileSync(path.join(APP_ROOT, 'VERSION'), 'utf8').trim();
    if (ver) return ver;
  } catch (_) {}
  return '1.0.0';
}
const APP_VERSION = readAppVersion();
import { authenticateToken, requireRole, cleanIp, registerSessionRevocationListener } from '../auth.js';
import {
  hasPermission,
  hasAnyPermission,
  requirePermission,
  requireAnyPermission
} from '../permissions.js';
import { rudReader } from '../rudReader.js';
import { 
  cleanString, 
  validateAndCleanCardCode, 
  validateAndCleanPinCode, 
  checkCardAvailability 
} from '../sanitize.js';

export const router = express.Router();

// Lista subskrybentów Server-Sent Events (SSE) z kontekstem uprawnień użytkownika
const sseClients = new Map(); // res -> { user }

// Natychmiastowe zamknięcie aktywnych strumieni SSE po unieważnieniu sesji / zmianie uprawnień
registerSessionRevocationListener((userId) => {
  for (const [res, meta] of sseClients.entries()) {
    if (Number(meta?.user?.id) === Number(userId)) {
      sseClients.delete(res);
      try { res.end(); } catch (_) {}
    }
  }
});

function canReceiveSseEvent(user, type) {
  if (!user) return false;
  if (type === 'status_change' || type === 'connected') return true;
  if (type === 'live_event') {
    return hasPermission(user, 'events.view');
  }
  if (type === 'door_state') {
    return hasAnyPermission(user, ['doors.view', 'events.view']);
  }
  if (type === 'usb_card_read' || type === 'usb_reader_status') {
    return hasAnyPermission(user, ['reader.use', 'users.create', 'users.edit']);
  }
  if (type === 'transmission_progress' || type === 'transmission_log') {
    return hasAnyPermission(user, ['users.create', 'users.edit', 'users.delete']);
  }
  return true;
}

function broadcastSse(type, data) {
  const payload = `data: ${JSON.stringify({ type, data })}\n\n`;
  for (const [res, meta] of sseClients.entries()) {
    if (!canReceiveSseEvent(meta.user, type)) continue;
    try {
      res.write(payload);
    } catch (_) {
      sseClients.delete(res);
    }
  }
}

// Healthcheck endpoint (bez wrażliwych danych)
router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'roger-web-manager', version: APP_VERSION });
});

// Przekazywanie odczytów z czytnika USB Roger RUD-2 do przeglądarek przez SSE
rudReader.on('card', (card) => {
  broadcastSse('usb_card_read', card);
});

rudReader.on('status', (status) => {
  broadcastSse('usb_reader_status', status);
});

// Cache filtra ukrywania zdarzeń czujników dla przejść z wyłączonym czujnikiem
let sensorFilterCache = { hide: false, disabledDoorNames: new Set(), loadedAt: 0 };

async function refreshSensorFilterCache() {
  try {
    const [hideVal, allDoorSettings] = await Promise.all([
      getSetting('hide_disabled_sensor_events', 'false'),
      getAllDoorSettings()
    ]);
    const hide = String(hideVal) === 'true';

    // Jeśli są przejścia z wyłączonym czujnikiem, które nie mają jeszcze zapisanej nazwy door_name,
    // automatycznie dociągnij nazwy z PR Master i uzupełnij bazę bez konieczności odwiedzania zakładki Przejścia.
    const missingNameIds = Object.entries(allDoorSettings)
      .filter(([, ds]) => !ds.sensorEnabled && !ds.doorName)
      .map(([id]) => Number(id));

    if (missingNameIds.length > 0 && rogerClient.isLoggedIn) {
      try {
        const doors = await rogerClient.getDoors();
        for (const d of doors) {
          const ds = allDoorSettings[Number(d.id)];
          if (ds && !ds.doorName && d.name) {
            ds.doorName = d.name;
            await saveDoorSettings(d.id, {
              sensorEnabled: ds.sensorEnabled,
              sensorInverted: ds.sensorInverted,
              doorName: d.name
            });
          }
        }
      } catch (_) {}
    }

    const disabledNames = Object.values(allDoorSettings)
      .filter(ds => !ds.sensorEnabled && ds.doorName)
      .map(ds => String(ds.doorName).trim())
      .filter(Boolean);

    sensorFilterCache = {
      hide,
      disabledDoorNames: new Set(disabledNames),
      loadedAt: Date.now()
    };
  } catch (_) {}
  return sensorFilterCache;
}

function shouldHideSensorEvent(event, cache = sensorFilterCache) {
  if (!cache || !cache.hide || cache.disabledDoorNames.size === 0) return false;
  if (!event || !event.doorName) return false;
  return cache.disabledDoorNames.has(event.doorName) && isDoorSensorEventDescription(event.description);
}

// Inicjalne załadowanie cache filtra po starcie modułu
setTimeout(() => { refreshSensorFilterCache().catch(() => {}); }, 500);

// Przekazywanie zdarzeń na żywo do przeglądarek przez SSE
rogerClient.on('live_event', (event) => {
  if (shouldHideSensorEvent(event)) return;
  broadcastSse('live_event', event);
});

rogerClient.on('door_state', (state) => {
  broadcastSse('door_state', state);
});

rogerClient.on('status_change', (status) => {
  broadcastSse('status_change', status);
  if (status?.isLoggedIn) {
    setTimeout(() => { refreshSensorFilterCache().catch(() => {}); }, 2500);
  }
});

rogerClient.on('transmission_progress', (data) => {
  broadcastSse('transmission_progress', data);
});

rogerClient.on('transmission_log', (data) => {
  broadcastSse('transmission_log', data);
});

// SSE Endpoint (wymaga uwierzytelnienia JWT)
router.get('/events', authenticateToken, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive'
  });

  res.write(`data: ${JSON.stringify({ type: 'connected', isReady: rogerClient.isLoggedIn })}\n\n`);
  sseClients.set(res, { user: req.user });

  req.on('close', () => {
    sseClients.delete(res);
  });
});

/**
 * Pobranie trwałej historii zdarzeń z bazy danych SQLite
 * Obsługuje filtry: q (search), type, door, dateFrom, dateTo, limit, offset
 */
router.get('/events/history', authenticateToken, requirePermission('events.history'), async (req, res) => {
  try {
    const {
      q = '',
      type = 'ALL',
      door = '',
      dateFrom = '',
      dateTo = '',
      limit = 200,
      offset = 0
    } = req.query;

    const filterState = await refreshSensorFilterCache();
    const excludeSensorDoors = filterState.hide ? [...filterState.disabledDoorNames] : [];

    const result = await getAccessEvents({
      search: q,
      type,
      door,
      dateFrom,
      dateTo,
      excludeSensorDoors,
      limit: Math.min(Math.max(parseInt(limit, 10) || 200, 1), 10000),
      offset: Math.max(parseInt(offset, 10) || 0, 0)
    });

    const doors = await getUniqueDoors();
    res.json({ ...result, availableDoors: doors });
  } catch (err) {
    console.error('API /events/history błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Pobranie listy wszystkich unikalnych przejść i kontrolerów z bazy zdarzeń
 */
router.get('/events/doors', authenticateToken, requireAnyPermission(['events.view', 'events.history']), async (req, res) => {
  try {
    const doors = await getUniqueDoors();
    res.json(doors);
  } catch (err) {
    console.error('API /events/doors błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Pobranie ostatnich zdarzeń na żywo (z pamięci bufora lub ogona z bazy SQLite z 24h)
 */
router.get('/events/recent', authenticateToken, requirePermission('events.view'), async (req, res) => {
  const filterState = await refreshSensorFilterCache();
  let events = rogerClient.getRecentEvents();
  if (!events || events.length === 0) {
    // Gdy bufor w pamięci RAM jest pusty (np. świeżo po restarcie serwera),
    // załaduj ogon zdarzeń z ostatnich 24h bezpośrednio z trwałej bazy SQLite!
    const tail = await getRecentEvents24h();
    if (tail && tail.length > 0) {
      rogerClient.recentEvents = [...tail];
    }
    events = rogerClient.getRecentEvents();
  }
  if (filterState.hide && filterState.disabledDoorNames.size > 0) {
    events = events.filter(ev => !shouldHideSensorEvent(ev, filterState));
  }
  res.json(events);
});

/**
 * Historia użycia karty / użytkownika (z bufora serwera na żywo + trwałej bazy SQLite)
 */
router.get('/users/:id/history', authenticateToken, requirePermission('users.history'), async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID użytkownika' });
    }
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 2000);

    // 1. Pobierz aktualne dane użytkownika z cache / serwera PR Master
    let user = null;
    try {
      const users = await rogerClient.getUsers();
      user = users.find(u => u.id === userId) || null;
    } catch (e) {
      console.warn('[API user history] nie udało się pobrać szczegółów użytkownika:', e.message);
    }

    const card40 = req.query.card40 || user?.card40 || '';
    const card24 = req.query.card24 || user?.card24 || '';
    const card8_16 = req.query.card8_16 || user?.card8_16 || '';
    const userName = req.query.name || user?.name || '';

    // 2. Pobierz zdarzenia z trwałej bazy SQLite
    const dbEvents = await getUserUsageHistory({
      userId,
      card40,
      card24,
      card8_16,
      userName,
      limit
    });

    // 3. Pobierz zdarzenia z bufora pamięci serwera na żywo (live memory buffer z PR Master TCP)
    const memoryEvents = rogerClient.getRecentEvents() || [];
    const matchedMemoryEvents = memoryEvents.filter(ev => {
      if (userId && ev.userId === userId) return true;
      if (card40 && ev.card40 === card40) return true;
      if (card24 && ev.card24 === card24) return true;
      if (card8_16 && ev.card8_16 === card8_16) return true;
      if (userName && ev.userName && ev.userName.toLowerCase() === userName.toLowerCase()) return true;
      return false;
    }).map(ev => ({
      ...ev,
      source: 'server_live'
    }));

    // 4. Scalenie i deduplikacja (serwer live ma pierwszeństwo dla najświeższych danych)
    const seen = new Set();
    const merged = [];

    const getEventKey = (e) => {
      if (e.id && !String(e.id).startsWith('db_')) return `uuid_${e.id}`;
      return `${e.timestamp || ''}_${e.doorName || ''}_${e.type || ''}_${e.card40 || e.userId || ''}`;
    };

    // Najpierw zdarzenia z pamięci serwera
    for (const ev of matchedMemoryEvents) {
      const key = getEventKey(ev);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(ev);
      }
    }

    // Następnie z bazy SQLite
    for (const ev of dbEvents) {
      const key = getEventKey(ev);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(ev);
      }
    }

    // Sortowanie chronologiczne od najnowszego
    merged.sort((a, b) => {
      const tsA = new Date(a.timestamp || 0).getTime();
      const tsB = new Date(b.timestamp || 0).getTime();
      return tsB - tsA;
    });

    // 5. Obliczenie statystyk użycia
    let grantedCount = 0;
    let deniedCount = 0;
    const doorUsage = {};

    for (const ev of merged) {
      if (ev.type === 'ACCESS_GRANTED') grantedCount++;
      else if (ev.type === 'ACCESS_DENIED') deniedCount++;

      if (ev.doorName) {
        doorUsage[ev.doorName] = (doorUsage[ev.doorName] || 0) + 1;
      }
    }

    let topDoor = null;
    let topDoorCount = 0;
    for (const [door, count] of Object.entries(doorUsage)) {
      if (count > topDoorCount) {
        topDoor = door;
        topDoorCount = count;
      }
    }

    res.json({
      user: user || { id: userId, name: userName, card40, card24, card8_16 },
      stats: {
        total: merged.length,
        granted: grantedCount,
        denied: deniedCount,
        topDoor: topDoor ? { door: topDoor, count: topDoorCount } : null,
        lastEvent: merged[0] || null,
        firstEvent: merged[merged.length - 1] || null
      },
      events: merged.slice(0, limit),
      sources: {
        serverLiveCount: matchedMemoryEvents.length,
        sqliteCount: dbEvents.length
      }
    });
  } catch (err) {
    console.error('API /users/:id/history błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Historia użycia konkretnej karty (np. nieznana karta z widoku zdarzeń na żywo)
 */
router.get('/cards/:code/history', authenticateToken, requirePermission('users.history'), async (req, res) => {
  try {
    const cardCode = req.params.code;
    const limit = Math.min(parseInt(req.query.limit, 10) || 500, 2000);

    const formats = convertCardFormats(cardCode);
    const card40 = formats.card40 || cardCode;
    const card24 = formats.card24 || '';
    const card8_16 = formats.card8_16 || '';

    // Pobierz z bazy SQLite
    const dbEvents = await getUserUsageHistory({
      card40,
      card24,
      card8_16,
      limit
    });

    // Pobierz z pamięci RAM serwera
    const memoryEvents = rogerClient.getRecentEvents() || [];
    const matchedMemoryEvents = memoryEvents.filter(ev => {
      return (card40 && ev.card40 === card40) ||
             (card24 && ev.card24 === card24) ||
             (card8_16 && ev.card8_16 === card8_16);
    }).map(ev => ({
      ...ev,
      source: 'server_live'
    }));

    const seen = new Set();
    const merged = [];

    const getEventKey = (e) => {
      if (e.id && !String(e.id).startsWith('db_')) return `uuid_${e.id}`;
      return `${e.timestamp || ''}_${e.doorName || ''}_${e.type || ''}_${e.card40 || ''}`;
    };

    for (const ev of matchedMemoryEvents) {
      const key = getEventKey(ev);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(ev);
      }
    }
    for (const ev of dbEvents) {
      const key = getEventKey(ev);
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(ev);
      }
    }

    merged.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());

    let grantedCount = 0;
    let deniedCount = 0;
    for (const ev of merged) {
      if (ev.type === 'ACCESS_GRANTED') grantedCount++;
      else if (ev.type === 'ACCESS_DENIED') deniedCount++;
    }

    res.json({
      card: { card40, card24, card8_16 },
      stats: {
        total: merged.length,
        granted: grantedCount,
        denied: deniedCount,
        lastEvent: merged[0] || null,
        firstEvent: merged[merged.length - 1] || null
      },
      events: merged.slice(0, limit),
      sources: {
        serverLiveCount: matchedMemoryEvents.length,
        sqliteCount: dbEvents.length
      }
    });
  } catch (err) {
    console.error('API /cards/:code/history błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Status połączenia z systemem Roger PR Master
 */
router.get('/status', authenticateToken, (req, res) => {
  res.json({
    connected: rogerClient.isConnected,
    ready: rogerClient.isLoggedIn,
    host: rogerClient.host,
    port: rogerClient.port,
    tlsEnabled: Boolean(rogerClient.tlsEnabled),
    tlsProtocol: rogerClient.tlsProtocol || null
  });
});

/**
 * Status fizycznego czytnika kart Roger RUD-2 USB
 */
router.get('/reader/status', authenticateToken, requireAnyPermission(['reader.use', 'users.create', 'users.edit']), (req, res) => {
  res.json(rudReader.getStatus());
});

/**
 * Ostatnio odczytana karta z czytnika USB
 */
router.get('/reader/last-card', authenticateToken, requireAnyPermission(['reader.use', 'users.create', 'users.edit']), (req, res) => {
  res.json(rudReader.getStatus());
});

/**
 * Wyczyszczenie ostatnio odczytanej karty
 */
router.post('/reader/clear', authenticateToken, requireAnyPermission(['reader.use', 'users.create', 'users.edit']), (req, res) => {
  rudReader.clearLastCard();
  res.json({ success: true });
});

/**
 * Wywołanie trybu odczytu karty na podłączonych agentach stacji roboczych
 */
router.post('/reader/trigger-scan', authenticateToken, requireAnyPermission(['reader.use', 'users.create', 'users.edit']), (req, res) => {
  const timeout = Math.min(Math.max(parseInt(req.body?.timeout, 10) || 30, 5), 120);
  const result = rudReader.triggerScan(timeout);
  res.json({ success: true, ...result });
});

function safeTokenEquals(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string') return false;
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Bezpośrednie przesłanie numeru odczytanej karty (REST push od agenta)
 */
router.post('/reader/push-card', (req, res) => {
  const expectedToken = String(process.env.AGENT_TOKEN || '').trim();
  if (expectedToken && !safeTokenEquals(String(req.headers['x-agent-token'] || ''), expectedToken)) {
    return res.status(401).json({ error: 'Nieprawidłowy token agenta czytnika' });
  }
  const cardData = rudReader.receiveCardFromHttp(req.body);
  if (cardData) {
    res.json({ success: true, card: cardData });
  } else {
    res.status(400).json({ error: 'Nieprawidłowy format karty (wymagany hex lub card40)' });
  }
});

/**
 * Szybkie wyszukiwanie użytkownika powiązanego z kartą (40-bit, 24-bit, HEX lub Wiegand)
 */
router.get('/reader/lookup-card', authenticateToken, requirePermission('reader.use'), async (req, res) => {
  try {
    const cardInput = (req.query.card || req.query.hex || req.query.card40 || req.query.card24 || '').trim();
    if (!cardInput) {
      return res.status(400).json({ error: 'Brak parametru karty' });
    }

    const users = await rogerClient.getUsers();
    const q = cardInput.toLowerCase();

    const matches = users.filter(u => {
      if (u.card40 && u.card40.toLowerCase() === q) return true;
      if (u.card24 && u.card24.toLowerCase() === q) return true;
      if (u.card8_16 && u.card8_16.toLowerCase() === q) return true;
      if (Array.isArray(u.cards)) {
        return u.cards.some(c =>
          (c.card40 && c.card40.toLowerCase() === q) ||
          (c.card24 && c.card24.toLowerCase() === q) ||
          (c.card8_16 && c.card8_16.toLowerCase() === q)
        );
      }
      return false;
    });

    res.json({
      query: cardInput,
      found: matches.length > 0,
      user: matches[0] || null,
      matches
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Sprawdzenie dostępności karty transpondera (weryfikacja czy karta jest wolna czy już w użyciu)
 * Obsługuje regułę: tylko jedna karta może być przypisana do osoby
 */
router.get('/cards/check-availability', authenticateToken, requireAnyPermission(['users.create', 'users.edit']), async (req, res) => {
  try {
    const cardInput = req.query.card || req.query.code || '';
    const excludeUserId = req.query.excludeUserId || null;

    let users = [];
    try {
      users = await rogerClient.getUsers();
    } catch (e) {
      console.warn('[API check-availability] Błąd pobierania listy użytkowników:', e.message);
    }

    const result = checkCardAvailability(cardInput, excludeUserId, users);
    res.json(result);
  } catch (err) {
    console.error('API /cards/check-availability błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});


/**
 * Pobranie listy użytkowników
 */
router.get('/users', authenticateToken, requirePermission('users.view'), async (req, res) => {
  try {
    if (!rogerClient.isLoggedIn) {
      return res.status(503).json({ error: `Brak aktywnego połączenia z PR Master (${rogerClient.host || 'nie skonfigurowano'})` });
    }

    const users = await rogerClient.getUsers();
    const [notesMap, pinsMap, activities] = await Promise.all([
      getAllCardholderNotes(),
      getAllUserPins(),
      getLastUserActivities()
    ]);

    const enriched = users.map(u => {
      const extra = notesMap.get(u.id);
      const pinInfo = pinsMap.get(u.id);
      const lastAct = activities.byUserId.get(u.id) || (u.card40 ? activities.byCard40.get(u.card40) : null) || null;

      return {
        ...u,
        hasPin: Boolean(pinInfo?.hasPin),
        lastActivity: lastAct,
        evidence: extra?.evidence || u.evidence || '',
        custom1: extra?.custom1 || u.custom1 || '',
        custom2: extra?.custom2 || u.custom2 || '',
        custom3: extra?.custom3 || u.custom3 || '',
        custom4: extra?.custom4 || u.custom4 || ''
      };
    });

    const query = (req.query.q || '').toLowerCase().trim();
    const groupFilter = req.query.group || '';

    let filtered = enriched;
    if (query) {
      filtered = filtered.filter(u =>
        (u.name && u.name.toLowerCase().includes(query)) ||
        String(u.id).includes(query) ||
        (u.group && u.group.toLowerCase().includes(query)) ||
        (u.card40 && u.card40.toLowerCase().includes(query)) ||
        (u.card24 && u.card24.toLowerCase().includes(query)) ||
        (u.card8_16 && u.card8_16.toLowerCase().includes(query)) ||
        (u.cardNumbers && u.cardNumbers.some(c => c.toLowerCase().includes(query))) ||
        (u.evidence && u.evidence.toLowerCase().includes(query)) ||
        (u.custom1 && u.custom1.toLowerCase().includes(query)) ||
        (u.custom2 && u.custom2.toLowerCase().includes(query)) ||
        (u.custom3 && u.custom3.toLowerCase().includes(query)) ||
        (u.custom4 && u.custom4.toLowerCase().includes(query)) ||
        (query === 'pin' && u.hasPin) ||
        (query === 'brak pin' && !u.hasPin) ||
        (u.lastActivity?.doorName && u.lastActivity.doorName.toLowerCase().includes(query)) ||
        (u.lastActivity?.date && u.lastActivity.date.toLowerCase().includes(query))
      );
    }
    if (groupFilter) {
      filtered = filtered.filter(u => u.group === groupFilter);
    }

    res.json(filtered);
  } catch (err) {
    console.error('API /users błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Pobranie szczegółów użytkownika (karta, PIN, grupy, pola dodatkowe i notatki)
 */
router.get('/users/:id', authenticateToken, requirePermission('users.view'), async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID użytkownika' });
    }
    const user = await rogerClient.getUser(userId);
    const extra = await getCardholderNotes(userId);

    const merged = {
      ...user,
      evidence: user.evidence || extra?.evidence || '',
      custom1: user.custom1 || extra?.custom1 || '',
      custom2: user.custom2 || extra?.custom2 || '',
      custom3: user.custom3 || extra?.custom3 || '',
      custom4: user.custom4 || extra?.custom4 || ''
    };

    res.json(merged);
  } catch (err) {
    console.error(`API /users/${req.params.id} błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Dodanie nowego użytkownika (karta, PIN, dane, grupa, pola dodatkowe i notatki)
 */
router.post('/users', authenticateToken, requirePermission('users.create'), async (req, res) => {
  try {
    let {
      firstName, lastName, transponderCode, keyboardCode, group, active,
      evidence, custom1, custom2, custom3, custom4
    } = req.body;

    // Sanityzacja danych wejściowych (oczyszczenie z niedozwolonych znaków i ograniczenie długości)
    firstName = cleanString(firstName, 50);
    lastName = cleanString(lastName, 50);
    group = cleanString(group, 50) || 'Bez grupy';
    evidence = cleanString(evidence, 50);
    custom1 = cleanString(custom1, 255);
    custom2 = cleanString(custom2, 255);
    custom3 = cleanString(custom3, 50);
    custom4 = cleanString(custom4, 255);

    if (!firstName && !lastName) {
      return res.status(400).json({ error: 'Należy podać co najmniej imię lub nazwisko' });
    }

    try {
      transponderCode = validateAndCleanCardCode(transponderCode);
    } catch (valErr) {
      return res.status(400).json({ error: valErr.message });
    }

    try {
      keyboardCode = validateAndCleanPinCode(keyboardCode);
    } catch (pinErr) {
      return res.status(400).json({ error: pinErr.message });
    }

    // Weryfikacja unikalności karty – sprawdzenie czy karta nie jest już przypisana do innej osoby
    if (transponderCode) {
      const users = await rogerClient.getUsers();
      const availability = checkCardAvailability(transponderCode, null, users);
      if (!availability.available) {
        return res.status(400).json({
          error: availability.message,
          code: 'CARD_ALREADY_IN_USE',
          owner: availability.owner
        });
      }
    }

    const result = await rogerClient.addUser({
      firstName,
      lastName,
      transponderCode: transponderCode || '',
      keyboardCode: keyboardCode || '',
      group: group || 'Bez grupy',
      active: active !== false,
      evidence: evidence || '',
      custom1: custom1 || '',
      custom2: custom2 || '',
      custom3: custom3 || '',
      custom4: custom4 || ''
    });

    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('ADD_USER', null, { firstName, lastName, transponderCode, group, evidence, custom1 }, req.user?.username || 'admin', ip);

    res.status(201).json({
      success: true,
      message: 'Użytkownik został pomyślnie utworzony',
      log: result?.log || '',
      lines: result?.lines || [],
      hasWarnings: result?.hasWarnings || false
    });
  } catch (err) {
    console.error('API POST /users błąd:', err.message);
    res.status(400).json({ error: err.message });
  }
});

/**
 * Edycja istniejącego użytkownika
 */
router.put('/users/:id', authenticateToken, requirePermission('users.edit'), async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID użytkownika' });
    }
    let {
      firstName, lastName, transponderCode, keyboardCode, group, active,
      evidence, custom1, custom2, custom3, custom4
    } = req.body;

    // Sanityzacja danych wejściowych
    firstName = cleanString(firstName, 50);
    lastName = cleanString(lastName, 50);
    group = cleanString(group, 50) || 'Bez grupy';
    evidence = cleanString(evidence, 50);
    custom1 = cleanString(custom1, 255);
    custom2 = cleanString(custom2, 255);
    custom3 = cleanString(custom3, 50);
    custom4 = cleanString(custom4, 255);

    if (!firstName && !lastName) {
      return res.status(400).json({ error: 'Należy podać co najmniej imię lub nazwisko' });
    }

    try {
      transponderCode = validateAndCleanCardCode(transponderCode);
    } catch (valErr) {
      return res.status(400).json({ error: valErr.message });
    }

    try {
      keyboardCode = validateAndCleanPinCode(keyboardCode);
    } catch (pinErr) {
      return res.status(400).json({ error: pinErr.message });
    }

    // Weryfikacja unikalności karty – sprawdzenie czy karta nie jest przypisana do kogoś innego
    if (transponderCode) {
      const users = await rogerClient.getUsers();
      const availability = checkCardAvailability(transponderCode, userId, users);
      if (!availability.available) {
        return res.status(400).json({
          error: availability.message,
          code: 'CARD_ALREADY_IN_USE',
          owner: availability.owner
        });
      }
    }

    const result = await rogerClient.updateUser(userId, {
      firstName,
      lastName,
      transponderCode: transponderCode || '',
      keyboardCode: keyboardCode || '',
      group: group || 'Bez grupy',
      active: active !== false,
      evidence: evidence || '',
      custom1: custom1 || '',
      custom2: custom2 || '',
      custom3: custom3 || '',
      custom4: custom4 || ''
    });

    // Zapisujemy dodatkowe pola do lokalnej bazy SQLite
    await saveCardholderNotes(userId, {
      evidence: evidence || '',
      custom1: custom1 || '',
      custom2: custom2 || '',
      custom3: custom3 || '',
      custom4: custom4 || ''
    });

    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('UPDATE_USER', userId, { firstName, lastName, transponderCode, group, active, evidence, custom1 }, req.user?.username || 'admin', ip);

    res.json({
      success: true,
      message: 'Dane użytkownika zostały zaktualizowane',
      log: result?.log || '',
      lines: result?.lines || [],
      hasWarnings: result?.hasWarnings || false
    });
  } catch (err) {
    console.error(`API PUT /users/${req.params.id} błąd:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

/**
 * Usunięcie użytkownika
 */
router.delete('/users/:id', authenticateToken, requirePermission('users.delete'), async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID użytkownika' });
    }
    const result = await rogerClient.deleteUser(userId);

    await deleteCardholderNotes(userId);

    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('DELETE_USER', userId, {}, req.user?.username || 'admin', ip);

    res.json({
      success: true,
      message: `Użytkownik ${userId} został usunięty`,
      log: result?.log || '',
      lines: result?.lines || [],
      hasWarnings: result?.hasWarnings || false
    });
  } catch (err) {
    console.error(`API DELETE /users/${req.params.id} błąd:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

/**
 * Pobranie listy grup dostępu
 */
router.get('/groups', authenticateToken, requireAnyPermission(['users.view', 'doors.view']), async (req, res) => {
  try {
    // Pobieramy grupy z szablonu użytkownika -1
    const tpl = await rogerClient.getUser(-1);
    res.json(tpl.availableGroups || []);
  } catch (err) {
    console.error('API /groups błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Pobranie listy drzwi i ich bieżących stanów
 */
router.get('/doors', authenticateToken, requirePermission('doors.view'), async (req, res) => {
  try {
    const [doors, doorSettings] = await Promise.all([
      rogerClient.getDoors(),
      getAllDoorSettings()
    ]);
    let backfilled = false;
    const enriched = doors.map(d => {
      const ds = doorSettings[Number(d.id)];
      if (ds && !ds.doorName && d.name) {
        backfilled = true;
        saveDoorSettings(d.id, {
          sensorEnabled: ds.sensorEnabled,
          sensorInverted: ds.sensorInverted,
          doorName: d.name
        }).catch(() => {});
      }
      return {
        ...d,
        sensorEnabled: ds ? ds.sensorEnabled : true,
        sensorInverted: ds ? ds.sensorInverted : false
      };
    });
    if (backfilled) {
      refreshSensorFilterCache().catch(() => {});
    }
    res.json(enriched);
  } catch (err) {
    console.error('API /doors błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Zapis ustawień czujnika dla konkretnych drzwi (obecność czujnika / odwrócenie logiki NO/NC)
 * Dostępne wyłącznie dla roli ADMIN.
 */
router.put('/doors/:id/settings', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const doorId = parseInt(req.params.id, 10);
    if (!Number.isInteger(doorId) || doorId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID drzwi' });
    }
    const sensorEnabled = req.body?.sensorEnabled !== false;
    const sensorInverted = Boolean(req.body?.sensorInverted);
    let doorName = String(req.body?.doorName || '').trim();
    if (!doorName) {
      try {
        const doors = await rogerClient.getDoors();
        const found = doors.find(d => Number(d.id) === doorId);
        if (found?.name) doorName = found.name;
      } catch (_) {}
    }

    const saved = await saveDoorSettings(doorId, { sensorEnabled, sensorInverted, doorName });
    await refreshSensorFilterCache();
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('UPDATE_DOOR_SETTINGS', doorId, { doorName: saved.doorName, sensorEnabled: saved.sensorEnabled, sensorInverted: saved.sensorInverted }, req.user?.username || 'admin', ip);

    res.json({ success: true, ...saved });
  } catch (err) {
    console.error(`API PUT /doors/${req.params.id}/settings błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Natywne impulsowe otwarcie drzwi (Controller_OpenDoor — czas otwarcia kontroluje kontroler RACS 4)
 */
router.post('/doors/:id/pulse', authenticateToken, requirePermission('doors.pulse'), async (req, res) => {
  try {
    const doorId = parseInt(req.params.id, 10);
    if (!Number.isInteger(doorId) || doorId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID drzwi' });
    }

    const result = await rogerClient.pulseDoor(doorId);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('PULSE_DOOR', doorId, { command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, message: `Wysłano impuls otwarcia (Controller_OpenDoor) dla drzwi #${doorId}` });
  } catch (err) {
    console.error(`API /doors/${req.params.id}/pulse błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Uzbrojenie lub rozbrojenie pojedynczego kontrolera drzwi (SwitchToOFF / SwitchToON)
 */
router.post('/doors/:id/arm', authenticateToken, requirePermission('doors.mode'), async (req, res) => {
  try {
    const doorId = parseInt(req.params.id, 10);
    if (!Number.isInteger(doorId) || doorId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID drzwi' });
    }
    if (typeof req.body?.armed !== 'boolean') {
      return res.status(400).json({ error: 'Wymagane pole boolean: "armed" (true = uzbrój, false = rozbrój).' });
    }
    const armed = req.body.armed;

    const result = await rogerClient.setDoorArmed(doorId, armed);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit(armed ? 'ARM_DOOR' : 'DISARM_DOOR', doorId, { armed, command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, doorId, armed });
  } catch (err) {
    console.error(`API /doors/${req.params.id}/arm błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Globalne uzbrojenie lub rozbrojenie wszystkich kontrolerów w obiekcie
 */
router.post('/doors/entire-arm', authenticateToken, requirePermission('doors.entire_mode'), async (req, res) => {
  try {
    if (typeof req.body?.armed !== 'boolean') {
      return res.status(400).json({ error: 'Wymagane pole boolean: "armed" (true = uzbrój, false = rozbrój).' });
    }
    const armed = req.body.armed;

    const result = await rogerClient.setEntireDoorsArmed(armed);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit(armed ? 'ARM_ALL_DOORS' : 'DISARM_ALL_DOORS', 'ALL', { armed, command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, armed });
  } catch (err) {
    console.error('API /doors/entire-arm błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Kasowanie alarmu pojedynczego kontrolera drzwi
 */
router.post('/doors/:id/cancel-alarm', authenticateToken, requirePermission('doors.mode'), async (req, res) => {
  try {
    const doorId = parseInt(req.params.id, 10);
    if (!Number.isInteger(doorId) || doorId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID drzwi' });
    }

    const result = await rogerClient.cancelDoorAlarm(doorId);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('CANCEL_DOOR_ALARM', doorId, { command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, doorId, message: `Wysłano komendę kasowania alarmu dla drzwi #${doorId}` });
  } catch (err) {
    console.error(`API /doors/${req.params.id}/cancel-alarm błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Kasowanie wszystkich aktywnych alarmów w systemie
 */
router.post('/doors/cancel-all-alarms', authenticateToken, requirePermission('doors.entire_mode'), async (req, res) => {
  try {
    const result = await rogerClient.cancelAllAlarms();
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('CANCEL_ALL_ALARMS', 'ALL', { command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, message: 'Wysłano komendę skasowania wszystkich alarmów.' });
  } catch (err) {
    console.error('API /doors/cancel-all-alarms błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Zdalna synchronizacja zegarów kontrolerów z serwerem PR Master (tylko ADMIN)
 */
router.post('/system/sync-clocks', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const result = await rogerClient.syncSystemClocks();
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('SYNC_SYSTEM_CLOCKS', 'ALL', { command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, message: 'Wysłano polecenie synchronizacji zegarów kontrolerów z PR Master.' });
  } catch (err) {
    console.error('API /system/sync-clocks błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Pobranie mapy dostępu (grupa -> dozwolone strefy i harmonogramy)
 */
router.get('/access-map', authenticateToken, requireAnyPermission(['users.view', 'doors.view']), async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    const data = await rogerClient.getAccessMap(force);
    res.json(data);
  } catch (err) {
    console.error('API /access-map błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Pobranie topologii stref wraz z przypisanymi czytnikami/drzwiami
 */
router.get('/zones', authenticateToken, requirePermission('doors.view'), async (req, res) => {
  try {
    const force = req.query.refresh === '1';
    const zones = await rogerClient.getZonesWithReaders(force);
    res.json(zones);
  } catch (err) {
    console.error('API /zones błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Zmiana trybu pracy całej strefy
 */
router.post('/zones/:id/mode', authenticateToken, requirePermission('doors.mode'), async (req, res) => {
  try {
    const zoneId = parseInt(req.params.id, 10);
    if (!Number.isInteger(zoneId) || zoneId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID strefy' });
    }
    const { mode, zoneName = '' } = req.body || {};
    if (!VALID_DOOR_MODES.includes(mode)) {
      return res.status(400).json({
        error: 'Nieprawidłowy tryb. Dopuszczalne: "normal", "unlock", "conditional_unlock" lub "lock"'
      });
    }

    const result = await rogerClient.setZoneMode(zoneId, mode);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('SET_ZONE_MODE', zoneId, { zoneName: String(zoneName || '').trim(), mode, command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, zoneId, mode });
  } catch (err) {
    console.error(`API /zones/${req.params.id}/mode błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Uzbrojenie lub rozbrojenie całej strefy
 */
router.post('/zones/:id/arm', authenticateToken, requirePermission('doors.mode'), async (req, res) => {
  try {
    const zoneId = parseInt(req.params.id, 10);
    if (!Number.isInteger(zoneId) || zoneId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID strefy' });
    }
    if (typeof req.body?.armed !== 'boolean') {
      return res.status(400).json({ error: 'Wymagane pole boolean: "armed" (true = uzbrój, false = rozbrój).' });
    }
    const armed = req.body.armed;
    const zoneName = String(req.body?.zoneName || '').trim();

    const result = await rogerClient.setZoneArmed(zoneId, armed);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit(armed ? 'ARM_ZONE' : 'DISARM_ZONE', zoneId, { zoneName, armed, command: result.command }, req.user?.username || 'admin', ip);

    res.json({ success: true, zoneId, armed });
  } catch (err) {
    console.error(`API /zones/${req.params.id}/arm błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

const VALID_DOOR_MODES = ['normal', 'unlock', 'conditional_unlock', 'lock'];

/**
 * Ustawienie trybu drzwi (Normalny / Odblokowane / War. Odblokowane / Zablokowane)
 */
router.post('/doors/:id/mode', authenticateToken, requirePermission('doors.mode'), async (req, res) => {
  try {
    const doorId = parseInt(req.params.id, 10);
    if (!Number.isInteger(doorId) || doorId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID drzwi' });
    }
    const { mode } = req.body || {};

    if (!VALID_DOOR_MODES.includes(mode)) {
      return res.status(400).json({
        error: 'Nieprawidłowy tryb. Dopuszczalne: "normal", "unlock", "conditional_unlock" lub "lock"'
      });
    }

    await rogerClient.setDoorMode(doorId, mode);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('SET_DOOR_MODE', doorId, { mode }, req.user?.username || 'admin', ip);

    res.json({ success: true, mode });
  } catch (err) {
    console.error(`API /doors/${req.params.id}/mode błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Globalna zmiana trybu wszystkich drzwi w obiekcie
 */
router.post('/doors/entire-mode', authenticateToken, requirePermission('doors.entire_mode'), async (req, res) => {
  try {
    const { mode } = req.body || {};
    if (!VALID_DOOR_MODES.includes(mode)) {
      return res.status(400).json({
        error: 'Nieprawidłowy tryb. Dopuszczalne: "normal", "unlock", "conditional_unlock" lub "lock"'
      });
    }

    await rogerClient.setEntireDoorsMode(mode);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('SET_ENTIRE_DOORS_MODE', 'ALL', { mode }, req.user?.username || 'admin', ip);

    res.json({ success: true, mode });
  } catch (err) {
    console.error('API /doors/entire-mode błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Test komunikacji z pojedynczym kontrolerem drzwi / zamkiem
 */
router.post('/doors/:id/test', authenticateToken, requirePermission('doors.test'), async (req, res) => {
  try {
    const doorId = parseInt(req.params.id, 10);
    if (!Number.isInteger(doorId) || doorId <= 0) {
      return res.status(400).json({ error: 'Nieprawidłowe ID drzwi' });
    }
    const result = await rogerClient.testDoor(doorId);
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('TEST_DOOR_COMMUNICATION', doorId, result, req.user?.username || 'admin', ip);
    res.json(result);
  } catch (err) {
    console.error(`API /doors/${req.params.id}/test błąd:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Sekwencyjny test komunikacji ze wszystkimi zamkami naraz
 */
router.post('/doors/test-all', authenticateToken, requirePermission('doors.test'), async (req, res) => {
  try {
    const result = await rogerClient.testAllDoors();
    const ip = cleanIp(req.ip || req.socket.remoteAddress || '');
    await logAudit('TEST_ALL_DOORS_COMMUNICATION', 'ALL', { total: result.total, successCount: result.successCount }, req.user?.username || 'admin', ip);
    res.json(result);
  } catch (err) {
    console.error('API /doors/test-all błąd:', err.message);
    res.status(500).json({ error: err.message });
  }
});

/**
 * Dziennik zdarzeń i operacji
 */
router.get('/audit', authenticateToken, requirePermission('audit.view'), async (req, res) => {
  try {
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 2000, 1), 5000);
    const logs = await getAuditLogs(limit);
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==============================================================================
// OPCJE PROGRAMU I DIAGNOSTYKA SERWERA (TYLKO DLA ROLI ADMIN)
// ==============================================================================

router.get('/settings', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const settings = await getSettings();
    res.json({
      settings,
      rogerConfig: {
        host: rogerClient.host || '',
        port: rogerClient.port || 64181,
        username: rogerClient.username || 'ADMIN'
      }
    });
  } catch (err) {
    res.status(500).json({ error: 'Błąd odczytu ustawień programu' });
  }
});

router.post('/settings', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const body = req.body || {};
    const updates = {};

    if (body.session_timeout_days !== undefined) {
      const days = parseInt(body.session_timeout_days, 10);
      if (!Number.isFinite(days) || days < 1 || days > 90) {
        return res.status(400).json({ error: 'Czas trwania sesji musi być liczbą dni od 1 do 90.' });
      }
      updates.session_timeout_days = String(days);
    }

    if (body.audit_log_retention_days !== undefined) {
      const days = parseInt(body.audit_log_retention_days, 10);
      if (!Number.isFinite(days) || days < 0 || days > 3650) {
        return res.status(400).json({ error: 'Retencja dziennika operacji musi mieścić się w zakresie 0–3650 dni.' });
      }
      updates.audit_log_retention_days = String(days);
    }

    if (body.access_events_retention_days !== undefined) {
      const days = parseInt(body.access_events_retention_days, 10);
      if (!Number.isFinite(days) || days < 0 || days > 3650) {
        return res.status(400).json({ error: 'Retencja zdarzeń przejść musi mieścić się w zakresie 0–3650 dni.' });
      }
      updates.access_events_retention_days = String(days);
    }

    if (body.app_url !== undefined) {
      const rawUrl = String(body.app_url || '').trim();
      if (rawUrl) {
        if (rawUrl.length > 200) {
          return res.status(400).json({ error: 'Adres aplikacji (URL) jest zbyt długi.' });
        }
        try {
          const parsed = new URL(rawUrl);
          if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return res.status(400).json({ error: 'Adres aplikacji musi zaczynać się od http:// lub https://.' });
          }
        } catch (_) {
          return res.status(400).json({ error: 'Nieprawidłowy format adresu URL aplikacji.' });
        }
      }
      updates.app_url = rawUrl;
    }

    if (body.hide_disabled_sensor_events !== undefined) {
      const val = body.hide_disabled_sensor_events === true || String(body.hide_disabled_sensor_events) === 'true';
      updates.hide_disabled_sensor_events = val ? 'true' : 'false';
    }

    const saved = await saveSettings(updates);
    await refreshSensorFilterCache();
    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await logAudit('SETTINGS_UPDATED', 'system', updates, req.user?.username || 'admin', ip);

    res.json({ success: true, settings: saved });
  } catch (err) {
    console.error('API POST /settings błąd:', err.message);
    res.status(500).json({ error: 'Błąd zapisywania ustawień programu' });
  }
});

router.post('/settings/cleanup', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const result = await cleanupOldRecords();
    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await logAudit('DB_CLEANUP', 'system', result, req.user?.username || 'admin', ip);
    res.json({ success: true, ...result });
  } catch (err) {
    res.status(500).json({ error: 'Błąd czyszczenia archiwalnych rekordów' });
  }
});

// ==============================================================================
// KONFIGURACJA POŁĄCZENIA Z SERWEREM ROGER PR MASTER (TYLKO DLA ROLI ADMIN)
// ==============================================================================

const PRMASTER_CONFIG_PATH = path.join(SERVER_ROOT, 'config.json');
const PRMASTER_TLS_DIR = path.join(SERVER_ROOT, 'data', 'prmaster-tls');
const PRMASTER_CA_FILE = path.join(PRMASTER_TLS_DIR, 'ca.crt');
const PRMASTER_CLIENT_CERT_FILE = path.join(PRMASTER_TLS_DIR, 'client.crt');
const PRMASTER_CLIENT_KEY_FILE = path.join(PRMASTER_TLS_DIR, 'client.key');

function isValidCertPem(pem) {
  return typeof pem === 'string' && pem.includes('-----BEGIN CERTIFICATE-----') && pem.includes('-----END CERTIFICATE-----');
}

function isValidKeyPem(pem) {
  return typeof pem === 'string' && /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/.test(pem) && /-----END [A-Z0-9 ]*PRIVATE KEY-----/.test(pem);
}

function ensureTlsDir() {
  if (!fs.existsSync(PRMASTER_TLS_DIR)) {
    fs.mkdirSync(PRMASTER_TLS_DIR, { recursive: true, mode: 0o700 });
  }
  try { fs.chmodSync(PRMASTER_TLS_DIR, 0o700); } catch (_) {}
}

function validatePrMasterInput({ host, port, username, password, tlsServerName, tlsFingerprint }) {
  const cleanHost = String(host || '').trim();
  const cleanPort = parseInt(port, 10);
  const cleanUser = String(username || '').trim();
  const hasNewPassword = typeof password === 'string' && password.length > 0;
  const cleanServerName = String(tlsServerName || '').trim();
  const cleanFingerprint = String(tlsFingerprint || '').trim();

  if (!cleanHost || cleanHost.length > 253 || /[\r\n\s]/.test(cleanHost)) {
    return { error: 'Podaj poprawny adres IP lub nazwę hosta serwera PR Master.' };
  }
  if (!Number.isInteger(cleanPort) || cleanPort < 1 || cleanPort > 65535) {
    return { error: 'Port TCP musi być liczbą z zakresu 1–65535.' };
  }
  if (!cleanUser || cleanUser.length > 64 || /[\r\n]/.test(cleanUser)) {
    return { error: 'Podaj poprawny login operatora PR Master.' };
  }
  if (hasNewPassword && (password.length > 128 || /[\r\n]/.test(password))) {
    return { error: 'Hasło operatora zawiera niedozwolone znaki lub jest zbyt długie.' };
  }
  if (cleanServerName && (cleanServerName.length > 253 || /[\r\n\s]/.test(cleanServerName))) {
    return { error: 'Nieprawidłowa nazwa hosta TLS (SNI).' };
  }
  if (cleanFingerprint) {
    const hexOnly = cleanFingerprint.replace(/[^a-fA-F0-9]/g, '');
    if (hexOnly.length !== 64) {
      return { error: 'Odcisk SHA-256 certyfikatu serwera musi mieć dokładnie 64 znaki szesnastkowe (HEX).' };
    }
  }
  return { cleanHost, cleanPort, cleanUser, hasNewPassword, cleanServerName, cleanFingerprint };
}

router.get('/prmaster-config', authenticateToken, requireRole(['ADMIN']), (req, res) => {
  const caPath = rogerClient.tlsCaPath || PRMASTER_CA_FILE;
  const certPath = rogerClient.tlsClientCertPath || PRMASTER_CLIENT_CERT_FILE;
  const keyPath = rogerClient.tlsClientKeyPath || PRMASTER_CLIENT_KEY_FILE;
  res.json({
    host: rogerClient.host || '',
    port: rogerClient.port || 64181,
    username: rogerClient.username || 'ADMIN',
    hasPassword: Boolean(rogerClient.password),
    connected: Boolean(rogerClient.isConnected),
    ready: Boolean(rogerClient.isLoggedIn),
    tlsEnabled: Boolean(rogerClient.tlsEnabled),
    tlsServerName: rogerClient.tlsServerName || '',
    tlsFingerprint: rogerClient.tlsFingerprint || '',
    tlsRejectUnauthorized: rogerClient.tlsRejectUnauthorized !== false,
    tlsProtocol: rogerClient.tlsProtocol || null,
    hasCaCert: Boolean(caPath && fs.existsSync(caPath)),
    hasClientCert: Boolean(certPath && fs.existsSync(certPath)),
    hasClientKey: Boolean(keyPath && fs.existsSync(keyPath))
  });
});

router.post('/prmaster-config/test', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const body = req.body || {};
    const validated = validatePrMasterInput(body);
    if (validated.error) {
      return res.status(400).json({ success: false, error: validated.error });
    }
    const passwordToTest = validated.hasNewPassword
      ? body.password
      : (body.useSavedPassword === false ? '' : (rogerClient.password || ''));

    const caPem = body.clearCaCert ? '' : String(body.caCertPem || '').trim();
    const clientCertPem = body.clearClientCert ? '' : String(body.clientCertPem || '').trim();
    const clientKeyPem = body.clearClientCert ? '' : String(body.clientKeyPem || '').trim();

    if (caPem && !isValidCertPem(caPem)) {
      return res.status(400).json({ success: false, error: 'Nieprawidłowy format certyfikatu CA (wymagany PEM).' });
    }
    if (clientCertPem && !isValidCertPem(clientCertPem)) {
      return res.status(400).json({ success: false, error: 'Nieprawidłowy format certyfikatu klienta mTLS (wymagany PEM).' });
    }
    if (clientKeyPem && !isValidKeyPem(clientKeyPem)) {
      return res.status(400).json({ success: false, error: 'Nieprawidłowy format klucza prywatnego klienta mTLS (wymagany PEM).' });
    }

    const result = await testPrMasterConnection({
      host: validated.cleanHost,
      port: validated.cleanPort,
      username: validated.cleanUser,
      password: passwordToTest,
      timeoutMs: 6000,
      tlsEnabled: Boolean(body.tlsEnabled),
      tlsServerName: validated.cleanServerName,
      tlsFingerprint: validated.cleanFingerprint,
      tlsRejectUnauthorized: body.tlsRejectUnauthorized !== false,
      tlsCaPath: body.clearCaCert ? '' : (rogerClient.tlsCaPath || PRMASTER_CA_FILE),
      tlsClientCertPath: body.clearClientCert ? '' : (rogerClient.tlsClientCertPath || PRMASTER_CLIENT_CERT_FILE),
      tlsClientKeyPath: body.clearClientCert ? '' : (rogerClient.tlsClientKeyPath || PRMASTER_CLIENT_KEY_FILE),
      caPem,
      clientCertPem,
      clientKeyPem
    });

    if (result.success) {
      return res.json(result);
    }
    return res.status(502).json(result);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message || 'Błąd testowania połączenia z PR Master.' });
  }
});

router.post('/prmaster-config', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    const body = req.body || {};
    const validated = validatePrMasterInput(body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }

    const caPem = String(body.caCertPem || '').trim();
    const clientCertPem = String(body.clientCertPem || '').trim();
    const clientKeyPem = String(body.clientKeyPem || '').trim();

    if (caPem && !isValidCertPem(caPem)) {
      return res.status(400).json({ error: 'Nieprawidłowy format certyfikatu CA (wymagany format PEM).' });
    }
    if (clientCertPem && !isValidCertPem(clientCertPem)) {
      return res.status(400).json({ error: 'Nieprawidłowy format certyfikatu klienta mTLS (wymagany format PEM).' });
    }
    if (clientKeyPem && !isValidKeyPem(clientKeyPem)) {
      return res.status(400).json({ error: 'Nieprawidłowy format klucza prywatnego klienta mTLS (wymagany format PEM).' });
    }

    let nextCaPath = rogerClient.tlsCaPath || '';
    let nextClientCertPath = rogerClient.tlsClientCertPath || '';
    let nextClientKeyPath = rogerClient.tlsClientKeyPath || '';

    if (body.clearCaCert) {
      try { if (fs.existsSync(PRMASTER_CA_FILE)) fs.unlinkSync(PRMASTER_CA_FILE); } catch (_) {}
      nextCaPath = '';
    } else if (caPem) {
      ensureTlsDir();
      fs.writeFileSync(PRMASTER_CA_FILE, caPem + '\n', { mode: 0o600 });
      try { fs.chmodSync(PRMASTER_CA_FILE, 0o600); } catch (_) {}
      nextCaPath = PRMASTER_CA_FILE;
    }

    if (body.clearClientCert) {
      try { if (fs.existsSync(PRMASTER_CLIENT_CERT_FILE)) fs.unlinkSync(PRMASTER_CLIENT_CERT_FILE); } catch (_) {}
      try { if (fs.existsSync(PRMASTER_CLIENT_KEY_FILE)) fs.unlinkSync(PRMASTER_CLIENT_KEY_FILE); } catch (_) {}
      nextClientCertPath = '';
      nextClientKeyPath = '';
    } else {
      if (clientCertPem) {
        ensureTlsDir();
        fs.writeFileSync(PRMASTER_CLIENT_CERT_FILE, clientCertPem + '\n', { mode: 0o600 });
        try { fs.chmodSync(PRMASTER_CLIENT_CERT_FILE, 0o600); } catch (_) {}
        nextClientCertPath = PRMASTER_CLIENT_CERT_FILE;
      }
      if (clientKeyPem) {
        ensureTlsDir();
        fs.writeFileSync(PRMASTER_CLIENT_KEY_FILE, clientKeyPem + '\n', { mode: 0o600 });
        try { fs.chmodSync(PRMASTER_CLIENT_KEY_FILE, 0o600); } catch (_) {}
        nextClientKeyPath = PRMASTER_CLIENT_KEY_FILE;
      }
    }

    const nextPassword = validated.hasNewPassword ? body.password : (rogerClient.password || '');
    const nextTlsEnabled = Boolean(body.tlsEnabled);
    const nextRejectUnauthorized = body.tlsRejectUnauthorized !== false;

    let existingCfg = { webPort: 3005 };
    if (fs.existsSync(PRMASTER_CONFIG_PATH)) {
      try {
        existingCfg = { ...existingCfg, ...JSON.parse(fs.readFileSync(PRMASTER_CONFIG_PATH, 'utf8')) };
      } catch (_) {}
    }

    const nextCfg = {
      ...existingCfg,
      rogerHost: validated.cleanHost,
      rogerPort: validated.cleanPort,
      username: validated.cleanUser,
      password: nextPassword,
      tlsEnabled: nextTlsEnabled,
      tlsServerName: validated.cleanServerName,
      tlsFingerprint: validated.cleanFingerprint,
      tlsRejectUnauthorized: nextRejectUnauthorized,
      tlsCaPath: nextCaPath,
      tlsClientCertPath: nextClientCertPath,
      tlsClientKeyPath: nextClientKeyPath
    };

    fs.writeFileSync(PRMASTER_CONFIG_PATH, JSON.stringify(nextCfg, null, 2) + '\n', { mode: 0o600 });
    try { fs.chmodSync(PRMASTER_CONFIG_PATH, 0o600); } catch (_) {}

    rogerClient.reconfigure({
      host: validated.cleanHost,
      port: validated.cleanPort,
      username: validated.cleanUser,
      password: nextPassword,
      tlsEnabled: nextTlsEnabled,
      tlsServerName: validated.cleanServerName,
      tlsFingerprint: validated.cleanFingerprint,
      tlsRejectUnauthorized: nextRejectUnauthorized,
      tlsCaPath: nextCaPath,
      tlsClientCertPath: nextClientCertPath,
      tlsClientKeyPath: nextClientKeyPath
    });

    const ip = cleanIp(req.ip || req.socket?.remoteAddress || '');
    await logAudit(
      'PRMASTER_CONFIG_UPDATED',
      `${validated.cleanHost}:${validated.cleanPort}`,
      {
        host: validated.cleanHost,
        port: validated.cleanPort,
        username: validated.cleanUser,
        passwordChanged: validated.hasNewPassword,
        tlsEnabled: nextTlsEnabled,
        hasCaCert: Boolean(nextCaPath && fs.existsSync(nextCaPath)),
        hasClientCert: Boolean(nextClientCertPath && fs.existsSync(nextClientCertPath))
      },
      req.user?.username || 'admin',
      ip
    );

    res.json({
      success: true,
      message: nextTlsEnabled
        ? 'Konfiguracja PR Master (TLS/mTLS) została zapisana. Trwa nawiązywanie szyfrowanego połączenia...'
        : 'Konfiguracja PR Master została zapisana. Trwa nawiązywanie połączenia...',
      config: {
        host: validated.cleanHost,
        port: validated.cleanPort,
        username: validated.cleanUser,
        hasPassword: Boolean(nextPassword),
        tlsEnabled: nextTlsEnabled,
        tlsServerName: validated.cleanServerName,
        tlsFingerprint: validated.cleanFingerprint,
        tlsRejectUnauthorized: nextRejectUnauthorized,
        hasCaCert: Boolean(nextCaPath && fs.existsSync(nextCaPath)),
        hasClientCert: Boolean(nextClientCertPath && fs.existsSync(nextClientCertPath)),
        hasClientKey: Boolean(nextClientKeyPath && fs.existsSync(nextClientKeyPath))
      }
    });
  } catch (err) {
    console.error('API POST /prmaster-config błąd:', err.message);
    res.status(500).json({ error: 'Błąd zapisywania konfiguracji połączenia z PR Master.' });
  }
});

function readSslCertificateInfo() {
  const candidates = [];
  if (process.env.SSL_CERT_PATH) {
    candidates.push(String(process.env.SSL_CERT_PATH).trim());
  }
  try {
    const leLiveDir = '/etc/letsencrypt/live';
    if (fs.existsSync(leLiveDir)) {
      const entries = fs.readdirSync(leLiveDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          candidates.push(path.join(leLiveDir, entry.name, 'fullchain.pem'));
        }
      }
    }
  } catch (_) {}
  candidates.push('/etc/nginx/ssl/roger.crt', '/etc/ssl/certs/ssl-cert-snakeoil.pem');

  for (const certPath of candidates) {
    try {
      if (!fs.existsSync(certPath)) continue;
      const pem = fs.readFileSync(certPath, 'utf8');
      const cert = new crypto.X509Certificate(pem);
      const validToDate = new Date(cert.validTo);
      const validFromDate = new Date(cert.validFrom);
      const daysRemaining = Math.floor((validToDate.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
      const isLetsEncrypt = /let'?s encrypt/i.test(cert.issuer) || certPath.includes('letsencrypt');

      return {
        present: true,
        path: certPath,
        subject: cert.subject.replace(/\n/g, ', '),
        issuer: cert.issuer.replace(/\n/g, ', '),
        validFrom: validFromDate.toISOString(),
        validTo: validToDate.toISOString(),
        daysRemaining,
        isLetsEncrypt
      };
    } catch (_) {
      continue;
    }
  }

  return { present: false };
}

router.get('/system-status', authenticateToken, requireRole(['ADMIN']), async (req, res) => {
  try {
    let disk = null;
    try {
      const { stdout } = await execFileAsync('df', ['-B1', '/'], { timeout: 3000 });
      const lines = stdout.trim().split('\n');
      if (lines.length >= 2) {
        const parts = lines[1].trim().split(/\s+/);
        const totalBytes = Number(parts[1]);
        const usedBytes = Number(parts[2]);
        const freeBytes = Number(parts[3]);
        if (Number.isFinite(totalBytes) && totalBytes > 0) {
          disk = {
            totalBytes,
            usedBytes,
            freeBytes,
            usedPercent: Math.round((usedBytes / totalBytes) * 100)
          };
        }
      }
    } catch (_) {}

    let appSizeBytes = null;
    try {
      const { stdout } = await execFileAsync('du', ['-sb', APP_ROOT], { timeout: 4000 });
      const first = stdout.trim().split(/\s+/)[0];
      const parsed = Number(first);
      if (Number.isFinite(parsed)) appSizeBytes = parsed;
    } catch (_) {}

    const dbPath = path.join(SERVER_ROOT, 'roger.sqlite');
    let dbSizeBytes = null;
    try {
      if (fs.existsSync(dbPath)) {
        dbSizeBytes = fs.statSync(dbPath).size;
      }
    } catch (_) {}

    const [usersCountRow, eventsCountRow, auditCountRow] = await Promise.all([
      get('SELECT COUNT(*) as cnt FROM users').catch(() => ({ cnt: 0 })),
      get('SELECT COUNT(*) as cnt FROM access_events').catch(() => ({ cnt: 0 })),
      get('SELECT COUNT(*) as cnt FROM activity_logs').catch(() => ({ cnt: 0 }))
    ]);

    const mem = process.memoryUsage();
    const ssl = readSslCertificateInfo();

    let rogerUsersCount = null;
    if (Array.isArray(rogerClient.usersCache)) {
      rogerUsersCount = rogerClient.usersCache.length;
    } else if (rogerClient.users && typeof rogerClient.users.size === 'number') {
      rogerUsersCount = rogerClient.users.size;
    }

    res.json({
      disk,
      appSizeBytes,
      database: {
        sizeBytes: dbSizeBytes,
        panelUsers: Number(usersCountRow?.cnt || 0),
        accessEvents: Number(eventsCountRow?.cnt || 0),
        auditLogs: Number(auditCountRow?.cnt || 0),
        rogerUsers: rogerUsersCount
      },
      uptime: {
        processSeconds: Math.floor(process.uptime()),
        osSeconds: Math.floor(os.uptime())
      },
      memory: {
        rssBytes: mem.rss,
        heapUsedBytes: mem.heapUsed,
        totalBytes: os.totalmem(),
        freeBytes: os.freemem()
      },
      appVersion: APP_VERSION,
      nodeVersion: process.version,
      hostname: os.hostname(),
      ssl,
      roger: {
        connected: Boolean(rogerClient.isConnected),
        ready: Boolean(rogerClient.isLoggedIn),
        host: rogerClient.host || '',
        port: rogerClient.port || 64181,
        tlsEnabled: Boolean(rogerClient.tlsEnabled),
        tlsProtocol: rogerClient.tlsProtocol || null
      },
      reader: rudReader.getStatus(),
      checkedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('API GET /system-status błąd:', err.message);
    res.status(500).json({ error: 'Błąd pobierania statusu serwera' });
  }
});
