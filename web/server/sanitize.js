/**
 * Moduł sanityzacji, filtracji danych wejściowych i sprawdzania unikalności kart
 * Roger Web Manager - Bezpieczeństwo i Integralność Danych
 */
import { convertCardFormats } from './rogerClient.js';

/**
 * Bezpieczne czyszczenie ciągów tekstowych:
 * - Usuwa znaki kontrolne ASCII (0x00-0x1F)
 * - Usuwa potencjalnie niebezpieczne znaki znaczników (<, >) zapobiegając wstrzykiwaniu HTML/XML
 * - Obcina nadmiarowe spacje i ogranicza długość do maxLen
 */
export function cleanString(val, maxLen = 100) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  return str
    .replace(/[<>]/g, '')
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Walidacja i oczyszczanie kodu karty zbliżeniowej (transponderCode):
 * - Dozwolone formaty:
 *   - Dziesiętny: np. 257714522910 lub 1398558 (same cyfry)
 *   - Wiegand: np. 009,47587 (cyfry, przecinek, cyfry)
 *   - Szesnastkowy HEX: np. 3C0015571E lub 0x3C0015571E
 * - Zwraca oczyszczony ciąg lub rzuca błąd przy niedozwolonych znakach
 */
export function validateAndCleanCardCode(code) {
  if (!code || !String(code).trim()) return '';
  const cleaned = String(code).trim();

  if (cleaned.length > 32) {
    throw new Error('Kod karty przekracza maksymalną dopuszczalną długość (32 znaki).');
  }

  // Dozwolone wyłącznie cyfry, litery hex (a-f, A-F), prefiks 0x oraz przecinek
  if (!/^(0x)?[0-9a-fA-F,]+$/i.test(cleaned)) {
    throw new Error('Kod karty zawiera niedozwolone znaki. Dopuszczalne są wyłącznie cyfry, format Wiegand (np. 009,47587) lub kod szesnastkowy HEX.');
  }

  return cleaned;
}

/**
 * Walidacja kodu PIN (keyboardCode):
 * - Dozwolone wyłącznie cyfry 0-9
 * - Długość od 1 do 16 cyfr (lub pusty)
 */
export function validateAndCleanPinCode(pin) {
  if (!pin || !String(pin).trim()) return '';
  const cleaned = String(pin).trim();

  if (cleaned.length > 16) {
    throw new Error('Kod PIN nie może być dłuższy niż 16 cyfr.');
  }

  if (!/^\d+$/.test(cleaned)) {
    throw new Error('Kod PIN może zawierać wyłącznie cyfry (0-9).');
  }

  return cleaned;
}

/**
 * Weryfikacja dostępności karty i wykrywanie konfliktów przypisania:
 * Zgodnie z regułą: TYLKO JEDNA KARTA MOŻE BYĆ PRZYPISANA DO OSOBY.
 *
 * @param {string} cardInput - Wprowadzony numer karty (40-bit, 24-bit, Wiegand, HEX)
 * @param {number|string|null} excludeUserId - ID edytowanego użytkownika (aby nie zgłaszać konfliktu z samym sobą)
 * @param {Array} users - Lista aktualnych użytkowników z PR Master
 */
export function checkCardAvailability(cardInput, excludeUserId = null, users = []) {
  if (!cardInput || !String(cardInput).trim()) {
    return {
      status: 'EMPTY',
      available: true,
      message: 'Brak przypisanej karty (użytkownik bez karty)',
      owner: null
    };
  }

  const rawClean = String(cardInput).trim();

  // Sprawdzenie poprawności znaków
  if (!/^(0x)?[0-9a-fA-F,]+$/i.test(rawClean) || rawClean.length > 32) {
    return {
      status: 'INVALID',
      available: false,
      message: 'Nieprawidłowy format kodu karty',
      owner: null
    };
  }

  const formats = convertCardFormats(rawClean);
  const searchCodes = new Set();

  const addIfVal = (v) => {
    if (!v) return;
    const s = String(v).trim().toLowerCase();
    if (s && s !== '0' && s !== '0000000000') {
      searchCodes.add(s);
      // Dodaj wersję bez wiodących zer dla formatu dziesiętnego
      if (/^\d+$/.test(s)) {
        try {
          searchCodes.add(BigInt(s).toString());
        } catch (_) {}
      }
    }
  };

  addIfVal(rawClean);
  addIfVal(formats.card40);
  addIfVal(formats.card24);
  addIfVal(formats.card8_16);

  const targetExcludeId = (excludeUserId !== null && excludeUserId !== undefined && excludeUserId !== '')
    ? parseInt(excludeUserId, 10)
    : null;

  for (const u of users) {
    const uId = parseInt(u.id, 10);
    const userCodes = new Set();

    const addUserVal = (v) => {
      if (!v) return;
      const s = String(v).trim().toLowerCase();
      if (s && s !== '0' && s !== '0000000000') {
        userCodes.add(s);
        if (/^\d+$/.test(s)) {
          try {
            userCodes.add(BigInt(s).toString());
          } catch (_) {}
        }
      }
    };

    addUserVal(u.card40);
    addUserVal(u.card24);
    addUserVal(u.card8_16);
    addUserVal(u.transponderCode);

    if (Array.isArray(u.cards)) {
      for (const c of u.cards) {
        addUserVal(c.card40);
        addUserVal(c.card24);
        addUserVal(c.card8_16);
      }
    }

    if (Array.isArray(u.cardNumbers)) {
      for (const cn of u.cardNumbers) {
        addUserVal(cn);
      }
    }

    // Sprawdź czy występuje część wspólna kodów
    let hasConflict = false;
    for (const code of searchCodes) {
      if (userCodes.has(code)) {
        hasConflict = true;
        break;
      }
    }

    if (hasConflict) {
      const ownerInfo = {
        id: u.id,
        name: u.name || `${u.firstName || ''} ${u.lastName || ''}`.trim() || `ID #${u.id}`,
        group: u.group || 'Bez grupy',
        card40: u.card40 || formats.card40 || '',
        card24: u.card24 || formats.card24 || ''
      };

      if (targetExcludeId !== null && uId === targetExcludeId) {
        return {
          status: 'CURRENT_USER',
          available: true,
          message: 'Aktualna karta przypisana do tego użytkownika',
          owner: ownerInfo,
          formats
        };
      } else {
        return {
          status: 'TAKEN',
          available: false,
          message: `Karta jest już przypisana do: ${ownerInfo.name} (ID: ${ownerInfo.id}, Grupa: ${ownerInfo.group})`,
          owner: ownerInfo,
          formats
        };
      }
    }
  }

  return {
    status: 'AVAILABLE',
    available: true,
    message: 'Karta wolna — nie jest przypisana do żadnego użytkownika',
    owner: null,
    formats
  };
}
