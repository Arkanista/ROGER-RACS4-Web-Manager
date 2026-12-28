/**
 * Narzędzia do formatowania dat i czasu w systemie Roger RACS 4.
 * Wymóg: format daty zawsze jawny DD-MM-YYYY.
 * Strefa czasowa: Europe/Warsaw.
 */

export const WARSAW_TIMEZONE = 'Europe/Warsaw';

export const parseBackendDate = (dateStr) => {
  if (!dateStr) return new Date();
  if (dateStr instanceof Date) return dateStr;
  if (typeof dateStr === 'number') return new Date(dateStr);

  const str = String(dateStr).trim();
  if (!str) return new Date();

  // Sprawdzenie czy mamy ciąg YYYY-MM-DD
  const ymd = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymd) {
    return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 12, 0, 0);
  }

  // Sprawdzenie czy mamy ciąg DD-MM-YYYY lub DD.MM.YYYY
  const dmy = str.match(/^(\d{2})[-.](\d{2})[-.](\d{4})$/);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), 12, 0, 0);
  }

  if (str.includes('Z') || str.includes('GMT')) {
    return new Date(str);
  }

  const timePortion = str.includes('T') ? str.split('T')[1] : (str.includes(' ') ? str.split(' ')[1] : '');
  if (timePortion && (timePortion.includes('+') || (timePortion.includes('-') && !timePortion.startsWith('-')))) {
    return new Date(str);
  }

  if (str.includes(' ')) {
    return new Date(str.replace(' ', 'T') + 'Z');
  }

  if (str.includes('T')) {
    return new Date(str + 'Z');
  }

  return new Date(str);
};

/**
 * Formatowanie daty do jawnego formatu DD-MM-YYYY.
 * Przykłady wyjścia: '09-09-2026', '01-01-2025'.
 */
export const formatDate = (dateInput) => {
  if (!dateInput) return '-';
  const str = String(dateInput).trim();
  if (!str) return '-';

  // Szybkie dopasowanie ciągów YYYY-MM-DD
  const ymdMatch = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (ymdMatch) {
    const [, y, m, d] = ymdMatch;
    return `${d.padStart(2, '0')}-${m.padStart(2, '0')}-${y}`;
  }

  // Szybkie dopasowanie ciągów DD-MM-YYYY lub DD.MM.YYYY
  const dmyMatch = str.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return `${d.padStart(2, '0')}-${m.padStart(2, '0')}-${y}`;
  }

  const date = parseBackendDate(dateInput);
  if (isNaN(date.getTime())) return str;

  try {
    const parts = new Intl.DateTimeFormat('pl-PL', {
      timeZone: WARSAW_TIMEZONE,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    }).formatToParts(date);

    const day = parts.find(p => p.type === 'day')?.value || '';
    const month = parts.find(p => p.type === 'month')?.value || '';
    const year = parts.find(p => p.type === 'year')?.value || '';

    return `${day}-${month}-${year}`;
  } catch (e) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(date.getDate())}-${pad(date.getMonth() + 1)}-${date.getFullYear()}`;
  }
};

/**
 * Formatowanie daty i czasu do DD-MM-YYYY HH:mm:ss lub DD-MM-YYYY HH:mm.
 */
export const formatDateTime = (dateInput, showSeconds = true) => {
  if (!dateInput) return '-';
  const date = parseBackendDate(dateInput);
  if (isNaN(date.getTime())) return String(dateInput);

  const datePart = formatDate(date);

  try {
    const parts = new Intl.DateTimeFormat('pl-PL', {
      timeZone: WARSAW_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: showSeconds ? '2-digit' : undefined,
      hour12: false
    }).formatToParts(date);

    const hour = parts.find(p => p.type === 'hour')?.value || '00';
    const minute = parts.find(p => p.type === 'minute')?.value || '00';
    const second = parts.find(p => p.type === 'second')?.value || '00';

    return showSeconds ? `${datePart} ${hour}:${minute}:${second}` : `${datePart} ${hour}:${minute}`;
  } catch (e) {
    const pad = (n) => String(n).padStart(2, '0');
    const timePart = showSeconds 
      ? `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
      : `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    return `${datePart} ${timePart}`;
  }
};

/**
 * Formatowanie samego czasu: HH:mm:ss lub HH:mm.
 */
export const formatTime = (dateInput, showSeconds = true) => {
  if (!dateInput) return '-';
  const str = String(dateInput).trim();
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(str)) {
    return showSeconds && str.length === 5 ? `${str}:00` : str;
  }

  const date = parseBackendDate(dateInput);
  if (isNaN(date.getTime())) return str;

  try {
    const parts = new Intl.DateTimeFormat('pl-PL', {
      timeZone: WARSAW_TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      second: showSeconds ? '2-digit' : undefined,
      hour12: false
    }).formatToParts(date);

    const hour = parts.find(p => p.type === 'hour')?.value || '00';
    const minute = parts.find(p => p.type === 'minute')?.value || '00';
    const second = parts.find(p => p.type === 'second')?.value || '00';

    return showSeconds ? `${hour}:${minute}:${second}` : `${hour}:${minute}`;
  } catch (e) {
    const pad = (n) => String(n).padStart(2, '0');
    return showSeconds 
      ? `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
      : `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }
};
