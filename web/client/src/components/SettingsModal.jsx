import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { authFetch } from '../utils/api.js';
import { parseJsonResponseSafe } from '../utils/avatarUtils.js';
import { formatDate } from '../utils/dateUtils.js';
import {
  SettingsIcon,
  CloseIcon,
  RefreshIcon,
  SaveIcon,
  HardDriveIcon,
  DatabaseIcon,
  ServerIcon,
  ShieldIcon,
  CheckIcon,
  WarningIcon,
  TrashIcon,
  CardIcon,
  EyeOffIcon
} from './Icons.jsx';

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined || !Number.isFinite(Number(bytes))) return '—';
  const n = Number(bytes);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatUptime(seconds) {
  if (!Number.isFinite(Number(seconds)) || seconds < 0) return '—';
  const total = Math.floor(Number(seconds));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const parts = [];
  if (days > 0) parts.push(`${days} d`);
  if (hours > 0 || days > 0) parts.push(`${hours} godz.`);
  parts.push(`${mins} min`);
  return parts.join(' ');
}

export default function SettingsModal({ isOpen, onClose, onOpenPrMasterConfig, demoMode = false, onToggleDemoMode }) {
  const [form, setForm] = useState({
    session_timeout_days: '7',
    audit_log_retention_days: '180',
    access_events_retention_days: '365',
    app_url: '',
    hide_disabled_sensor_events: false
  });
  const [rogerConfig, setRogerConfig] = useState(null);
  const [systemStatus, setSystemStatus] = useState(null);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const loadSettings = useCallback(async () => {
    setLoadingSettings(true);
    try {
      const res = await authFetch('/api/settings');
      const data = await parseJsonResponseSafe(res, 'Nie udało się wczytać ustawień');
      if (!res.ok) throw new Error(data?.error || 'Nie udało się wczytać ustawień');
      if (data.settings) {
        setForm({
          session_timeout_days: String(data.settings.session_timeout_days ?? '7'),
          audit_log_retention_days: String(data.settings.audit_log_retention_days ?? '180'),
          access_events_retention_days: String(data.settings.access_events_retention_days ?? '365'),
          app_url: String(data.settings.app_url ?? ''),
          hide_disabled_sensor_events: String(data.settings.hide_disabled_sensor_events) === 'true'
        });
      }
      if (data.rogerConfig) {
        setRogerConfig(data.rogerConfig);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setLoadingSettings(false);
    }
  }, []);

  const loadSystemStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await authFetch('/api/system-status');
      const data = await parseJsonResponseSafe(res, 'Nie udało się pobrać statusu serwera');
      if (res.ok) {
        setSystemStatus(data);
      }
    } catch (_) {
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setFeedback(null);
    loadSettings();
    loadSystemStatus();
    const timer = setInterval(loadSystemStatus, 30000);
    return () => clearInterval(timer);
  }, [isOpen, loadSettings, loadSystemStatus, demoMode]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, saving]);

  if (!isOpen) return null;

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_timeout_days: parseInt(form.session_timeout_days, 10),
          audit_log_retention_days: parseInt(form.audit_log_retention_days, 10),
          access_events_retention_days: parseInt(form.access_events_retention_days, 10),
          app_url: form.app_url.trim(),
          hide_disabled_sensor_events: Boolean(form.hide_disabled_sensor_events)
        })
      });
      const data = await parseJsonResponseSafe(res, 'Nie udało się zapisać ustawień');
      if (!res.ok) throw new Error(data?.error || 'Nie udało się zapisać ustawień');
      if (data.settings) {
        setForm({
          session_timeout_days: String(data.settings.session_timeout_days),
          audit_log_retention_days: String(data.settings.audit_log_retention_days),
          access_events_retention_days: String(data.settings.access_events_retention_days),
          app_url: String(data.settings.app_url),
          hide_disabled_sensor_events: String(data.settings.hide_disabled_sensor_events) === 'true'
        });
      }
      setFeedback({ type: 'success', text: 'Ustawienia programu zostały zapisane.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleCleanup = async () => {
    setCleaning(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/settings/cleanup', { method: 'POST' });
      const data = await parseJsonResponseSafe(res, 'Nie udało się wyczyścić archiwalnych rekordów');
      if (!res.ok) throw new Error(data?.error || 'Nie udało się wyczyścić archiwalnych rekordów');
      setFeedback({
        type: 'success',
        text: `Czyszczenie zakończone — usunięto: ${data.deletedAuditLogs || 0} wpisów audytu, ${data.deletedAccessEvents || 0} zdarzeń przejść.`
      });
      loadSystemStatus();
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setCleaning(false);
    }
  };

  const ssl = systemStatus?.ssl;
  const sslColor = !ssl?.present
    ? '#94a3b8'
    : ssl.daysRemaining > 30
      ? '#34d399'
      : ssl.daysRemaining >= 10
        ? '#fbbf24'
        : '#f87171';

  const diskPct = systemStatus?.disk?.usedPercent ?? 0;
  const diskBarColor = diskPct > 85 ? '#ef4444' : diskPct > 70 ? '#f59e0b' : '#3b82f6';

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 10025 }} onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '1040px', width: '95vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Nagłówek */}
        <div className="modal-header">
          <div className="modal-header-left">
            <div className="modal-header-icon">
              <SettingsIcon size={18} />
            </div>
            <div>
              <h2 className="modal-title">Opcje programu</h2>
              <p className="modal-subtitle">
                Konfiguracja systemu Roger RACS 4, retencja bazy SQLite oraz diagnostyka serwera LXC
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <button
              type="button"
              className="action-panel-btn compact"
              style={{ border: '1px solid var(--border-panel)', borderRadius: '8px', background: 'var(--bg-card-solid)' }}
              onClick={loadSystemStatus}
              disabled={loadingStatus}
              title="Odśwież diagnostykę serwera"
            >
              <RefreshIcon size={13} className={loadingStatus ? 'spin' : ''} />
              <span>Odśwież status</span>
            </button>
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
        </div>

        {/* Treść */}
        <div className="modal-body">
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
              gap: '18px',
              alignItems: 'start'
            }}
          >
            {/* LEWA KOLUMNA: USTAWIENIA */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Tryb demo (wyłącznie po stronie przeglądarki) */}
              <div
                className="settings-card"
                style={demoMode ? { borderColor: 'rgba(245, 158, 11, 0.45)', background: 'rgba(245, 158, 11, 0.06)' } : undefined}
              >
                <div className="settings-card-title" style={{ marginBottom: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: demoMode ? '#fbbf24' : undefined }}>
                    <EyeOffIcon size={14} /> Tryb demo (anonimizacja podglądu)
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={demoMode}
                    aria-label="Przełącz tryb demo"
                    onClick={() => onToggleDemoMode?.(!demoMode)}
                    style={{
                      position: 'relative',
                      width: '44px',
                      height: '24px',
                      borderRadius: '999px',
                      border: demoMode ? '1px solid rgba(245, 158, 11, 0.7)' : '1px solid var(--border-panel)',
                      background: demoMode ? '#d97706' : 'rgba(51, 65, 85, 0.85)',
                      cursor: 'pointer',
                      padding: 0,
                      flexShrink: 0,
                      transition: 'background 0.2s ease, border-color 0.2s ease'
                    }}
                  >
                    <span
                      style={{
                        position: 'absolute',
                        top: '2px',
                        left: demoMode ? '22px' : '2px',
                        width: '18px',
                        height: '18px',
                        borderRadius: '50%',
                        background: '#ffffff',
                        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
                        transition: 'left 0.2s ease'
                      }}
                    />
                  </button>
                </div>

                <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Zamienia wyłącznie w przeglądarce (bez modyfikacji bazy SQLite ani PR Master) dane osobowe, konta, numery kart, PIN-y, nazwy przejść, czasy zdarzeń, dziennik audytu oraz adresy IP/hosty/SSL na realistyczne dane przykładowe do zrzutów ekranu.
                </div>

                {demoMode && (
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                      color: '#fbbf24',
                      marginTop: '4px'
                    }}
                  >
                    <CheckIcon size={13} color="#fbbf24" />
                    <span>Anonimizacja aktywna — zapis zmian i sterowanie zamkami są tymczasowo zablokowane.</span>
                  </div>
                )}
              </div>

              <form id="roger-settings-form" onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              <div className="settings-card">
                <div className="settings-card-title">
                  <span>Bezpieczeństwo sesji</span>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Czas trwania sesji logowania (dni, 1–90)
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <input
                      type="number"
                      min={1}
                      max={90}
                      className="form-input"
                      style={{ width: '90px' }}
                      value={form.session_timeout_days}
                      onChange={(e) => setForm((f) => ({ ...f, session_timeout_days: e.target.value }))}
                      disabled={loadingSettings}
                    />
                    <div className="action-panel-group">
                      {['1', '7', '14', '30'].map((d) => (
                        <button
                          key={d}
                          type="button"
                          className={`action-panel-btn compact ${String(form.session_timeout_days) === d ? 'active' : ''}`}
                          onClick={() => setForm((f) => ({ ...f, session_timeout_days: d }))}
                        >
                          {d} d
                        </button>
                      ))}
                    </div>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginTop: '4px' }}>
                    Dotyczy nowo utworzonych sesji JWT (ciasteczko HttpOnly).
                  </div>
                </div>
              </div>

              <div className="settings-card">
                <div className="settings-card-title">
                  <span>Retencja bazy danych SQLite</span>
                  <button
                    type="button"
                    className="action-panel-btn compact danger"
                    style={{ border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: '6px' }}
                    onClick={handleCleanup}
                    disabled={cleaning}
                    title="Usuń rekordy starsze niż ustawiona retencja"
                  >
                    <TrashIcon size={12} />
                    <span>{cleaning ? 'Czyszczenie...' : 'Wyczyść teraz'}</span>
                  </button>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Dziennik operacji (dni, 0 = bez limitu)
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      className="form-input"
                      style={{ width: '96px' }}
                      value={form.audit_log_retention_days}
                      onChange={(e) => setForm((f) => ({ ...f, audit_log_retention_days: e.target.value }))}
                      disabled={loadingSettings}
                    />
                    <div className="action-panel-group">
                      {[
                        { v: '30', l: '30 d' },
                        { v: '90', l: '90 d' },
                        { v: '180', l: '180 d' },
                        { v: '365', l: '365 d' },
                        { v: '0', l: 'Bez limitu' }
                      ].map((p) => (
                        <button
                          key={p.v}
                          type="button"
                          className={`action-panel-btn compact ${String(form.audit_log_retention_days) === p.v ? 'active' : ''}`}
                          onClick={() => setForm((f) => ({ ...f, audit_log_retention_days: p.v }))}
                        >
                          {p.l}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Historia przejść i zdarzeń (dni, 0 = bez limitu)
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      className="form-input"
                      style={{ width: '96px' }}
                      value={form.access_events_retention_days}
                      onChange={(e) => setForm((f) => ({ ...f, access_events_retention_days: e.target.value }))}
                      disabled={loadingSettings}
                    />
                    <div className="action-panel-group">
                      {[
                        { v: '90', l: '90 d' },
                        { v: '180', l: '180 d' },
                        { v: '365', l: '365 d' },
                        { v: '730', l: '730 d' },
                        { v: '0', l: 'Bez limitu' }
                      ].map((p) => (
                        <button
                          key={p.v}
                          type="button"
                          className={`action-panel-btn compact ${String(form.access_events_retention_days) === p.v ? 'active' : ''}`}
                          onClick={() => setForm((f) => ({ ...f, access_events_retention_days: p.v }))}
                        >
                          {p.l}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="settings-card">
                <div className="settings-card-title" style={{ marginBottom: '6px' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <EyeOffIcon size={14} /> Ukrywanie zdarzeń nieobecnych czujników
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={form.hide_disabled_sensor_events}
                    aria-label="Ukrywaj zdarzenia czujnika dla przejść bez czujnika"
                    disabled={loadingSettings}
                    onClick={() => setForm((f) => ({ ...f, hide_disabled_sensor_events: !f.hide_disabled_sensor_events }))}
                    style={{
                      position: 'relative',
                      width: '44px',
                      height: '24px',
                      borderRadius: '999px',
                      border: form.hide_disabled_sensor_events ? '1px solid rgba(16, 185, 129, 0.7)' : '1px solid var(--border-panel)',
                      background: form.hide_disabled_sensor_events ? '#10b981' : 'rgba(51, 65, 85, 0.85)',
                      cursor: loadingSettings ? 'not-allowed' : 'pointer',
                      padding: 0,
                      flexShrink: 0,
                      transition: 'background 0.2s ease, border-color 0.2s ease'
                    }}
                  >
                    <span
                      style={{
                        position: 'absolute',
                        top: '2px',
                        left: form.hide_disabled_sensor_events ? '22px' : '2px',
                        width: '18px',
                        height: '18px',
                        borderRadius: '50%',
                        background: '#ffffff',
                        boxShadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
                        transition: 'left 0.2s ease'
                      }}
                    />
                  </button>
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
                  Ukrywa fałszywe komunikaty czujnika otwarcia drzwi (<code>[004]</code>, <code>[005]</code>, <code>[501]</code>, <code>[502]</code>) w Zdarzeniach na żywo i historii SQLite dla przejść, na których wyłączono opcję „Czujnik drzwi obecny”. Rekordy w bazie nie są usuwane.
                </div>
              </div>

              <div className="settings-card">
                <div className="settings-card-title">
                  <span>Adres aplikacji i połączenie PR Master</span>
                  {onOpenPrMasterConfig && (
                    <button
                      type="button"
                      className="action-panel-btn compact primary"
                      style={{ border: '1px solid rgba(59, 130, 246, 0.35)', borderRadius: '6px' }}
                      onClick={onOpenPrMasterConfig}
                    >
                      <ServerIcon size={12} />
                      <span>Konfiguruj PR Master</span>
                    </button>
                  )}
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Adres aplikacji (URL)
                  </label>
                  <input
                    type="url"
                    className="form-input"
                    value={form.app_url}
                    onChange={(e) => setForm((f) => ({ ...f, app_url: e.target.value }))}
                    placeholder="https://roger.twojadomena.pl"
                    disabled={loadingSettings}
                  />
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '8px',
                    fontSize: '0.76rem',
                    marginTop: '2px'
                  }}
                >
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '8px 10px' }}>
                    <div style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>Host PR Master</div>
                    <code style={{ color: 'var(--text-main)', fontWeight: 600 }}>
                      {rogerConfig?.host || systemStatus?.roger?.host || '—'}
                    </code>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '8px 10px' }}>
                    <div style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>Port TCP</div>
                    <code style={{ color: 'var(--text-main)', fontWeight: 600 }}>
                      {rogerConfig?.port || systemStatus?.roger?.port || '—'}
                    </code>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '8px 10px' }}>
                    <div style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>Operator</div>
                    <code style={{ color: 'var(--text-main)', fontWeight: 600 }}>
                      {rogerConfig?.username || '—'}
                    </code>
                  </div>
                </div>
              </div>
            </form>
            </div>

            {/* PRAWA KOLUMNA: DIAGNOSTYKA SERWERA */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
              {/* Dysk i baza */}
              <div className="settings-card">
                <div className="settings-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <HardDriveIcon size={14} /> Dysk i baza danych
                  </span>
                  {systemStatus?.disk && (
                    <span style={{ color: 'var(--text-muted)', fontWeight: 600, textTransform: 'none', letterSpacing: 0 }}>
                      {diskPct}% zajęte
                    </span>
                  )}
                </div>

                {systemStatus?.disk ? (
                  <div>
                    <div
                      style={{
                        height: '8px',
                        width: '100%',
                        borderRadius: '999px',
                        background: 'rgba(148, 163, 184, 0.16)',
                        overflow: 'hidden',
                        marginBottom: '6px'
                      }}
                    >
                      <div
                        style={{
                          height: '100%',
                          width: `${Math.min(100, Math.max(0, diskPct))}%`,
                          background: diskBarColor,
                          borderRadius: '999px',
                          transition: 'width 0.3s ease'
                        }}
                      />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                      <span>Wolne: <strong style={{ color: 'var(--text-main)' }}>{formatBytes(systemStatus.disk.freeBytes)}</strong></span>
                      <span>Łącznie: <strong style={{ color: 'var(--text-main)' }}>{formatBytes(systemStatus.disk.totalBytes)}</strong></span>
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                    Brak informacji o dysku serwera.
                  </div>
                )}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', fontSize: '0.78rem' }}>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <DatabaseIcon size={12} /> Baza roger.sqlite
                    </div>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>
                      {formatBytes(systemStatus?.database?.sizeBytes)}
                    </div>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Rozmiar aplikacji</div>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>
                      {formatBytes(systemStatus?.appSizeBytes)}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', fontSize: '0.76rem' }}>
                  <div style={{ background: 'rgba(30, 41, 59, 0.35)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '7px 10px', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>Konta panelu</div>
                    <strong style={{ color: '#93c5fd', fontSize: '0.92rem' }}>
                      {systemStatus?.database?.panelUsers ?? '—'}
                    </strong>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.35)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '7px 10px', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>Zdarzenia przejść</div>
                    <strong style={{ color: '#34d399', fontSize: '0.92rem' }}>
                      {systemStatus?.database?.accessEvents ?? '—'}
                    </strong>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.35)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '7px 10px', textAlign: 'center' }}>
                    <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>Wpisy audytu</div>
                    <strong style={{ color: '#fbbf24', fontSize: '0.92rem' }}>
                      {systemStatus?.database?.auditLogs ?? '—'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Uptime & RAM */}
              <div className="settings-card">
                <div className="settings-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <ServerIcon size={14} /> Serwer i czas działania
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: '#34d399', textTransform: 'none', letterSpacing: 0 }}>
                    <span className="status-dot online" style={{ width: '7px', height: '7px' }} />
                    Online
                  </span>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', fontSize: '0.78rem' }}>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Uptime usługi Node.js</div>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>
                      {formatUptime(systemStatus?.uptime?.processSeconds)}
                    </div>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Uptime kontenera LXC</div>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>
                      {formatUptime(systemStatus?.uptime?.osSeconds)}
                    </div>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Pamięć procesu (RSS / Heap)</div>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>
                      {formatBytes(systemStatus?.memory?.rssBytes)} / {formatBytes(systemStatus?.memory?.heapUsedBytes)}
                    </div>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Środowisko</div>
                    <div style={{ fontWeight: 700, color: 'var(--text-main)', marginTop: '2px' }}>
                      Node {systemStatus?.nodeVersion || '—'} • {systemStatus?.hostname || '—'}
                    </div>
                  </div>
                </div>
              </div>

              {/* SSL */}
              <div className="settings-card">
                <div className="settings-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <ShieldIcon size={14} /> Certyfikat SSL / HTTPS
                  </span>
                  {ssl?.present && (
                    <span style={{ color: sslColor, fontWeight: 700, textTransform: 'none', letterSpacing: 0 }}>
                      {ssl.daysRemaining >= 0 ? `Ważny jeszcze ${ssl.daysRemaining} dni` : 'WYGASŁ!'}
                    </span>
                  )}
                </div>

                {ssl?.present ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.78rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ color: 'var(--text-dim)' }}>Domena / Subject:</span>
                      <span style={{ color: 'var(--text-main)', fontWeight: 600, textAlign: 'right' }}>{ssl.subject}</span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ color: 'var(--text-dim)' }}>Wystawca:</span>
                      <span style={{ color: ssl.isLetsEncrypt ? '#34d399' : '#fbbf24', fontWeight: 600, textAlign: 'right' }}>
                        {ssl.isLetsEncrypt ? "Let's Encrypt" : ssl.issuer}
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                      <span style={{ color: 'var(--text-dim)' }}>Ważny do:</span>
                      <span style={{ color: 'var(--text-body)', fontWeight: 600 }}>{formatDate(ssl.validTo)}</span>
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                    Nie wykryto lokalnego pliku certyfikatu SSL.
                  </div>
                )}
              </div>

              {/* Sprzęt: PR Master & RUD-2 */}
              <div className="settings-card">
                <div className="settings-card-title">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <CardIcon size={14} /> Połączenia sprzętowe
                  </span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px', fontSize: '0.78rem' }}>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Roger PR Master</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', fontWeight: 700, color: systemStatus?.roger?.ready ? '#34d399' : '#f87171', flexWrap: 'wrap' }}>
                      <span className={`status-dot ${systemStatus?.roger?.ready ? 'online' : 'offline'}`} style={{ width: '7px', height: '7px' }} />
                      <span>{systemStatus?.roger?.ready ? 'Połączony' : 'Rozłączony'}</span>
                      {systemStatus?.roger?.tlsEnabled && (
                        <span style={{
                          fontSize: '0.64rem',
                          padding: '1px 5px',
                          borderRadius: '4px',
                          background: 'rgba(16, 185, 129, 0.16)',
                          border: '1px solid rgba(16, 185, 129, 0.35)',
                          color: '#34d399'
                        }}>
                          {systemStatus.roger.tlsProtocol || 'TLS'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div style={{ background: 'rgba(30, 41, 59, 0.5)', border: '1px solid var(--border-subtle)', borderRadius: '8px', padding: '9px 11px' }}>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Czytnik USB RUD-2</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginTop: '3px', fontWeight: 700, color: systemStatus?.reader?.connected ? '#34d399' : '#f87171' }}>
                      <span className={`status-dot ${systemStatus?.reader?.connected ? 'online' : 'offline'}`} style={{ width: '7px', height: '7px' }} />
                      <span>
                        {systemStatus?.reader?.connected
                          ? `Aktywny (${systemStatus.reader.agentsCount || 1})`
                          : 'Nieaktywny'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Stopka */}
        <div className="modal-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem', minHeight: '20px' }}>
            {feedback ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  color: feedback.type === 'success' ? '#34d399' : '#f87171',
                  fontWeight: 600
                }}
              >
                {feedback.type === 'success' ? <CheckIcon size={14} /> : <WarningIcon size={14} />}
                <span>{feedback.text}</span>
              </span>
            ) : (
              <span style={{ color: 'var(--text-dim)' }}>
                {systemStatus?.appVersion ? `ROGER RACS4 Web Manager v${systemStatus.appVersion} • ` : ''}
                Ostatnie sprawdzenie: {systemStatus?.checkedAt ? new Date(systemStatus.checkedAt).toLocaleTimeString('pl-PL') : '—'}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onClose}
              disabled={saving}
              style={{ padding: '7px 16px' }}
            >
              Anuluj
            </button>
            <button
              type="submit"
              form="roger-settings-form"
              className="btn btn-primary btn-sm"
              disabled={saving || loadingSettings}
              style={{ padding: '7px 16px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <SaveIcon size={14} />
              <span>{saving ? 'Zapisywanie...' : 'Zapisz ustawienia'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
