import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { authFetch } from '../utils/api.js';
import {
  DoorIcon,
  UserIcon,
  QuestionIcon,
  LiveIcon,
  HistoryIcon,
  DownloadIcon,
  RefreshIcon,
  SearchIcon,
  EditIcon,
  PlusIcon,
  CheckIcon,
  ErrorIcon,
  WarningIcon,
  CalendarIcon,
  TrashIcon,
  LockIcon,
  InfoIcon,
  InputLineIcon,
  GearIcon,
  PrinterIcon,
  ChevronLeftIcon,
  ChevronRightIcon
} from './Icons.jsx';
import { printCleanReport } from '../utils/printReport.js';
import { formatDate } from '../utils/dateUtils.js';

export default function LiveEventsTab({ events = [], isConnected = true, onClearEvents, onOpenUser, onOpenHistory, permissions = null }) {
  const canViewHistory = permissions ? Boolean(permissions.canViewHistory) : true;
  const canExport = permissions ? Boolean(permissions.canExport) : true;
  const canEditUsers = permissions ? Boolean(permissions.canEditUsers) : Boolean(onOpenUser);
  const canCreateUsers = permissions ? Boolean(permissions.canCreateUsers) : Boolean(onOpenUser);
  const canViewUserHistory = permissions ? Boolean(permissions.canViewUserHistory) : Boolean(onOpenHistory);

  // Tryb widoku: 'live' (na żywo SSE) lub 'history' (trwała historia z bazy SQLite)
  const [viewMode, setViewMode] = useState('live');

  // Filtry dla trybu 'live'
  const [liveSearchTerm, setLiveSearchTerm] = useState('');
  const [liveFilterType, setLiveFilterType] = useState('ALL'); // ALL, ACCESS_GRANTED, ACCESS_DENIED

  // Stan dla trybu 'history'
  const [historyEvents, setHistoryEvents] = useState([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState(null);
  const [isPrintingHistory, setIsPrintingHistory] = useState(false);

  // Filtry historii
  const [historySearch, setHistorySearch] = useState('');
  const [historyType, setHistoryType] = useState('ALL');
  const [historyDoor, setHistoryDoor] = useState('');
  const [datePreset, setDatePreset] = useState('7days'); // 'today', 'yesterday', '7days', '30days', 'all', 'custom'
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Paginacja historii
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(200);

  // Paginacja zdarzeń na żywo (sesja + ogon 24h z bazy)
  const [livePage, setLivePage] = useState(1);
  const [livePageSize, setLivePageSize] = useState(200);

  // Filtr kontrolera / przejścia w widoku na żywo
  const [liveDoor, setLiveDoor] = useState('');

  // Lista unikalnych przejść i kontrolerów do filtrów dropdown
  const [availableDoors, setAvailableDoors] = useState([]);

  // Zegar czasu rzeczywistego do płynnego wygaszania flashowania w oknie 45 sekund
  const [currentTime, setCurrentTime] = useState(Date.now());

  // Obliczenie dat na podstawie presetu
  const computeDateRange = useCallback((preset) => {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const toYMD = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

    if (preset === 'today') {
      const todayStr = toYMD(now);
      return { from: todayStr, to: todayStr };
    }
    if (preset === 'yesterday') {
      const yest = new Date(now);
      yest.setDate(yest.getDate() - 1);
      const yestStr = toYMD(yest);
      return { from: yestStr, to: yestStr };
    }
    if (preset === '7days') {
      const past = new Date(now);
      past.setDate(past.getDate() - 7);
      return { from: toYMD(past), to: toYMD(now) };
    }
    if (preset === '30days') {
      const past = new Date(now);
      past.setDate(past.getDate() - 30);
      return { from: toYMD(past), to: toYMD(now) };
    }
    if (preset === 'all') {
      return { from: '', to: '' };
    }
    return { from: dateFrom, to: dateTo };
  }, [dateFrom, dateTo]);

  // Pobieranie historii z bazy SQLite
  const fetchHistory = useCallback(async (targetPage = page) => {
    setHistoryLoading(true);
    setHistoryError(null);

    const range = computeDateRange(datePreset);
    const offset = (targetPage - 1) * pageSize;

    const params = new URLSearchParams({
      limit: String(pageSize),
      offset: String(offset),
      type: historyType
    });

    if (historySearch.trim()) params.set('q', historySearch.trim());
    if (historyDoor) params.set('door', historyDoor);
    if (range.from) params.set('dateFrom', range.from);
    if (range.to) params.set('dateTo', range.to);

    try {
      const res = await authFetch(`/api/events/history?${params.toString()}`);
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Błąd pobierania historii zdarzeń');
      }
      const data = await res.json();
      setHistoryEvents(data.events || []);
      setHistoryTotal(data.total || 0);

      // Aktualizacja listy dostępnych przejść i kontrolerów
      if (Array.isArray(data.availableDoors) && data.availableDoors.length > 0) {
        setAvailableDoors(prev => Array.from(new Set([...prev, ...data.availableDoors])).sort());
      } else if (data.events && data.events.length > 0) {
        setAvailableDoors(prev => {
          const names = new Set(prev);
          data.events.forEach(e => {
            if (e.doorName && e.doorName !== 'System') names.add(e.doorName);
          });
          return Array.from(names).sort();
        });
      }
    } catch (err) {
      setHistoryError(err.message);
    } finally {
      setHistoryLoading(false);
    }
  }, [computeDateRange, datePreset, historyDoor, historySearch, historyType, page, pageSize]);

  // Wczytanie listy przejść i kontrolerów z bazy przy uruchomieniu
  useEffect(() => {
    authFetch('/api/events/doors')
      .then(res => res.ok ? res.json() : [])
      .then(doors => {
        if (Array.isArray(doors) && doors.length > 0) {
          setAvailableDoors(prev => Array.from(new Set([...prev, ...doors])).sort());
        }
      })
      .catch(() => {});
  }, []);

  // Dynamiczne dodawanie nowych przejść z bieżących zdarzeń na żywo
  useEffect(() => {
    if (events && events.length > 0) {
      setAvailableDoors(prev => {
        const names = new Set(prev);
        let changed = false;
        events.forEach(e => {
          if (e.doorName && e.doorName !== 'System' && !names.has(e.doorName)) {
            names.add(e.doorName);
            changed = true;
          }
        });
        return changed ? Array.from(names).sort() : prev;
      });
    }
  }, [events]);

  // Zegar do dynamicznego wyliczania wieku zdarzeń (okno 45s) i płynnego wygaszania poświaty
  useEffect(() => {
    const checkFresh = () => {
      const nowMs = Date.now();
      const checkList = viewMode === 'live' ? events : (historyEvents.length > 0 ? historyEvents : events);
      return checkList.some(ev => {
        const t = ev.receivedAt || (ev.timestamp ? new Date(ev.timestamp).getTime() : 0);
        return t && (nowMs - t) < 48000;
      });
    };

    if (!checkFresh()) return;

    const interval = setInterval(() => {
      const nowMs = Date.now();
      setCurrentTime(nowMs);
      if (!checkFresh()) {
        clearInterval(interval);
      }
    }, 500);

    return () => clearInterval(interval);
  }, [events, historyEvents, viewMode, currentTime]);

  // Natychmiastowa aktualizacja zegara przy nadejściu nowego zdarzenia
  useEffect(() => {
    setCurrentTime(Date.now());
  }, [events]);

  // Automatyczne pobieranie przy wejściu w tryb historii lub zmianie kluczowych filtrów
  useEffect(() => {
    if (viewMode === 'history' && canViewHistory) {
      fetchHistory(1);
      setPage(1);
    }
  }, [viewMode, datePreset, historyType, historyDoor, pageSize]);

  // Obsługa zmiany strony
  const handlePageChange = (newPage) => {
    setPage(newPage);
    fetchHistory(newPage);
  };

  // Obsługa wyszukiwania w historii
  const handleHistorySearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    fetchHistory(1);
  };

  // Filtrowanie zdarzeń na żywo
  const filteredLiveEvents = useMemo(() => {
    return events.filter(ev => {
      if (ev.type === 'DOOR_STATE' || ev.badge === 'warning') return false;
      if (liveFilterType !== 'ALL' && ev.type !== liveFilterType) return false;
      if (liveDoor && ev.doorName !== liveDoor) return false;
      if (liveSearchTerm) {
        const query = liveSearchTerm.toLowerCase();
        const door = (ev.doorName || '').toLowerCase();
        const user = (ev.userName || '').toLowerCase();
        const group = (ev.groupName || '').toLowerCase();
        const desc = (ev.description || '').toLowerCase();
        const c40 = (ev.card40 || '').toLowerCase();
        const c24 = (ev.card24 || '').toLowerCase();
        const c8 = (ev.card8_16 || '').toLowerCase();
        return (
          door.includes(query) ||
          user.includes(query) ||
          group.includes(query) ||
          desc.includes(query) ||
          c40.includes(query) ||
          c24.includes(query) ||
          c8.includes(query)
        );
      }
      return true;
    });
  }, [events, liveFilterType, liveDoor, liveSearchTerm]);

  // Reset livePage do 1 przy zmianie filtrowania
  useEffect(() => {
    setLivePage(1);
  }, [liveSearchTerm, liveFilterType, liveDoor]);

  const liveTotalPages = Math.max(1, Math.ceil(filteredLiveEvents.length / livePageSize));

  // Wycinek dla bieżącej strony widoku na żywo
  const displayedLiveEvents = useMemo(() => {
    const startIndex = (livePage - 1) * livePageSize;
    return filteredLiveEvents.slice(startIndex, startIndex + livePageSize);
  }, [filteredLiveEvents, livePage, livePageSize]);

  // Lista aktualnie wyświetlanych zdarzeń w tabeli
  const currentEventsList = viewMode === 'live' ? displayedLiveEvents : historyEvents;

  // Indeks pierwszego elementu ogona z bazy (24h) w pełnej liście live
  const firstTailGlobalIndex = useMemo(() => {
    return filteredLiveEvents.findIndex(ev => ev.isTail === true);
  }, [filteredLiveEvents]);

  // Obliczenie parametrów flashowania dla zdarzeń w oknie 45 sekund
  // Najnowsze zdarzenie flashuje najmocniej z poświatą, starsze nowe proporcjonalnie łagodniej
  const flashMap = useMemo(() => {
    const map = new Map();
    const freshList = [];
    const pool = viewMode === 'live' ? events : (historyEvents.length > 0 ? historyEvents : events);

    pool.forEach(ev => {
      const t = ev.receivedAt || (ev.timestamp ? new Date(ev.timestamp).getTime() : 0);
      if (!t) return;
      const ageMs = currentTime - t;
      if (ageMs >= 0 && ageMs < 45000) {
        freshList.push({ ev, ageMs });
      }
    });

    if (freshList.length === 0) return map;

    // Sortujemy rosnąco wg wieku (indeks 0 to najnowsze zdarzenie)
    freshList.sort((a, b) => a.ageMs - b.ageMs);

    freshList.forEach((item, rank) => {
      // Częstotliwość migania jest stała (1.1s w CSS)
      // Intensywność koloru maleje z czasem od momentu zdarzenia (t=0) do 45 sekund
      const remainingFraction = Math.max(0.02, (45000 - item.ageMs) / 45000);
      const timeIntensity = Math.pow(remainingFraction, 0.85);

      // Jeśli jest kilka nowych zdarzeń w oknie 45s, najnowsze (rank 0) świeci najintensywniej,
      // a starsze nowe zdarzenia mają proporcjonalnie mniejsze nasycenie barwy
      let rankFactor = 1.0;
      if (rank === 0) {
        rankFactor = 1.0;
      } else if (rank === 1) {
        rankFactor = 0.50;
      } else if (rank === 2) {
        rankFactor = 0.28;
      } else {
        rankFactor = 0.15;
      }

      const flashMult = Math.min(1.0, Math.max(0.02, timeIntensity * rankFactor));
      const config = {
        isFresh: true,
        rank,
        isFreshest: rank === 0,
        mult: flashMult.toFixed(3)
      };

      if (item.ev.id !== undefined && item.ev.id !== null) {
        map.set(String(item.ev.id), config);
      }
      const fallbackKey = `${item.ev.doorName || ''}_${item.ev.date || ''}_${item.ev.time || ''}_${item.ev.description || ''}`;
      map.set(fallbackKey, config);
    });

    return map;
  }, [events, historyEvents, viewMode, currentTime]);

  // Eksport do pliku CSV
  const handleExportCsv = () => {
    const exportList = viewMode === 'live' ? filteredLiveEvents : historyEvents;
    if (exportList.length === 0) return;
    const headers = [
      'Data',
      'Godzina',
      'Szczegóły Zdarzenia',
      'Status',
      'Przejście / Drzwi',
      'Użytkownik',
      'Grupa',
      'Karta 40-bit',
      'Karta 24-bit',
      'Karta 8,16-bit'
    ];
    const rows = exportList.map(ev => [
      formatDate(ev.date || ev.timestamp),
      ev.time || '',
      `"${(ev.description || '').replace(/"/g, '""')}"`,
      ev.type || '',
      `"${(ev.doorName || '').replace(/"/g, '""')}"`,
      `"${(ev.userName || '').replace(/"/g, '""')}"`,
      `"${(ev.groupName || '').replace(/"/g, '""')}"`,
      `"${ev.card40 || ''}"`,
      `"${ev.card24 || ''}"`,
      `"${ev.card8_16 || ''}"`
    ]);

    const csvContent = '\uFEFF' + [headers.join(';'), ...rows.map(r => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const prefix = viewMode === 'live' ? 'zdarzenia_live' : 'zdarzenia_historia';
    link.setAttribute('download', `${prefix}_roger_${formatDate(new Date())}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const printColumns = [
    { key: 'datetime', label: 'Data i godzina', style: 'width: 110px; white-space: nowrap;', cellStyle: 'white-space: nowrap; font-size: 7.5pt;' },
    { key: 'desc', label: 'Szczegóły zdarzenia' },
    { key: 'status', label: 'Status' },
    { key: 'door', label: 'Przejście / Kontroler', cellStyle: 'font-weight: 600;' },
    { key: 'user', label: 'Osoba / Użytkownik', cellStyle: 'font-weight: 600;' },
    { key: 'group', label: 'Grupa' },
    { key: 'card', label: 'Karta (40 / 24-bit)' }
  ];

  const formatEventRowsForPrint = (eventList) => {
    return eventList.map(e => {
      const isGranted = e.type === 'ACCESS_GRANTED';
      const isDenied = e.type === 'ACCESS_DENIED';
      const statusText = isGranted ? 'Przyznany' : (isDenied ? 'Odmowa' : (e.type || 'Zdarzenie'));
      const d = formatDate(e.date || e.timestamp);
      const dt = `${d} ${e.time || ''}`.trim();
      const cardStr = e.card40
        ? `${e.card40}${e.card24 ? ` (${e.card24})` : ''}`
        : (e.card24 || '—');

      return {
        datetime: dt || '—',
        door: e.doorName || (e.doorId ? `Kontroler #${e.doorId}` : '—'),
        user: e.userName || 'Nieznany',
        group: e.groupName || '—',
        card: cardStr,
        status: statusText,
        desc: e.description || e.rawDescription || '—'
      };
    });
  };

  // Czarno-biały wydruk wszystkich stron historii zgodnie z filtrami
  const handlePrintHistory = async () => {
    setIsPrintingHistory(true);
    try {
      const range = computeDateRange(datePreset);
      const params = new URLSearchParams({
        limit: '10000',
        offset: '0',
        type: historyType
      });
      if (historySearch.trim()) params.set('q', historySearch.trim());
      if (historyDoor) params.set('door', historyDoor);
      if (range.from) params.set('dateFrom', range.from);
      if (range.to) params.set('dateTo', range.to);

      const res = await authFetch(`/api/events/history?${params.toString()}`);
      if (!res.ok) throw new Error('Błąd pobierania danych z bazy');
      const data = await res.json();
      const allEvents = data.events || [];

      const rows = formatEventRowsForPrint(allEvents);

      const presetLabels = {
        today: 'Dzisiaj',
        yesterday: 'Wczoraj',
        '7days': 'Ostatnie 7 dni',
        '30days': 'Ostatnie 30 dni',
        all: 'Cała historia',
        custom: `${dateFrom || 'Początek'} do ${dateTo || 'Koniec'}`
      };

      const filters = [
        { label: 'Zakres czasu', value: presetLabels[datePreset] || datePreset }
      ];
      if (historyType !== 'ALL') {
        filters.push({ label: 'Status', value: historyType === 'ACCESS_GRANTED' ? 'Przyznany dostęp' : 'Odmowa dostępu' });
      }
      if (historyDoor) {
        filters.push({ label: 'Przejście', value: historyDoor });
      }
      if (historySearch.trim()) {
        filters.push({ label: 'Wyszukiwanie', value: historySearch.trim() });
      }

      printCleanReport({
        title: 'Rejestr Przejść i Zdarzeń Kontroli Dostępu',
        subtitle: 'System Roger PR Master — Wszystkie Strony Danych',
        filters,
        totalCount: rows.length,
        columns: printColumns,
        rows,
        orientation: 'landscape'
      });
    } catch (err) {
      console.error('Błąd przygotowania wydruku historii:', err);
    } finally {
      setIsPrintingHistory(false);
    }
  };

  // Czarno-biały wydruk bieżących zdarzeń z widoku na żywo
  const handlePrintLive = () => {
    const rows = formatEventRowsForPrint(filteredLiveEvents);
    const filters = [
      { label: 'Tryb', value: 'Monitorowanie zdarzeń na żywo' }
    ];
    if (liveFilterType !== 'ALL') {
      filters.push({ label: 'Status', value: liveFilterType === 'ACCESS_GRANTED' ? 'Przyznany dostęp' : 'Odmowa dostępu' });
    }
    if (liveDoor) {
      filters.push({ label: 'Przejście / Kontroler', value: liveDoor });
    }
    if (liveSearchTerm.trim()) {
      filters.push({ label: 'Filtr wyszukiwania', value: liveSearchTerm.trim() });
    }

    printCleanReport({
      title: 'Rejestr Zdarzeń i Przejść Kontroli Dostępu (Na Żywo)',
      subtitle: 'System Roger PR Master — Bufor Bieżącej Sesji',
      filters,
      totalCount: rows.length,
      columns: printColumns,
      rows,
      orientation: 'landscape'
    });
  };

  const getBadgeClass = (badge, type, isSystem) => {
    if (isSystem || type === 'SYSTEM') return 'badge badge-secondary';
    if (badge === 'danger' || type === 'ACCESS_DENIED') return 'badge badge-danger';
    if (badge === 'warning' || type === 'DOOR_STATE') return 'badge badge-warning';
    if (badge === 'success' || type === 'ACCESS_GRANTED') return 'badge badge-success';
    return 'badge badge-secondary';
  };

  const getStatusIcon = (type, isSystem) => {
    if (isSystem || type === 'SYSTEM') return <InfoIcon size={14} color="#94a3b8" />;
    switch (type) {
      case 'ACCESS_GRANTED': return <CheckIcon size={14} color="#34d399" />;
      case 'ACCESS_DENIED': return <ErrorIcon size={14} color="#f87171" />;
      case 'DOOR_STATE': return <DoorIcon size={14} color="#94a3b8" />;
      default: return <InfoIcon size={14} color="#38bdf8" />;
    }
  };

  const totalPages = Math.ceil(historyTotal / pageSize) || 1;

  return (
    <div>
      {/* Przełącznik trybu widoku: Na żywo vs Baza historii */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: '0.85rem',
        marginBottom: '0.85rem',
        borderBottom: '1px solid var(--border-color)',
        flexWrap: 'wrap',
        gap: '0.75rem'
      }}>
        <div className="action-panel-group">
          <button
            type="button"
            className={`action-panel-btn ${viewMode === 'live' ? 'active' : ''}`}
            onClick={() => setViewMode('live')}
          >
            <span style={{
              display: 'inline-block',
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              backgroundColor: isConnected ? '#10b981' : '#ef4444',
              boxShadow: isConnected ? '0 0 6px #10b981' : 'none'
            }} />
            <LiveIcon size={14} color={viewMode === 'live' ? '#60a5fa' : '#38bdf8'} />
            <span>Podgląd na żywo (SSE)</span>
            <span className="badge badge-group" style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem' }}>
              {events.length}
            </span>
          </button>

          {canViewHistory && (
            <button
              type="button"
              className={`action-panel-btn ${viewMode === 'history' ? 'active' : ''}`}
              onClick={() => setViewMode('history')}
            >
              <HistoryIcon size={14} color={viewMode === 'history' ? '#60a5fa' : '#a78bfa'} />
              <span>Trwała historia (SQLite)</span>
              {historyTotal > 0 && (
                <span className="badge badge-group" style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem' }}>
                  {historyTotal}
                </span>
              )}
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '0.85rem', color: 'var(--text-dim)' }}>
          {viewMode === 'live' ? (
            <span>
              Status: <strong style={{ color: isConnected ? '#34d399' : '#f87171' }}>{isConnected ? 'Połączono z magistralą PR Master' : 'Rozłączono'}</strong>
            </span>
          ) : (
            <span>
              W bazie danych zarejestrowano: <strong style={{ color: '#38bdf8' }}>{historyTotal}</strong> zdarzeń
            </span>
          )}
        </div>
      </div>

      {/* Pasek narzędziowy dla trybu NA ŻYWO */}
      {viewMode === 'live' && (
        <div className="toolbar" style={{ flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-dim)' }}>
              Zdarzeń w buforze: <strong>{events.length}</strong> (wyświetlono: <strong>{displayedLiveEvents.length}</strong> z <strong>{filteredLiveEvents.length}</strong>)
            </span>

            {filteredLiveEvents.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginLeft: '0.25rem' }}>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>Na stronę:</span>
                <select
                  className="select-filter"
                  style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem' }}
                  value={livePageSize}
                  onChange={e => {
                    setLivePageSize(Number(e.target.value));
                    setLivePage(1);
                  }}
                >
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                  <option value={250}>250</option>
                  <option value={500}>500</option>
                </select>

                <div className="action-panel-group">
                  <button
                    type="button"
                    className="action-panel-btn compact"
                    disabled={livePage <= 1}
                    onClick={() => setLivePage(prev => Math.max(1, prev - 1))}
                  >
                    <ChevronLeftIcon size={12} /> Poprzednia
                  </button>

                  <span className="action-panel-label" style={{ fontSize: '0.76rem', color: 'var(--text-main)' }}>
                    {livePage} / {liveTotalPages}
                  </span>

                  <button
                    type="button"
                    className="action-panel-btn compact"
                    disabled={livePage >= liveTotalPages}
                    onClick={() => setLivePage(prev => Math.min(liveTotalPages, prev + 1))}
                  >
                    Następna <ChevronRightIcon size={12} />
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="toolbar-actions" style={{ marginLeft: 'auto', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div className="search-input-wrapper" style={{ minWidth: '220px' }}>
              <span className="search-icon">
                <SearchIcon size={14} />
              </span>
              <input
                type="text"
                className="search-input"
                placeholder="Filtruj na żywo (karta, osoba)..."
                value={liveSearchTerm}
                onChange={e => setLiveSearchTerm(e.target.value)}
              />
            </div>

            <select
              className="select-filter"
              value={liveFilterType}
              onChange={e => setLiveFilterType(e.target.value)}
              title="Filtruj wg statusu dostępu"
            >
              <option value="ALL">Wszystkie statusy</option>
              <option value="ACCESS_GRANTED">Tylko Przyznanie Dostępu</option>
              <option value="ACCESS_DENIED">Tylko Odmowa Dostępu</option>
            </select>

            <select
              className="select-filter"
              value={liveDoor}
              onChange={e => setLiveDoor(e.target.value)}
              title="Filtruj wg przejścia lub kontrolera"
              style={{ minWidth: '190px' }}
            >
              <option value="">Wszystkie przejścia / kontrolery</option>
              {availableDoors.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>

            <div className="action-panel-group">
              {canExport && (
                <>
                  <button
                    type="button"
                    className="action-panel-btn"
                    onClick={handleExportCsv}
                    disabled={filteredLiveEvents.length === 0}
                    title="Eksportuj widoczne zdarzenia do pliku CSV"
                  >
                    <DownloadIcon size={14} />
                    <span>CSV</span>
                  </button>

                  <button
                    type="button"
                    className="action-panel-btn"
                    onClick={handlePrintLive}
                    disabled={filteredLiveEvents.length === 0}
                    title="Drukuj czarno-białą tabelę bieżących zdarzeń z bufora"
                  >
                    <PrinterIcon size={14} />
                    <span>Drukuj</span>
                  </button>
                </>
              )}

              {onClearEvents && (
                <button
                  type="button"
                  className="action-panel-btn danger"
                  onClick={onClearEvents}
                  title="Wyczyść bufor widoku na żywo"
                >
                  <TrashIcon size={14} />
                  <span>Wyczyść</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pasek narzędziowy dla trybu HISTORII Z BAZY DANYCH */}
      {viewMode === 'history' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '1rem' }}>
          <form onSubmit={handleHistorySearchSubmit} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            {/* Wyszukiwarka */}
            <div className="search-input-wrapper" style={{ minWidth: '240px', flex: '1 1 240px' }}>
              <span className="search-icon">
                <SearchIcon size={14} />
              </span>
              <input
                type="text"
                className="search-input"
                placeholder="Szukaj: nazwisko, nr karty (40, 24, 8,16), przejście..."
                value={historySearch}
                onChange={e => setHistorySearch(e.target.value)}
              />
            </div>

            {/* Filtr okresu czasu */}
            <select
              className="select-filter"
              value={datePreset}
              onChange={e => setDatePreset(e.target.value)}
              style={{ width: '150px' }}
            >
              <option value="today">Dzisiaj</option>
              <option value="yesterday">Wczoraj</option>
              <option value="7days">Ostatnie 7 dni</option>
              <option value="30days">Ostatnie 30 dni</option>
              <option value="all">Cała historia</option>
              <option value="custom">Zakres własny</option>
            </select>

            {/* Pola dat własnych */}
            {datePreset === 'custom' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <input
                  type="date"
                  className="search-input"
                  style={{ padding: '0.4rem 0.5rem', fontSize: '0.85rem' }}
                  value={dateFrom}
                  onChange={e => setDateFrom(e.target.value)}
                />
                <span style={{ color: 'var(--text-dim)' }}>–</span>
                <input
                  type="date"
                  className="search-input"
                  style={{ padding: '0.4rem 0.5rem', fontSize: '0.85rem' }}
                  value={dateTo}
                  onChange={e => setDateTo(e.target.value)}
                />
              </div>
            )}

            {/* Filtr typu zdarzenia */}
            <select
              className="select-filter"
              value={historyType}
              onChange={e => setHistoryType(e.target.value)}
              style={{ width: '160px' }}
            >
              <option value="ALL">Wszystkie statusy</option>
              <option value="ACCESS_GRANTED">Dostęp przyznany</option>
              <option value="ACCESS_DENIED">Odmowa dostępu</option>
            </select>

            {/* Filtr kontrolera / przejścia */}
            <select
              className="select-filter"
              value={historyDoor}
              onChange={e => setHistoryDoor(e.target.value)}
              title="Filtruj wg przejścia lub kontrolera"
              style={{ minWidth: '190px' }}
            >
              <option value="">Wszystkie przejścia / kontrolery</option>
              {availableDoors.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>

            <div className="action-panel-group">
              <button
                type="submit"
                className="action-panel-btn primary"
                disabled={historyLoading}
                title="Wyszukaj zdarzenia w bazie danych"
              >
                <SearchIcon size={14} />
                <span>{historyLoading ? 'Szukanie...' : 'Szukaj'}</span>
              </button>

              <button
                type="button"
                className="action-panel-btn"
                onClick={() => fetchHistory(page)}
                disabled={historyLoading}
                title="Odśwież dane z bazy"
              >
                <RefreshIcon size={14} className={historyLoading ? 'spin' : ''} />
              </button>

              {canExport && (
                <>
                  <button
                    type="button"
                    className="action-panel-btn"
                    onClick={handleExportCsv}
                    disabled={historyEvents.length === 0}
                    title="Eksportuj wyszukaną historię do CSV"
                  >
                    <DownloadIcon size={14} />
                    <span>CSV</span>
                  </button>

                  <button
                    type="button"
                    className="action-panel-btn"
                    onClick={handlePrintHistory}
                    disabled={historyLoading || isPrintingHistory || historyTotal === 0}
                    title="Drukuj czarno-białą tabelę wszystkich stron historii zgodnie z zastosowanymi filtrami"
                  >
                    <PrinterIcon size={14} />
                    <span>{isPrintingHistory ? 'Przygotowywanie...' : 'Drukuj'}</span>
                  </button>
                </>
              )}
            </div>
          </form>

          {/* Pasek paginacji */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: '0.85rem',
            color: 'var(--text-dim)',
            flexWrap: 'wrap',
            gap: '0.5rem'
          }}>
            <div>
              Wyniki: <strong>{historyEvents.length}</strong> z <strong>{historyTotal}</strong> zdarzeń
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <span>Na stronę:</span>
                <select
                  className="select-filter"
                  style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem' }}
                  value={pageSize}
                  onChange={e => setPageSize(Number(e.target.value))}
                >
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                  <option value={200}>200</option>
                  <option value={250}>250</option>
                  <option value={500}>500</option>
                </select>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                  disabled={page <= 1 || historyLoading}
                  onClick={() => handlePageChange(page - 1)}
                >
                  <ChevronLeftIcon size={12} /> Poprzednia
                </button>

                <span style={{ fontWeight: 600, color: 'var(--text)' }}>
                  {page} / {totalPages}
                </span>

                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                  disabled={page >= totalPages || historyLoading}
                  onClick={() => handlePageChange(page + 1)}
                >
                  Następna <ChevronRightIcon size={12} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {historyError && (
        <div className="alert-box error" style={{ marginBottom: '1rem' }}>
          {historyError}
        </div>
      )}

      <div className="table-container" style={{ width: '100%' }}>
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Data i Czas</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Szczegóły Zdarzenia</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%', textAlign: 'center' }}>Status</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Przejście / Zamek</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Użytkownik</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Grupa</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }} title="Format 40-bit dziesiętny Roger">Karta (40-bit)</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }} title="Format 24-bit dziesiętny z nadruku">Karta (24-bit)</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }} title="Format 8,16-bit Wiegand (Facility,Card)">Karta (8,16)</th>
              {/* Pusta kolumna rozszerzająca się w poziomie */}
              <th style={{ width: '100%', padding: 0 }}></th>
              <th style={{ whiteSpace: 'nowrap', width: '1%', textAlign: 'center' }}>Akcje</th>
            </tr>
          </thead>
          <tbody>
            {currentEventsList.length === 0 ? (
              <tr>
                <td colSpan="11" style={{ textAlign: 'center', padding: '3.5rem', color: 'var(--text-muted)' }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.5rem' }}>
                    {viewMode === 'live' ? <LiveIcon size={36} color="#38bdf8" /> : <HistoryIcon size={36} color="#a78bfa" />}
                  </div>
                  <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text)' }}>
                    {viewMode === 'live'
                      ? 'Oczekiwanie na zdarzenia kontroli dostępu w czasie rzeczywistym...'
                      : 'Brak zarejestrowanych zdarzeń w wybranym przedziale czasu.'}
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-dim)', marginTop: '0.3rem' }}>
                    {viewMode === 'live'
                      ? 'Każde przyłożenie karty do czytnika Roger natychmiast zapisuje się do bazy i pojawi się tutaj.'
                      : 'Zmień kryteria wyszukiwania, wybierz inny okres lub kliknij "Cała historia".'}
                  </div>
                </td>
              </tr>
            ) : (
              currentEventsList.map((ev, idx) => {
                // Wykrywanie zdarzeń systemowych, linii wejściowych i komunikatów centrali
                const descStr = ev.description || '';
                const descLower = descStr.toLowerCase();
                const userNameStr = ev.userName || '';

                const isSystemUser = !userNameStr || 
                                     userNameStr === '-' || 
                                     userNameStr === 'System' || 
                                     userNameStr.startsWith('Linia wejściowa') || 
                                     userNameStr.startsWith('Harmonogram') || 
                                     userNameStr.startsWith('Zdalna komenda');

                const isSystemDesc = descStr.includes('[143]') || 
                                     descStr.includes('[142]') || 
                                     descStr.includes('[008]') || 
                                     descStr.includes('[004]') || 
                                     descStr.includes('[005]') || 
                                     descStr.includes('[006]') || 
                                     descStr.includes('[007]') || 
                                     descStr.includes('[038]') || 
                                     descStr.includes('[065]') || 
                                     descStr.includes('[069]') || 
                                     descStr.includes('[501]');

                const isSystem = ev.type === 'SYSTEM' || ev.type === 'DOOR_STATE' || isSystemDesc || (isSystemUser && !descStr.includes('[044]'));

                // Zdarzenie związane z kodem PIN (nie karta)
                const isPinEvent = descStr.includes('[045]') || 
                                   descStr.includes('[046]') || 
                                   descLower.includes('kod pin') || 
                                   descLower.includes('błędny pin');

                // Rozpoznany użytkownik - prawdziwy człowiek (nie system, nie linia wejściowa)
                const hasRealUser = Boolean(userNameStr && !isSystemUser && userNameStr !== 'Użytkownik nieznany');

                // Nieznana karta zbliżeniowa
                const isUnknownCard = (descStr.includes('[044]') || descLower.includes('nieznana karta')) && !isPinEvent;

                // Sprawdzenie czy w ev.card40 nie ma maski bitowej / zera
                const rawCard = String(ev.card40 || '').trim();
                const isFakeCard = ['268435456', '301989888', '318767104', '536870914', '0', '-1'].includes(rawCard);

                // Zdarzenie związane z kartą - plakietki z numerami wyświetlaj TYLKO dla zdarzeń z kartą!
                const isCardRelated = !isSystem && !isPinEvent && !isFakeCard && (
                  isUnknownCard ||
                  (hasRealUser && Boolean(ev.card40 || ev.card24)) ||
                  descLower.includes('karta')
                );

                const hasCardNumber = Boolean(ev.card40 && !isFakeCard);

                const globalIndex = viewMode === 'live' ? (livePage - 1) * livePageSize + idx : idx;
                const isFirstTail = viewMode === 'live' && firstTailGlobalIndex !== -1 && globalIndex === firstTailGlobalIndex;

                const fallbackKey = `${ev.doorName || ''}_${ev.date || ''}_${ev.time || ''}_${ev.description || ''}`;
                const flash = (ev.id !== undefined && ev.id !== null ? flashMap.get(String(ev.id)) : null) || flashMap.get(fallbackKey);

                let flashClass = '';
                let flashRgb = '16, 185, 129';
                if (flash && flash.isFresh) {
                  if (ev.type === 'ACCESS_DENIED' || ev.badge === 'danger') {
                    flashClass = 'row-flash-danger';
                    flashRgb = '239, 68, 68';
                  } else if (ev.type === 'DOOR_STATE' || ev.badge === 'warning') {
                    flashClass = 'row-flash-warning';
                    flashRgb = '245, 158, 11';
                  } else if (ev.type === 'SYSTEM' || isSystem) {
                    flashClass = 'row-flash-info';
                    flashRgb = '56, 189, 248';
                  } else {
                    flashClass = 'row-flash-success';
                    flashRgb = '16, 185, 129';
                  }
                }

                return (
                  <React.Fragment key={ev.id || `ev_${idx}`}>
                    {isFirstTail && (
                      <tr style={{
                        background: 'linear-gradient(90deg, rgba(56, 189, 248, 0.05) 0%, rgba(56, 189, 248, 0.18) 50%, rgba(56, 189, 248, 0.05) 100%)',
                        borderTop: '2px dashed #0284c7',
                        borderBottom: '2px dashed #0284c7'
                      }}>
                        <td colSpan="11" style={{
                          textAlign: 'center',
                          padding: '0.65rem 1rem',
                          fontWeight: 600,
                          color: '#38bdf8',
                          fontSize: '0.82rem',
                          letterSpacing: '0.02em'
                        }}>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
                              <circle cx="12" cy="12" r="10" />
                              <polyline points="12 6 12 12 16 14" />
                            </svg>
                            Ogon zdarzeń wczytany z bazy danych (ostatnie 24h)
                          </span>
                        </td>
                      </tr>
                    )}
                    <tr
                      className={flashClass || undefined}
                      style={{
                        '--flash-mult': flash ? flash.mult : undefined,
                        '--flash-rgb': flash ? flashRgb : undefined,
                        backgroundColor: !flash && viewMode === 'live' && idx === 0 && !ev.isTail ? 'rgba(56, 189, 248, 0.05)' : undefined,
                        transition: 'background-color 0.15s ease'
                      }}
                    >
                      <td style={{ fontFamily: 'monospace', fontSize: '0.8rem', whiteSpace: 'nowrap', width: '1%' }}>
                        {(ev.date || ev.timestamp) && (
                          <span style={{ color: 'var(--text-dim)', marginRight: '0.4rem', whiteSpace: 'nowrap' }}>
                            {formatDate(ev.date || ev.timestamp)}
                          </span>
                        )}
                        <strong>{ev.time}</strong>
                        {ev.isTail && (
                          <span style={{
                            fontSize: '0.65rem',
                            padding: '1px 5px',
                            marginLeft: '0.4rem',
                            background: 'rgba(56, 189, 248, 0.12)',
                            color: '#38bdf8',
                            border: '1px solid rgba(56, 189, 248, 0.25)',
                            borderRadius: '4px',
                            fontWeight: 600,
                            whiteSpace: 'nowrap'
                          }}>
                            Ogon 24h
                          </span>
                        )}
                      </td>

                      {/* Szczegóły Zdarzenia bezpośrednio po prawej stronie Data i Czas */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', whiteSpace: 'nowrap' }}>
                          <span>{getStatusIcon(ev.type, isSystem)}</span>
                          <span style={{
                            fontWeight: 500,
                            whiteSpace: 'nowrap',
                            color: isSystem ? 'var(--text-muted)' : (ev.type === 'ACCESS_DENIED' ? '#f87171' : (ev.type === 'ACCESS_GRANTED' ? '#34d399' : 'var(--text)'))
                          }}>
                            {ev.description}
                          </span>
                        </div>
                      </td>

                      {/* Status od razu po prawej stronie kolumny Szczegóły Zdarzenia */}
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap', width: '1%' }}>
                        <span className={getBadgeClass(ev.badge, ev.type, isSystem)} style={{ whiteSpace: 'nowrap' }}>
                          {isSystem && 'System'}
                          {!isSystem && ev.type === 'ACCESS_GRANTED' && 'Dostęp OK'}
                          {!isSystem && ev.type === 'ACCESS_DENIED' && 'Odmowa'}
                          {!isSystem && ev.type === 'DOOR_STATE' && 'Stan Drzwi'}
                          {!isSystem && !['ACCESS_GRANTED', 'ACCESS_DENIED', 'DOOR_STATE'].includes(ev.type) && (ev.type || 'System')}
                        </span>
                      </td>

                      {/* Przejście / Zamek */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        <span style={{ fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                          <DoorIcon size={14} color="#94a3b8" />
                          {ev.doorName || 'System'}
                        </span>
                      </td>

                      {/* Użytkownik */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {hasRealUser ? (
                          onOpenUser && canEditUsers ? (
                            <button
                              type="button"
                              onClick={() => onOpenUser(ev.userId, ev.userName)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                margin: 0,
                                cursor: 'pointer',
                                color: '#38bdf8',
                                fontWeight: 600,
                                textAlign: 'left',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.35rem',
                                textDecoration: 'underline',
                                textUnderlineOffset: '3px',
                                whiteSpace: 'nowrap'
                              }}
                              title={`Edytuj użytkownika: ${ev.userName} (ID: ${ev.userId || '?'})`}
                            >
                              <UserIcon size={13} color="#38bdf8" /> {ev.userName}
                            </button>
                          ) : (
                            <span style={{ fontWeight: 600, color: '#f8fafc', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                              <UserIcon size={13} color="#38bdf8" /> {ev.userName}
                            </span>
                          )
                        ) : isUnknownCard ? (
                          <span style={{ color: '#f87171', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}>
                            <QuestionIcon size={13} color="#f87171" /> Nieznana karta
                          </span>
                        ) : isPinEvent ? (
                          <span style={{ color: '#fbbf24', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '0.3rem', whiteSpace: 'nowrap' }}>
                            <LockIcon size={13} color="#fbbf24" /> Kod PIN
                          </span>
                        ) : userNameStr && userNameStr.startsWith('Linia wejściowa') ? (
                          <span style={{ color: '#94a3b8', fontSize: '0.82rem', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                            <InputLineIcon size={14} color="#94a3b8" /> {userNameStr}
                          </span>
                        ) : userNameStr && (userNameStr.startsWith('Harmonogram') || userNameStr.startsWith('Zdalna komenda') || userNameStr === 'System') ? (
                          <span style={{ color: '#64748b', fontSize: '0.82rem', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                            <GearIcon size={14} color="#64748b" /> {userNameStr}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* Grupa */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {hasRealUser && ev.groupName && ev.groupName !== '-' ? (
                          <span className="badge badge-group" style={{ whiteSpace: 'nowrap' }}>{ev.groupName}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* Format 40-bit - TYLKO dla zdarzeń związanych z kartą */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {isCardRelated && hasCardNumber ? (
                          <span
                            className="badge-card40"
                            style={{ whiteSpace: 'nowrap', cursor: (onOpenHistory && canViewUserHistory) ? 'pointer' : undefined }}
                            onClick={() => onOpenHistory && canViewUserHistory && onOpenHistory({
                              user: hasRealUser ? { id: ev.userId, name: ev.userName, card40: ev.card40, card24: ev.card24 } : null,
                              cardCode: ev.card40 || ev.card24 || null
                            })}
                            title={(onOpenHistory && canViewUserHistory) ? "Kliknij, aby otworzyć historię użycia tej karty" : undefined}
                          >
                            {ev.card40}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* Format 24-bit - TYLKO dla zdarzeń związanych z kartą */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {isCardRelated && ev.card24 && !isFakeCard ? (
                          <span
                            className="badge-card24"
                            style={{ whiteSpace: 'nowrap', cursor: (onOpenHistory && canViewUserHistory) ? 'pointer' : undefined }}
                            onClick={() => onOpenHistory && canViewUserHistory && onOpenHistory({
                              user: hasRealUser ? { id: ev.userId, name: ev.userName, card40: ev.card40, card24: ev.card24 } : null,
                              cardCode: ev.card40 || ev.card24 || null
                            })}
                            title={(onOpenHistory && canViewUserHistory) ? "Kliknij, aby otworzyć historię użycia tej karty" : undefined}
                          >
                            {ev.card24}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* Format 8,16-bit - TYLKO dla zdarzeń związanych z kartą */}
                      <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                        {isCardRelated && ev.card8_16 && !isFakeCard ? (
                          <span
                            className="badge-card8_16"
                            style={{ whiteSpace: 'nowrap', cursor: (onOpenHistory && canViewUserHistory) ? 'pointer' : undefined }}
                            onClick={() => onOpenHistory && canViewUserHistory && onOpenHistory({
                              user: hasRealUser ? { id: ev.userId, name: ev.userName, card40: ev.card40, card24: ev.card24 } : null,
                              cardCode: ev.card40 || ev.card24 || null
                            })}
                            title={(onOpenHistory && canViewUserHistory) ? "Kliknij, aby otworzyć historię użycia tej karty" : undefined}
                          >
                            {ev.card8_16}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                        )}
                      </td>

                      {/* Pusta kolumna rozszerzająca się w poziomie */}
                      <td style={{ width: '100%', padding: 0 }}></td>

                      {/* Akcje */}
                      <td style={{ textAlign: 'center', whiteSpace: 'nowrap', width: '1%' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                          {(hasRealUser || ev.card40 || ev.card24) && onOpenHistory && canViewUserHistory && (
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', whiteSpace: 'nowrap' }}
                              onClick={() => onOpenHistory({
                                user: hasRealUser ? { id: ev.userId, name: ev.userName, card40: ev.card40, card24: ev.card24 } : null,
                                cardCode: ev.card40 || ev.card24 || null
                              })}
                              title="Historia użycia karty / konta"
                            >
                              <HistoryIcon size={12} color="#38bdf8" /> Historia
                            </button>
                          )}
                          {hasRealUser && onOpenUser && canEditUsers && (
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem', whiteSpace: 'nowrap' }}
                              onClick={() => onOpenUser(ev.userId, ev.userName)}
                              title="Edytuj użytkownika"
                            >
                              <EditIcon size={12} /> Edytuj
                            </button>
                          )}
                          {isUnknownCard && onOpenUser && canCreateUsers && (ev.card40 || ev.card24) && (
                            <button
                              className="btn btn-secondary btn-sm"
                              style={{
                                padding: '0.2rem 0.5rem',
                                fontSize: '0.75rem',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '0.25rem',
                                borderColor: '#f59e0b',
                                color: '#f59e0b',
                                whiteSpace: 'nowrap'
                              }}
                              onClick={() => onOpenUser(null, null, ev)}
                              title="Przypisz odczytaną kartę do użytkownika"
                            >
                              <PlusIcon size={12} /> Przypisz
                            </button>
                          )}
                          {(!((hasRealUser || ev.card40 || ev.card24) && onOpenHistory && canViewUserHistory)) &&
                           (!(hasRealUser && onOpenUser && canEditUsers)) &&
                           (!(isUnknownCard && onOpenUser && canCreateUsers && (ev.card40 || ev.card24))) && (
                            <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                          )}
                        </div>
                      </td>
                  </tr>
                </React.Fragment>
              );
            })
          )}
          </tbody>
        </table>
      </div>

      {viewMode === 'live' && filteredLiveEvents.length > 0 && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: '0.75rem',
          padding: '0.6rem 0.8rem',
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid var(--border-color)',
          borderRadius: '8px',
          flexWrap: 'wrap',
          gap: '0.5rem',
          fontSize: '0.85rem'
        }}>
          <div>
            Wyświetlanie: <strong>{displayedLiveEvents.length}</strong> z <strong>{filteredLiveEvents.length}</strong> zdarzeń (Strona {livePage} z {liveTotalPages})
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <span>Na stronę:</span>
              <select
                className="select-filter"
                style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem' }}
                value={livePageSize}
                onChange={e => {
                  setLivePageSize(Number(e.target.value));
                  setLivePage(1);
                }}
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={200}>200</option>
                <option value={250}>250</option>
                <option value={500}>500</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                disabled={livePage <= 1}
                onClick={() => {
                  setLivePage(prev => Math.max(1, prev - 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <ChevronLeftIcon size={12} /> Poprzednia
              </button>

              <span style={{ fontWeight: 600, color: 'var(--text)' }}>
                {livePage} / {liveTotalPages}
              </span>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                disabled={livePage >= liveTotalPages}
                onClick={() => {
                  setLivePage(prev => Math.min(liveTotalPages, prev + 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Następna <ChevronRightIcon size={12} />
              </button>
            </div>
          </div>
        </div>
      )}

      {viewMode === 'history' && historyTotal > 0 && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: '0.75rem',
          padding: '0.6rem 0.8rem',
          background: 'rgba(255, 255, 255, 0.03)',
          border: '1px solid var(--border-color)',
          borderRadius: '8px',
          flexWrap: 'wrap',
          gap: '0.5rem',
          fontSize: '0.85rem'
        }}>
          <div>
            Wyświetlanie: <strong>{historyEvents.length}</strong> z <strong>{historyTotal}</strong> zdarzeń (Strona {page} z {totalPages})
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <span>Na stronę:</span>
              <select
                className="select-filter"
                style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem' }}
                value={pageSize}
                onChange={e => setPageSize(Number(e.target.value))}
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={200}>200</option>
                <option value={250}>250</option>
                <option value={500}>500</option>
              </select>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                disabled={page <= 1 || historyLoading}
                onClick={() => {
                  handlePageChange(page - 1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <ChevronLeftIcon size={12} /> Poprzednia
              </button>

              <span style={{ fontWeight: 600, color: 'var(--text)' }}>
                {page} / {totalPages}
              </span>

              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}
                disabled={page >= totalPages || historyLoading}
                onClick={() => {
                  handlePageChange(page + 1);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Następna <ChevronRightIcon size={12} />
              </button>
            </div>
          </div>
        </div>
      )}

      <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-dim)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <span>
          {viewMode === 'live'
            ? 'Zdarzenia odbierane na żywo z kontrolerów Roger PR Master przez SSE'
            : 'Trwała historia przejść przechowywana w bazie SQLite'}
        </span>
        <span>Prezentowane są 3 formaty kart: 40-bit (Roger), 24-bit (nadruk) oraz 8,16-bit (Wiegand)</span>
      </div>
    </div>
  );
}
