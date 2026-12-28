/**
 * Pomocnik zapytań HTTP wykorzystujący bezpieczne ciasteczko sesyjne HttpOnly
 */
export async function authFetch(url, options = {}) {
  const headers = {
    ...options.headers
  };

  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers
  });

  if (res.status === 401 && !options.skipAuthRedirect) {
    // Wygasła lub nieprawidłowa sesja (403 to brak uprawnień roli, nie wylogowujemy!)
    window.dispatchEvent(new CustomEvent('roger_unauthorized'));
  }

  return res;
}
