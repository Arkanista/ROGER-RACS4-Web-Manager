/**
 * Granularny model uprawnień (RBAC) po stronie serwera.
 *
 * - Rola ADMIN zawsze posiada pełny dostęp (ignoruje kolumnę permissions).
 * - Role OPERATOR i VIEWER korzystają z obiektu 17 flag boolowskich zapisanych
 *   jako JSON w kolumnie users.permissions.
 * - Wartość NULL w users.permissions (konta utworzone przed v1.4.0) zapewnia
 *   pełną wsteczną kompatybilność: OPERATOR = pełny dostęp operacyjny,
 *   VIEWER = wyłącznie odczyt/eksport.
 */

export const ALL_PERMISSION_KEYS = Object.freeze([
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
]);

export const PERMISSION_DEPENDENCIES = Object.freeze({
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
});

function buildAll(value) {
  const out = {};
  for (const key of ALL_PERMISSION_KEYS) {
    out[key] = Boolean(value);
  }
  return out;
}

const VIEWER_DEFAULT_KEYS = new Set([
  'users.view',
  'users.history',
  'users.export',
  'doors.view',
  'doors.export',
  'events.view',
  'events.history',
  'events.export',
  'audit.view'
]);

export const DEFAULT_ROLE_PERMISSIONS = Object.freeze({
  ADMIN: Object.freeze(buildAll(true)),
  OPERATOR: Object.freeze(buildAll(true)),
  VIEWER: Object.freeze(
    ALL_PERMISSION_KEYS.reduce((acc, key) => {
      acc[key] = VIEWER_DEFAULT_KEYS.has(key);
      return acc;
    }, {})
  )
});

export function getDefaultPermissionsForRole(role) {
  const base = DEFAULT_ROLE_PERMISSIONS[role] || DEFAULT_ROLE_PERMISSIONS.VIEWER;
  return { ...base };
}

/**
 * Normalizuje obiekt uprawnień względem whitelisty i zależności *.view.
 *
 * - Dla ADMIN zawsze zwraca wszystkie uprawnienia = true.
 * - Gdy raw jest null/undefined → domyślne uprawnienia roli.
 * - Gdy raw jest jawnym obiektem (np. z formularza zapisu) → brakujący klucz = false.
 */
export function sanitizePermissions(raw, role = 'OPERATOR') {
  if (role === 'ADMIN') {
    return buildAll(true);
  }

  if (raw === null || raw === undefined || raw === '') {
    return getDefaultPermissionsForRole(role);
  }

  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch (_) {
      return getDefaultPermissionsForRole(role);
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return getDefaultPermissionsForRole(role);
  }

  const out = {};
  for (const key of ALL_PERMISSION_KEYS) {
    out[key] = Object.prototype.hasOwnProperty.call(parsed, key)
      ? Boolean(parsed[key])
      : false;
  }

  // Egzekwowanie spójności: brak uprawnienia *.view gasi akcje podrzędne sekcji
  for (const [childKey, parentKey] of Object.entries(PERMISSION_DEPENDENCIES)) {
    if (!out[parentKey]) {
      out[childKey] = false;
    }
  }

  return out;
}

export function resolveUserPermissions(role, rawPermissionsFromDb) {
  if (role === 'ADMIN') {
    return buildAll(true);
  }
  return sanitizePermissions(rawPermissionsFromDb, role);
}

export function serializePermissionsForDb(role, rawPermissions) {
  if (role === 'ADMIN') {
    return null;
  }
  if (rawPermissions === null || rawPermissions === undefined || rawPermissions === '') {
    return null;
  }
  const normalized = sanitizePermissions(rawPermissions, role);
  // Jeśli uprawnienia są identyczne z domyślnymi dla roli, zapisz NULL (brak flagi "Własne")
  if (permissionsEqual(normalized, getDefaultPermissionsForRole(role))) {
    return null;
  }
  return JSON.stringify(normalized);
}

export function permissionsEqual(a, b) {
  const normA = a || {};
  const normB = b || {};
  for (const key of ALL_PERMISSION_KEYS) {
    if (Boolean(normA[key]) !== Boolean(normB[key])) {
      return false;
    }
  }
  return true;
}

export function countEnabledPermissions(perms) {
  let count = 0;
  for (const key of ALL_PERMISSION_KEYS) {
    if (perms && perms[key]) count += 1;
  }
  return count;
}

export function hasPermission(user, perm) {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (!ALL_PERMISSION_KEYS.includes(perm)) return false;
  const resolved = user.permissions && typeof user.permissions === 'object'
    ? user.permissions
    : getDefaultPermissionsForRole(user.role);
  return Boolean(resolved[perm]);
}

export function hasAnyPermission(user, perms) {
  if (!user) return false;
  if (user.role === 'ADMIN') return true;
  if (!Array.isArray(perms) || perms.length === 0) return false;
  return perms.some((perm) => hasPermission(user, perm));
}

export const requirePermission = (perm) => {
  return (req, res, next) => {
    if (!hasPermission(req.user, perm)) {
      return res.status(403).json({
        error: 'Brak uprawnień do wykonania tej operacji',
        requiredPermission: perm
      });
    }
    next();
  };
};

export const requireAnyPermission = (perms) => {
  return (req, res, next) => {
    if (!hasAnyPermission(req.user, perms)) {
      return res.status(403).json({
        error: 'Brak uprawnień do wykonania tej operacji',
        requiredPermissions: perms
      });
    }
    next();
  };
};
