import React, { useState } from 'react';
import { startAuthentication } from '@simplewebauthn/browser';
import {
  LockIcon,
  KeyIcon,
  ShieldIcon,
  FingerprintIcon,
  ArrowLeftIcon,
  WarningIcon,
  EyeIcon,
  EyeOffIcon
} from './Icons.jsx';

export default function Login({ onLoginSuccess }) {
  const [step, setStep] = useState('CREDENTIALS'); // 'CREDENTIALS' | '2FA'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Stan 2FA
  const [tempToken, setTempToken] = useState('');
  const [twoFactorMethods, setTwoFactorMethods] = useState({ totp: false, webauthn: false });
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [isBackupMode, setIsBackupMode] = useState(false);
  const [userInfo, setUserInfo] = useState(null);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);

  const formatWebAuthnError = (err) => {
    if (err?.name === 'NotAllowedError') {
      return 'Operacja logowania kluczem Passkey została anulowana.';
    }
    if (err?.name === 'SecurityError') {
      return 'Przeglądarka wymaga dostępu przez nazwę domenową HTTPS (nie adres IP), aby użyć klucza Passkey.';
    }
    return err?.message || 'Błąd komunikacji z kluczem Passkey / urządzeniem biometrycznym.';
  };

  // Krok 1: Logowanie hasłem
  const handleCredentialsSubmit = async (e) => {
    e.preventDefault();
    if (!username || !password) {
      setError('Wprowadź login i hasło');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Błąd logowania');
      }

      // Wymóg drugiego składnika 2FA
      if (data.requires2FA) {
        setTempToken(data.tempToken);
        setTwoFactorMethods(data.methods || { totp: true, webauthn: false });
        setUserInfo(data.user);
        setStep('2FA');
        setTwoFactorCode('');
        setIsBackupMode(false);
        return;
      }

      // Logowanie standardowe (sesja w ciasteczku HttpOnly)
      localStorage.removeItem('roger_token');
      localStorage.setItem('roger_user', JSON.stringify(data.user));
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Logowanie bezpośrednie (bezhasłowe) za pomocą klucza Passkey
  const handleDirectPasskeyLogin = async () => {
    setError('');
    setIsPasskeyLoading(true);

    try {
      const optRes = await fetch('/api/auth/2fa/webauthn/login-options', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim() || undefined })
      });

      const options = await optRes.json();
      if (!optRes.ok) {
        throw new Error(options.error || 'Błąd inicjalizacji logowania Passkey');
      }

      const { challengeId, ...authOptions } = options;
      let authResponse;
      try {
        authResponse = await startAuthentication({ optionsJSON: authOptions });
      } catch (browserErr) {
        throw new Error(formatWebAuthnError(browserErr));
      }

      const verifyRes = await fetch('/api/auth/2fa/webauthn/login-verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId, response: authResponse })
      });

      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || 'Weryfikacja klucza Passkey nie powiodła się');
      }

      localStorage.removeItem('roger_token');
      localStorage.setItem('roger_user', JSON.stringify(verifyData.user));
      onLoginSuccess(verifyData.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  // Krok 2a: Weryfikacja 2FA kodem TOTP lub ratunkowym
  const handle2FaSubmit = async (e, codeOverride) => {
    if (e) e.preventDefault();
    const codeToVerify = codeOverride || twoFactorCode;
    if (!codeToVerify) {
      setError('Wprowadź kod weryfikacyjny');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const res = await fetch('/api/auth/2fa/verify-login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tempToken,
          code: codeToVerify
        })
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Nieprawidłowy kod weryfikacyjny');
      }

      localStorage.removeItem('roger_token');
      localStorage.setItem('roger_user', JSON.stringify(data.user));
      onLoginSuccess(data.user);
    } catch (err) {
      setError(err.message);
      setTwoFactorCode('');
    } finally {
      setLoading(false);
    }
  };

  // Krok 2b: Weryfikacja 2FA kluczem sprzętowym / Passkey
  const handle2FaPasskey = async () => {
    setError('');
    setIsPasskeyLoading(true);

    try {
      const optRes = await fetch('/api/auth/2fa/webauthn/auth-options', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken })
      });

      const options = await optRes.json();
      if (!optRes.ok) {
        throw new Error(options.error || 'Błąd inicjalizacji weryfikacji Passkey');
      }

      let authResponse;
      try {
        authResponse = await startAuthentication({ optionsJSON: options });
      } catch (browserErr) {
        throw new Error(formatWebAuthnError(browserErr));
      }

      const verifyRes = await fetch('/api/auth/2fa/webauthn/auth-verify', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tempToken, response: authResponse })
      });

      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) {
        throw new Error(verifyData.error || 'Weryfikacja klucza Passkey nie powiodła się');
      }

      localStorage.removeItem('roger_token');
      localStorage.setItem('roger_user', JSON.stringify(verifyData.user));
      onLoginSuccess(verifyData.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  // Auto-submit po wpisaniu 6 cyfr TOTP
  const handleTotpChange = (val) => {
    const cleaned = isBackupMode ? val.replace(/\s/g, '') : val.replace(/\D/g, '').slice(0, 6);
    setTwoFactorCode(cleaned);
    if (!isBackupMode && cleaned.length === 6) {
      handle2FaSubmit(null, cleaned);
    }
  };

  const handleBackToCredentials = () => {
    setStep('CREDENTIALS');
    setTempToken('');
    setTwoFactorMethods({ totp: false, webauthn: false });
    setTwoFactorCode('');
    setError('');
  };

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <div className="auth-logo">
            <LockIcon size={30} />
          </div>
          <h1 className="auth-title">ROGER RACS 4</h1>
          <p className="auth-subtitle">Panel Zarządzania Kontrolą Dostępu</p>
        </div>

        {error && (
          <div className="alert-box error" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <WarningIcon size={15} color="#f87171" />
            <span>{error}</span>
          </div>
        )}

        {step === 'CREDENTIALS' ? (
          <div>
            <form onSubmit={handleCredentialsSubmit}>
              <div className="form-group">
                <label className="form-label">Nazwa użytkownika</label>
                <input
                  type="text"
                  className="form-input"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="np. admin"
                  autoComplete="username webauthn"
                  autoFocus
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Hasło</label>
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    className="form-input"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    autoComplete="current-password"
                    style={{ width: '100%', paddingRight: '2.4rem' }}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(prev => !prev)}
                    title={showPassword ? 'Zasłoń hasło' : 'Odsłoń hasło'}
                    style={{
                      position: 'absolute',
                      right: '0.45rem',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      cursor: 'pointer',
                      padding: '0.25rem',
                      color: showPassword ? '#38bdf8' : 'var(--text-muted)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                style={{ width: '100%', marginTop: '1rem', height: '46px', fontSize: '1rem', fontWeight: 600 }}
                disabled={loading || isPasskeyLoading}
              >
                {loading ? 'Logowanie...' : 'Zaloguj się'}
              </button>
            </form>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              margin: '1rem 0',
              color: 'var(--text-dim)',
              fontSize: '0.75rem'
            }}>
              <div style={{ flex: 1, height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.1)' }} />
              <span style={{ padding: '0 0.75rem', textTransform: 'uppercase', letterSpacing: '0.06em' }}>lub</span>
              <div style={{ flex: 1, height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.1)' }} />
            </div>

            <button
              type="button"
              onClick={handleDirectPasskeyLogin}
              className="btn btn-secondary"
              style={{
                width: '100%',
                height: '44px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.55rem',
                fontSize: '0.92rem',
                fontWeight: 600,
                borderColor: 'rgba(56, 189, 248, 0.4)',
                color: '#38bdf8'
              }}
              disabled={loading || isPasskeyLoading}
            >
              <FingerprintIcon size={18} color="#38bdf8" />
              <span>{isPasskeyLoading ? 'Oczekiwanie na Passkey...' : 'Zaloguj się za pomocą Passkey'}</span>
            </button>
          </div>
        ) : (
          /* Krok 2: Weryfikacja 2FA (Passkey / TOTP / Kod zapasowy) */
          <div>
            <div style={{ textAlign: 'center', marginBottom: '1.1rem' }}>
              <div style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 12px',
                borderRadius: '12px',
                background: 'rgba(59, 130, 246, 0.15)',
                color: '#60a5fa',
                fontSize: '0.8rem',
                fontWeight: 600
              }}>
                <ShieldIcon size={14} color="#60a5fa" />
                <span>Weryfikacja dwuskładnikowa 2FA</span>
              </div>
              <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)', marginTop: '0.5rem' }}>
                Konto: <strong style={{ color: 'var(--text-main)' }}>{userInfo?.name || username}</strong>
              </p>
            </div>

            {twoFactorMethods.webauthn && (
              <div style={{ marginBottom: '0.9rem' }}>
                <button
                  type="button"
                  onClick={handle2FaPasskey}
                  className="btn btn-secondary"
                  style={{
                    width: '100%',
                    height: '44px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.5rem',
                    borderColor: 'rgba(56, 189, 248, 0.45)',
                    color: '#38bdf8',
                    fontWeight: 600,
                    fontSize: '0.9rem'
                  }}
                  disabled={loading || isPasskeyLoading}
                >
                  <KeyIcon size={16} color="#38bdf8" />
                  <span>{isPasskeyLoading ? 'Oczekiwanie na dotknięcie klucza...' : 'Potwierdź kluczem sprzętowym / Passkey'}</span>
                </button>
              </div>
            )}

            {twoFactorMethods.webauthn && twoFactorMethods.totp && (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                margin: '0.85rem 0',
                color: 'var(--text-dim)',
                fontSize: '0.72rem'
              }}>
                <div style={{ flex: 1, height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.1)' }} />
                <span style={{ padding: '0 0.65rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>lub kod z aplikacji</span>
                <div style={{ flex: 1, height: '1px', backgroundColor: 'rgba(255, 255, 255, 0.1)' }} />
              </div>
            )}

            {(twoFactorMethods.totp || isBackupMode || !twoFactorMethods.webauthn) && (
              <form onSubmit={handle2FaSubmit}>
                <div className="form-group">
                  <label className="form-label" style={{ textAlign: 'center', display: 'block' }}>
                    {isBackupMode ? 'Wpisz jednorazowy kod zapasowy (np. A1B2-C3D4)' : 'Wpisz 6-cyfrowy kod z aplikacji (Google Authenticator / Authy)'}
                  </label>
                  <input
                    type="text"
                    inputMode={isBackupMode ? 'text' : 'numeric'}
                    autoComplete="one-time-code"
                    className={isBackupMode ? 'form-input' : 'totp-input'}
                    value={twoFactorCode}
                    onChange={(e) => handleTotpChange(e.target.value)}
                    placeholder={isBackupMode ? 'XXXX-XXXX' : '000000'}
                    maxLength={isBackupMode ? 12 : 6}
                    autoFocus={!twoFactorMethods.webauthn || isBackupMode}
                    required
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary"
                  style={{ width: '100%', marginTop: '0.75rem', height: '46px', fontSize: '1rem', fontWeight: 600 }}
                  disabled={loading || isPasskeyLoading || (isBackupMode ? twoFactorCode.length < 8 : twoFactorCode.length < 6)}
                >
                  {loading ? 'Weryfikacja...' : 'Zatwierdź'}
                </button>
              </form>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.25rem', fontSize: '0.85rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setIsBackupMode(!isBackupMode);
                  setTwoFactorCode('');
                  setError('');
                }}
              >
                {isBackupMode ? 'Użyj aplikacji TOTP' : 'Użyj kodu zapasowego'}
              </button>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleBackToCredentials}
                style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <ArrowLeftIcon size={13} />
                <span>Wróć do logowania</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
