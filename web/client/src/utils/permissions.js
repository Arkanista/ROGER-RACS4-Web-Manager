/**
 * Katalog i narzędzia pomocnicze szczegółowych uprawnień (RBAC) po stronie klienta.
 * Lista 17 kluczy musi być w 100% zgodna z web/server/permissions.js.
 */

export const ALL_PERMISSION_KEYS = [
  // Użytkownicy i karty
  'users.view',
  'users.create',
  'users.edit',
  'users.delete',
  'users.history',
  'users.export',
  // Przejścia i zamki
  'doors.view',
  'doors.pulse',
  'doors.mode',
  'doors.entire_mode',
  'doors.test',
  'doors.export',
  // Zdarzenia i historia
  'events.view',
  'events.history',
  'events.export',
  // Dziennik operacji (audyt)
  'audit.view',
  // Czytnik USB RUD-2
  'reader.use'
];

export const PERMISSION_DEPENDENCIES = {
  'users.create': 'users.view',
  'users.edit': 'users.view',
  'users.delete': 'users.view',
  'users.history': 'users.view',
  'users.export': 'users.view',
  'doors.pulse': 'doors.view',
  'doors.mode': 'doors.view',
  'doors.entire_mode': 'doors.view',
  'doors.test': 'doors.view',
  'doors.export': 'doors.view',
  'events.history': 'events.view',
  'events.export': 'events.view'
};

export const PERMISSION_SECTIONS = [
  {
    id: 'users',
    title: 'Użytkownicy i karty',
    description: 'Dostęp do listy posiadaczy kart, dodawania, edycji i historii przejść.',
    items: [
      { key: 'users.view', label: 'Podgląd użytkowników i kart', description: 'Zakładka Użytkownicy & Karty', isViewParent: true },
      { key: 'users.create', label: 'Dodawanie użytkowników i kart', description: 'Tworzenie nowych osób i przypisywanie kart' },
      { key: 'users.edit', label: 'Edycja danych, kart i PIN-ów', description: 'Modyfikacja i blokowanie/odblokowywanie kart' },
      { key: 'users.delete', label: 'Usuwanie użytkowników', description: 'Trwałe usuwanie osób z bazy PR Master' },
      { key: 'users.history', label: 'Historia użytkownika / karty', description: 'Otwieranie modalu historii przejść' },
      { key: 'users.export', label: 'Drukowanie i eksport CSV', description: 'Raporty tabeli użytkowników i eksport historii' }
    ]
  },
  {
    id: 'doors',
    title: 'Przejścia i zamki',
    description: 'Podgląd stanu czujników, sterowanie ryglami i test łączności RS485.',
    items: [
      { key: 'doors.view', label: 'Podgląd przejść i czujników', description: 'Zakładka Przejścia & Zamki', isViewParent: true },
      { key: 'doors.pulse', label: 'Otwieranie impulsowe (3.5s)', description: 'Chwilowe zwolnienie rygla pojedynczych drzwi' },
      { key: 'doors.mode', label: 'Zmiana trybu pojedynczych drzwi', description: 'Przełączanie Normalny / Odblokowane' },
      { key: 'doors.entire_mode', label: 'Globalna zmiana trybu obiektu', description: 'Wszystkie: Normalny / Wszystkie: Odblokuj' },
      { key: 'doors.test', label: 'Test łączności RS485', description: 'Diagnostyka pojedynczych i wszystkich kontrolerów' },
      { key: 'doors.export', label: 'Drukowanie zestawienia przejść', description: 'Wydruk raportu stanu drzwi' }
    ]
  },
  {
    id: 'events',
    title: 'Zdarzenia i historia',
    description: 'Strumień przejść na żywo (SSE) oraz archiwum w bazie SQLite.',
    items: [
      { key: 'events.view', label: 'Zdarzenia na żywo (SSE)', description: 'Zakładka Zdarzenia na żywo', isViewParent: true },
      { key: 'events.history', label: 'Trwała historia (SQLite)', description: 'Przeszukiwanie archiwalnych przejść' },
      { key: 'events.export', label: 'Eksport CSV i drukowanie zdarzeń', description: 'Eksport z bufora na żywo i z historii SQL' }
    ]
  },
  {
    id: 'audit_reader',
    title: 'Dziennik operacji i czytnik USB',
    description: 'Audyt administracyjny oraz obsługa czytnika biurkowego RUD-2.',
    items: [
      { key: 'audit.view', label: 'Podgląd dziennika operacji', description: 'Zakładka Dziennik Operacji (audyt)' },
      { key: 'reader.use', label: 'Obsługa czytnika USB RUD-2', description: 'Diagnostyka czytnika i wyszukiwanie karty' }
    ]
  }
];

function buildAll(value) {
  const out = {};
  for (const key of ALL_PERMISSION_KEYS) {
    out[key] = Boolean(value);
  }
  return out;
}

function buildFromList(enabledKeys) {
  const set = new Set(enabledKeys);
  const out = {};
  for (const key of ALL_PERMISSION_KEYS) {
    out[key] = set.has(key);
  }
  return out;
}

export const PERMISSION_PRESETS = [
  {
    id: 'full_operator',
    label: 'Pełny operator',
    description: 'Wszystkie uprawnienia operacyjne (bez ustawień programu i kont panelu)',
    permissions: buildAll(true)
  },
  {
    id: 'reception',
    label: 'Recepcja / Kadry',
    description: 'Dodawanie i edycja kart oraz czytnik USB, bez usuwania i sterowania zamkami',
    permissions: buildFromList([
      'users.view',
      'users.create',
      'users.edit',
      'users.history',
      'users.export',
      'events.view',
      'events.history',
      'reader.use'
    ])
  },
  {
    id: 'security',
    label: 'Ochrona / Portiernia',
    description: 'Podgląd osób, otwieranie impulsowe i monitoring zdarzeń, bez edycji kart i stałego odblokowania',
    permissions: buildFromList([
      'users.view',
      'users.history',
      'doors.view',
      'doors.pulse',
      'doors.test',
      'events.view',
      'events.history',
      'events.export'
    ])
  },
  {
    id: 'viewer',
    label: 'Tylko podgląd',
    description: 'Wyłącznie odczyt list, historii i dziennika operacji (bez zapisów i sterowania)',
    permissions: buildFromList([
      'users.view',
      'users.history',
      'users.export',
      'doors.view',
      'doors.export',
      'events.view',
      'events.history',
      'events.export',
      'audit.view'
    ])
  },
  {
    id: 'none',
    label: 'Wyczyść',
    description: 'Wyłącza wszystkie uprawnienia',
    permissions: buildAll(false)
  }
];

export function getDefaultPermissionsForRole(role) {
  if (role === 'ADMIN' || role === 'OPERATOR') {
    return buildAll(true);
  }
  const viewerPreset = PERMISSION_PRESETS.find((p) => p.id === 'viewer');
  return { ...(viewerPreset ? viewerPreset.permissions : buildAll(false)) };
}

export function normalizePermissions(raw, role = 'OPERATOR') {
  if (role === 'ADMIN') return buildAll(true);
  if (!raw || typeof raw !== 'object') {
    return getDefaultPermissionsForRole(role);
  }
  const out = {};
  for (const key of ALL_PERMISSION_KEYS) {
    out[key] = Boolean(raw[key]);
  }
  for (const [childKey, parentKey] of Object.entries(PERMISSION_DEPENDENCIES)) {
    if (!out[parentKey]) {
      out[childKey] = false;
    }
  }
  return out;
}

export function applyPermissionToggle(currentPerms, key, nextValue) {
  const next = {};
  for (const k of ALL_PERMISSION_KEYS) {
    next[k] = Boolean(currentPerms?.[k]);
  }

  next[key] = Boolean(nextValue);

  if (next[key]) {
    // Włączenie uprawnienia podrzędnego automatycznie włącza *.view tej sekcji
    const parent = PERMISSION_DEPENDENCIES[key];
    if (parent) {
      next[parent] = true;
    }
  } else {
    // Wyłączenie *.view automatycznie wyłącza wszystkie akcje podrzędne sekcji
    for (const [childKey, parentKey] of Object.entries(PERMISSION_DEPENDENCIES)) {
      if (parentKey === key) {
        next[childKey] = false;
      }
    }
  }

  return next;
}

export function hasPermission(user, key) {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (!ALL_PERMISSION_KEYS.includes(key)) return false;
  const resolved = user.permissions && typeof user.permissions === 'object'
    ? user.permissions
    : getDefaultPermissionsForRole(user.role);
  return Boolean(resolved[key]);
}

export function hasAnyPermission(user, keys) {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (!Array.isArray(keys) || keys.length === 0) return false;
  return keys.some((k) => hasPermission(user, k));
}

export function countEnabledPermissions(perms) {
  let count = 0;
  for (const key of ALL_PERMISSION_KEYS) {
    if (perms && perms[key]) count += 1;
  }
  return count;
}

export function summarizePermissions(role, perms) {
  const total = ALL_PERMISSION_KEYS.length;
  if (role === 'ADMIN') {
    return { label: 'Pełny dostęp', count: total, total, tone: 'admin' };
  }
  const normalized = normalizePermissions(perms, role);
  const count = countEnabledPermissions(normalized);
  if (count === total) {
    return { label: `Pełny operacyjny (${count}/${total})`, count, total, tone: 'full' };
  }
  if (count === 0) {
    return { label: 'Brak uprawnień (0/' + total + ')', count: 0, total, tone: 'none' };
  }
  const hasWrite = Boolean(
    normalized['users.create'] ||
    normalized['users.edit'] ||
    normalized['users.delete'] ||
    normalized['doors.pulse'] ||
    normalized['doors.mode'] ||
    normalized['doors.entire_mode'] ||
    normalized['doors.test']
  );
  return {
    label: hasWrite ? `${count}/${total} uprawnień` : `Tylko odczyt (${count}/${total})`,
    count,
    total,
    tone: hasWrite ? 'custom' : 'readonly'
  };
}
