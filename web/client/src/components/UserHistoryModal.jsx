import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { authFetch } from '../utils/api.js';
import { convertCardFormats } from '../utils/cardUtils.js';
import {
  CloseIcon,
  RefreshIcon,
  HistoryIcon,
  CardIcon,
  DoorIcon,
  UserIcon,
  SearchIcon,
  EditIcon,
  CheckIcon,
  WarningIcon,
  PulseIcon,
  DownloadIcon,
  ChevronLeftIcon,
  ChevronRightIcon
} from './Icons.jsx';

export default function UserHistoryModal({ user, cardCode = null, canExport = true, onClose, onEditUser = null }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [events, setEvents] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    granted: 0,
    denied: 0,
    topDoor: null,
    lastEvent: null,
    firstEvent: null
  });
  const [sources, setSources] = useState({ serverLiveCount: 0, sqliteCount: 0 });

  // Filtry wewnątrz modalu
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL'); // ALL, GRANTED, DENIED
  const [periodFilter, setPeriodFilter] = useState('ALL'); // ALL, TODAY, 7DAYS, 30DAYS
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [liveNewIds, setLiveNewIds] = useState(new Set());

  const userId = user?.id;
  const userName = user?.name || (user?.firstName && user?.lastName ? `${user.firstName} ${user.lastName}` : (user?.firstName || user?.lastName || ''));
  const card40 = user?.card40 || (user?.transponderCode ? String(user.transponderCode) : '') || (cardCode || '');
  const card24 = user?.card24 || '';
  const card8_16 = user?.card8_16 || '';

  // Pobranie historii z backendu (scalona pamięć RAM serwera + SQLite)
  const fetchHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      let url = '';
      if (userId && userId > 0) {
        url = `/api/users/${userId}/history?limit=1000`;
        if (card40) url += `&card40=${encodeURIComponent(card40)}`;
        if (card24) url += `&card24=${encodeURIComponent(card24)}`;
        if (card8_16) url += `&card8_16=${encodeURIComponent(card8_16)}`;
        if (userName) url += `&name=${encodeURIComponent(userName)}`;
      } else if (card40) {
        url = `/api/cards/${encodeURIComponent(card40)}/history?limit=1000`;
      } else {
        throw new Error('Brak identyfikatora użytkownika lub numeru karty');
      }

      const res = await authFetch(url);
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Błąd serwera (${res.status})`);
      }

      const data = await res.json();
      setEvents(data.events || []);
      setStats(data.stats || {
        total: (data.events || []).length,
        granted: (data.events || []).filter(e => e.type === 'ACCESS_GRANTED').length,
        denied: (data.events || []).filter(e => e.type === 'ACCESS_DENIED').length,
        lastEvent: (data.events || [])[0] || null
      });
      setSources(data.sources || { serverLiveCount: 0, sqliteCount: (data.events || []).length });
    } catch (err) {
      console.error('[UserHistoryModal fetch error]', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [userId, card40, card24, card8_16, userName]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  // Nasłuchiwanie na bieżące zdarzenia na żywo (SSE)
  useEffect(() => {
    const handleLiveEvent = (e) => {
      const ev = e.detail;
      if (!ev) return;

      const isMatch = (userId && ev.userId === userId) ||
                      (card40 && (ev.card40 === card40 || ev.card24 === card40)) ||
                      (card24 && ev.card24 === card24) ||
                      (userName && ev.userName && ev.userName.toLowerCase() === userName.toLowerCase());

      if (isMatch) {
        const newEv = {
          ...ev,
          source: 'server_live',
          isLiveNew: true
        };

        setEvents(prev => {
          if (prev.some(p => p.id === newEv.id || (p.doorName === newEv.doorName && p.time === newEv.time && p.description === newEv.description))) {
            return prev;
          }
          return [newEv, ...prev];
        });

        setStats(prev => ({
          ...prev,
          total: prev.total + 1,
          granted: newEv.type === 'ACCESS_GRANTED' ? prev.granted + 1 : prev.granted,
          denied: newEv.type === 'ACCESS_DENIED' ? prev.denied + 1 : prev.denied,
          lastEvent: newEv
        }));

        setSources(prev => ({
          ...prev,
          serverLiveCount: prev.serverLiveCount + 1
        }));

        setLiveNewIds(prev => {
          const next = new Set(prev);
          next.add(newEv.id);
          return next;
        });

        setTimeout(() => {
          setLiveNewIds(prev => {
            const next = new Set(prev);
            next.delete(newEv.id);
            return next;
          });
        }, 45000);
      }
    };

    window.addEventListener('roger_live_event', handleLiveEvent);
    return () => window.removeEventListener('roger_live_event', handleLiveEvent);
  }, [userId, card40, card24, userName]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Filtrowanie listy zdarzeń
  const filteredEvents = useMemo(() => {
    return events.filter(ev => {
      if (statusFilter === 'GRANTED' && ev.type !== 'ACCESS_GRANTED') return false;
      if (statusFilter === 'DENIED' && ev.type !== 'ACCESS_DENIED') return false;

      if (periodFilter !== 'ALL' && ev.timestamp) {
        const evDate = new Date(ev.timestamp);
        const now = new Date();
        const diffMs = now.getTime() - evDate.getTime();
        const diffDays = diffMs / (1000 * 60 * 60 * 24);

        if (periodFilter === 'TODAY') {
          const isToday = evDate.toDateString() === now.toDateString();
          if (!isToday) return false;
        } else if (periodFilter === '7DAYS' && diffDays > 7) {
          return false;
        } else if (periodFilter === '30DAYS' && diffDays > 30) {
          return false;
        }
      }

      if (search.trim()) {
        const q = search.toLowerCase();
        const matchDoor = ev.doorName && ev.doorName.toLowerCase().includes(q);
        const matchDesc = ev.description && ev.description.toLowerCase().includes(q);
        const matchDate = (ev.date && ev.date.includes(q)) || (ev.time && ev.time.includes(q));
        const matchCard = (ev.card40 && ev.card40.includes(q)) || (ev.card24 && ev.card24.includes(q)) || (ev.card8_16 && ev.card8_16.includes(q));
        if (!matchDoor && !matchDesc && !matchDate && !matchCard) return false;
      }

      return true;
    });
  }, [events, search, statusFilter, periodFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEvents.length / pageSize));
  const paginatedEvents = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredEvents.slice(start, start + pageSize);
  }, [filteredEvents, currentPage, pageSize]);

  const handleExportCSV = () => {
    if (filteredEvents.length === 0) return;

    const headers = ['Data', 'Godzina', 'Przejscie', 'Zdarzenie', 'Status', 'Uzytkownik', 'Karta 40-bit', 'Karta 24-bit', 'Karta 8,16', 'Zrodlo'];
    const rows = filteredEvents.map(e => [
      `"${e.date || ''}"`,
      `"${e.time || ''}"`,
      `"${(e.doorName || '').replace(/"/g, '""')}"`,
      `"${(e.description || '').replace(/"/g, '""')}"`,
      `"${e.type === 'ACCESS_GRANTED' ? 'Przyznano' : e.type === 'ACCESS_DENIED' ? 'Odmowa' : e.type || ''}"`,
      `"${(e.userName || userName || '').replace(/"/g, '""')}"`,
      `"${e.card40 || ''}"`,
      `"${e.card24 || ''}"`,
      `"${e.card8_16 || ''}"`,
      `"${e.source === 'server_live' ? 'Serwer Live' : 'Baza SQL'}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (userName || card40 || 'uzytkownik').replace(/[^a-zA-Z0-9_-]/g, '_');
    link.setAttribute('href', url);
    link.setAttribute('download', `historia_${safeName}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const displayName = userName || (card40 ? `Posiadacz karty ${card40}` : `Użytkownik #${userId}`);

  return createPortal(
    <div className="modal-overlay" style={{ zIndex: 10010 }}>
      <div
        className="modal-content"
        style={{
          maxWidth: '1640px',
          width: '97vw',
          maxHeight: '94vh'
        }}
      >
        {/* NAGŁÓWEK MODALU */}
        <div className="modal-header">
          <div className="modal-header-left" style={{ flexWrap: 'wrap' }}>
            <div
              className="modal-header-icon"
              style={{
                background: 'rgba(56, 189, 248, 0.16)',
                borderColor: 'rgba(56, 189, 248, 0.3)',
                color: '#38bdf8'
              }}
            >
              <HistoryIcon size={18} color="#38bdf8" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <h3 className="modal-title" style={{ fontSize: '1.12rem' }}>
                  {displayName}
                </h3>
                {userId && userId > 0 && (
                  <span className="badge badge-group" style={{ fontSize: '0.72rem' }}>
                    ID: #{userId}
                  </span>
                )}
                {user?.group && (
                  <span className="badge badge-group" style={{ fontSize: '0.72rem' }}>
                    {user.group}
                  </span>
                )}
                <span className={`badge ${user?.active !== false ? 'badge-success' : 'badge-danger'}`} style={{ fontSize: '0.72rem' }}>
                  {user?.active !== false ? 'Aktywna' : 'Zablokowana'}
                </span>
                {user?.hasPin !== undefined && (
                  <span className={`badge ${user.hasPin ? 'badge-info' : 'badge-group'}`} style={{ fontSize: '0.72rem' }}>
                    PIN: {user.hasPin ? 'Tak' : 'Nie'}
                  </span>
                )}
              </div>
              <div className="modal-subtitle" style={{ marginTop: '4px', display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span>Formaty karty:</span>
                {card40 ? (
                  <span className="badge-card40" style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }} title="Format 40-bit dziesiętny Roger">
                    40-bit: {card40}
                  </span>
                ) : null}
                {card24 ? (
                  <span className="badge-card24" style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }} title="Format 24-bit dziesiętny z nadruku">
                    24-bit: {card24}
                  </span>
                ) : null}
                {card8_16 ? (
                  <span className="badge-card8_16" style={{ fontSize: '0.72rem', padding: '0.12rem 0.45rem' }} title="Format 8,16-bit Wiegand (Facility,Card)">
                    8,16: {card8_16}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
            <div className="action-panel-group">
              {onEditUser && user && (
                <button
                  type="button"
                  className="action-panel-btn compact"
                  onClick={() => onEditUser(user)}
                  title="Przejdź do edycji danych i uprawnień użytkownika"
                >
                  <EditIcon size={13} /> Edytuj
                </button>
              )}
              <button
                type="button"
                className="action-panel-btn compact"
                onClick={fetchHistory}
                disabled={loading}
                title="Pobierz najświeższą historię z serwera i bazy"
              >
                <RefreshIcon size={13} className={loading ? 'spin' : ''} /> Odśwież
              </button>
            </div>
            <button
              type="button"
              className="modal-close-btn"
              onClick={onClose}
              aria-label="Zamknij okno"
              title="Zamknij"
            >
              <CloseIcon size={16} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
        {/* BŁĄD POBIERANIA */}
        {error && (
          <div className="alert-box error" style={{ margin: 0 }}>
            {error}
          </div>
        )}

        {/* KAFELKI PODSUMOWANIA (STATS BAR) */}
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: '0.6rem'
        }}>
          {/* Wszystkie użycia */}
          <div style={{
            background: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '0.55rem 0.85rem',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Wszystkie przejścia
            </span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.15rem' }}>
              <span style={{ fontSize: '1.35rem', fontWeight: 700, color: 'var(--text-main)' }}>
                {stats.total}
              </span>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                {filteredEvents.length !== stats.total ? `(widoczne: ${filteredEvents.length})` : 'łączna liczba'}
              </span>
            </div>
          </div>

          {/* Dostęp przyznany */}
          <div style={{
            background: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '0.55rem 0.85rem',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <span style={{ fontSize: '0.74rem', color: '#86efac', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Przyznano dostęp
            </span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.15rem' }}>
              <span style={{ fontSize: '1.35rem', fontWeight: 700, color: '#4ade80' }}>
                {stats.granted}
              </span>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                {stats.total > 0 ? `${Math.round((stats.granted / stats.total) * 100)}%` : '0%'}
              </span>
            </div>
          </div>

          {/* Odmowa dostępu */}
          <div style={{
            background: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '0.55rem 0.85rem',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <span style={{ fontSize: '0.74rem', color: '#fca5a5', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Odmowy dostępu
            </span>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem', marginTop: '0.15rem' }}>
              <span style={{ fontSize: '1.35rem', fontWeight: 700, color: '#f87171' }}>
                {stats.denied}
              </span>
              <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                {stats.total > 0 ? `${Math.round((stats.denied / stats.total) * 100)}%` : '0%'}
              </span>
            </div>
          </div>

          {/* Ostatnie przejście */}
          <div style={{
            background: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '0.55rem 0.85rem',
            display: 'flex',
            flexDirection: 'column'
          }}>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
              Ostatnia aktywność
            </span>
            <div style={{ fontSize: '0.86rem', fontWeight: 600, color: '#38bdf8', marginTop: '0.2rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {stats.lastEvent ? `${stats.lastEvent.doorName || 'Drzwi'}` : '—'}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
              {stats.lastEvent ? `${stats.lastEvent.date} ${stats.lastEvent.time}` : 'Brak zarejestrowanych wejść'}
            </div>
          </div>

          {/* Źródła danych */}
          <div style={{
            background: 'rgba(15, 23, 42, 0.65)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            padding: '0.55rem 0.85rem',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              <span className="status-dot online" style={{ width: 7, height: 7 }} />
              <strong>Serwer Roger + Baza SQL</strong>
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginTop: '0.2rem' }}>
              Bufor live: <strong>{sources.serverLiveCount}</strong> • Baza SQL: <strong>{sources.sqliteCount}</strong>
            </div>
          </div>
        </div>

        {/* PASEK FILTRÓW I WYSZUKIWARKI */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
          flexWrap: 'wrap'
        }}>
          {/* Wyszukiwarka */}
          <div className="search-input-wrapper" style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: '1 1 240px', maxWidth: '380px' }}>
            <span className="search-icon">
              <SearchIcon size={14} />
            </span>
            <input
              type="text"
              className="search-input"
              style={{ paddingRight: search ? '2rem' : undefined, height: '32px', fontSize: '0.82rem' }}
              placeholder="Filtruj przejścia, daty, status..."
              value={search}
              onChange={e => {
                setSearch(e.target.value);
                setCurrentPage(1);
              }}
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCurrentPage(1);
                }}
                style={{
                  position: 'absolute',
                  right: '8px',
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '2px 4px'
                }}
                title="Wyczyść filtr"
              >
                <CloseIcon size={12} />
              </button>
            )}
          </div>

          {/* Filtry przyciskowe */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
            {/* Zakres czasu */}
            <div style={{ display: 'inline-flex', background: 'rgba(255, 255, 255, 0.05)', borderRadius: '6px', padding: '2px', border: '1px solid var(--border-color)' }}>
              {[
                { id: 'ALL', label: 'Wszystkie' },
                { id: 'TODAY', label: 'Dzisiaj' },
                { id: '7DAYS', label: '7 dni' },
                { id: '30DAYS', label: '30 dni' }
              ].map(p => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => {
                    setPeriodFilter(p.id);
                    setCurrentPage(1);
                  }}
                  style={{
                    background: periodFilter === p.id ? '#3b82f6' : 'transparent',
                    color: periodFilter === p.id ? '#ffffff' : 'var(--text-muted)',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '3px 8px',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Filtr statusu */}
            <div style={{ display: 'inline-flex', background: 'rgba(255, 255, 255, 0.05)', borderRadius: '6px', padding: '2px', border: '1px solid var(--border-color)' }}>
              {[
                { id: 'ALL', label: 'Wszystkie' },
                { id: 'GRANTED', label: 'Przyznane' },
                { id: 'DENIED', label: 'Odmowy' }
              ].map(s => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setStatusFilter(s.id);
                    setCurrentPage(1);
                  }}
                  style={{
                    background: statusFilter === s.id ? (s.id === 'DENIED' ? '#ef4444' : '#10b981') : 'transparent',
                    color: statusFilter === s.id ? '#ffffff' : 'var(--text-muted)',
                    border: 'none',
                    borderRadius: '4px',
                    padding: '3px 8px',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease'
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Eksport CSV */}
            {canExport && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleExportCSV}
                disabled={filteredEvents.length === 0}
                style={{ height: '32px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                title="Pobierz historię tego użytkownika w formacie CSV"
              >
                <DownloadIcon size={14} /> Eksportuj CSV
              </button>
            )}
          </div>
        </div>

        {/* TABELA ZDARZEŃ HISTORII */}
        <div className="table-container" style={{ flex: 1, minHeight: '260px', maxHeight: '52vh', overflowY: 'auto' }}>
          <table className="data-table" style={{ width: '100%' }}>
            <thead>
              <tr>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Data i Czas</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Szczegóły Zdarzenia</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap', textAlign: 'center' }}>Status</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Przejście / Cel</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Użytkownik</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Grupa</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Karta (40-bit)</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Karta (24-bit)</th>
                <th style={{ width: '1%', whiteSpace: 'nowrap' }}>Karta (8,16)</th>
                <th style={{ width: '100%', padding: 0 }}></th>
                <th style={{ width: '1%', whiteSpace: 'nowrap', textAlign: 'center' }}>Źródło</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.6rem' }}>
                      <RefreshIcon size={18} className="spin" />
                      <span>Odpytywanie serwera PR Master oraz bazy zdarzeń...</span>
                    </div>
                  </td>
                </tr>
              ) : paginatedEvents.length === 0 ? (
                <tr>
                  <td colSpan="11" style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                    {search || statusFilter !== 'ALL' || periodFilter !== 'ALL'
                      ? 'Brak zdarzeń spełniających wybrane kryteria wyszukiwania.'
                      : 'Brak zarejestrowanych zdarzeń kontroli dostępu dla tego użytkownika.'}
                  </td>
                </tr>
              ) : (
                paginatedEvents.map((ev, idx) => {
                  const isNewLive = liveNewIds.has(ev.id) || ev.isLiveNew;
                  const isGranted = ev.type === 'ACCESS_GRANTED';
                  const isDenied = ev.type === 'ACCESS_DENIED';

                  // Obliczenie kodów kart
                  const rawCard = ev.card40 || ev.card24 || ev.transponderCode || ev.card || card40 || '';
                  const cardFormats = rawCard ? convertCardFormats(rawCard) : { bit40: '', bit24: '', bit8_16: '' };
                  const finalCard40 = ev.card40 || (cardFormats.bit40 && cardFormats.bit40 !== '—' ? cardFormats.bit40 : '');
                  const finalCard24 = ev.card24 || (cardFormats.bit24 && cardFormats.bit24 !== '—' ? cardFormats.bit24 : '');
                  const finalCard8_16 = ev.card8_16 || (cardFormats.bit8_16 && cardFormats.bit8_16 !== '—' ? cardFormats.bit8_16 : '');

                  const evUser = ev.userName || userName || (userId ? `Użytkownik #${userId}` : '—');
                  const evGroup = ev.group || user?.group || '—';

                  const modalFlashClass = isNewLive
                    ? (isGranted ? 'row-flash-success' : (isDenied ? 'row-flash-danger' : 'row-flash-info'))
                    : '';
                  const modalFlashRgb = isGranted ? '16, 185, 129' : (isDenied ? '239, 68, 68' : '56, 189, 248');

                  return (
                    <tr
                      key={ev.id || `ev_${idx}`}
                      className={modalFlashClass || undefined}
                      style={{
                        '--flash-mult': isNewLive ? '1.0' : undefined,
                        '--flash-rgb': isNewLive ? modalFlashRgb : undefined,
                        background: !isNewLive && idx === 0 ? undefined : undefined,
                        transition: 'background-color 0.15s ease'
                      }}
                    >
                      {/* 1. Data i czas */}
                      <td style={{ fontFamily: 'monospace', fontSize: '0.8rem', whiteSpace: 'nowrap', width: '1%' }}>
                        <span style={{ color: 'var(--text-dim)', marginRight: '0.4rem', whiteSpace: 'nowrap' }}>
                          {ev.date}
                        </span>
                        <strong style={{ color: 'var(--text)' }}>{ev.time}</strong>
                        {isNewLive && (
                          <span className="badge badge-info" style={{ marginLeft: '0.4rem', fontSize: '0.65rem', padding: '0.1rem 0.35rem' }}>
                            LIVE
                          </span>
                        )}
                      </td>

                      {/* 2. Szczegóły Zdarzenia */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', whiteSpace: 'nowrap' }}>
                          <span>
                            {isGranted ? (
                              <CheckIcon size={13} color="#34d399" />
                            ) : isDenied ? (
                              <WarningIcon size={13} color="#f87171" />
                            ) : (
                              <PulseIcon size={13} color="#94a3b8" />
                            )}
                          </span>
                          <span style={{
                            fontWeight: 500,
                            whiteSpace: 'nowrap',
                            fontSize: '0.84rem',
                            color: isGranted ? '#34d399' : isDenied ? '#f87171' : 'var(--text)'
                          }}>
                            {ev.description || (isGranted ? 'Dostęp przyznany' : isDenied ? 'Odmowa dostępu' : ev.type)}
                          </span>
                        </div>
                      </td>

                      {/* 3. Status */}
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap', width: '1%' }}>
                        {isGranted ? (
                          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.74rem', whiteSpace: 'nowrap' }}>
                            <CheckIcon size={11} /> Przyznano
                          </span>
                        ) : isDenied ? (
                          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.74rem', whiteSpace: 'nowrap' }}>
                            <WarningIcon size={11} /> Odmowa
                          </span>
                        ) : (
                          <span className="badge badge-group" style={{ fontSize: '0.74rem', whiteSpace: 'nowrap' }}>
                            {ev.type || 'Zdarzenie'}
                          </span>
                        )}
                      </td>

                      {/* 4. Przejście / Drzwi */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontWeight: 600, color: '#38bdf8', whiteSpace: 'nowrap' }}>
                          <DoorIcon size={13} color="#38bdf8" />
                          {ev.doorName || 'Przejście'}
                        </span>
                      </td>

                      {/* 5. Użytkownik */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {onEditUser && user ? (
                          <button
                            type="button"
                            onClick={() => onEditUser(user)}
                            style={{
                              background: 'none',
                              border: 'none',
                              padding: 0,
                              margin: 0,
                              cursor: 'pointer',
                              color: '#38bdf8',
                              fontWeight: 600,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.35rem',
                              textDecoration: 'underline',
                              textUnderlineOffset: '3px',
                              whiteSpace: 'nowrap'
                            }}
                            title={`Edytuj dane: ${evUser}`}
                          >
                            <UserIcon size={13} color="#38bdf8" /> {evUser}
                          </button>
                        ) : (
                          <span style={{ fontWeight: 600, color: '#f8fafc', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                            <UserIcon size={13} color="#38bdf8" /> {evUser}
                          </span>
                        )}
                      </td>

                      {/* 6. Grupa */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {evGroup && evGroup !== '—' && evGroup !== '-' ? (
                          <span className="badge badge-group" style={{ whiteSpace: 'nowrap' }}>{evGroup}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* 7. Karta 40-bit */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {finalCard40 ? (
                          <span className="badge-card40" style={{ whiteSpace: 'nowrap' }}>{finalCard40}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* 8. Karta 24-bit */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {finalCard24 ? (
                          <span className="badge-card24" style={{ whiteSpace: 'nowrap' }}>{finalCard24}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* 9. Karta 8,16 */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {finalCard8_16 ? (
                          <span className="badge-card8_16" style={{ whiteSpace: 'nowrap' }}>{finalCard8_16}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* 10. Pusta kolumna rozszerzająca w poziomie */}
                      <td style={{ width: '100%', padding: 0 }}></td>

                      {/* 11. Źródło */}
                      <td style={{ width: '1%', whiteSpace: 'nowrap', textAlign: 'center' }}>
                        {ev.source === 'server_live' ? (
                          <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.68rem', padding: '0.15rem 0.45rem', whiteSpace: 'nowrap' }} title="Zdarzenie z pamięci podręcznej serwera PR Master na żywo">
                            <PulseIcon size={11} color="#38bdf8" /> Serwer Live
                          </span>
                        ) : (
                          <span className="badge badge-group" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.68rem', padding: '0.15rem 0.45rem', whiteSpace: 'nowrap' }} title="Zdarzenie z trwałej bazy SQLite">
                            <HistoryIcon size={11} color="#a78bfa" /> Baza SQL
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        </div>

        {/* STOPKA MODALU I PAGINACJA */}
        <div className="modal-footer" style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          <div>
            Wyświetlono <strong>{filteredEvents.length === 0 ? 0 : Math.min(filteredEvents.length, (currentPage - 1) * pageSize + 1)}</strong> – <strong>{Math.min(filteredEvents.length, currentPage * pageSize)}</strong> z <strong>{filteredEvents.length}</strong> zdarzeń
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div className="action-panel-group">
              <button
                type="button"
                className="action-panel-btn compact"
                disabled={currentPage <= 1}
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              >
                <ChevronLeftIcon size={13} /> Poprzednia
              </button>
              <span className="action-panel-label" style={{ color: 'var(--text-main)' }}>
                Strona {currentPage} / {totalPages}
              </span>
              <button
                type="button"
                className="action-panel-btn compact"
                disabled={currentPage >= totalPages}
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
              >
                Następna <ChevronRightIcon size={13} />
              </button>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onClose}
              style={{ padding: '6px 16px' }}
            >
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
