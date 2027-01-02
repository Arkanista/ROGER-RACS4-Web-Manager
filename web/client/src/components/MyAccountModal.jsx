import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { authFetch } from '../utils/api.js';
import { formatDateTime } from '../utils/dateUtils.js';
import { PERMISSION_SECTIONS, hasPermission, summarizePermissions } from '../utils/permissions.js';
import {
  generateRandomAvatarUrl,
  uploadAvatarImage,
  getInitials,
  getAvatarColor,
  parseJsonResponseSafe
} from '../utils/avatarUtils.js';
import AvatarPreviewModal from './AvatarPreviewModal.jsx';
import {
  UserIcon,
  CloseIcon,
  CameraIcon,
  ShuffleIcon,
  TrashIcon,
  ShieldIcon,
  LockIcon,
  CheckIcon,
  WarningIcon,
  ZoomInIcon,
  EyeIcon,
  EyeOffIcon
} from './Icons.jsx';

export default function MyAccountModal({ isOpen, currentUser, onClose, onUserUpdated, onOpen2FA }) {
  const [profile, setProfile] = useState(currentUser);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarHover, setAvatarHover] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState(null);
  const [showPreview, setShowPreview] = useState(false);
  const fileInputRef = useRef(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [pwdBusy, setPwdBusy] = useState(false);
  const [pwdMessage, setPwdMessage] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setProfile(currentUser);
    setAvatarMessage(null);
    setPwdMessage(null);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowPasswords(false);

    authFetch('/api/auth/me')
      .then(async (res) => {
        if (res.ok) {
          const data = await res.json();
          setProfile(data);
        }
      })
      .catch(() => {});
  }, [isOpen, currentUser]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !showPreview) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, showPreview]);

  if (!isOpen || !currentUser) return null;

  const displayName = profile?.name || currentUser?.name || currentUser?.username || 'Użytkownik';
  const avatarUrl = profile?.avatar || null;

  const persistAvatar = async (nextAvatarUrl, successText) => {
    setAvatarBusy(true);
    setAvatarMessage(null);
    try {
      const res = await authFetch('/api/auth/me/avatar', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ avatar: nextAvatarUrl })
      });
      const data = await parseJsonResponseSafe(res, 'Nie udało się zapisać awatara');
      if (!res.ok) {
        throw new Error(data?.error || 'Nie udało się zapisać awatara');
      }
      const savedAvatar = data.avatar || null;
      setProfile((prev) => ({ ...(prev || currentUser), avatar: savedAvatar }));
      if (onUserUpdated) {
        onUserUpdated({ avatar: savedAvatar });
      }
      setAvatarMessage({ type: 'success', text: successText });
    } catch (err) {
      setAvatarMessage({ type: 'error', text: err.message });
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setAvatarBusy(true);
    setAvatarMessage(null);
    try {
      const uploadedUrl = await uploadAvatarImage(file, 500);
      await persistAvatar(uploadedUrl, 'Nowe zdjęcie profilowe zostało zapisane.');
    } catch (err) {
      setAvatarMessage({ type: 'error', text: err.message });
      setAvatarBusy(false);
    }
  };

  const handleRandomAvatar = async () => {
    const randomUrl = generateRandomAvatarUrl(profile?.username || displayName);
    await persistAvatar(randomUrl, 'Wylosowano i zapisano nowy awatar.');
  };

  const handleRemoveAvatar = async () => {
    await persistAvatar(null, 'Awatar został usunięty. Wyświetlane są inicjały.');
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    setPwdMessage(null);

    if (newPassword.length < 6) {
      setPwdMessage({ type: 'error', text: 'Nowe hasło musi mieć co najmniej 6 znaków.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdMessage({ type: 'error', text: 'Nowe hasło i jego potwierdzenie nie są identyczne.' });
      return;
    }

    setPwdBusy(true);
    try {
      const res = await authFetch(
        '/api/auth/change-password',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ currentPassword, newPassword })
        },
        { skipAuthRedirect: true }
      );
      const data = await parseJsonResponseSafe(res, 'Błąd zmiany hasła');
      if (!res.ok) {
        throw new Error(data?.error || 'Błąd zmiany hasła');
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwdMessage({ type: 'success', text: 'Hasło zostało pomyślnie zmienione. Pozostałe sesje zostały wylogowane.' });
    } catch (err) {
      setPwdMessage({ type: 'error', text: err.message });
    } finally {
      setPwdBusy(false);
    }
  };

  const has2FA = Number(profile?.two_factor_enabled) === 1;

  return createPortal(
    <>
      <div className="modal-overlay" style={{ zIndex: 10030 }} onClick={onClose}>
        <div
          className="modal-content"
          style={{ maxWidth: '680px', width: '95vw' }}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Nagłówek */}
          <div className="modal-header">
            <div className="modal-header-left">
              <div className="modal-header-icon">
                <UserIcon size={18} />
              </div>
              <div>
                <h2 className="modal-title">Moje konto</h2>
                <p className="modal-subtitle">
                  @{profile?.username || currentUser.username} • {profile?.role || currentUser.role}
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

          {/* Treść */}
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
            {/* Sekcja Awatar profilu */}
            <div className="settings-card">
              <div className="settings-card-title">
                <span>Awatar profilu</span>
                {avatarUrl && (
                  <button
                    type="button"
                    className="header-profile-link account"
                    onClick={() => setShowPreview(true)}
                  >
                    <ZoomInIcon size={13} /> Powiększ
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '18px', flexWrap: 'wrap' }}>
                <div
                  onMouseEnter={() => setAvatarHover(true)}
                  onMouseLeave={() => setAvatarHover(false)}
                  onClick={() => {
                    if (avatarUrl) {
                      setShowPreview(true);
                    } else if (!avatarBusy) {
                      fileInputRef.current?.click();
                    }
                  }}
                  title={avatarUrl ? 'Kliknij, aby powiększyć awatar' : 'Kliknij, aby wgrać zdjęcie'}
                  style={{
                    width: '88px',
                    height: '88px',
                    borderRadius: '50%',
                    position: 'relative',
                    overflow: 'hidden',
                    cursor: 'pointer',
                    flexShrink: 0,
                    background: avatarUrl ? 'var(--bg-card-solid)' : getAvatarColor(displayName),
                    border: '2px solid rgba(59, 130, 246, 0.7)',
                    boxShadow: '0 6px 18px rgba(0, 0, 0, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}
                >
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName}
                      style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                    />
                  ) : (
                    <span style={{ fontSize: '1.85rem', fontWeight: 700, color: '#ffffff' }}>
                      {getInitials(displayName)}
                    </span>
                  )}

                  {avatarHover && (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'rgba(15, 23, 42, 0.68)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#ffffff'
                      }}
                    >
                      {avatarUrl ? <ZoomInIcon size={22} /> : <CameraIcon size={22} />}
                    </div>
                  )}
                </div>

                <div style={{ flex: 1, minWidth: '220px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
                      {displayName}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                      Dozwolone pliki JPG, PNG, WebP lub GIF (automatyczne skalowanie do 500 px).
                    </div>
                  </div>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                  />

                  <div className="action-panel-group" style={{ alignSelf: 'flex-start' }}>
                    <button
                      type="button"
                      className="action-panel-btn primary"
                      disabled={avatarBusy}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <CameraIcon size={14} />
                      <span>Zmień zdjęcie</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn"
                      disabled={avatarBusy}
                      onClick={handleRandomAvatar}
                    >
                      <ShuffleIcon size={14} />
                      <span>Losuj nowy awatar</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn danger"
                      disabled={avatarBusy || !avatarUrl}
                      onClick={handleRemoveAvatar}
                    >
                      <TrashIcon size={14} />
                      <span>Usuń</span>
                    </button>
                  </div>

                  {avatarMessage && (
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '0.78rem',
                        color: avatarMessage.type === 'success' ? '#34d399' : '#f87171'
                      }}
                    >
                      {avatarMessage.type === 'success' ? <CheckIcon size={14} /> : <WarningIcon size={14} />}
                      <span>{avatarMessage.text}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Dane konta i bezpieczeństwo */}
            <div className="settings-card">
              <div className="settings-card-title">
                <span>Informacje o koncie i bezpieczeństwie</span>
                {onOpen2FA && (
                  <button
                    type="button"
                    className="action-panel-btn compact primary"
                    style={{ border: '1px solid rgba(59, 130, 246, 0.35)', borderRadius: '6px' }}
                    onClick={onOpen2FA}
                  >
                    <ShieldIcon size={13} />
                    <span>Zarządzaj 2FA i Passkey</span>
                  </button>
                )}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px', fontSize: '0.82rem' }}>
                <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: '2px' }}>Login</div>
                  <code style={{ color: '#93c5fd', fontWeight: 600 }}>{profile?.username || currentUser.username}</code>
                </div>
                <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: '2px' }}>Rola w panelu</div>
                  <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>{profile?.role || currentUser.role}</span>
                </div>
                <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: '2px' }}>Ostatnie logowanie</div>
                  <span style={{ color: 'var(--text-body)' }}>
                    {profile?.last_login ? formatDateTime(profile.last_login) : 'Brak danych'}
                  </span>
                </div>
                <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '10px 12px' }}>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginBottom: '2px' }}>Ochrona 2FA / Passkey</div>
                  <span style={{ color: has2FA ? '#34d399' : '#fbbf24', fontWeight: 600 }}>
                    {has2FA ? 'Aktywna' : 'Nieaktywna'}
                  </span>
                </div>
              </div>

              {/* Podgląd aktywnych uprawnień konta */}
              {(() => {
                const effectiveUser = profile?.permissions ? profile : currentUser;
                const summary = summarizePermissions(effectiveUser?.role, effectiveUser?.permissions);
                return (
                  <div style={{ marginTop: '10px', paddingTop: '10px', borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                        Twoje uprawnienia w panelu
                      </span>
                      <span className="badge badge-group" style={{ fontSize: '0.7rem' }}>
                        {summary.label}
                      </span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                      {PERMISSION_SECTIONS.flatMap((section) => section.items).map((item) => {
                        const allowed = hasPermission(effectiveUser, item.key);
                        if (!allowed) return null;
                        return (
                          <span
                            key={item.key}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                              padding: '3px 8px',
                              borderRadius: '999px',
                              fontSize: '0.72rem',
                              background: 'rgba(16, 185, 129, 0.1)',
                              border: '1px solid rgba(16, 185, 129, 0.25)',
                              color: '#6ee7b7'
                            }}
                          >
                            <CheckIcon size={11} color="#34d399" />
                            <span>{item.label}</span>
                          </span>
                        );
                      })}
                      {summary.count === 0 && (
                        <span style={{ fontSize: '0.76rem', color: '#f87171' }}>
                          Brak aktywnych uprawnień — skontaktuj się z administratorem.
                        </span>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Zmiana hasła */}
            <form className="settings-card" onSubmit={handlePasswordSubmit}>
              <div className="settings-card-title">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <LockIcon size={14} /> Zmiana hasła
                </span>
                <button
                  type="button"
                  className="header-profile-link account"
                  onClick={() => setShowPasswords((v) => !v)}
                >
                  {showPasswords ? <EyeOffIcon size={13} /> : <EyeIcon size={13} />}
                  <span>{showPasswords ? 'Ukryj hasła' : 'Pokaż hasła'}</span>
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.76rem' }}>Aktualne hasło</label>
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    className="form-input"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="Wpisz aktualne hasło"
                    required
                    autoComplete="current-password"
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.76rem' }}>Nowe hasło</label>
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    className="form-input"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min. 6 znaków"
                    required
                    minLength={6}
                    autoComplete="new-password"
                  />
                </div>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.76rem' }}>Powtórz nowe hasło</label>
                  <input
                    type={showPasswords ? 'text' : 'password'}
                    className="form-input"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Powtórz nowe hasło"
                    required
                    minLength={6}
                    autoComplete="new-password"
                  />
                </div>
              </div>

              {pwdMessage && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 10px',
                    borderRadius: '8px',
                    fontSize: '0.8rem',
                    background: pwdMessage.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                    border: `1px solid ${pwdMessage.type === 'success' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                    color: pwdMessage.type === 'success' ? '#34d399' : '#fca5a5'
                  }}
                >
                  {pwdMessage.type === 'success' ? <CheckIcon size={14} /> : <WarningIcon size={14} />}
                  <span>{pwdMessage.text}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={pwdBusy}
                  style={{ padding: '7px 14px' }}
                >
                  {pwdBusy ? 'Zapisywanie...' : 'Zmień hasło'}
                </button>
              </div>
            </form>
          </div>

          {/* Stopka */}
          <div className="modal-footer">
            <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
              Zalogowano jako <strong style={{ color: 'var(--text-main)' }}>@{profile?.username || currentUser.username}</strong>
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onClose}
              style={{ padding: '7px 18px' }}
            >
              Zamknij
            </button>
          </div>
        </div>
      </div>

      <AvatarPreviewModal
        isOpen={showPreview}
        avatarUrl={avatarUrl}
        userName={displayName}
        onClose={() => setShowPreview(false)}
      />
    </>,
    document.body
  );
}
