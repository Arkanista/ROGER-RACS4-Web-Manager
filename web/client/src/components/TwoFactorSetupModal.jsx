import React, { useState, useEffect } from 'react';
import { startRegistration } from '@simplewebauthn/browser';
import { authFetch } from '../utils/api.js';
import { formatDate, formatDateTime } from '../utils/dateUtils.js';
import {
  ShieldIcon,
  SmartphoneIcon,
  KeyIcon,
  FingerprintIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  TrashIcon,
  WarningIcon,
  ErrorIcon,
  RefreshIcon,
  PlusIcon,
  CloseIcon
} from './Icons.jsx';

export default function TwoFactorSetupModal({ isOpen, onClose, onUpdated }) {
  const [activeTab, setActiveTab] = useState('totp'); // 'totp' | 'passkey'
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  // Stan kreatora dodawania urządzenia OTP
  const [isAddingDevice, setIsAddingDevice] = useState(false);
  const [deviceNameInput, setDeviceNameInput] = useState('');
  const [totpSetup, setTotpSetup] = useState(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [newBackupCodes, setNewBackupCodes] = useState(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedBackup, setCopiedBackup] = useState(false);

  // Stan usuwania pojedynczego urządzenia OTP
  const [deviceToDelete, setDeviceToDelete] = useState(null);

  // Stan kluczy Passkey / FIDO2
  const [passkeyNameInput, setPasskeyNameInput] = useState('');
  const [isRegisteringPasskey, setIsRegisteringPasskey] = useState(false);
  const [passkeyToDelete, setPasskeyToDelete] = useState(null);

  // Stan wyłączania / regeneracji kodów
  const [showDisableConfirm, setShowDisableConfirm] = useState(false);
  const [showRegenConfirm, setShowRegenConfirm] = useState(false);
  const [accountPassword, setAccountPassword] = useState('');

  const isIpHost = typeof window !== 'undefined' && (
    /^(\d{1,3}\.){3}\d{1,3}$/.test(window.location.hostname) ||
    window.location.hostname.includes(':')
  );
  const isInsecureContext = typeof window !== 'undefined' && !window.isSecureContext;

  const copyTextSafe = async (text) => {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch (_) {}
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
  };

  useEffect(() => {
    if (isOpen) {
      fetchStatus();
      setError('');
      setSuccessMsg('');
      setIsAddingDevice(false);
      setTotpSetup(null);
      setNewBackupCodes(null);
      setShowDisableConfirm(false);
      setShowRegenConfirm(false);
      setDeviceToDelete(null);
      setPasskeyToDelete(null);
      setPasskeyNameInput('');
      setAccountPassword('');
    }
  }, [isOpen]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen && !deviceToDelete && !passkeyToDelete && !loading && !isRegisteringPasskey) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, deviceToDelete, passkeyToDelete, loading, isRegisteringPasskey]);

  const fetchStatus = async () => {
    try {
      setLoading(true);
      const res = await authFetch('/api/auth/2fa/status');
      if (!res.ok) throw new Error('Nie udało się pobrać statusu 2FA');
      const data = await res.json();
      setStatus(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Inicjalizacja kreatora dodawania urządzenia TOTP
  const handleStartDeviceSetup = async (e) => {
    if (e) e.preventDefault();
    const finalDeviceName = deviceNameInput.trim() || `Aplikacja OTP #${(status?.devices?.length || 0) + 1}`;

    try {
      setError('');
      setLoading(true);
      const res = await authFetch('/api/auth/2fa/totp/setup', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ deviceName: finalDeviceName })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd inicjalizacji urządzenia TOTP');

      setTotpSetup(data);
      setIsAddingDevice(true);
      setVerificationCode('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Weryfikacja 6 cyfr i zapis nowego urządzenia TOTP
  const handleVerifyAndEnableDevice = async (e) => {
    e.preventDefault();
    if (!totpSetup || !verificationCode) return;

    try {
      setError('');
      setLoading(true);
      const res = await authFetch('/api/auth/2fa/totp/enable', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          secret: totpSetup.secret,
          token: verificationCode,
          deviceName: totpSetup.deviceName
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nieprawidłowy kod weryfikacyjny');

      if (data.backupCodes) {
        setNewBackupCodes(data.backupCodes);
      }

      setTotpSetup(null);
      setIsAddingDevice(false);
      setDeviceNameInput('');
      setSuccessMsg(data.message || 'Urządzenie OTP zostało pomyślnie zarejestrowane!');
      await fetchStatus();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Usunięcie wybranego urządzenia OTP
  const handleDeleteDevice = async (deviceId) => {
    try {
      setError('');
      setLoading(true);
      const res = await authFetch(`/api/auth/2fa/totp/devices/${deviceId}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd usuwania urządzenia');

      setDeviceToDelete(null);
      setSuccessMsg(data.message || 'Urządzenie zostało usunięte.');
      await fetchStatus();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Rejestracja nowego klucza sprzętowego / Passkey (WebAuthn)
  const handleRegisterPasskey = async (e) => {
    if (e) e.preventDefault();
    const label = passkeyNameInput.trim() || `Klucz Passkey #${(status?.webauthnKeys?.length || 0) + 1}`;

    try {
      setError('');
      setSuccessMsg('');
      setIsRegisteringPasskey(true);

      const optRes = await authFetch('/api/auth/2fa/webauthn/register-options', {
        method: 'POST'
      });
      const options = await optRes.json();
      if (!optRes.ok) throw new Error(options.error || 'Błąd inicjalizacji rejestracji Passkey');

      let regResponse;
      try {
        regResponse = await startRegistration({ optionsJSON: options });
      } catch (browserErr) {
        if (browserErr.name === 'NotAllowedError') {
          throw new Error('Operacja rejestracji Passkey została anulowana lub upłynął limit czasu.');
        }
        if (browserErr.name === 'SecurityError') {
          throw new Error('Przeglądarka wymaga dostępu przez nazwę domenową HTTPS (nie adres IP), aby zarejestrować klucz Passkey.');
        }
        throw new Error(browserErr.message || 'Błąd komunikacji z kluczem bezpieczeństwa.');
      }

      const verifyRes = await authFetch('/api/auth/2fa/webauthn/register-verify', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          response: regResponse,
          deviceName: label
        })
      });

      const verifyData = await verifyRes.json();
      if (!verifyRes.ok) throw new Error(verifyData.error || 'Weryfikacja klucza Passkey nie powiodła się');

      if (verifyData.backupCodes) {
        setNewBackupCodes(verifyData.backupCodes);
      }

      setPasskeyNameInput('');
      setSuccessMsg(verifyData.message || 'Klucz Passkey został pomyślnie zarejestrowany!');
      await fetchStatus();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setIsRegisteringPasskey(false);
    }
  };

  // Usunięcie wybranego klucza Passkey
  const handleDeletePasskey = async (keyId) => {
    try {
      setError('');
      setLoading(true);
      const res = await authFetch(`/api/auth/2fa/webauthn/keys/${keyId}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd usuwania klucza Passkey');

      setPasskeyToDelete(null);
      setSuccessMsg(data.message || 'Klucz Passkey został usunięty.');
      await fetchStatus();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Całkowite wyłączenie 2FA (TOTP + Passkey)
  const handleDisable2Fa = async (e) => {
    e.preventDefault();
    if (!accountPassword) return;

    try {
      setError('');
      setLoading(true);
      const res = await authFetch('/api/auth/2fa/totp/disable', {
        method: 'POST',
        skipAuthRedirect: true,
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ password: accountPassword })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Nie udało się wyłączyć 2FA');

      setShowDisableConfirm(false);
      setAccountPassword('');
      setSuccessMsg('Uwierzytelnianie dwuskładnikowe 2FA oraz klucze Passkey zostały wyłączone.');
      await fetchStatus();
      if (onUpdated) onUpdated();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Ponowne wygenerowanie kodów zapasowych
  const handleRegenerateBackupCodes = async (e) => {
    e.preventDefault();
    if (!accountPassword) return;

    try {
      setError('');
      setLoading(true);
      const res = await authFetch('/api/auth/2fa/backup-codes/regenerate', {
        method: 'POST',
        skipAuthRedirect: true,
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ password: accountPassword })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd generowania kodów');

      setNewBackupCodes(data.backupCodes);
      setShowRegenConfirm(false);
      setAccountPassword('');
      setSuccessMsg('Wygenerowano nowe kody zapasowe. Stare kody straciły ważność.');
      await fetchStatus();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCopyKey = async () => {
    if (!totpSetup?.secret) return;
    await copyTextSafe(totpSetup.secret);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2500);
  };

  const handleCopyBackupCodes = async () => {
    if (!newBackupCodes) return;
    await copyTextSafe(newBackupCodes.join('\n'));
    setCopiedBackup(true);
    setTimeout(() => setCopiedBackup(false), 2500);
  };

  const handleDownloadBackupCodes = () => {
    if (!newBackupCodes) return;
    const nowStr = formatDateTime(new Date(), false);
    const text = `ROGER RACS 4 - KODY ZAPASOWE 2FA\nData wygenerowania: ${nowStr}\n\nKażdy kod może być użyty tylko JEDEN RAZ w przypadku braku dostępu do zarejestrowanych urządzeń:\n\n${newBackupCodes.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\nPrzechowuj te kody w bezpiecznym miejscu (menedżer haseł, sejf).`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roger-kody-zapasowe-${formatDate(new Date())}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!isOpen) return null;

  const totpCount = status?.devices?.length || 0;
  const passkeyCount = status?.webauthnKeys?.length || 0;

  return (
    <div className="modal-overlay" style={{ zIndex: 10035 }}>
      <div className="modal-content" style={{ maxWidth: '660px', width: '95vw', maxHeight: '90vh' }}>
        {/* Nagłówek */}
        <div className="modal-header">
          <div className="modal-header-left">
            <div
              className="modal-header-icon"
              style={{
                background: 'rgba(99, 102, 241, 0.16)',
                borderColor: 'rgba(99, 102, 241, 0.35)',
                color: '#818cf8'
              }}
            >
              <ShieldIcon size={18} />
            </div>
            <div>
              <h2 className="modal-title">Bezpieczeństwo logowania (2FA i Passkey)</h2>
              <p className="modal-subtitle">
                Zarządzaj aplikacjami uwierzytelniającymi TOTP, kluczami Passkey oraz kodami ratunkowymi
              </p>
            </div>
          </div>

          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            title="Zamknij"
            aria-label="Zamknij"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {/* Pasek zakładek */}
        <div style={{ padding: '14px 24px 0 24px', flexShrink: 0 }}>
          <div style={{
            display: 'flex',
            background: 'rgba(15, 23, 42, 0.65)',
            padding: '4px',
            borderRadius: '10px',
            border: '1px solid rgba(255, 255, 255, 0.08)',
            gap: '6px'
          }}>
            <button
              type="button"
              onClick={() => { setActiveTab('totp'); setError(''); }}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: '7px',
                fontSize: '0.82rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                border: 'none',
                cursor: 'pointer',
                background: activeTab === 'totp' ? 'rgba(99, 102, 241, 0.22)' : 'transparent',
                color: activeTab === 'totp' ? '#a5b4fc' : '#94a3b8'
              }}
            >
              <SmartphoneIcon size={15} />
              <span>Aplikacja TOTP</span>
              {totpCount > 0 && (
                <span style={{
                  fontSize: '0.68rem',
                  padding: '1px 7px',
                  borderRadius: '999px',
                  background: 'rgba(16, 185, 129, 0.18)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#34d399',
                  fontWeight: 700
                }}>
                  {totpCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => { setActiveTab('passkey'); setError(''); }}
              style={{
                flex: 1,
                padding: '8px 12px',
                borderRadius: '7px',
                fontSize: '0.82rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                border: 'none',
                cursor: 'pointer',
                background: activeTab === 'passkey' ? 'rgba(56, 189, 248, 0.18)' : 'transparent',
                color: activeTab === 'passkey' ? '#38bdf8' : '#94a3b8'
              }}
            >
              <FingerprintIcon size={16} />
              <span>Klucze Passkey / FIDO2</span>
              {passkeyCount > 0 && (
                <span style={{
                  fontSize: '0.68rem',
                  padding: '1px 7px',
                  borderRadius: '999px',
                  background: 'rgba(16, 185, 129, 0.18)',
                  border: '1px solid rgba(16, 185, 129, 0.35)',
                  color: '#34d399',
                  fontWeight: 700
                }}>
                  {passkeyCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Ciało modala */}
        <div className="modal-body">
          {error && (
            <div className="alert-box error" style={{ marginBottom: '14px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <ErrorIcon size={16} />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: 'rgba(16, 185, 129, 0.12)',
              border: '1px solid rgba(16, 185, 129, 0.3)',
              color: '#34d399',
              padding: '10px 12px',
              borderRadius: '8px',
              fontSize: '0.84rem',
              marginBottom: '14px'
            }}>
              <CheckIcon size={16} color="#10b981" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* EKRAN KODÓW ZAPASOWYCH */}
          {newBackupCodes ? (
            <div style={{ background: 'rgba(30, 41, 59, 0.6)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '8px' }}>
                <KeyIcon size={17} color="#818cf8" />
                <h4 style={{ margin: 0, fontSize: '0.95rem', color: '#f8fafc', fontWeight: 600 }}>
                  Twoje jednorazowe kody zapasowe
                </h4>
              </div>
              <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 12px 0', lineHeight: 1.4 }}>
                Zapisz te kody w bezpiecznym miejscu. Pozwalają one na zalogowanie się w przypadku utraty wszystkich zarejestrowanych urządzeń TOTP i kluczy Passkey.
              </p>

              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: '8px',
                background: '#090d16',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                padding: '12px',
                borderRadius: '8px',
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '0.88rem',
                fontWeight: 600,
                color: '#818cf8',
                textAlign: 'center',
                letterSpacing: '0.05em',
                marginBottom: '14px'
              }}>
                {newBackupCodes.map((code, idx) => (
                  <div key={idx} style={{ padding: '4px', background: 'rgba(255, 255, 255, 0.03)', borderRadius: '4px' }}>
                    {code}
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={handleCopyBackupCodes}
                  style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '0.8rem' }}
                >
                  {copiedBackup ? <CheckIcon size={14} color="#10b981" /> : <CopyIcon size={14} />}
                  <span>{copiedBackup ? 'Skopiowano!' : 'Kopiuj wszystkie'}</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleDownloadBackupCodes}
                  style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', fontSize: '0.8rem' }}
                >
                  <DownloadIcon size={14} />
                  <span>Pobierz plik (.txt)</span>
                </button>
              </div>

              <div style={{ marginTop: '12px', textAlign: 'center' }}>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setNewBackupCodes(null)}
                  style={{ fontSize: '0.8rem', padding: '6px 14px' }}
                >
                  Zapisałem kody, zakończ
                </button>
              </div>
            </div>
          ) : activeTab === 'passkey' ? (
            /* ================================================================= */
            /* ZAKŁADKA: KLUCZE PASSKEY / FIDO2 (WEBAUTHN)                       */
            /* ================================================================= */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {(isIpHost || isInsecureContext) && (
                <div style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '10px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  background: 'rgba(245, 158, 11, 0.12)',
                  border: '1px solid rgba(245, 158, 11, 0.35)',
                  color: '#fbbf24',
                  fontSize: '0.78rem',
                  lineHeight: 1.45
                }}>
                  <WarningIcon size={16} color="#f59e0b" style={{ marginTop: '1px' }} />
                  <div>
                    <strong style={{ display: 'block', marginBottom: '2px' }}>Uwaga dotycząca domeny WebAuthn</strong>
                    Przeglądarki blokują rejestrację i użycie kluczy Passkey na bezpośrednim adresie IP (<code>{window.location.hostname}</code>) lub bez HTTPS. Aby korzystać z Passkey, otwórz panel przez nazwę domenową z HTTPS (np. <code>https://roger.twojadomena.pl</code>) lub <code>localhost</code>.
                  </div>
                </div>
              )}

              <form
                onSubmit={handleRegisterPasskey}
                style={{
                  background: 'rgba(30, 41, 59, 0.6)',
                  border: '1px solid rgba(56, 189, 248, 0.28)',
                  borderRadius: '8px',
                  padding: '14px'
                }}
              >
                <div style={{ fontSize: '0.86rem', fontWeight: 600, color: '#f8fafc', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <FingerprintIcon size={16} color="#38bdf8" />
                  <span>Dodaj nowy klucz Passkey lub biometrię</span>
                </div>
                <p style={{ fontSize: '0.76rem', color: '#94a3b8', margin: '0 0 10px 0', lineHeight: 1.4 }}>
                  Możesz używać Windows Hello, Touch ID / Face ID, menedżera haseł lub kluczy USB/NFC (np. YubiKey). Passkey pozwala logować się bezpośrednio bez hasła oraz służy jako drugi składnik 2FA.
                </p>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Nazwa klucza (np. Windows Hello, YubiKey 5C)"
                    value={passkeyNameInput}
                    onChange={(e) => setPasskeyNameInput(e.target.value)}
                    style={{ flex: 1, fontSize: '0.82rem' }}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={isRegisteringPasskey}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.82rem', padding: '6px 14px', whiteSpace: 'nowrap' }}
                  >
                    <PlusIcon size={14} />
                    <span>{isRegisteringPasskey ? 'Dotknij klucza...' : 'Zarejestruj Passkey'}</span>
                  </button>
                </div>
              </form>

              <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '8px', padding: '12px' }}>
                <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#f8fafc', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <KeyIcon size={15} color="#38bdf8" />
                  <span>Zarejestrowane klucze Passkey ({passkeyCount})</span>
                </div>

                {status?.webauthnKeys && status.webauthnKeys.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {status.webauthnKeys.map((key) => (
                      <div
                        key={key.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: '9px 12px',
                          background: 'rgba(15, 23, 42, 0.6)',
                          border: '1px solid rgba(255, 255, 255, 0.05)',
                          borderRadius: '6px'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
                          <FingerprintIcon size={17} color="#38bdf8" />
                          <div>
                            <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#f8fafc' }}>
                              {key.deviceName}
                            </div>
                            <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                              Dodano: {key.createdAt ? formatDate(key.createdAt) : '—'} • {key.lastUsedAt ? `Użyto: ${formatDate(key.lastUsedAt)}` : 'Jeszcze nie użyto'}
                            </div>
                          </div>
                        </div>

                        {passkeyToDelete === key.id ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <span style={{ fontSize: '0.72rem', color: '#f87171' }}>Usunąć?</span>
                            <button
                              type="button"
                              className="btn btn-danger"
                              style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                              onClick={() => handleDeletePasskey(key.id)}
                            >
                              Tak
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                              onClick={() => setPasskeyToDelete(null)}
                            >
                              Nie
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setPasskeyToDelete(key.id)}
                            title="Usuń ten klucz Passkey"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              color: '#94a3b8',
                              cursor: 'pointer',
                              padding: '4px',
                              borderRadius: '4px',
                              display: 'flex',
                              alignItems: 'center'
                            }}
                          >
                            <TrashIcon size={14} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div style={{ fontSize: '0.78rem', color: '#64748b', textAlign: 'center', padding: '12px 0' }}>
                    Brak zarejestrowanych kluczy Passkey / FIDO2.
                  </div>
                )}
              </div>
            </div>
          ) : totpSetup ? (
            /* KREATOR REJESTRACJI NOWEGO URZĄDZENIA OTP (QR + kod 6 cyfr) */
            <div style={{ background: 'rgba(30, 41, 59, 0.6)', border: '1px solid rgba(255, 255, 255, 0.08)', borderRadius: '10px', padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <h4 style={{ margin: 0, fontSize: '0.95rem', color: '#f8fafc', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <SmartphoneIcon size={17} /> Rejestracja urządzenia: "{totpSetup.deviceName}"
                </h4>
                <button
                  type="button"
                  onClick={() => { setTotpSetup(null); setIsAddingDevice(false); }}
                  style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '0.8rem' }}
                >
                  Anuluj
                </button>
              </div>

              <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 12px 0', lineHeight: 1.4 }}>
                Zeskanuj poniższy kod QR w aplikacji uwierzytelniającej (Google Authenticator, Apple Pęk kluczy, Microsoft Authenticator, 2FAS itp.).
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', margin: '12px 0' }}>
                <div style={{
                  padding: '8px',
                  background: '#ffffff',
                  borderRadius: '10px',
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.3)'
                }}>
                  <img src={totpSetup.qrCode} alt="TOTP QR Code" style={{ width: '180px', height: '180px', display: 'block' }} />
                </div>

                <div style={{ width: '100%' }}>
                  <label style={{ fontSize: '0.75rem', color: '#94a3b8', display: 'block', marginBottom: '4px' }}>
                    Lub wpisz klucz konfiguracji ręcznie:
                  </label>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <input
                      type="text"
                      readOnly
                      value={totpSetup.secret}
                      className="form-input"
                      style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '0.78rem', letterSpacing: '0.05em' }}
                    />
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={handleCopyKey}
                      style={{ padding: '0 12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                    >
                      {copiedKey ? <CheckIcon size={14} color="#10b981" /> : <CopyIcon size={14} />}
                      <span style={{ fontSize: '0.75rem' }}>{copiedKey ? 'OK' : 'Kopiuj'}</span>
                    </button>
                  </div>
                </div>
              </div>

              <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '14px', marginTop: '14px' }}>
                <h4 style={{ margin: '0 0 8px 0', fontSize: '0.95rem', color: '#f8fafc', fontWeight: 600 }}>
                  Weryfikacja: Wpisz 6-cyfrowy kod z nowej aplikacji
                </h4>
                <form onSubmit={handleVerifyAndEnableDevice}>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="000000"
                      maxLength="6"
                      value={verificationCode}
                      onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                      style={{
                        fontFamily: "'JetBrains Mono', monospace",
                        fontSize: '1.1rem',
                        letterSpacing: '0.2em',
                        textAlign: 'center',
                        maxWidth: '180px'
                      }}
                      autoFocus
                      required
                    />
                    <button
                      type="submit"
                      className="btn btn-primary"
                      disabled={loading || verificationCode.length !== 6}
                      style={{ flex: 1, fontSize: '0.84rem' }}
                    >
                      {loading ? 'Rejestracja...' : 'Zatwierdź i dodaj urządzenie'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          ) : (
            /* WIDOK GŁÓWNY ZAKŁADKI TOTP */
            <div>
              <div style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '14px',
                borderRadius: '8px',
                background: status?.enabled ? 'rgba(16, 185, 129, 0.08)' : 'rgba(239, 68, 68, 0.08)',
                border: `1px solid ${status?.enabled ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)'}`,
                marginBottom: '16px'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <div style={{
                    width: '32px',
                    height: '32px',
                    borderRadius: '8px',
                    background: status?.enabled ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.2)',
                    color: status?.enabled ? '#34d399' : '#f87171',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    {status?.enabled ? <ShieldIcon size={17} /> : <WarningIcon size={17} color="#f87171" />}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.88rem', fontWeight: 600, color: '#f8fafc' }}>
                      Status 2FA: {status?.enabled ? 'AKTYWNE' : 'WYŁĄCZONE'}
                    </div>
                    <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                      {status?.enabled
                        ? `TOTP: ${totpCount} • Passkey: ${passkeyCount} • Kody zapasowe: ${status.backupCodesRemaining} z 8`
                        : 'Konto jest chronione tylko hasłem logowania.'}
                    </div>
                  </div>
                </div>

                {!isAddingDevice && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setIsAddingDevice(true)}
                    disabled={loading}
                    style={{ fontSize: '0.8rem', padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '4px' }}
                  >
                    <PlusIcon size={14} />
                    <span>{status?.hasTotp ? 'Dodaj urządzenie OTP' : 'Dodaj TOTP'}</span>
                  </button>
                )}
              </div>

              {isAddingDevice && !totpSetup && (
                <form onSubmit={handleStartDeviceSetup} style={{
                  background: 'rgba(30, 41, 59, 0.6)',
                  border: '1px solid rgba(99, 102, 241, 0.3)',
                  borderRadius: '8px',
                  padding: '14px',
                  marginBottom: '16px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <h4 style={{ margin: 0, fontSize: '0.9rem', color: '#818cf8', fontWeight: 600 }}>
                      Nazwa nowego urządzenia OTP
                    </h4>
                    <button
                      type="button"
                      onClick={() => setIsAddingDevice(false)}
                      style={{ background: 'transparent', border: 'none', color: '#94a3b8', cursor: 'pointer', fontSize: '0.8rem' }}
                    >
                      Anuluj
                    </button>
                  </div>
                  <p style={{ fontSize: '0.78rem', color: '#94a3b8', margin: '0 0 10px 0' }}>
                    Podaj czytelną nazwę, aby łatwo odróżnić swoje urządzenia (np. "iPhone służbowy", "Aplikacja 2FAS").
                  </p>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input
                      type="text"
                      className="form-input"
                      placeholder="np. Smartfon służbowy"
                      value={deviceNameInput}
                      onChange={(e) => setDeviceNameInput(e.target.value)}
                      autoFocus
                      required
                      style={{ fontSize: '0.85rem' }}
                    />
                    <button type="submit" className="btn btn-primary" disabled={loading} style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                      Generuj kod QR
                    </button>
                  </div>
                </form>
              )}

              {status?.enabled && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '8px', padding: '12px' }}>
                    <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#f8fafc', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      <SmartphoneIcon size={15} /> Zarejestrowane urządzenia OTP ({totpCount})
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {status?.devices && status.devices.length > 0 ? (
                        status.devices.map((dev) => (
                          <div
                            key={dev.id}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              padding: '8px 12px',
                              background: 'rgba(15, 23, 42, 0.6)',
                              border: '1px solid rgba(255, 255, 255, 0.05)',
                              borderRadius: '6px'
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <SmartphoneIcon size={16} color="#818cf8" />
                              <div>
                                <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#f8fafc' }}>
                                  {dev.deviceName}
                                </div>
                                <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                                  Dodano: {formatDate(dev.createdAt)} • {dev.lastUsedAt ? `Użyto: ${formatDate(dev.lastUsedAt)}` : 'Jeszcze nie użyto'}
                                </div>
                              </div>
                            </div>

                            {deviceToDelete === dev.id ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                <span style={{ fontSize: '0.72rem', color: '#f87171' }}>Usunąć?</span>
                                <button
                                  type="button"
                                  className="btn btn-danger"
                                  style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                                  onClick={() => handleDeleteDevice(dev.id)}
                                >
                                  Tak
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-secondary"
                                  style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                                  onClick={() => setDeviceToDelete(null)}
                                >
                                  Nie
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeviceToDelete(dev.id)}
                                title="Usuń to urządzenie OTP"
                                style={{
                                  background: 'transparent',
                                  border: 'none',
                                  color: '#94a3b8',
                                  cursor: 'pointer',
                                  padding: '4px',
                                  borderRadius: '4px',
                                  display: 'flex',
                                  alignItems: 'center'
                                }}
                              >
                                <TrashIcon size={14} />
                              </button>
                            )}
                          </div>
                        ))
                      ) : (
                        <div style={{ fontSize: '0.78rem', color: '#94a3b8', padding: '6px 0' }}>
                          Brak zarejestrowanych aplikacji TOTP.
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Kody zapasowe */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '8px', padding: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#f8fafc', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <KeyIcon size={15} /> Kody ratunkowe / zapasowe
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                          Dostępne jednorazowe kody: <strong>{status.backupCodesRemaining}</strong> z 8
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => { setShowRegenConfirm(true); setShowDisableConfirm(false); }}
                        style={{ fontSize: '0.75rem', padding: '4px 10px', display: 'flex', alignItems: 'center', gap: '4px' }}
                      >
                        <RefreshIcon size={13} /> <span>Generuj nowe kody</span>
                      </button>
                    </div>

                    {showRegenConfirm && (
                      <form onSubmit={handleRegenerateBackupCodes} style={{ marginTop: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.06)', paddingTop: '10px' }}>
                        <label style={{ fontSize: '0.75rem', color: '#cbd5e1', display: 'block', marginBottom: '4px' }}>
                          Wpisz hasło do konta, aby unieważnić obecne i wygenerować 8 nowych kodów:
                        </label>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <input
                            type="password"
                            className="form-input"
                            placeholder="Hasło konta"
                            value={accountPassword}
                            onChange={(e) => setAccountPassword(e.target.value)}
                            required
                            autoFocus
                            style={{ fontSize: '0.8rem' }}
                          />
                          <button type="submit" className="btn btn-primary" disabled={loading} style={{ fontSize: '0.78rem' }}>
                            Generuj
                          </button>
                          <button type="button" className="btn btn-secondary" onClick={() => setShowRegenConfirm(false)} style={{ fontSize: '0.78rem' }}>
                            Anuluj
                          </button>
                        </div>
                      </form>
                    )}
                  </div>

                  {/* Wyłączenie 2FA */}
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid rgba(255, 255, 255, 0.06)', borderRadius: '8px', padding: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div style={{ fontSize: '0.84rem', fontWeight: 600, color: '#ef4444', display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <TrashIcon size={14} color="#ef4444" /> Wyłączenie 2FA i Passkey
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8' }}>
                          Usuwa wszystkie urządzenia OTP oraz klucze Passkey i obniża bezpieczeństwo konta do samego hasła.
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-danger"
                        onClick={() => { setShowDisableConfirm(true); setShowRegenConfirm(false); }}
                        style={{ fontSize: '0.75rem', padding: '4px 10px' }}
                      >
                        Wyłącz 2FA
                      </button>
                    </div>

                    {showDisableConfirm && (
                      <form onSubmit={handleDisable2Fa} style={{ marginTop: '12px', borderTop: '1px solid rgba(255, 255, 255, 0.06)', paddingTop: '10px' }}>
                        <label style={{ fontSize: '0.75rem', color: '#fca5a5', display: 'block', marginBottom: '4px' }}>
                          Potwierdź operację wpisując aktualne hasło do konta:
                        </label>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <input
                            type="password"
                            className="form-input"
                            placeholder="Hasło konta"
                            value={accountPassword}
                            onChange={(e) => setAccountPassword(e.target.value)}
                            required
                            autoFocus
                            style={{ fontSize: '0.8rem' }}
                          />
                          <button type="submit" className="btn btn-danger" disabled={loading} style={{ fontSize: '0.78rem' }}>
                            Potwierdź wyłączenie
                          </button>
                          <button type="button" className="btn btn-secondary" onClick={() => setShowDisableConfirm(false)} style={{ fontSize: '0.78rem' }}>
                            Anuluj
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Stopka modala */}
        <div className="modal-footer">
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
            TOTP: <strong style={{ color: 'var(--text-main)' }}>{totpCount}</strong> • Passkey: <strong style={{ color: 'var(--text-main)' }}>{passkeyCount}</strong>
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            style={{ fontSize: '0.82rem', padding: '7px 18px' }}
          >
            Zamknij
          </button>
        </div>
      </div>
    </div>
  );
}
