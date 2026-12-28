import React, { useState, useEffect, useCallback, useRef } from 'react';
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
  InfoIcon,
  LockIcon,
  ShieldIcon,
  TrashIcon
} from './Icons.jsx';

export default function PrMasterConfigModal({ isOpen, onClose, onSaved }) {
  const [form, setForm] = useState({
    host: '',
    port: '64181',
    username: 'ADMIN',
    password: '',
    tlsEnabled: false,
    tlsServerName: '',
    tlsFingerprint: '',
    tlsRejectUnauthorized: true
  });
  const [meta, setMeta] = useState({
    hasPassword: false,
    connected: false,
    ready: false,
    tlsProtocol: null,
    hasCaCert: false,
    hasClientCert: false,
    hasClientKey: false
  });
  const [pemDraft, setPemDraft] = useState({
    caCertPem: '',
    clientCertPem: '',
    clientKeyPem: '',
    clearCaCert: false,
    clearClientCert: false
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saveMessage, setSaveMessage] = useState(null);

  const caInputRef = useRef(null);
  const cliCertInputRef = useRef(null);
  const cliKeyInputRef = useRef(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    setTestResult(null);
    setSaveMessage(null);
    setPemDraft({
      caCertPem: '',
      clientCertPem: '',
      clientKeyPem: '',
      clearCaCert: false,
      clearClientCert: false
    });
    try {
      const res = await authFetch('/api/prmaster-config');
      const data = await parseJsonResponseSafe(res, 'Nie udało się wczytać konfiguracji PR Master');
      if (!res.ok) throw new Error(data?.error || 'Nie udało się wczytać konfiguracji PR Master');
      setForm({
        host: data.host || '',
        port: String(data.port || 64181),
        username: data.username || 'ADMIN',
        password: '',
        tlsEnabled: Boolean(data.tlsEnabled),
        tlsServerName: data.tlsServerName || '',
        tlsFingerprint: data.tlsFingerprint || '',
        tlsRejectUnauthorized: data.tlsRejectUnauthorized !== false
      });
      setMeta({
        hasPassword: Boolean(data.hasPassword),
        connected: Boolean(data.connected),
        ready: Boolean(data.ready),
        tlsProtocol: data.tlsProtocol || null,
        hasCaCert: Boolean(data.hasCaCert),
        hasClientCert: Boolean(data.hasClientCert),
        hasClientKey: Boolean(data.hasClientKey)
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

  const readPemFile = (file, field) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '').trim();
      setPemDraft((prev) => ({
        ...prev,
        [field]: content,
        ...(field === 'caCertPem' ? { clearCaCert: false } : { clearClientCert: false })
      }));
    };
    reader.readAsText(file);
  };

  const buildPayload = () => ({
    host: form.host.trim(),
    port: parseInt(form.port, 10),
    username: form.username.trim(),
    password: form.password,
    useSavedPassword: form.password.length === 0 && meta.hasPassword,
    tlsEnabled: form.tlsEnabled,
    tlsServerName: form.tlsServerName.trim(),
    tlsFingerprint: form.tlsFingerprint.trim(),
    tlsRejectUnauthorized: form.tlsRejectUnauthorized,
    caCertPem: pemDraft.caCertPem,
    clientCertPem: pemDraft.clientCertPem,
    clientKeyPem: pemDraft.clientKeyPem,
    clearCaCert: pemDraft.clearCaCert,
    clearClientCert: pemDraft.clearClientCert
  });

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    setSaveMessage(null);
    try {
      const res = await authFetch('/api/prmaster-config/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload())
      });
      const data = await parseJsonResponseSafe(res, 'Błąd testu połączenia z PR Master');
      if (data.success) {
        setTestResult({
          type: 'success',
          text: data.message || 'Połączono i zalogowano pomyślnie.',
          latencyMs: data.latencyMs,
          version: data.version,
          tls: data.tls
        });
      } else {
        setTestResult({
          type: 'error',
          text: data.error || 'Nie udało się połączyć z serwerem PR Master.',
          latencyMs: data.latencyMs,
          tls: data.tls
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
        body: JSON.stringify(buildPayload())
      });
      const data = await parseJsonResponseSafe(res, 'Nie udało się zapisać konfiguracji PR Master');
      if (!res.ok) throw new Error(data?.error || 'Nie udało się zapisać konfiguracji PR Master');
      setMeta((prev) => ({
        ...prev,
        hasPassword: Boolean(data.config?.hasPassword),
        hasCaCert: Boolean(data.config?.hasCaCert),
        hasClientCert: Boolean(data.config?.hasClientCert),
        hasClientKey: Boolean(data.config?.hasClientKey)
      }));
      setForm((prev) => ({ ...prev, password: '' }));
      setPemDraft({
        caCertPem: '',
        clientCertPem: '',
        clientKeyPem: '',
        clearCaCert: false,
        clearClientCert: false
      });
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

  const caStatusOk = (meta.hasCaCert && !pemDraft.clearCaCert) || Boolean(pemDraft.caCertPem);
  const cliCertStatusOk = (meta.hasClientCert && !pemDraft.clearClientCert) || Boolean(pemDraft.clientCertPem);
  const cliKeyStatusOk = (meta.hasClientKey && !pemDraft.clearClientCert) || Boolean(pemDraft.clientKeyPem);

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 10035 }} onClick={onClose}>
      <div
        className="modal-content"
        style={{ maxWidth: '720px', width: '95vw' }}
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
                Parametry serwera TCP / Proxy TLS 1.3 (mTLS), test łączności i zapis do config.json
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
                padding: '11px 14px',
                flexWrap: 'wrap'
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem' }}>
                <span className={`status-dot ${meta.ready ? 'online' : 'offline'}`} style={{ width: '9px', height: '9px' }} />
                <span style={{ fontWeight: 700, color: meta.ready ? '#34d399' : '#f87171' }}>
                  {meta.ready ? 'Aktywne połączenie z PR Master' : (meta.connected ? 'Połączono (trwa logowanie...)' : 'Brak aktywnego połączenia')}
                </span>
                {meta.tlsProtocol && meta.ready && (
                  <span style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '4px',
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    padding: '1px 7px',
                    borderRadius: '999px',
                    background: 'rgba(16, 185, 129, 0.16)',
                    border: '1px solid rgba(16, 185, 129, 0.35)',
                    color: '#34d399'
                  }}>
                    <LockIcon size={11} /> {meta.tlsProtocol}
                  </span>
                )}
              </div>
              <code style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                {form.host ? `${form.host}:${form.port || 64181}` : 'nie skonfigurowano'}
              </code>
            </div>

            {/* Dane połączenia */}
            <div className="settings-card">
              <div className="settings-card-title">
                <span>Dane połączenia</span>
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
                    Port TCP / TLS *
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

            {/* Szyfrowanie TLS 1.3 / mTLS */}
            <div className="settings-card" style={{ borderColor: form.tlsEnabled ? 'rgba(16, 185, 129, 0.4)' : undefined }}>
              <div className="settings-card-title">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldIcon size={14} color={form.tlsEnabled ? '#34d399' : '#93c5fd'} />
                  Szyfrowanie połączenia (TLS 1.3 / mTLS)
                </span>
                {form.tlsEnabled && String(form.port) === '64181' && (
                  <button
                    type="button"
                    className="action-panel-btn compact primary"
                    style={{ border: '1px solid rgba(59, 130, 246, 0.35)', borderRadius: '6px' }}
                    onClick={() => setForm((f) => ({ ...f, port: '64443' }))}
                  >
                    Ustaw port 64443
                  </button>
                )}
              </div>

              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer', fontSize: '0.84rem', userSelect: 'none' }}>
                <input
                  type="checkbox"
                  checked={form.tlsEnabled}
                  onChange={(e) => setForm((f) => ({ ...f, tlsEnabled: e.target.checked }))}
                  style={{ width: '16px', height: '16px', marginTop: '2px', accentColor: '#10b981', cursor: 'pointer' }}
                />
                <span>
                  <strong style={{ color: 'var(--text-main)' }}>Włącz szyfrowanie TLS (proxy roger-tls-proxy.exe na serwerze Windows)</strong>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginTop: '2px' }}>
                    Chroni hasło PR Master, zdarzenia i numery kart przed podsłuchem w sieci LAN. Wymaga uruchomienia <code>roger-tls-proxy.exe</code> na serwerze PR Master.
                  </div>
                </span>
              </label>

              {form.tlsEnabled && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' }}>
                  {/* Certyfikat CA */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '0.78rem' }}>
                      <strong>Certyfikat CA (<code>ca.crt</code>)</strong>{' '}
                      <span style={{ color: caStatusOk ? '#34d399' : '#fbbf24', fontWeight: 600 }}>
                        {pemDraft.caCertPem ? '• gotowy do zapisu' : (caStatusOk ? '• zapisany' : '• brak')}
                      </span>
                    </div>
                    <input
                      ref={caInputRef}
                      type="file"
                      accept=".crt,.pem,.cer"
                      style={{ display: 'none' }}
                      onChange={(e) => { readPemFile(e.target.files?.[0], 'caCertPem'); e.target.value = ''; }}
                    />
                    <div className="action-panel-group">
                      <button type="button" className="action-panel-btn compact primary" onClick={() => caInputRef.current?.click()}>
                        Wczytaj ca.crt
                      </button>
                      <button
                        type="button"
                        className="action-panel-btn compact danger"
                        disabled={!caStatusOk}
                        onClick={() => setPemDraft((p) => ({ ...p, caCertPem: '', clearCaCert: true }))}
                      >
                        <TrashIcon size={12} /> Usuń
                      </button>
                    </div>
                  </div>

                  {/* Certyfikat i klucz klienta mTLS */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '0.78rem' }}>
                      <strong>Certyfikat klienta mTLS</strong>{' '}
                      <span style={{ color: cliCertStatusOk ? '#34d399' : 'var(--text-dim)', fontWeight: 600 }}>
                        (cert: {pemDraft.clientCertPem ? 'nowy' : (cliCertStatusOk ? 'zapisany' : 'brak')}, klucz: {pemDraft.clientKeyPem ? 'nowy' : (cliKeyStatusOk ? 'zapisany' : 'brak')})
                      </span>
                    </div>
                    <input
                      ref={cliCertInputRef}
                      type="file"
                      accept=".crt,.pem,.cer"
                      style={{ display: 'none' }}
                      onChange={(e) => { readPemFile(e.target.files?.[0], 'clientCertPem'); e.target.value = ''; }}
                    />
                    <input
                      ref={cliKeyInputRef}
                      type="file"
                      accept=".key,.pem"
                      style={{ display: 'none' }}
                      onChange={(e) => { readPemFile(e.target.files?.[0], 'clientKeyPem'); e.target.value = ''; }}
                    />
                    <div className="action-panel-group">
                      <button type="button" className="action-panel-btn compact primary" onClick={() => cliCertInputRef.current?.click()}>
                        Wczytaj client.crt
                      </button>
                      <button type="button" className="action-panel-btn compact primary" onClick={() => cliKeyInputRef.current?.click()}>
                        Wczytaj client.key
                      </button>
                      <button
                        type="button"
                        className="action-panel-btn compact danger"
                        disabled={!cliCertStatusOk && !cliKeyStatusOk}
                        onClick={() => setPemDraft((p) => ({ ...p, clientCertPem: '', clientKeyPem: '', clearClientCert: true }))}
                      >
                        <TrashIcon size={12} /> Usuń
                      </button>
                    </div>
                  </div>

                  {/* Fingerprint pinning & SNI */}
                  <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px' }}>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label" style={{ fontSize: '0.74rem' }}>
                        Odcisk SHA-256 certyfikatu serwera (opcjonalny pinning)
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        style={{ fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}
                        value={form.tlsFingerprint}
                        onChange={(e) => setForm((f) => ({ ...f, tlsFingerprint: e.target.value }))}
                        placeholder="AA:BB:CC:... (64 znaki HEX)"
                      />
                    </div>
                    <div className="form-group" style={{ margin: 0 }}>
                      <label className="form-label" style={{ fontSize: '0.74rem' }}>
                        Nazwa SNI (opcjonalnie)
                      </label>
                      <input
                        type="text"
                        className="form-input"
                        value={form.tlsServerName}
                        onChange={(e) => setForm((f) => ({ ...f, tlsServerName: e.target.value }))}
                        placeholder="roger-prmaster-proxy"
                      />
                    </div>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    <input
                      type="checkbox"
                      checked={form.tlsRejectUnauthorized}
                      onChange={(e) => setForm((f) => ({ ...f, tlsRejectUnauthorized: e.target.checked }))}
                      style={{ accentColor: '#10b981' }}
                    />
                    <span>Weryfikuj certyfikat serwera względem CA (zalecane; wyłącz tylko dla testów z włączonym pinningiem SHA-256)</span>
                  </label>
                </div>
              )}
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
                Dane zapisywane są lokalnie w <code>web/server/config.json</code>, a certyfikaty w <code>web/server/data/prmaster-tls/</code> (<code>chmod 600</code>). Instrukcja instalacji usługi <code>roger-tls-proxy.exe</code> na Windows znajduje się w katalogu <code>proxy-tls/</code>.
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
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700 }}>
                    {testResult.type === 'success' ? 'Test połączenia zakończony sukcesem' : 'Test połączenia nie powiódł się'}
                  </div>
                  <div style={{ marginTop: '2px' }}>{testResult.text}</div>
                  <div style={{ marginTop: '4px', fontSize: '0.74rem', opacity: 0.9, display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                    {testResult.latencyMs !== undefined && <span>Czas: <strong>{testResult.latencyMs} ms</strong></span>}
                    {testResult.version && <span>PR Master: <strong>{testResult.version}</strong></span>}
                    {testResult.tls?.enabled && testResult.tls?.protocol && (
                      <span>Szyfrowanie: <strong>{testResult.tls.protocol}</strong>{testResult.tls.cipher ? ` (${testResult.tls.cipher})` : ''}</span>
                    )}
                  </div>
                  {testResult.tls?.fingerprint256 && (
                    <div style={{ marginTop: '4px', fontSize: '0.7rem', fontFamily: 'var(--font-mono)', wordBreak: 'break-all', opacity: 0.85 }}>
                      SHA-256: {testResult.tls.fingerprint256}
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
