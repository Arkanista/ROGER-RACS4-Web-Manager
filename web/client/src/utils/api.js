/**
 * Pomocnik zapytań HTTP wykorzystujący bezpieczne ciasteczko sesyjne HttpOnly.
 * W trybie demo (warstwa wyświetlania) anonimizuje odpowiedzi GET i blokuje zapisy.
 */
import {
  isDemoMode,
  rewriteDemoRequestUrl,
  anonymizeApiResponse
} from './demoMode.js';

const DEMO_ALLOWED_MUTATIONS = [
  '/api/auth/logout',
  '/api/reader/trigger-scan',
  '/api/reader/clear'
];

export async function authFetch(url, options = {}) {
  const demoActive = isDemoMode();
  const method = String(options.method || 'GET').toUpperCase();

  if (demoActive && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    let pathname = '';
    try {
      pathname = new URL(String(url || ''), 'http://local.invalid').pathname;
    } catch (_) {
      pathname = String(url || '').split('?')[0];
    }
    if (!DEMO_ALLOWED_MUTATIONS.includes(pathname)) {
      return new Response(
        JSON.stringify({
          error: 'Tryb demo jest aktywny — zapis zmian i sterowanie sprzętem są zablokowane (wyłącz Tryb demo w Opcjach).'
        }),
        {
          status: 403,
          statusText: 'Forbidden',
          headers: { 'Content-Type': 'application/json' }
        }
      );
    }
  }

  const headers = {
    ...options.headers
  };

  const targetUrl = (demoActive && method === 'GET')
    ? rewriteDemoRequestUrl(url)
    : url;

  const res = await fetch(targetUrl, {
    ...options,
    credentials: 'include',
    headers
  });

  if (res.status === 401 && !options.skipAuthRedirect) {
    // Wygasła lub nieprawidłowa sesja (403 to brak uprawnień roli, nie wylogowujemy!)
    window.dispatchEvent(new CustomEvent('roger_unauthorized'));
  }

  if (demoActive && method === 'GET' && res.ok) {
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      try {
        const text = await res.text();
        const parsed = text ? JSON.parse(text) : null;
        const anonymized = anonymizeApiResponse(url, parsed);
        return new Response(JSON.stringify(anonymized), {
          status: res.status,
          statusText: res.statusText,
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (_) {
        return res;
      }
    }
  }

  return res;
}
