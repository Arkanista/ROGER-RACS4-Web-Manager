import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { authFetch } from '../utils/api.js';
import { parseJsonResponseSafe } from '../utils/avatarUtils.js';
import {
  ServerIcon,
  CloseIcon,
  ActivityIcon,
  SaveIcon,
  CheckIcon,
  WarningIcon,
  EyeIcon,
  EyeOffIcon,
  InfoIcon
} from './Icons.jsx';

export default function PrMasterConfigModal({ isOpen, onClose, onSaved }) {
  const [form, setForm] = useState({
    host: '',
    port: '64181',
    username: 'ADMIN',
    password: ''
  });
  const [meta, setMeta] = useState({
    hasPassword: false,
    connected: false,
    ready: false
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saveMessage, setSaveMessage] = useState(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setTestResult(null);
    setSaveMessage(null);
    try {
      const res = await authFetch('/api/prmaster-config');
      const data = await parseJsonResponseSafe(res, 'Nie udało się wczytać konfiguracji PR Master');
      if (!res.ok) throw new Error(data?.error || 'Nie udało się wczytać konfiguracji PR Master');
      setForm({
        host: data.host || '',
        port: String(data.port || 64181),
        username: data.username || 'ADMIN',
        password: ''
      });
      setMeta({
        hasPassword: Boolean(data.hasPassword),
        connected: Boolean(data.connected),
        ready: Boolean(data.ready)
      });
    } catch (err) {
      setSaveMessage({ type: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setShowPassword(false);
    loadConfig();
  }, [isOpen, loadConfig]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !saving && !testing) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, saving, testing]);

  if (!isOpen) return null;

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    setSaveMessage(null);
    try {
      const res = await authFetch('/api/prmaster-config/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: form.host.trim(),
          port: parseInt(form.port, 10),
          username: form.username.trim(),
          password: form.password,
          useSavedPassword: form.password.length === 0 && meta.hasPassword
        })
      });
      const data = await parseJsonResponseSafe(res, 'Błąd testu połączenia z PR Master');
      if (data.success) {
        setTestResult({
          type: 'success',
          text: data.message || 'Połączono i zalogowano pomyślnie.',
          latencyMs: data.latencyMs,
          version: data.version
        });
      } else {
        setTestResult({
          type: 'error',
          text: data.error || 'Nie udało się połączyć z serwerem PR Master.',
          latencyMs: data.latencyMs
        });
      }
    } catch (err) {
      setTestResult({
        type: 'error',
        text: err.message || 'Błąd komunikacji podczas testowania połączenia.'
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async (e) => {
    if (e) e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await authFetch('/api/prmaster-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: form.host.trim(),
          port: parseInt(form.port, 10),
          username: form.username.trim(),
          password: form.password
        })
      });
      const data = await parseJsonResponseSafe(res, 'Nie udało się zapisać konfiguracji PR Master');
      if (!res.ok) throw new Error(data?.error || 'Nie udało się zapisać konfiguracji PR Master');
      setMeta((prev) => ({
        ...prev,
        hasPassword: Boolean(data.config?.hasPassword)
      }));
      setForm((prev) => ({ ...prev, password: '' }));
      setSaveMessage({
        type: 'success',
        text: data.message || 'Zapisano konfigurację PR Master i wznowiono połączenie.'
      });
      if (onSaved) onSaved(data.config);
    } catch (err) {
      setSaveMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 10035 }} onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '640px', width: '95vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Nagłówek */}
        <div className="modal-header">
          <div className="modal-header-left">
            <div className="modal-header-icon">
              <ServerIcon size={18} />
            </div>
            <div>
              <h2 className="modal-title">Konfiguracja połączenia z Roger PR Master</h2>
              <p className="modal-subtitle">
                Parametry serwera TCP Remote Monitor, test łączności i zapis do config.json
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            disabled={saving || testing}
            title="Zamknij"
            aria-label="Zamknij"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        {/* Formularz */}
        <form id="prmaster-config-form" onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
          <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {/* Status na żywo */}
            <div
              className="settings-card"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '11px 14px'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem' }}>
                <span className={`status-dot ${meta.ready ? 'online' : 'offline'}`} style={{ width: '9px', height: '9px' }} />
                <span style={{ fontWeight: 700, color: meta.ready ? '#34d399' : '#f87171' }}>
                  {meta.ready ? 'Aktywne połączenie z PR Master' : (meta.connected ? 'Połączono TCP (trwa logowanie...)' : 'Brak aktywnego połączenia')}
                </span>
              </div>
              <code style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {form.host ? `${form.host}:${form.port || 64181}` : 'nie skonfigurowano'}
              </code>
            </div>

            {/* Pola formularza */}
            <div className="settings-card">
              <div className="settings-card-title">
                <span>Dane połączenia TCP</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Adres IP lub nazwa hosta serwera PR Master *
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    value={form.host}
                    onChange={(e) => setForm((f) => ({ ...f, host: e.target.value }))}
                    placeholder="np. 192.168.1.100"
                    required
                    disabled={loading || saving}
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Port TCP *
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    className="form-input"
                    value={form.port}
                    onChange={(e) => setForm((f) => ({ ...f, port: e.target.value }))}
                    placeholder="64181"
                    required
                    disabled={loading || saving}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Login operatora PR Master *
                  </label>
                  <input
                    type="text"
                    className="form-input"
                    value={form.username}
                    onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
                    placeholder="ADMIN"
                    required
                    disabled={loading || saving}
                    autoComplete="off"
                  />
                </div>

                <div className="form-group" style={{ margin: 0 }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>
                    Hasło operatora PR Master
                  </label>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      className="form-input"
                      style={{ paddingRight: '2.3rem' }}
                      value={form.password}
                      onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                      placeholder={meta.hasPassword ? 'Pozostaw puste, aby nie zmieniać' : 'Wpisz hasło operatora'}
                      disabled={loading || saving}
                      autoComplete="new-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      title={showPassword ? 'Zasłoń hasło' : 'Odsłoń hasło'}
                      tabIndex={-1}
                      style={{
                        position: 'absolute',
                        right: '0.45rem',
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        padding: '0.25rem',
                        color: showPassword ? '#38bdf8' : 'var(--text-muted)',
                        display: 'inline-flex',
                        alignItems: 'center'
                      }}
                    >
                      {showPassword ? <EyeOffIcon size={16} /> : <EyeIcon size={16} />}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Wskazówka */}
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '10px',
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'rgba(59, 130, 246, 0.08)',
                border: '1px solid rgba(59, 130, 246, 0.25)',
                fontSize: '0.78rem',
                color: '#cbd5e1',
                lineHeight: 1.45
              }}
            >
              <InfoIcon size={16} color="#60a5fa" style={{ flexShrink: 0, marginTop: '2px' }} />
              <div>
                Po stronie oprogramowania <strong>Roger PR Master</strong> upewnij się, że włączony jest serwer zdalnego monitora TCP (domyślnie port <code>64181</code>), a zapora sieciowa zezwala na ruch z adresu IP serwera tego panelu. Dane zapisywane są lokalnie w <code>web/server/config.json</code> (<code>chmod 600</code>).
              </div>
            </div>

            {/* Wynik testu */}
            {testResult && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: '8px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  fontSize: '0.8rem',
                  background: testResult.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                  border: `1px solid ${testResult.type === 'success' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                  color: testResult.type === 'success' ? '#34d399' : '#fca5a5'
                }}
              >
                {testResult.type === 'success' ? <CheckIcon size={15} style={{ marginTop: '2px' }} /> : <WarningIcon size={15} style={{ marginTop: '2px' }} />}
                <div>
                  <div style={{ fontWeight: 700 }}>
                    {testResult.type === 'success' ? 'Test połączenia zakończony sukcesem' : 'Test połączenia nie powiódł się'}
                  </div>
                  <div style={{ marginTop: '2px' }}>{testResult.text}</div>
                  {(testResult.latencyMs !== undefined || testResult.version) && (
                    <div style={{ marginTop: '4px', fontSize: '0.74rem', opacity: 0.9 }}>
                      {testResult.latencyMs !== undefined && <>Czas odpowiedzi: <strong>{testResult.latencyMs} ms</strong></>}
                      {testResult.version && <> • Wersja PR Master: <strong>{testResult.version}</strong></>}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Wynik zapisu */}
            {saveMessage && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '9px 12px',
                  borderRadius: '8px',
                  fontSize: '0.8rem',
                  background: saveMessage.type === 'success' ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                  border: `1px solid ${saveMessage.type === 'success' ? 'rgba(16, 185, 129, 0.35)' : 'rgba(239, 68, 68, 0.35)'}`,
                  color: saveMessage.type === 'success' ? '#34d399' : '#fca5a5'
                }}
              >
                {saveMessage.type === 'success' ? <CheckIcon size={15} /> : <WarningIcon size={15} />}
                <span>{saveMessage.text}</span>
              </div>
            )}
          </div>

          {/* Stopka */}
          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleTestConnection}
              disabled={loading || testing || saving || !form.host.trim()}
              style={{ padding: '7px 14px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
            >
              <ActivityIcon size={14} color="#38bdf8" className={testing ? 'spin' : ''} />
              <span>{testing ? 'Testowanie...' : 'Testuj połączenie'}</span>
            </button>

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
                className="btn btn-primary btn-sm"
                disabled={loading || saving || !form.host.trim()}
                style={{ padding: '7px 16px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              >
                <SaveIcon size={14} />
                <span>{saving ? 'Zapisywanie...' : 'Zapisz i połącz'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
