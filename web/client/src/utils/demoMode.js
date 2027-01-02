/**
 * Tryb demo (anonimizacja warstwy wyświetlania po stronie przeglądarki).
 *
 * - Nie modyfikuje bazy danych SQLite ani kontrolera Roger PR Master.
 * - Stan zapisywany w localStorage pod kluczem 'roger_demo_mode'.
 * - Deterministyczne mapowanie (FNV-1a), dzięki czemu te same osoby, karty,
 *   grupy i przejścia wyglądają identycznie we wszystkich zakładkach i modalach.
 */
import { convertCardFormats } from './cardUtils.js';

export const DEMO_STORAGE_KEY = 'roger_demo_mode';
export const DEMO_CHANGED_EVENT = 'roger_demo_mode_changed';

// Stałe przesunięcie czasu: -2 dni, -37 minut, -19 sekund
// Zachowuje dokładną kolejność chronologiczną i realistyczne godziny pracy.
const DEMO_TIME_SHIFT_MS = -((2 * 86400 + 37 * 60 + 19) * 1000);
const DEMO_DAY_SECONDS_SHIFT = -(37 * 60 + 19);

const DEMO_HOST_IP = '192.168.10.100';
const DEMO_CLIENT_SUBNET = '192.168.10.';
const DEMO_APP_URL = 'https://roger.demo.local';
const DEMO_HOSTNAME = 'roger-lxc-01';
const DEMO_TLS_SERVER_NAME = 'prmaster.demo.local';
const DEMO_TLS_FINGERPRINT =
  '4A:7C:9E:12:8B:04:F1:3D:66:C0:25:AA:19:7E:51:83:D4:0F:92:6B:31:E8:5C:40:A7:11:BD:28:63:F5:09:C2';
const DEMO_READER_WORKSTATION = 'Recepcja-PC01';
const DEMO_READER_IP = '192.168.10.42';

const MALE_FIRST_NAMES = [
  'Adam', 'Andrzej', 'Arkadiusz', 'Artur', 'Bartłomiej', 'Bartosz', 'Damian', 'Daniel',
  'Dariusz', 'Dawid', 'Dominik', 'Filip', 'Grzegorz', 'Hubert', 'Igor', 'Jacek',
  'Jakub', 'Jan', 'Jarosław', 'Kacper', 'Kamil', 'Karol', 'Konrad', 'Krzysztof',
  'Łukasz', 'Maciej', 'Marcin', 'Marek', 'Mariusz', 'Mateusz', 'Michał', 'Mikołaj',
  'Paweł', 'Piotr', 'Przemysław', 'Rafał', 'Robert', 'Sebastian', 'Szymon', 'Tomasz',
  'Wiktor', 'Wojciech'
];

const FEMALE_FIRST_NAMES = [
  'Agnieszka', 'Aleksandra', 'Alicja', 'Anna', 'Barbara', 'Beata', 'Dagmara', 'Dominika',
  'Dorota', 'Edyta', 'Elżbieta', 'Ewa', 'Ewelina', 'Gabriela', 'Hanna', 'Helena',
  'Iwona', 'Izabela', 'Joanna', 'Julia', 'Justyna', 'Kamila', 'Karolina', 'Katarzyna',
  'Kinga', 'Klaudia', 'Laura', 'Magdalena', 'Małgorzata', 'Maria', 'Marta', 'Martyna',
  'Monika', 'Natalia', 'Olga', 'Patrycja', 'Paulina', 'Renata', 'Sylwia', 'Urszula',
  'Weronika', 'Zofia'
];

// [forma męska, forma żeńska]
const SURNAMES = [
  ['Kowalski', 'Kowalska'],
  ['Nowak', 'Nowak'],
  ['Wiśniewski', 'Wiśniewska'],
  ['Zieliński', 'Zielińska'],
  ['Wójcik', 'Wójcik'],
  ['Kamiński', 'Kamińska'],
  ['Lewandowski', 'Lewandowska'],
  ['Szymański', 'Szymańska'],
  ['Dąbrowski', 'Dąbrowska'],
  ['Kozłowski', 'Kozłowska'],
  ['Jankowski', 'Jankowska'],
  ['Mazur', 'Mazur'],
  ['Kwiatkowski', 'Kwiatkowska'],
  ['Krawczyk', 'Krawczyk'],
  ['Piotrowski', 'Piotrowska'],
  ['Grabowski', 'Grabowska'],
  ['Pawłowski', 'Pawłowska'],
  ['Michalski', 'Michalska'],
  ['Król', 'Król'],
  ['Wieczorek', 'Wieczorek'],
  ['Jabłoński', 'Jabłońska'],
  ['Wróbel', 'Wróbel'],
  ['Nowakowski', 'Nowakowska'],
  ['Majewski', 'Majewska'],
  ['Olszewski', 'Olszewska'],
  ['Stępień', 'Stępień'],
  ['Malinowski', 'Malinowska'],
  ['Jaworski', 'Jaworska'],
  ['Adamczyk', 'Adamczyk'],
  ['Dudek', 'Dudek'],
  ['Górski', 'Górska'],
  ['Witkowski', 'Witkowska'],
  ['Walczak', 'Walczak'],
  ['Sikora', 'Sikora'],
  ['Baran', 'Baran'],
  ['Rutkowski', 'Rutkowska'],
  ['Michalak', 'Michalak'],
  ['Szewczyk', 'Szewczyk'],
  ['Ostrowski', 'Ostrowska'],
  ['Tomaszewski', 'Tomaszewska'],
  ['Kaczmarek', 'Kaczmarek'],
  ['Zając', 'Zając']
];

const DOOR_NAMES = [
  'Wejście główne (Parter)',
  'Recepcja — przejście boczne',
  'Serwerownia (Piętro 1)',
  'Biuro Administracji',
  'Magazyn główny',
  'Strefa techniczna',
  'Klatka schodowa A',
  'Klatka schodowa B',
  'Wejście służbowe',
  'Garaż podziemny — brama',
  'Sala konferencyjna 1',
  'Dział kadr i księgowości',
  'Zaplecze techniczne',
  'Wejście dostaw',
  'Piętro 2 — strefa biurowa',
  'Archiwum dokumentów',
  'Portiernia główna',
  'Rozdzielnia elektryczna',
  'Wejście tarasowe',
  'Szatnia pracownicza',
  'Laboratorium pomiarowe',
  'Wejście zachodnie (Piętro 0)'
];

const GROUP_NAMES = [
  'Administracja',
  'Biuro',
  'Ochrona',
  'Techniczny',
  'Magazyn',
  'Recepcja',
  'Serwis',
  'Zarząd',
  'Kierownicy',
  'Goście'
];

const PANEL_USER_POOL = [
  { username: 'admin', name: 'Administrator Demo' },
  { username: 'm.kowalski', name: 'Michał Kowalski' },
  { username: 'a.nowak', name: 'Anna Nowak' },
  { username: 'p.wisniewski', name: 'Piotr Wiśniewski' },
  { username: 'k.zielinska', name: 'Katarzyna Zielińska' },
  { username: 't.wojcik', name: 'Tomasz Wójcik' },
  { username: 'e.kaminska', name: 'Ewelina Kamińska' },
  { username: 'r.lewandowski', name: 'Rafał Lewandowski' }
];

const DEMO_DEPARTMENTS = [
  'Dział Administracji',
  'Dział Techniczny',
  'Obsługa Klienta',
  'Logistyka i Magazyn',
  'Dział IT',
  'Finanse i Kadry',
  'Ochrona Obiektu',
  'Zarządzanie Obiektem'
];

const DEMO_NOTES = [
  'Karta główna — dostęp stały',
  'Dostęp w godzinach zmianowych',
  'Uprawnienia do strefy technicznej',
  'Karta pracownicza — standard',
  'Dostęp rozszerzony (kierownik)',
  'Identyfikator wydany na okres stały'
];

const DEMO_WORKSTATIONS = [
  'Recepcja-PC01',
  'Portiernia-PC02',
  'Biuro-Admin01',
  'Ochrona-Stacja01'
];

const DEMO_PASSKEY_NAMES = [
  'YubiKey 5C NFC',
  'Klucz sprzętowy #2',
  'Windows Hello (Biuro)',
  'Touch ID (Laptop)'
];

// Dwukierunkowe rejestry w pamięci przeglądarki
const realNameToDemo = new Map();
const demoNameToReal = new Map();
const realDoorToDemo = new Map();
const demoDoorToReal = new Map();
const usedDoorIndexes = new Map(); // doorKey -> index
const realGroupToDemo = new Map();
const demoGroupToReal = new Map();
const realCardToDemo = new Map();
const demoCardToReal = new Map();
const realIpToDemo = new Map();
const realAccountToDemo = new Map();
const realUserIdToIdentity = new Map();

function hasStorage() {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

export function isDemoMode() {
  if (!hasStorage()) return false;
  try {
    return window.localStorage.getItem(DEMO_STORAGE_KEY) === '1';
  } catch (_) {
    return false;
  }
}

export function setDemoMode(enabled) {
  if (!hasStorage()) return;
  try {
    if (enabled) {
      window.localStorage.setItem(DEMO_STORAGE_KEY, '1');
    } else {
      window.localStorage.removeItem(DEMO_STORAGE_KEY);
    }
    window.dispatchEvent(new CustomEvent(DEMO_CHANGED_EVENT, { detail: { enabled: Boolean(enabled) } }));
  } catch (_) {}
}

/**
 * Deterministyczny hash FNV-1a 32-bit
 */
function hashStr(input) {
  const str = String(input ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function pad4(n) {
  return String(n).padStart(4, '0');
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isSentinelEmpty(val) {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  return !s || s === '-' || s === '—';
}

function isFemaleFirstName(firstName) {
  const fn = String(firstName || '').trim().toLowerCase();
  if (!fn) return false;
  // Wyjątki męskie kończące się na -a
  if (['kuba', 'barnaba', 'kosma', 'bonawentura', 'jarema'].includes(fn)) return false;
  return fn.endsWith('a');
}

function buildIdentityFromKey(seedKey, hintFirstName = '') {
  const h = hashStr(`person:${seedKey}`);
  const female = hintFirstName
    ? isFemaleFirstName(hintFirstName)
    : (h & 1) === 1;
  const firstPool = female ? FEMALE_FIRST_NAMES : MALE_FIRST_NAMES;
  const firstName = firstPool[(h >>> 1) % firstPool.length];
  const surnamePair = SURNAMES[(h >>> 9) % SURNAMES.length];
  const lastName = female ? surnamePair[1] : surnamePair[0];
  return {
    firstName,
    lastName,
    name: `${firstName} ${lastName}`
  };
}

function registerNameMapping(realName, demoName) {
  const r = String(realName || '').trim();
  const d = String(demoName || '').trim();
  if (!r || !d || r.length < 2) return;
  realNameToDemo.set(r, d);
  demoNameToReal.set(d.toLowerCase(), r);
}

function getDemoIdentity({ userId, firstName, lastName, name }) {
  const cleanFirst = String(firstName || '').trim();
  const cleanLast = String(lastName || '').trim();
  const cleanFull = String(name || `${cleanFirst} ${cleanLast}`.trim()).trim();

  if (cleanFull === 'Użytkownik nieznany' || cleanFull === 'Nieznana karta' || cleanFull === 'Brak') {
    return { firstName: cleanFirst, lastName: cleanLast, name: cleanFull };
  }

  const normalizedKey = (userId !== undefined && userId !== null && Number(userId) > 0)
    ? `id:${Number(userId)}`
    : cleanFull
      ? `name:${cleanFull.toLowerCase()}`
      : '';

  if (!normalizedKey) {
    return { firstName: cleanFirst, lastName: cleanLast, name: cleanFull };
  }

  // Jeśli już znamy mapowanie po userId, użyj go dla pełnej spójności
  let identity;
  if (userId && Number(userId) > 0 && realUserIdToIdentity.has(Number(userId))) {
    identity = realUserIdToIdentity.get(Number(userId));
  } else if (cleanFull && realNameToDemo.has(cleanFull)) {
    const mappedFull = realNameToDemo.get(cleanFull);
    const parts = mappedFull.split(' ');
    identity = {
      firstName: parts[0] || '',
      lastName: parts.slice(1).join(' ') || '',
      name: mappedFull
    };
  } else {
    // Preferuj klucz oparty na nazwisku+imieniu, aby spójnie mapować również eventy bez userId
    const hintKey = cleanFull ? `name:${cleanFull.toLowerCase()}` : normalizedKey;
    identity = buildIdentityFromKey(hintKey, cleanFirst || cleanFull.split(' ')[0] || '');
    if (userId && Number(userId) > 0) {
      realUserIdToIdentity.set(Number(userId), identity);
    }
  }

  if (cleanFull && !isSentinelEmpty(cleanFull)) {
    registerNameMapping(cleanFull, identity.name);
    // Zarejestruj też kolejność "Nazwisko Imię" jeśli występuje w logach
    if (cleanFirst && cleanLast) {
      registerNameMapping(`${cleanFirst} ${cleanLast}`, identity.name);
      registerNameMapping(`${cleanLast} ${cleanFirst}`, `${identity.lastName} ${identity.firstName}`);
      if (cleanLast.length >= 3) {
        realNameToDemo.set(cleanLast, identity.lastName);
      }
      if (cleanFirst.length >= 3) {
        realNameToDemo.set(cleanFirst, identity.firstName);
      }
    }
  }

  return identity;
}

function getDemoDoorName(realDoor) {
  if (isSentinelEmpty(realDoor)) return realDoor;
  const r = String(realDoor).trim();
  if (r === 'System' || r === 'ALL') return r;

  if (realDoorToDemo.has(r)) {
    return realDoorToDemo.get(r);
  }

  // Zachowaj specjalny format "Przejście #N" jeśli pochodzi z fallbacku
  const hashIdMatch = r.match(/^Przejście\s+#(\d+)$/i);
  if (hashIdMatch) {
    const idx = Math.max(0, parseInt(hashIdMatch[1], 10) - 1);
    const demo = idx < DOOR_NAMES.length
      ? DOOR_NAMES[idx]
      : `Przejście strefowe #${idx + 1} (Sektor ${String.fromCharCode(65 + (idx % 6))})`;
    realDoorToDemo.set(r, demo);
    demoDoorToReal.set(demo.toLowerCase(), r);
    return demo;
  }

  // Unikaj kolizji nazw w obrębie dostępnej puli
  const baseIdx = hashStr(`door:${r.toLowerCase()}`) % DOOR_NAMES.length;
  let chosen = DOOR_NAMES[baseIdx];
  const taken = new Set(usedDoorIndexes.values());
  if (taken.has(baseIdx)) {
    let foundFree = -1;
    for (let step = 1; step < DOOR_NAMES.length; step++) {
      const candidate = (baseIdx + step) % DOOR_NAMES.length;
      if (!taken.has(candidate)) {
        foundFree = candidate;
        break;
      }
    }
    if (foundFree >= 0) {
      usedDoorIndexes.set(r, foundFree);
      chosen = DOOR_NAMES[foundFree];
    } else {
      const extraNum = realDoorToDemo.size + 1;
      const sector = String.fromCharCode(65 + (extraNum % 6));
      chosen = `Przejście strefowe #${extraNum} (Sektor ${sector})`;
    }
  } else {
    usedDoorIndexes.set(r, baseIdx);
  }

  realDoorToDemo.set(r, chosen);
  demoDoorToReal.set(chosen.toLowerCase(), r);
  return chosen;
}

function getDemoGroupName(realGroup) {
  if (isSentinelEmpty(realGroup)) return realGroup;
  const r = String(realGroup).trim();
  if (r === 'Bez grupy' || r === 'ALL' || r === 'Brak') return r;

  if (realGroupToDemo.has(r)) {
    return realGroupToDemo.get(r);
  }

  const baseIdx = hashStr(`group:${r.toLowerCase()}`) % GROUP_NAMES.length;
  const taken = new Set(realGroupToDemo.values());
  let chosen = GROUP_NAMES[baseIdx];
  if (taken.has(chosen)) {
    const free = GROUP_NAMES.find(g => !taken.has(g));
    chosen = free || `Strefa ${realGroupToDemo.size + 1}`;
  }

  realGroupToDemo.set(r, chosen);
  demoGroupToReal.set(chosen.toLowerCase(), r);
  return chosen;
}

function getDemoIp(realIp) {
  if (isSentinelEmpty(realIp)) return realIp;
  const r = String(realIp).trim();
  if (r === '127.0.0.1' || r === '::1' || r === 'localhost') return r;
  if (realIpToDemo.has(r)) return realIpToDemo.get(r);
  const octet = 11 + (hashStr(`ip:${r}`) % 230);
  const demo = `${DEMO_CLIENT_SUBNET}${octet}`;
  realIpToDemo.set(r, demo);
  return demo;
}

function getDemoPin(realPin) {
  if (isSentinelEmpty(realPin)) return realPin;
  const num = 1000 + (hashStr(`pin:${realPin}`) % 8999);
  return String(num);
}

function getDemoEvidence(realVal, seed = '') {
  if (isSentinelEmpty(realVal)) return realVal;
  const num = 1000 + (hashStr(`ev:${seed || realVal}`) % 8999);
  return `EW-${num}`;
}

function getDemoCustomField(fieldKey, realVal, seed = '') {
  if (isSentinelEmpty(realVal)) return realVal;
  const h = hashStr(`${fieldKey}:${seed || realVal}`);
  if (fieldKey === 'custom1') return DEMO_DEPARTMENTS[h % DEMO_DEPARTMENTS.length];
  if (fieldKey === 'custom2') return `Pokój ${101 + (h % 49)}`;
  if (fieldKey === 'custom3') return `Strefa ${String.fromCharCode(65 + (h % 4))}`;
  return DEMO_NOTES[h % DEMO_NOTES.length];
}

function getDemoAccount(username, name = '', role = '') {
  const u = String(username || '').trim();
  const n = String(name || '').trim();
  const key = u.toLowerCase();
  if (!key) return { username: u, name: n };

  if (realAccountToDemo.has(key)) {
    const cached = realAccountToDemo.get(key);
    if (n && !isSentinelEmpty(n)) registerNameMapping(n, cached.name);
    return cached;
  }

  let mapped;
  if (key === 'admin' || role === 'ADMIN' && realAccountToDemo.size === 0) {
    mapped = { username: 'admin', name: 'Administrator Demo' };
  } else {
    const used = new Set(Array.from(realAccountToDemo.values()).map(v => v.username));
    const idx = 1 + (hashStr(`acct:${key}`) % (PANEL_USER_POOL.length - 1));
    let candidate = PANEL_USER_POOL[idx];
    if (used.has(candidate.username)) {
      const free = PANEL_USER_POOL.slice(1).find(p => !used.has(p.username));
      if (free) {
        candidate = free;
      } else {
        const id = buildIdentityFromKey(`acct-extra:${key}`, n.split(' ')[0] || '');
        const slug = `${id.firstName[0]}.${id.lastName}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/ł/g, 'l');
        candidate = { username: slug, name: id.name };
      }
    }
    mapped = { ...candidate };
  }

  realAccountToDemo.set(key, mapped);
  if (u) registerNameMapping(u, mapped.username);
  if (n && !isSentinelEmpty(n)) registerNameMapping(n, mapped.name);
  return mapped;
}

/**
 * Matematycznie spójna anonimizacja kart zbliżeniowych (40-bit, 24-bit, 8,16 Wiegand, HEX).
 */
export function getDemoCardFormats(rawCard) {
  if (isSentinelEmpty(rawCard)) return null;
  const cleaned = String(rawCard).trim();
  const parsed = convertCardFormats(cleaned);
  const canonicalKey = parsed.card24 || parsed.card40 || cleaned.toLowerCase();

  const lower24 = 1 + (hashStr(`card:${canonicalKey}`) % 0xfffffe);
  const hex = (`3C00${lower24.toString(16).padStart(6, '0')}`).toUpperCase();
  const card40 = BigInt(`0x${hex}`).toString();
  const card24 = String(lower24).padStart(10, '0');
  const fac8 = (lower24 >> 16) & 0xff;
  const card16 = lower24 & 0xffff;
  const card8_16 = `${String(fac8).padStart(3, '0')},${String(card16).padStart(5, '0')}`;

  const result = { card40, card24, card8_16, hex };

  // Rejestruj mapowania dwukierunkowe dla wszystkich znanych reprezentacji
  const realVariants = [cleaned, parsed.card40, parsed.card24, parsed.card8_16].filter(Boolean);
  for (const v of realVariants) {
    realCardToDemo.set(String(v).toLowerCase(), result);
  }
  const cleanHex = cleaned.toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]{8,14}$/.test(cleanHex)) {
    realCardToDemo.set(cleanHex, result);
    realCardToDemo.set(`0x${cleanHex}`, result);
  }

  // Mapa odwrotna: dowolny format demo -> oryginalny ciąg wejściowy (preferuj card40 jeśli jest)
  const preferredReal = parsed.card40 || cleaned;
  demoCardToReal.set(card40.toLowerCase(), preferredReal);
  demoCardToReal.set(card24.toLowerCase(), preferredReal);
  demoCardToReal.set(card8_16.toLowerCase(), preferredReal);
  demoCardToReal.set(hex.toLowerCase(), preferredReal);
  demoCardToReal.set(`0x${hex.toLowerCase()}`, preferredReal);

  return result;
}

/**
 * Deterministyczne przesunięcie daty/czasu z zachowaniem oryginalnego formatu.
 */
export function shiftDateValue(val) {
  if (val === null || val === undefined || val === '') return val;

  if (typeof val === 'number' && Number.isFinite(val)) {
    // Wykryj epoch ms (> 1e11) vs epoch s
    return val > 1e11
      ? val + DEMO_TIME_SHIFT_MS
      : val + Math.round(DEMO_TIME_SHIFT_MS / 1000);
  }

  const str = String(val).trim();
  if (!str || str === '-' || str === '—') return val;

  // 1. Sam czas: HH:MM:SS lub HH:MM
  const timeMatch = str.match(/^(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (timeMatch) {
    const h = parseInt(timeMatch[1], 10);
    const m = parseInt(timeMatch[2], 10);
    const s = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
    const total = ((h * 3600 + m * 60 + s + DEMO_DAY_SECONDS_SHIFT) % 86400 + 86400) % 86400;
    const nh = Math.floor(total / 3600);
    const nm = Math.floor((total % 3600) / 60);
    const ns = total % 60;
    return timeMatch[3] ? `${pad2(nh)}:${pad2(nm)}:${pad2(ns)}` : `${pad2(nh)}:${pad2(nm)}`;
  }

  // 2. Sama data: YYYY-MM-DD
  const ymdOnly = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdOnly) {
    const d = new Date(Date.UTC(Number(ymdOnly[1]), Number(ymdOnly[2]) - 1, Number(ymdOnly[3]), 12, 0, 0) + DEMO_TIME_SHIFT_MS);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  // 3. Sama data: DD-MM-YYYY lub DD.MM.YYYY
  const dmyOnly = str.match(/^(\d{2})([-./])(\d{2})\2(\d{4})$/);
  if (dmyOnly) {
    const sep = dmyOnly[2];
    const d = new Date(Date.UTC(Number(dmyOnly[4]), Number(dmyOnly[3]) - 1, Number(dmyOnly[1]), 12, 0, 0) + DEMO_TIME_SHIFT_MS);
    return `${pad2(d.getUTCDate())}${sep}${pad2(d.getUTCMonth() + 1)}${sep}${d.getUTCFullYear()}`;
  }

  // 4. SQLite datetime: YYYY-MM-DD HH:MM:SS (opcjonalnie z .sss)
  const sqlDt = str.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(\.\d+)?$/);
  if (sqlDt) {
    const base = Date.UTC(
      Number(sqlDt[1]),
      Number(sqlDt[2]) - 1,
      Number(sqlDt[3]),
      Number(sqlDt[4]),
      Number(sqlDt[5]),
      Number(sqlDt[6])
    );
    const d = new Date(base + DEMO_TIME_SHIFT_MS);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
  }

  // 5. DD-MM-YYYY HH:MM:SS lub DD.MM.YYYY HH:MM:SS
  const dmyDt = str.match(/^(\d{2})([-./])(\d{2})\2(\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (dmyDt) {
    const sep = dmyDt[2];
    const base = Date.UTC(
      Number(dmyDt[4]),
      Number(dmyDt[3]) - 1,
      Number(dmyDt[1]),
      Number(dmyDt[5]),
      Number(dmyDt[6]),
      dmyDt[7] ? Number(dmyDt[7]) : 0
    );
    const d = new Date(base + DEMO_TIME_SHIFT_MS);
    const dateStr = `${pad2(d.getUTCDate())}${sep}${pad2(d.getUTCMonth() + 1)}${sep}${d.getUTCFullYear()}`;
    return dmyDt[7]
      ? `${dateStr} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`
      : `${dateStr} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
  }

  // 6. Standard ISO / RFC date string
  const parsedMs = Date.parse(str);
  if (!Number.isNaN(parsedMs)) {
    return new Date(parsedMs + DEMO_TIME_SHIFT_MS).toISOString();
  }

  return val;
}

/**
 * Podmienia znane nazwy osób, drzwi, kart, adresy IPv4 oraz URL-e/domeny w tekście.
 */
export function scrubFreeText(input) {
  if (typeof input !== 'string' || !input) return input;
  let out = input;

  // Podmień pełne URL-e
  out = out.replace(/https?:\/\/[^\s"'<>)]+/gi, DEMO_APP_URL);

  // Podmień adresy IPv4 (poza 127.0.0.1)
  out = out.replace(/\b(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})\b/g, (m) => {
    if (m === '127.0.0.1' || m.startsWith(DEMO_CLIENT_SUBNET)) return m;
    return getDemoIp(m);
  });

  // Podmień znane karty
  if (realCardToDemo.size > 0) {
    const cardEntries = Array.from(realCardToDemo.entries())
      .filter(([k]) => k.length >= 6)
      .sort((a, b) => b[0].length - a[0].length);
    for (const [realCard, fakeObj] of cardEntries) {
      if (out.toLowerCase().includes(realCard)) {
        const re = new RegExp(escapeRegExp(realCard), 'gi');
        out = out.replace(re, realCard.includes(',') ? fakeObj.card8_16 : fakeObj.card40);
      }
    }
  }

  // Podmień znane nazwy drzwi (najdłuższe najpierw)
  if (realDoorToDemo.size > 0) {
    const doorEntries = Array.from(realDoorToDemo.entries()).sort((a, b) => b[0].length - a[0].length);
    for (const [realDoor, fakeDoor] of doorEntries) {
      if (realDoor.length >= 3 && out.includes(realDoor)) {
        out = out.split(realDoor).join(fakeDoor);
      }
    }
  }

  // Podmień znane grupy
  if (realGroupToDemo.size > 0) {
    const groupEntries = Array.from(realGroupToDemo.entries()).sort((a, b) => b[0].length - a[0].length);
    for (const [realGroup, fakeGroup] of groupEntries) {
      if (realGroup.length >= 3 && out.includes(realGroup)) {
        out = out.split(realGroup).join(fakeGroup);
      }
    }
  }

  // Podmień znane imiona i nazwiska (najdłuższe najpierw, żeby najpierw zamienić pełne nazwy)
  if (realNameToDemo.size > 0) {
    const nameEntries = Array.from(realNameToDemo.entries())
      .filter(([k]) => k.length >= 3)
      .sort((a, b) => b[0].length - a[0].length);
    for (const [realName, fakeName] of nameEntries) {
      if (out.toLowerCase().includes(realName.toLowerCase())) {
        const re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(realName)}(?![\\p{L}\\p{N}])`, 'giu');
        out = out.replace(re, fakeName);
      }
    }
  }

  // Zamaż ewentualne pozostałe nazwy domen (.pl, .org, .com, .local poza demo.local)
  out = out.replace(/\b([a-z0-9-]+\.)+(pl|org|com|net|eu|info|biz)\b/gi, (m) => {
    const low = m.toLowerCase();
    if (low === 'roger.demo.local' || low === 'prmaster.demo.local') return m;
    return 'roger.demo.local';
  });

  // Zamaż ewentualne ciągi 10-14-cyfrowe przypominające nieznane numery kart 40-bit
  out = out.replace(/\b(\d{10,14})\b/g, (m) => {
    if (demoCardToReal.has(m.toLowerCase())) return m;
    return getDemoCardFormats(m)?.card40 || m;
  });

  return out;
}

function anonymizeCardObject(card) {
  if (!card || typeof card !== 'object') return card;
  const raw = card.card40 || card.hex || card.code || card.card24 || card.card8_16 || '';
  const fake = raw ? getDemoCardFormats(raw) : null;
  const out = { ...card };
  if (fake) {
    if (out.card40 !== undefined) out.card40 = fake.card40;
    if (out.card24 !== undefined) out.card24 = fake.card24;
    if (out.card8_16 !== undefined) out.card8_16 = fake.card8_16;
    if (out.hex !== undefined) out.hex = fake.hex;
    if (out.code !== undefined) out.code = fake.card40;
    if (out.rawHex !== undefined) out.rawHex = fake.hex;
  }
  if (out.scannedAt !== undefined) out.scannedAt = shiftDateValue(out.scannedAt);
  if (out.timestamp !== undefined) out.timestamp = shiftDateValue(out.timestamp);
  if (out.workstation) out.workstation = getDemoWorkstation(out.workstation);
  return out;
}

function getDemoWorkstation(ws) {
  if (isSentinelEmpty(ws)) return DEMO_READER_WORKSTATION;
  const idx = hashStr(`ws:${String(ws).toLowerCase()}`) % DEMO_WORKSTATIONS.length;
  return DEMO_WORKSTATIONS[idx];
}

function anonymizeLastActivity(act) {
  if (!act || typeof act !== 'object') return act;
  const out = { ...act };
  if (out.doorName) out.doorName = getDemoDoorName(out.doorName);
  if (out.timestamp) out.timestamp = shiftDateValue(out.timestamp);
  if (out.date) out.date = shiftDateValue(out.date);
  if (out.time) out.time = shiftDateValue(out.time);
  if (out.description) out.description = scrubFreeText(out.description);
  return out;
}

function anonymizeRogerUser(u) {
  if (!u || typeof u !== 'object') return u;
  const out = { ...u };
  const identity = getDemoIdentity({
    userId: u.id,
    firstName: u.firstName,
    lastName: u.lastName,
    name: u.name
  });

  if (out.firstName !== undefined) out.firstName = identity.firstName;
  if (out.lastName !== undefined) out.lastName = identity.lastName;
  if (out.name !== undefined) out.name = identity.name;
  if (out.group !== undefined) out.group = getDemoGroupName(out.group);

  if (Array.isArray(out.groups)) {
    out.groups = out.groups.map(g => typeof g === 'string' ? getDemoGroupName(g) : (g && typeof g === 'object' ? { ...g, name: g.name ? getDemoGroupName(g.name) : g.name } : g));
  }

  // Karty zbliżeniowe (wszystkie reprezentacje wyliczone spójnie z jednego kodu)
  const primaryCard = u.card40 || u.transponderCode || (Array.isArray(u.cardNumbers) ? u.cardNumbers[0] : '') || u.card24 || u.card8_16 || u.hex || '';
  const fakePrimary = primaryCard ? getDemoCardFormats(primaryCard) : null;
  if (fakePrimary) {
    if (out.card40 !== undefined && !isSentinelEmpty(out.card40)) out.card40 = fakePrimary.card40;
    if (out.card24 !== undefined && !isSentinelEmpty(out.card24)) out.card24 = fakePrimary.card24;
    if (out.card8_16 !== undefined && !isSentinelEmpty(out.card8_16)) out.card8_16 = fakePrimary.card8_16;
    if (out.transponderCode !== undefined && !isSentinelEmpty(out.transponderCode)) out.transponderCode = fakePrimary.card40;
    if (out.hex !== undefined && !isSentinelEmpty(out.hex)) out.hex = fakePrimary.hex;
  }

  if (Array.isArray(out.cardNumbers)) {
    out.cardNumbers = out.cardNumbers.map(c => getDemoCardFormats(c)?.card40 || c);
  }
  if (Array.isArray(out.cards)) {
    out.cards = out.cards.map(anonymizeCardObject);
  }

  // PIN / kod klawiatury
  if (out.keyboardCode !== undefined && !isSentinelEmpty(out.keyboardCode)) {
    out.keyboardCode = getDemoPin(out.keyboardCode);
  }
  if (out.pin !== undefined && !isSentinelEmpty(out.pin)) {
    out.pin = getDemoPin(out.pin);
  }
  if (out.pinCode !== undefined && !isSentinelEmpty(out.pinCode)) {
    out.pinCode = getDemoPin(out.pinCode);
  }

  // Pola ewidencyjne i notatki
  const seed = String(u.id || u.name || primaryCard || '');
  if (out.evidence !== undefined && !isSentinelEmpty(out.evidence)) {
    out.evidence = getDemoEvidence(out.evidence, seed);
  }
  for (const field of ['custom1', 'custom2', 'custom3', 'custom4']) {
    if (out[field] !== undefined && !isSentinelEmpty(out[field])) {
      out[field] = getDemoCustomField(field, out[field], seed);
    }
  }

  if (out.lastActivity) {
    out.lastActivity = anonymizeLastActivity(out.lastActivity);
  }

  if (out.validFrom) out.validFrom = shiftDateValue(out.validFrom);
  if (out.validTo) out.validTo = shiftDateValue(out.validTo);

  return out;
}

function anonymizeDoor(d) {
  if (!d || typeof d !== 'object') return d;
  const out = { ...d };
  if (out.name !== undefined) out.name = getDemoDoorName(out.name);
  if (out.doorName !== undefined) out.doorName = getDemoDoorName(out.doorName);
  if (out.controllerName !== undefined) out.controllerName = getDemoDoorName(out.controllerName);
  if (out.group !== undefined) out.group = getDemoGroupName(out.group);
  if (out.zone !== undefined) out.zone = getDemoGroupName(out.zone);
  if (out.lastEvent) out.lastEvent = anonymizeEvent(out.lastEvent);
  if (out.timestamp) out.timestamp = shiftDateValue(out.timestamp);
  return out;
}

function anonymizeEvent(ev) {
  if (!ev || typeof ev !== 'object') return ev;
  const out = { ...ev };

  if (out.userName !== undefined && !isSentinelEmpty(out.userName)) {
    const identity = getDemoIdentity({
      userId: out.userId || out.user_id,
      name: out.userName
    });
    out.userName = identity.name;
  }

  if (out.doorName !== undefined && !isSentinelEmpty(out.doorName)) {
    out.doorName = getDemoDoorName(out.doorName);
  }
  if (out.door_name !== undefined && !isSentinelEmpty(out.door_name)) {
    out.door_name = getDemoDoorName(out.door_name);
  }
  if (out.groupName !== undefined && !isSentinelEmpty(out.groupName)) {
    out.groupName = getDemoGroupName(out.groupName);
  }
  if (out.group !== undefined && !isSentinelEmpty(out.group)) {
    out.group = getDemoGroupName(out.group);
  }
  if (out.userGroup !== undefined && !isSentinelEmpty(out.userGroup)) {
    out.userGroup = getDemoGroupName(out.userGroup);
  }

  const rawCard = out.card40 || out.card24 || out.card8_16 || out.hex || out.cardCode || out.transponderCode || '';
  const fakeCard = rawCard ? getDemoCardFormats(rawCard) : null;
  if (fakeCard) {
    if (out.card40 !== undefined && !isSentinelEmpty(out.card40)) out.card40 = fakeCard.card40;
    if (out.card24 !== undefined && !isSentinelEmpty(out.card24)) out.card24 = fakeCard.card24;
    if (out.card8_16 !== undefined && !isSentinelEmpty(out.card8_16)) out.card8_16 = fakeCard.card8_16;
    if (out.hex !== undefined && !isSentinelEmpty(out.hex)) out.hex = fakeCard.hex;
    if (out.cardCode !== undefined && !isSentinelEmpty(out.cardCode)) out.cardCode = fakeCard.card40;
    if (out.transponderCode !== undefined && !isSentinelEmpty(out.transponderCode)) out.transponderCode = fakeCard.card40;
  }

  if (out.timestamp !== undefined) out.timestamp = shiftDateValue(out.timestamp);
  if (out.time !== undefined) out.time = shiftDateValue(out.time);
  if (out.date !== undefined) out.date = shiftDateValue(out.date);
  if (out.dateStr !== undefined) out.dateStr = shiftDateValue(out.dateStr);
  if (out.receivedAt !== undefined) out.receivedAt = shiftDateValue(out.receivedAt);

  if (out.description !== undefined && typeof out.description === 'string') {
    out.description = scrubFreeText(out.description);
  }

  return out;
}

function anonymizeHistoryEnvelope(data) {
  if (Array.isArray(data)) {
    return data.map(anonymizeEvent);
  }
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  if (Array.isArray(out.events)) {
    out.events = out.events.map(anonymizeEvent);
  }
  if (Array.isArray(out.availableDoors)) {
    out.availableDoors = out.availableDoors.map(getDemoDoorName).sort();
  }
  if (out.stats && typeof out.stats === 'object') {
    const s = { ...out.stats };
    if (s.topDoor) {
      if (typeof s.topDoor === 'string') {
        s.topDoor = getDemoDoorName(s.topDoor);
      } else if (typeof s.topDoor === 'object') {
        s.topDoor = {
          ...s.topDoor,
          name: s.topDoor.name ? getDemoDoorName(s.topDoor.name) : s.topDoor.name,
          doorName: s.topDoor.doorName ? getDemoDoorName(s.topDoor.doorName) : s.topDoor.doorName
        };
      }
    }
    if (s.lastEvent) s.lastEvent = anonymizeEvent(s.lastEvent);
    if (s.firstEvent) s.firstEvent = anonymizeEvent(s.firstEvent);
    out.stats = s;
  }
  if (out.user) out.user = anonymizeRogerUser(out.user);
  return out;
}

function anonymizeAuditDetails(val, key = '') {
  if (val === null || val === undefined) return val;

  if (Array.isArray(val)) {
    return val.map(item => anonymizeAuditDetails(item, key));
  }

  if (typeof val === 'object') {
    const out = {};
    // Najpierw ustal ewentualne pełne imię i nazwisko, żeby firstName/lastName były spójne
    let pairIdentity = null;
    if (val.firstName || val.lastName) {
      pairIdentity = getDemoIdentity({
        userId: val.userId || val.id,
        firstName: val.firstName,
        lastName: val.lastName,
        name: val.name
      });
    }
    for (const [k, v] of Object.entries(val)) {
      if (pairIdentity && k === 'firstName') {
        out[k] = pairIdentity.firstName;
      } else if (pairIdentity && k === 'lastName') {
        out[k] = pairIdentity.lastName;
      } else if (pairIdentity && k === 'name') {
        out[k] = pairIdentity.name;
      } else if (k === 'name' && typeof v === 'string' && !isSentinelEmpty(v)) {
        out[k] = getDemoIdentity({ name: v }).name;
      } else if ((k === 'username' || k === 'performed_by') && typeof v === 'string') {
        out[k] = getDemoAccount(v).username;
      } else if ((k === 'group' || k === 'groupName') && typeof v === 'string') {
        out[k] = getDemoGroupName(v);
      } else if (k === 'doorName' && typeof v === 'string') {
        out[k] = getDemoDoorName(v);
      } else if (['transponderCode', 'card', 'card40', 'cardCode'].includes(k) && !isSentinelEmpty(v)) {
        out[k] = getDemoCardFormats(v)?.card40 || v;
      } else if (k === 'card24' && !isSentinelEmpty(v)) {
        out[k] = getDemoCardFormats(v)?.card24 || v;
      } else if (k === 'card8_16' && !isSentinelEmpty(v)) {
        out[k] = getDemoCardFormats(v)?.card8_16 || v;
      } else if (k === 'hex' && !isSentinelEmpty(v)) {
        out[k] = getDemoCardFormats(v)?.hex || v;
      } else if (['keyboardCode', 'pin', 'pinCode'].includes(k) && !isSentinelEmpty(v)) {
        out[k] = getDemoPin(v);
      } else if (k === 'evidence' && !isSentinelEmpty(v)) {
        out[k] = getDemoEvidence(v);
      } else if (['custom1', 'custom2', 'custom3', 'custom4'].includes(k) && !isSentinelEmpty(v)) {
        out[k] = getDemoCustomField(k, v);
      } else if (k === 'deviceName' && typeof v === 'string' && !isSentinelEmpty(v)) {
        out[k] = `Urządzenie 2FA #${1 + (hashStr(`dev:${v}`) % 3)}`;
      } else if (k === 'host' && typeof v === 'string') {
        out[k] = DEMO_HOST_IP;
      } else if (k === 'app_url' && typeof v === 'string') {
        out[k] = DEMO_APP_URL;
      } else if (k === 'ip' && typeof v === 'string') {
        out[k] = getDemoIp(v);
      } else if (k === 'tlsServerName' && typeof v === 'string' && v) {
        out[k] = DEMO_TLS_SERVER_NAME;
      } else if (k === 'tlsFingerprint' && typeof v === 'string' && v) {
        out[k] = DEMO_TLS_FINGERPRINT;
      } else if (['timestamp', 'created_at', 'last_login', 'last_used_at'].includes(k)) {
        out[k] = shiftDateValue(v);
      } else {
        out[k] = anonymizeAuditDetails(v, k);
      }
    }
    return out;
  }

  if (typeof val === 'string') {
    if (val.trim().startsWith('{') || val.trim().startsWith('[')) {
      try {
        const parsed = JSON.parse(val);
        return JSON.stringify(anonymizeAuditDetails(parsed, key));
      } catch (_) {}
    }
    return scrubFreeText(val);
  }

  return val;
}

function anonymizeAuditLog(log) {
  if (!log || typeof log !== 'object') return log;
  const out = { ...log };
  if (out.performed_by) out.performed_by = getDemoAccount(out.performed_by).username;
  if (out.username) out.username = getDemoAccount(out.username).username;
  if (out.ip) out.ip = getDemoIp(out.ip);
  if (out.target_id !== undefined && out.target_id !== null) {
    const tid = String(out.target_id).trim();
    if (tid && !/^\d+$/.test(tid) && tid !== 'ALL' && tid !== 'system' && tid !== '-') {
      const ipPortMatch = tid.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}):(\d+)$/);
      if (ipPortMatch) {
        out.target_id = `${DEMO_HOST_IP}:${ipPortMatch[2]}`;
      } else {
        out.target_id = scrubFreeText(tid);
      }
    }
  }
  if (out.timestamp) out.timestamp = shiftDateValue(out.timestamp);
  if (out.details !== undefined) {
    out.details = anonymizeAuditDetails(out.details);
  }
  return out;
}

function anonymizePanelUser(u) {
  if (!u || typeof u !== 'object') return u;
  const mapped = getDemoAccount(u.username, u.name, u.role);
  return {
    ...u,
    username: mapped.username,
    name: mapped.name,
    avatar: null,
    created_at: u.created_at ? shiftDateValue(u.created_at) : u.created_at,
    last_login: u.last_login ? shiftDateValue(u.last_login) : u.last_login
  };
}

function anonymize2FaStatus(data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  if (Array.isArray(out.devices)) {
    out.devices = out.devices.map((d, i) => {
      const label = `Aplikacja OTP #${i + 1}`;
      return {
        ...d,
        name: d.name !== undefined ? label : d.name,
        device_name: d.device_name !== undefined ? label : d.device_name,
        deviceName: d.deviceName !== undefined ? label : d.deviceName,
        created_at: d.created_at ? shiftDateValue(d.created_at) : d.created_at,
        createdAt: d.createdAt ? shiftDateValue(d.createdAt) : d.createdAt,
        last_used_at: d.last_used_at ? shiftDateValue(d.last_used_at) : d.last_used_at,
        lastUsedAt: d.lastUsedAt ? shiftDateValue(d.lastUsedAt) : d.lastUsedAt
      };
    });
  }
  if (Array.isArray(out.passkeys)) {
    out.passkeys = out.passkeys.map((pk, i) => {
      const label = DEMO_PASSKEY_NAMES[i % DEMO_PASSKEY_NAMES.length];
      return {
        ...pk,
        name: pk.name !== undefined ? label : pk.name,
        device_name: pk.device_name !== undefined ? label : pk.device_name,
        deviceName: pk.deviceName !== undefined ? label : pk.deviceName,
        created_at: pk.created_at ? shiftDateValue(pk.created_at) : pk.created_at,
        createdAt: pk.createdAt ? shiftDateValue(pk.createdAt) : pk.createdAt,
        last_used_at: pk.last_used_at ? shiftDateValue(pk.last_used_at) : pk.last_used_at,
        lastUsedAt: pk.lastUsedAt ? shiftDateValue(pk.lastUsedAt) : pk.lastUsedAt
      };
    });
  }
  return out;
}

function anonymizeReaderStatus(data) {
  if (!data || typeof data !== 'object') return data;
  const out = { ...data };
  if (out.workstation) out.workstation = getDemoWorkstation(out.workstation);
  if (out.agentName) out.agentName = DEMO_READER_WORKSTATION;
  if (out.ip) out.ip = DEMO_READER_IP;
  if (Array.isArray(out.agents)) {
    out.agents = out.agents.map((a, idx) => ({
      ...a,
      workstation: DEMO_WORKSTATIONS[idx % DEMO_WORKSTATIONS.length],
      hostname: a.hostname !== undefined ? DEMO_WORKSTATIONS[idx % DEMO_WORKSTATIONS.length] : a.hostname,
      ip: a.ip ? `${DEMO_CLIENT_SUBNET}${42 + idx}` : a.ip,
      connectedAt: a.connectedAt ? shiftDateValue(a.connectedAt) : a.connectedAt,
      lastSeen: a.lastSeen ? shiftDateValue(a.lastSeen) : a.lastSeen
    }));
  }
  if (out.lastCard) out.lastCard = anonymizeCardObject(out.lastCard);
  if (out.card) out.card = anonymizeCardObject(out.card);
  return out;
}

export function anonymizeCurrentUser(user) {
  if (!user || typeof user !== 'object') return user;
  const mapped = getDemoAccount(user.username, user.name, user.role);
  return {
    ...user,
    username: mapped.username,
    name: mapped.name,
    avatar: null
  };
}

/**
 * Odwrotne tłumaczenie parametrów GET z wartości demo na prawdziwe,
 * aby wyszukiwanie, filtr drzwi oraz historia karty nadal działały.
 */
export function rewriteDemoRequestUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;

  try {
    const isAbs = /^https?:\/\//i.test(rawUrl);
    const parsed = new URL(rawUrl, isAbs ? undefined : 'http://local.invalid');
    let pathname = parsed.pathname;

    // /api/cards/:code/history
    const cardPathMatch = pathname.match(/^(\/api\/cards\/)([^/]+)(\/history)$/);
    if (cardPathMatch) {
      const decoded = decodeURIComponent(cardPathMatch[2]);
      const realCard = demoCardToReal.get(decoded.toLowerCase());
      if (realCard) {
        pathname = `${cardPathMatch[1]}${encodeURIComponent(realCard)}${cardPathMatch[3]}`;
      }
    }

    const params = parsed.searchParams;
    const mapParam = (paramKey, mapObj) => {
      if (!params.has(paramKey)) return;
      const val = params.get(paramKey);
      if (!val) return;
      const real = mapObj.get(val.toLowerCase());
      if (real) params.set(paramKey, real);
    };

    mapParam('door', demoDoorToReal);
    mapParam('group', demoGroupToReal);
    mapParam('card', demoCardToReal);
    mapParam('code', demoCardToReal);
    mapParam('card40', demoCardToReal);
    mapParam('card24', demoCardToReal);
    mapParam('card8_16', demoCardToReal);
    mapParam('hex', demoCardToReal);
    mapParam('name', demoNameToReal);

    if (params.has('q')) {
      const qVal = params.get('q').trim();
      const qLow = qVal.toLowerCase();
      if (demoCardToReal.has(qLow)) {
        params.set('q', demoCardToReal.get(qLow));
      } else if (demoNameToReal.has(qLow)) {
        params.set('q', demoNameToReal.get(qLow));
      } else if (demoDoorToReal.has(qLow)) {
        params.set('q', demoDoorToReal.get(qLow));
      } else if (demoGroupToReal.has(qLow)) {
        params.set('q', demoGroupToReal.get(qLow));
      }
    }

    const search = params.toString() ? `?${params.toString()}` : '';
    if (isAbs) {
      return `${parsed.origin}${pathname}${search}`;
    }
    return `${pathname}${search}`;
  } catch (_) {
    return rawUrl;
  }
}

/**
 * Główny router anonimizacji odpowiedzi API.
 */
export function anonymizeApiResponse(rawUrl, data) {
  if (data === null || data === undefined) return data;

  let pathname = '';
  try {
    pathname = new URL(String(rawUrl || ''), 'http://local.invalid').pathname;
  } catch (_) {
    pathname = String(rawUrl || '').split('?')[0];
  }

  if (pathname === '/api/auth/me') {
    return anonymizeCurrentUser(data);
  }
  if (pathname === '/api/auth/users') {
    return Array.isArray(data) ? data.map(anonymizePanelUser) : data;
  }
  if (pathname === '/api/auth/2fa/status') {
    return anonymize2FaStatus(data);
  }
  if (pathname === '/api/users') {
    return Array.isArray(data) ? data.map(anonymizeRogerUser) : data;
  }
  if (/^\/api\/users\/\d+$/.test(pathname)) {
    return anonymizeRogerUser(data);
  }
  if (pathname === '/api/groups') {
    if (!Array.isArray(data)) return data;
    return data.map(g => {
      if (typeof g === 'string') return getDemoGroupName(g);
      if (g && typeof g === 'object') {
        return { ...g, name: g.name ? getDemoGroupName(g.name) : g.name };
      }
      return g;
    });
  }
  if (pathname === '/api/doors') {
    return Array.isArray(data) ? data.map(anonymizeDoor) : data;
  }
  if (pathname === '/api/zones') {
    if (!Array.isArray(data)) return data;
    return data.map(z => ({
      ...z,
      name: z?.name ? getDemoGroupName(z.name) : z?.name,
      readers: Array.isArray(z?.readers) ? z.readers.map(r => getDemoDoorName(r)) : []
    }));
  }
  if (pathname === '/api/access-map') {
    if (!data || typeof data !== 'object') return data;
    const zones = Array.isArray(data.zones) ? data.zones.map(z => getDemoGroupName(z)) : [];
    const groups = Array.isArray(data.groups)
      ? data.groups.map(g => ({
          name: g?.name ? getDemoGroupName(g.name) : g?.name,
          zones: Array.isArray(g?.zones)
            ? g.zones.map(item => ({
                zone: item?.zone ? getDemoGroupName(item.zone) : item?.zone,
                schedule: item?.schedule || ''
              }))
            : []
        }))
      : [];
    const byGroup = {};
    if (data.byGroup && typeof data.byGroup === 'object') {
      for (const [k, list] of Object.entries(data.byGroup)) {
        const demoKey = getDemoGroupName(k);
        byGroup[demoKey] = Array.isArray(list)
          ? list.map(item => ({
              zone: item?.zone ? getDemoGroupName(item.zone) : item?.zone,
              schedule: item?.schedule || ''
            }))
          : [];
      }
    }
    return { zones, groups, byGroup };
  }
  if (pathname === '/api/events/doors') {
    return Array.isArray(data) ? data.map(getDemoDoorName).sort() : data;
  }
  if (
    pathname === '/api/events/recent' ||
    pathname === '/api/events/history' ||
    /^\/api\/users\/\d+\/history$/.test(pathname) ||
    /^\/api\/cards\/[^/]+\/history$/.test(pathname)
  ) {
    return anonymizeHistoryEnvelope(data);
  }
  if (pathname === '/api/audit') {
    return Array.isArray(data) ? data.map(anonymizeAuditLog) : data;
  }
  if (pathname === '/api/status') {
    return {
      ...data,
      host: data.host ? DEMO_HOST_IP : data.host
    };
  }
  if (pathname === '/api/system-status') {
    const out = { ...data };
    out.hostname = DEMO_HOSTNAME;
    if (out.roger && typeof out.roger === 'object') {
      out.roger = {
        ...out.roger,
        host: out.roger.host ? DEMO_HOST_IP : out.roger.host
      };
    }
    if (out.ssl && typeof out.ssl === 'object') {
      out.ssl = {
        ...out.ssl,
        subject: out.ssl.present ? 'CN=roger.demo.local' : out.ssl.subject,
        issuer: out.ssl.isLetsEncrypt ? "Let's Encrypt" : (out.ssl.present ? 'Demo CA' : out.ssl.issuer),
        validTo: out.ssl.validTo ? shiftDateValue(out.ssl.validTo) : out.ssl.validTo
      };
    }
    if (out.reader && typeof out.reader === 'object') {
      out.reader = anonymizeReaderStatus(out.reader);
    }
    return out;
  }
  if (pathname === '/api/settings') {
    const out = { ...data };
    if (out.settings && typeof out.settings === 'object') {
      out.settings = {
        ...out.settings,
        app_url: DEMO_APP_URL
      };
    }
    if (out.rogerConfig && typeof out.rogerConfig === 'object') {
      out.rogerConfig = {
        ...out.rogerConfig,
        host: DEMO_HOST_IP,
        username: 'ADMIN'
      };
    }
    return out;
  }
  if (pathname === '/api/prmaster-config') {
    return {
      ...data,
      host: DEMO_HOST_IP,
      username: 'ADMIN',
      tlsServerName: data.tlsServerName ? DEMO_TLS_SERVER_NAME : '',
      tlsFingerprint: data.tlsFingerprint ? DEMO_TLS_FINGERPRINT : ''
    };
  }
  if (pathname === '/api/reader/status' || pathname === '/api/reader/last-card') {
    return anonymizeReaderStatus(data);
  }
  if (pathname === '/api/reader/lookup-card') {
    const out = { ...data };
    if (out.query) out.query = getDemoCardFormats(out.query)?.card40 || out.query;
    if (out.user) out.user = anonymizeRogerUser(out.user);
    if (Array.isArray(out.matches)) out.matches = out.matches.map(anonymizeRogerUser);
    return out;
  }
  if (pathname === '/api/cards/check-availability') {
    const out = { ...data };
    if (out.owner) out.owner = anonymizeRogerUser(out.owner);
    if (out.user) out.user = anonymizeRogerUser(out.user);
    if (out.formats && typeof out.formats === 'object') {
      const src = out.formats.card40 || out.formats.card24 || out.formats.card8_16 || out.formats.hex || '';
      const fake = getDemoCardFormats(src);
      if (fake) out.formats = { ...out.formats, ...fake };
    }
    if (typeof out.message === 'string') {
      out.message = scrubFreeText(out.message);
    }
    return out;
  }

  return data;
}

/**
 * Anonimizacja zdarzeń SSE ze strumienia /api/events.
 */
export function anonymizeSseEvent(type, data) {
  if (!data) return data;
  if (type === 'live_event') {
    return anonymizeEvent(data);
  }
  if (type === 'usb_card_read') {
    return anonymizeCardObject(data);
  }
  if (type === 'usb_reader_status') {
    return anonymizeReaderStatus(data);
  }
  if (type === 'status_change') {
    return {
      ...data,
      host: data.host ? DEMO_HOST_IP : data.host
    };
  }
  if (type === 'transmission_progress') {
    return {
      ...data,
      message: typeof data.message === 'string' ? scrubFreeText(data.message) : data.message
    };
  }
  if (type === 'transmission_log') {
    return {
      ...data,
      lines: Array.isArray(data.lines) ? data.lines.map(scrubFreeText) : data.lines
    };
  }
  return data;
}

/**
 * Pomocnik do czyszczenia stanów testowych (np. w testach jednostkowych).
 */
export function __resetDemoMapsForTest() {
  realNameToDemo.clear();
  demoNameToReal.clear();
  realDoorToDemo.clear();
  demoDoorToReal.clear();
  usedDoorIndexes.clear();
  realGroupToDemo.clear();
  demoGroupToReal.clear();
  realCardToDemo.clear();
  demoCardToReal.clear();
  realIpToDemo.clear();
  realAccountToDemo.clear();
  realUserIdToIdentity.clear();
}
