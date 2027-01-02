import React, { useState, useEffect, useRef } from 'react';
import { formatTime, formatDateTime } from '../utils/dateUtils.js';
import { createPortal } from 'react-dom';
import { 
  CloseIcon, 
  RefreshIcon, 
  UserIcon, 
  CheckIcon, 
  CopyIcon, 
  CardIcon, 
  WarningIcon, 
  RfidIcon 
} from './Icons';

export default function ReaderDiagnosticModal({ 
  isOpen, 
  onClose, 
  authFetch, 
  canEditUsers = true,
  canCreateUsers = true,
  onEditUser, 
  onCreateUserWithCard 
}) {
  const [readerStatus, setReaderStatus] = useState(null);
  const [currentCard, setCurrentCard] = useState(null);
  const [currentUserMatch, setCurrentUserMatch] = useState(null);
  const [history, setHistory] = useState([]);
  const [isScanning, setIsScanning] = useState(false);
  const [copiedKey, setCopiedKey] = useState(null);
  const [cardFlash, setCardFlash] = useState(false);
  const lastProcessedHexRef = useRef(null);

  // Pobierz stan czytnika
  const fetchStatus = async () => {
    try {
      const res = await authFetch('/api/reader/status');
      if (res.ok) {
        const data = await res.json();
        setReaderStatus(data);
      }
    } catch (e) {}
  };

  // Wyszukaj powiązanego użytkownika dla karty
  const lookupUserForCard = async (card) => {
    if (!card) return null;
    try {
      const q = encodeURIComponent(card.card40 || card.hex || '');
      const res = await authFetch(`/api/reader/lookup-card?card=${q}`);
      if (res.ok) {
        const data = await res.json();
        return data.user || null;
      }
    } catch (e) {
      console.warn('Błąd lookupUserForCard:', e);
    }
    return null;
  };

  // Przetwórz nowo odczytaną kartę
  const processCard = async (card) => {
    if (!card || !card.hex) return;
    
    // Zapobiegaj dublowaniu tej samej klatki w odstępie < 1 sekundy
    if (lastProcessedHexRef.current === card.hex + '_' + card.scannedAt) return;
    lastProcessedHexRef.current = card.hex + '_' + card.scannedAt;

    setCardFlash(true);
    setTimeout(() => setCardFlash(false), 800);

    setCurrentCard(card);
    const user = await lookupUserForCard(card);
    setCurrentUserMatch(user);

    setHistory(prev => {
      const entry = {
        id: Date.now() + Math.random(),
        card,
        user,
        time: formatTime(card.scannedAt || Date.now())
      };
      return [entry, ...prev.slice(0, 49)];
    });
  };

  // Wywołanie aktywnego okna skanowania (trigger-scan)
  const triggerScan = async () => {
    setIsScanning(true);
    try {
      await authFetch('/api/reader/trigger-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeout: 45 })
      });
      await fetchStatus();
    } catch (e) {}
    setTimeout(() => setIsScanning(false), 2000);
  };

  useEffect(() => {
    if (!isOpen) return;

    fetchStatus();
    triggerScan();

    const handleUsbCard = (e) => {
      if (e.detail) {
        processCard(e.detail);
      }
    };
    window.addEventListener('roger_usb_card_read', handleUsbCard);

    const pollInterval = setInterval(async () => {
      try {
        const res = await authFetch('/api/reader/last-card');
        if (res.ok) {
          const data = await res.json();
          setReaderStatus(data);
          if (data && data.lastCard) {
            processCard(data.lastCard);
          }
        }
      } catch (e) {}
    }, 800);

    return () => {
      window.removeEventListener('roger_usb_card_read', handleUsbCard);
      clearInterval(pollInterval);
    };
  }, [isOpen]);

  const copyToClipboard = (text, key) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  if (!isOpen) return null;

  const isConnected = readerStatus?.connected;
  const agents = readerStatus?.agents || [];

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 10040 }}>
      <div
        className="modal-content"
        style={{
          maxWidth: '700px',
          width: '94vw'
        }}
      >
        {/* NAGŁÓWEK */}
        <div className="modal-header">
          <div className="modal-header-left">
            <div
              className="modal-header-icon"
              style={{
                background: 'rgba(56, 189, 248, 0.16)',
                borderColor: 'rgba(56, 189, 248, 0.3)',
                color: '#38bdf8'
              }}
            >
              <CardIcon size={18} color="#38bdf8" />
            </div>
            <div>
              <h3 className="modal-title">Diagnostyka Czytnika USB (RUD-2)</h3>
              <p className="modal-subtitle">
                Przyłóż kartę do czytnika na biurku, aby sprawdzić formaty i powiązanego użytkownika.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="Zamknij"
            title="Zamknij"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="modal-body">

        {/* STATUS POŁĄCZENIA I AGENTÓW */}
        <div style={{ 
          background: isConnected ? 'rgba(34, 197, 94, 0.06)' : 'rgba(239, 68, 68, 0.06)',
          border: `1px solid ${isConnected ? 'rgba(34, 197, 94, 0.25)' : 'rgba(239, 68, 68, 0.25)'}`,
          borderRadius: '6px',
          padding: '0.45rem 0.75rem',
          marginBottom: '0.85rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '0.4rem',
          fontSize: '0.8rem'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span className={`status-dot ${isConnected ? 'online' : 'offline'}`} style={{ width: 8, height: 8 }} />
            <div>
              <span style={{ fontWeight: 600, color: isConnected ? 'var(--text-main)' : '#ef4444' }}>
                {isConnected ? 'Czytnik aktywny' : 'Czytnik nieaktywny'}
              </span>
              <span style={{ color: 'var(--text-muted)', marginLeft: '0.4rem' }}>
                {agents.length > 0 ? (
                  <span>({agents[0].name} • {agents[0].device || '/dev/hidraw0'})</span>
                ) : readerStatus?.mode === 'local' ? (
                  <span>({readerStatus?.devicePath || '/dev/hidraw0'})</span>
                ) : (
                  <span>(uruchom: <code>roger_agent.py</code>)</span>
                )}
              </span>
            </div>
          </div>

          <button 
            className="btn btn-secondary btn-sm" 
            onClick={triggerScan}
            disabled={isScanning || !isConnected}
            style={{ fontSize: '0.75rem', padding: '0.25rem 0.55rem', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
          >
            <RefreshIcon size={12} className={isScanning ? 'spin' : ''} />
            {isScanning ? 'Aktywowanie...' : 'Wywołaj odczyt'}
          </button>
        </div>

        {/* GŁÓWNA SEKCJA: OSTATNIO PRZYŁOŻONA KARTA */}
        <div style={{ 
          background: cardFlash ? 'rgba(59, 130, 246, 0.12)' : 'rgba(255, 255, 255, 0.02)',
          border: cardFlash ? '1px solid var(--accent, #3b82f6)' : '1px solid var(--border)',
          borderRadius: '8px',
          padding: '0.85rem 1rem',
          marginBottom: '0.85rem',
          transition: 'all 0.25s ease'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-muted)' }}>
              Ostatnio przyłożona karta
            </span>
            {currentCard && (
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                {formatTime(currentCard.scannedAt || Date.now())}
              </span>
            )}
          </div>

          {currentCard ? (
            <div>
              {/* SPECYFIKACJA FORMATÓW KARTY */}
              <div style={{ 
                display: 'grid', 
                gridTemplateColumns: 'repeat(4, 1fr)', 
                gap: '0.5rem',
                marginBottom: '0.75rem'
              }}>
                {/* 40-BIT TRANSPONDER */}
                <div style={{ background: 'var(--bg-main, #0f172a)', padding: '0.5rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>Kod transpondera (40-bit)</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                    <code style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--accent, #38bdf8)' }}>{currentCard.card40}</code>
                    <button 
                      onClick={() => copyToClipboard(currentCard.card40, 'card40')}
                      title="Kopiuj kod 40-bit"
                      style={{ padding: '0.15rem', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex' }}
                    >
                      {copiedKey === 'card40' ? <CheckIcon size={12} color="#22c55e" /> : <CopyIcon size={12} />}
                    </button>
                  </div>
                </div>

                {/* 24-BIT NADRUK */}
                <div style={{ background: 'var(--bg-main, #0f172a)', padding: '0.5rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>Nadruk (24-bit)</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                    <code style={{ fontSize: '0.88rem', fontWeight: 600, color: '#a855f7' }}>{currentCard.card24 || '—'}</code>
                    <button 
                      onClick={() => copyToClipboard(currentCard.card24, 'card24')}
                      title="Kopiuj nadruk 24-bit"
                      style={{ padding: '0.15rem', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex' }}
                    >
                      {copiedKey === 'card24' ? <CheckIcon size={12} color="#22c55e" /> : <CopyIcon size={12} />}
                    </button>
                  </div>
                </div>

                {/* WIEGAND 26-BIT */}
                <div style={{ background: 'var(--bg-main, #0f172a)', padding: '0.5rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>Wiegand 26 (8+16)</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                    <code style={{ fontSize: '0.88rem', fontWeight: 600, color: '#f59e0b' }}>{currentCard.card8_16 || '—'}</code>
                    <button 
                      onClick={() => copyToClipboard(currentCard.card8_16, 'wiegand')}
                      title="Kopiuj format Wiegand"
                      style={{ padding: '0.15rem', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex' }}
                    >
                      {copiedKey === 'wiegand' ? <CheckIcon size={12} color="#22c55e" /> : <CopyIcon size={12} />}
                    </button>
                  </div>
                </div>

                {/* RAMKA HEX */}
                <div style={{ background: 'var(--bg-main, #0f172a)', padding: '0.5rem 0.6rem', borderRadius: '6px', border: '1px solid var(--border)' }}>
                  <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.15rem' }}>Surowy HEX</div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem' }}>
                    <code style={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--text-muted)' }}>{currentCard.hex}</code>
                    <button 
                      onClick={() => copyToClipboard(currentCard.hex, 'hex')}
                      title="Kopiuj HEX"
                      style={{ padding: '0.15rem', background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'inline-flex' }}
                    >
                      {copiedKey === 'hex' ? <CheckIcon size={12} color="#22c55e" /> : <CopyIcon size={12} />}
                    </button>
                  </div>
                </div>
              </div>

              {/* POWIĄZANY UŻYTKOWNIK */}
              <div style={{ 
                background: currentUserMatch ? 'rgba(34, 197, 94, 0.06)' : 'rgba(234, 179, 8, 0.06)',
                border: `1px solid ${currentUserMatch ? 'rgba(34, 197, 94, 0.25)' : 'rgba(234, 179, 8, 0.25)'}`,
                borderRadius: '6px',
                padding: '0.55rem 0.8rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '0.5rem'
              }}>
                {currentUserMatch ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{ 
                      width: 32, 
                      height: 32, 
                      borderRadius: '50%', 
                      background: 'rgba(34, 197, 94, 0.15)', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center',
                      color: '#22c55e',
                      flexShrink: 0
                    }}>
                      <UserIcon size={16} />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span style={{ fontWeight: 600, fontSize: '0.9rem' }}>
                          {currentUserMatch.name || `${currentUserMatch.firstName || ''} ${currentUserMatch.lastName || ''}`.trim() || `Użytkownik #${currentUserMatch.id}`}
                        </span>
                        <span className="badge badge-success" style={{ fontSize: '0.68rem', padding: '0.1rem 0.4rem' }}>Przypisana</span>
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                        ID: <strong>#{currentUserMatch.id}</strong> • Grupa: <strong>{currentUserMatch.group || 'Domyślna'}</strong>
                        {currentUserMatch.department && ` • Dział: ${currentUserMatch.department}`}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{ 
                      width: 32, 
                      height: 32, 
                      borderRadius: '50%', 
                      background: 'rgba(234, 179, 8, 0.15)', 
                      display: 'flex', 
                      alignItems: 'center', 
                      justifyContent: 'center',
                      color: '#eab308',
                      flexShrink: 0
                    }}>
                      <WarningIcon size={16} color="#eab308" />
                    </div>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.85rem', color: '#eab308' }}>
                        Karta nieprzypisana do żadnego użytkownika
                      </div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        Karta nie istnieje w bazie Roger PR Master ani w kontrolerze.
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  {currentUserMatch ? (
                    canEditUsers && onEditUser ? (
                      <button 
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onClose();
                          onEditUser(currentUserMatch);
                        }}
                        style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                      >
                        Edytuj użytkownika #{currentUserMatch.id}
                      </button>
                    ) : null
                  ) : (
                    canCreateUsers && onCreateUserWithCard ? (
                      <button 
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          onClose();
                          onCreateUserWithCard(currentCard);
                        }}
                        style={{ fontSize: '0.78rem', padding: '0.3rem 0.65rem' }}
                      >
                        + Przypisz / Utwórz użytkownika
                      </button>
                    ) : null
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '1.25rem 0.5rem', color: 'var(--text-muted)' }}>
              <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.4rem' }}>
                <RfidIcon size={26} color="var(--accent, #38bdf8)" className="spin-slow" />
              </div>
              <div style={{ fontSize: '0.9rem', fontWeight: 600, color: 'var(--text-main)' }}>
                Oczekiwanie na zbliżenie karty...
              </div>
              <div style={{ fontSize: '0.78rem', marginTop: '0.2rem' }}>
                Przyłóż kartę Roger do czytnika USB RUD-2. Kod pojawi się natychmiast.
              </div>
            </div>
          )}
        </div>

        {/* HISTORIA ODCZYTÓW SESJI */}
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-muted)' }}>
              Historia odczytów w tej sesji ({history.length})
            </span>
            {history.length > 0 && (
              <button 
                onClick={() => setHistory([])} 
                style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', fontSize: '0.72rem', cursor: 'pointer' }}
              >
                Wyczyść
              </button>
            )}
          </div>

          <div style={{ 
            maxHeight: '140px', 
            overflowY: 'auto', 
            border: '1px solid var(--border)', 
            borderRadius: '6px',
            background: 'var(--bg-main, #0f172a)'
          }}>
            {history.length === 0 ? (
              <div style={{ padding: '0.65rem', textAlign: 'center', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Brak wcześniejszych odczytów w bieżącej sesji.
              </div>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', background: 'rgba(255,255,255,0.02)', textAlign: 'left' }}>
                    <th style={{ padding: '0.35rem 0.55rem', color: 'var(--text-muted)', fontWeight: 500 }}>Czas</th>
                    <th style={{ padding: '0.35rem 0.55rem', color: 'var(--text-muted)', fontWeight: 500 }}>Kod 40-bit</th>
                    <th style={{ padding: '0.35rem 0.55rem', color: 'var(--text-muted)', fontWeight: 500 }}>Nadruk 24-bit</th>
                    <th style={{ padding: '0.35rem 0.55rem', color: 'var(--text-muted)', fontWeight: 500 }}>Wiegand</th>
                    <th style={{ padding: '0.35rem 0.55rem', color: 'var(--text-muted)', fontWeight: 500 }}>Użytkownik</th>
                    <th style={{ padding: '0.35rem 0.55rem', textAlign: 'right', color: 'var(--text-muted)', fontWeight: 500 }}>Akcja</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((item) => (
                    <tr key={item.id} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.35rem 0.55rem', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{item.time}</td>
                      <td style={{ padding: '0.35rem 0.55rem' }}>
                        <code style={{ fontWeight: 600, color: 'var(--accent, #38bdf8)' }}>{item.card.card40}</code>
                      </td>
                      <td style={{ padding: '0.35rem 0.55rem', color: '#a855f7' }}>
                        <code>{item.card.card24 || '—'}</code>
                      </td>
                      <td style={{ padding: '0.35rem 0.55rem', color: '#f59e0b' }}>
                        <code>{item.card.card8_16 || '—'}</code>
                      </td>
                      <td style={{ padding: '0.35rem 0.55rem' }}>
                        {item.user ? (
                          <span style={{ fontWeight: 600, color: '#22c55e' }}>
                            {item.user.name || `Użytkownik #${item.user.id}`}
                          </span>
                        ) : (
                          <span style={{ color: '#eab308', fontStyle: 'italic' }}>Nieprzypisana</span>
                        )}
                      </td>
                      <td style={{ padding: '0.35rem 0.55rem', textAlign: 'right' }}>
                        {item.user ? (
                          canEditUsers && onEditUser ? (
                            <button 
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                onClose();
                                onEditUser(item.user);
                              }}
                              style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem' }}
                            >
                              Edytuj
                            </button>
                          ) : <span style={{ color: 'var(--text-dim)' }}>—</span>
                        ) : (
                          canCreateUsers && onCreateUserWithCard ? (
                            <button 
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                onClose();
                                onCreateUserWithCard(item.card);
                              }}
                              style={{ fontSize: '0.72rem', padding: '0.15rem 0.45rem' }}
                            >
                              + Dodaj
                            </button>
                          ) : <span style={{ color: 'var(--text-dim)' }}>—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>

        </div>

        {/* STOPKA */}
        <div className="modal-footer">
          <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            Czytnik USB Roger RUD-2 odpytuje magistralę w sposób ciągły.
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} style={{ fontSize: '0.82rem', padding: '7px 16px' }}>
            Zamknij
          </button>
        </div>

      </div>
    </div>,
    document.body
  );
}
