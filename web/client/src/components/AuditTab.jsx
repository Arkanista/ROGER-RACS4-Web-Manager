import React, { useState, useEffect, useMemo } from 'react';
import { authFetch } from '../utils/api.js';
import { formatDateTime } from '../utils/dateUtils.js';
import { convertCardFormats } from '../utils/cardUtils.js';
import UserHistoryModal from './UserHistoryModal.jsx';
import {
  RefreshIcon,
  SearchIcon,
  PlusIcon,
  EditIcon,
  TrashIcon,
  PulseIcon,
  DoorIcon,
  UserIcon,
  ActivityIcon,
  LockIcon,
  KeyIcon,
  FingerprintIcon,
  ShieldIcon,
  WarningIcon,
  HistoryIcon,
  CloseIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  GearIcon
} from './Icons.jsx';

const AUDIT_DOOR_MODE_LABELS = {
  normal: 'Normalny',
  unlock: 'Odblokowane',
  conditional_unlock: 'War. Odblokowane',
  lock: 'Zablokowane'
};

export default function AuditTab({ permissions = null }) {
  const canViewUserHistory = permissions ? Boolean(permissions.canViewUserHistory) : true;
  const canExportUsers = permissions ? Boolean(permissions.canExportUsers) : true;
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [pageSize, setPageSize] = useState(250);
  const [currentPage, setCurrentPage] = useState(1);
  const [selectedHistoryTarget, setSelectedHistoryTarget] = useState(null);

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/audit?limit=2000');
      if (res.ok) {
        const data = await res.json();
        setLogs(Array.isArray(data) ? data : []);
      }
    } catch (e) {
      console.error('[AuditTab fetchLogs error]', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  // Wzbogacenie i parsowanie wpisów audytu o formaty kart, nazwy użytkowników i drzwi
  const parsedLogs = useMemo(() => {
    return logs.map(log => {
      const details = typeof log.details === 'object' && log.details !== null ? log.details : (() => {
        try { return JSON.parse(log.details || '{}'); } catch (_) { return {}; }
      })();

      // Wyciągnięcie kodu karty
      const rawCard = details.transponderCode || details.card || details.card40 || details.cardCode || '';
      const cardFormats = rawCard ? convertCardFormats(rawCard) : { card40: '', card24: '', card8_16: '' };

      // Nazwa użytkownika (dotyczy wyłącznie posiadaczy kart PR Master, nie kont panelu PANEL_USER_*)
      const isPanelUserAction = Boolean(log.action && log.action.startsWith('PANEL_USER_'));
      let userName = '';
      if (!isPanelUserAction) {
        if (details.firstName || details.lastName) {
          userName = `${details.firstName || ''} ${details.lastName || ''}`.trim();
        } else if (log.action && log.action.includes('USER') && log.target_id && log.target_id !== 'ALL' && log.target_id !== '-') {
          userName = `Użytkownik #${log.target_id}`;
        }
      }

      // Grupa
      const group = details.group || details.groupName || '';

      // Drzwi / przejście
      let doorName = details.doorName || '';
      if (!doorName && (log.action?.includes('DOOR') || log.action === 'PULSE_DOOR')) {
        if (log.target_id && log.target_id !== 'ALL' && log.target_id !== '-') {
          doorName = `Przejście #${log.target_id}`;
        }
      }

      // Data i czas
      const dt = formatDateTime(log.timestamp);
      const [datePart, timePart] = dt.includes(' ') ? dt.split(' ') : ['', dt];

      return {
        ...log,
        details,
        rawCard,
        cardFormats,
        userName,
        group,
        doorName,
        datePart,
        timePart
      };
    });
  }, [logs]);

  // Filtrowanie wpisów
  const filteredLogs = useMemo(() => {
    if (!search.trim()) return parsedLogs;
    const term = search.toLowerCase().trim();
    return parsedLogs.filter(log => {
      if (String(log.action || '').toLowerCase().includes(term)) return true;
      if (String(log.target_id || '').toLowerCase().includes(term)) return true;
      if (String(log.performed_by || log.username || '').toLowerCase().includes(term)) return true;
      if (String(log.ip || '').toLowerCase().includes(term)) return true;
      if (log.datePart?.toLowerCase().includes(term) || log.timePart?.toLowerCase().includes(term)) return true;
      if (log.userName && log.userName.toLowerCase().includes(term)) return true;
      if (log.doorName && log.doorName.toLowerCase().includes(term)) return true;
      if (log.group && log.group.toLowerCase().includes(term)) return true;
      if (log.cardFormats.card40 && log.cardFormats.card40.toLowerCase().includes(term)) return true;
      if (log.cardFormats.card24 && log.cardFormats.card24.toLowerCase().includes(term)) return true;
      if (log.cardFormats.card8_16 && log.cardFormats.card8_16.toLowerCase().includes(term)) return true;
      if (log.details) {
        if (typeof log.details === 'string' && log.details.toLowerCase().includes(term)) return true;
        if (typeof log.details === 'object') {
          const detailStr = JSON.stringify(log.details).toLowerCase();
          if (detailStr.includes(term)) return true;
        }
      }
      return false;
    });
  }, [parsedLogs, search]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / pageSize));

  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredLogs.slice(start, start + pageSize);
  }, [filteredLogs, currentPage, pageSize]);

  // Ikona akcji w kolumnie "Szczegóły operacji"
  const getActionIcon = (action) => {
    switch (action) {
      case 'ADD_USER':
        return <PlusIcon size={14} color="#34d399" />;
      case 'UPDATE_USER':
        return <EditIcon size={14} color="#38bdf8" />;
      case 'DELETE_USER':
        return <TrashIcon size={14} color="#f87171" />;
      case 'PULSE_DOOR':
        return <PulseIcon size={14} color="#fbbf24" />;
      case 'SET_DOOR_MODE':
      case 'SET_ENTIRE_DOORS_MODE':
        return <DoorIcon size={14} color="#60a5fa" />;
      case 'UPDATE_DOOR_SETTINGS':
        return <GearIcon size={14} color="#38bdf8" />;
      case 'ARM_DOOR':
      case 'ARM_ALL_DOORS':
        return <ShieldIcon size={14} color="#34d399" />;
      case 'DISARM_DOOR':
      case 'DISARM_ALL_DOORS':
        return <ShieldIcon size={14} color="#fbbf24" />;
      case 'CANCEL_DOOR_ALARM':
      case 'CANCEL_ALL_ALARMS':
        return <WarningIcon size={14} color="#f87171" />;
      case 'SYNC_SYSTEM_CLOCKS':
        return <ActivityIcon size={14} color="#38bdf8" />;
      case 'SET_ZONE_MODE':
        return <DoorIcon size={14} color="#a78bfa" />;
      case 'ARM_ZONE':
        return <ShieldIcon size={14} color="#34d399" />;
      case 'DISARM_ZONE':
        return <ShieldIcon size={14} color="#fbbf24" />;
      case 'TEST_DOOR_COMMUNICATION':
      case 'TEST_ALL_DOORS_COMMUNICATION':
        return <ActivityIcon size={14} color="#a78bfa" />;
      case 'ADMIN_LOGIN':
      case 'LOGIN':
        return <LockIcon size={14} color="#38bdf8" />;
      case 'LOGIN_2FA':
        return <ShieldIcon size={14} color="#34d399" />;
      case 'LOGIN_PASSKEY':
        return <FingerprintIcon size={14} color="#38bdf8" />;
      case 'LOGIN_FAILED':
        return <WarningIcon size={14} color="#f87171" />;
      case 'PASSKEY_ADDED':
      case 'PASSKEY_REMOVED':
        return <KeyIcon size={14} color={action === 'PASSKEY_ADDED' ? '#34d399' : '#fbbf24'} />;
      case '2FA_DEVICE_ADDED':
      case '2FA_DEVICE_REMOVED':
      case '2FA_DISABLED':
      case 'ADMIN_RESET_2FA':
        return <ShieldIcon size={14} color={action === '2FA_DEVICE_ADDED' ? '#34d399' : '#fbbf24'} />;
      case 'PANEL_USER_CREATED':
        return <PlusIcon size={14} color="#34d399" />;
      case 'PANEL_USER_UPDATED':
        return <ShieldIcon size={14} color="#38bdf8" />;
      case 'PANEL_USER_DELETED':
        return <TrashIcon size={14} color="#f87171" />;
      default:
        return <ActivityIcon size={14} color="var(--text-muted)" />;
    }
  };

  // Plakietka akcji w kolumnie "Status / Akcja"
  const getActionBadge = (action) => {
    switch (action) {
      case 'ADD_USER':
        return (
          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <PlusIcon size={12} /> Nowy Użytkownik
          </span>
        );
      case 'UPDATE_USER':
        return (
          <span className="badge badge-group" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <EditIcon size={12} /> Edycja Użytkownika
          </span>
        );
      case 'DELETE_USER':
        return (
          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <TrashIcon size={12} /> Usunięcie Użytkownika
          </span>
        );
      case 'PULSE_DOOR':
        return (
          <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <PulseIcon size={12} /> Otwarcie Zamka
          </span>
        );
      case 'SET_DOOR_MODE':
      case 'SET_ENTIRE_DOORS_MODE':
        return (
          <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <DoorIcon size={12} /> Zmiana Trybu
          </span>
        );
      case 'UPDATE_DOOR_SETTINGS':
        return (
          <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <GearIcon size={12} /> Czujnik Drzwi
          </span>
        );
      case 'ARM_DOOR':
      case 'ARM_ALL_DOORS':
        return (
          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ShieldIcon size={12} /> Uzbrojenie
          </span>
        );
      case 'DISARM_DOOR':
      case 'DISARM_ALL_DOORS':
        return (
          <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ShieldIcon size={12} /> Rozbrojenie
          </span>
        );
      case 'CANCEL_DOOR_ALARM':
      case 'CANCEL_ALL_ALARMS':
        return (
          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <WarningIcon size={12} /> Kasowanie Alarmu
          </span>
        );
      case 'SYNC_SYSTEM_CLOCKS':
        return (
          <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ActivityIcon size={12} /> Zegary Systemu
          </span>
        );
      case 'SET_ZONE_MODE':
        return (
          <span className="badge badge-group" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <DoorIcon size={12} /> Tryb Strefy
          </span>
        );
      case 'ARM_ZONE':
        return (
          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ShieldIcon size={12} /> Uzbrojenie Strefy
          </span>
        );
      case 'DISARM_ZONE':
        return (
          <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ShieldIcon size={12} /> Rozbrojenie Strefy
          </span>
        );
      case 'TEST_DOOR_COMMUNICATION':
      case 'TEST_ALL_DOORS_COMMUNICATION':
        return (
          <span className="badge badge-group" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ActivityIcon size={12} /> Test Łączności
          </span>
        );
      case 'ADMIN_LOGIN':
      case 'LOGIN':
        return (
          <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <LockIcon size={12} /> Logowanie
          </span>
        );
      case 'LOGIN_2FA':
        return (
          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ShieldIcon size={12} /> Logowanie 2FA
          </span>
        );
      case 'LOGIN_PASSKEY':
        return (
          <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <FingerprintIcon size={12} /> Passkey
          </span>
        );
      case 'LOGIN_FAILED':
        return (
          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <WarningIcon size={12} /> Błąd logowania
          </span>
        );
      case 'PASSKEY_ADDED':
        return (
          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <KeyIcon size={12} /> Dodano Passkey
          </span>
        );
      case 'PASSKEY_REMOVED':
        return (
          <span className="badge badge-warning" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <KeyIcon size={12} /> Usunięto Passkey
          </span>
        );
      case '2FA_DEVICE_ADDED':
      case '2FA_DEVICE_REMOVED':
      case '2FA_DISABLED':
      case 'ADMIN_RESET_2FA':
        return (
          <span className={`badge ${action === '2FA_DEVICE_ADDED' ? 'badge-success' : 'badge-warning'}`} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ShieldIcon size={12} /> 2FA
          </span>
        );
      case 'PANEL_USER_CREATED':
        return (
          <span className="badge badge-success" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <PlusIcon size={12} /> Konto panelu
          </span>
        );
      case 'PANEL_USER_UPDATED':
        return (
          <span className="badge badge-info" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <ShieldIcon size={12} /> Uprawnienia
          </span>
        );
      case 'PANEL_USER_DELETED':
        return (
          <span className="badge badge-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
            <TrashIcon size={12} /> Usunięte konto
          </span>
        );
      default:
        return (
          <span className="badge badge-secondary" style={{ whiteSpace: 'nowrap' }}>
            {action}
          </span>
        );
    }
  };

  // Czytelny opis operacji w kolumnie "Szczegóły operacji"
  const getDetailsDescription = (log) => {
    const { action, details, target_id } = log;
    switch (action) {
      case 'ADD_USER':
        return `Utworzono użytkownika: ${log.userName || `ID #${target_id}`}` + (log.group ? ` (Grupa: ${log.group})` : '');
      case 'UPDATE_USER':
        return `Zaktualizowano dane użytkownika: ${log.userName || `ID #${target_id}`}` + (log.group ? ` (${log.group})` : '');
      case 'DELETE_USER':
        return `Usunięto użytkownika #${target_id}`;
      case 'PULSE_DOOR':
        return `Impuls otwarcia (Controller_OpenDoor) dla: ${log.doorName || `Przejście #${target_id}`}`;
      case 'ARM_DOOR':
        return `Uzbrojono kontroler: ${log.doorName || `Przejście #${target_id}`}`;
      case 'DISARM_DOOR':
        return `Rozbrojono kontroler: ${log.doorName || `Przejście #${target_id}`}`;
      case 'ARM_ALL_DOORS':
        return 'Uzbrojono wszystkie kontrolery w obiekcie';
      case 'DISARM_ALL_DOORS':
        return 'Rozbrojono wszystkie kontrolery w obiekcie';
      case 'CANCEL_DOOR_ALARM':
        return `Skasowano alarm kontrolera: ${log.doorName || `Przejście #${target_id}`}`;
      case 'CANCEL_ALL_ALARMS':
        return 'Skasowano wszystkie aktywne alarmy w systemie';
      case 'SYNC_SYSTEM_CLOCKS':
        return 'Wysłano polecenie synchronizacji zegarów kontrolerów z PR Master';
      case 'SET_ZONE_MODE': {
        const modeLabel = AUDIT_DOOR_MODE_LABELS[details.mode] || details.mode || 'Normalny';
        return `Ustawiono tryb "${modeLabel}" dla strefy: ${details.zoneName || `#${target_id}`}`;
      }
      case 'ARM_ZONE':
        return `Uzbrojono strefę: ${details.zoneName || `#${target_id}`}`;
      case 'DISARM_ZONE':
        return `Rozbrojono strefę: ${details.zoneName || `#${target_id}`}`;
      case 'SET_DOOR_MODE': {
        const modeLabel = AUDIT_DOOR_MODE_LABELS[details.mode] || details.mode || 'Normalny';
        return `Ustawiono tryb "${modeLabel}" dla: ${log.doorName || `Przejście #${target_id}`}`;
      }
      case 'SET_ENTIRE_DOORS_MODE': {
        const modeLabel = AUDIT_DOOR_MODE_LABELS[details.mode] || details.mode || 'Normalny';
        return `Ustawiono tryb "${modeLabel}" dla wszystkich przejść`;
      }
      case 'UPDATE_DOOR_SETTINGS': {
        const sensorState = details.sensorEnabled === false
          ? 'Brak czujnika'
          : (details.sensorInverted ? 'Czujnik obecny (odwrócona logika)' : 'Czujnik obecny (normalna logika)');
        return `Konfiguracja czujnika dla ${log.doorName || `Przejście #${target_id}`}: ${sensorState}`;
      }
      case 'TEST_DOOR_COMMUNICATION':
        return `Test czytnika: ${log.doorName || `Przejście #${target_id}`} (${details.commStatus || 'OK'}, ${details.responseTimeMs || 0} ms)`;
      case 'TEST_ALL_DOORS_COMMUNICATION':
        return `Test wszystkich przejść: ${details.successCount || 0}/${details.total || 0} online`;
      case 'ADMIN_LOGIN':
      case 'LOGIN':
        return `Pomyślne logowanie (${log.performed_by || log.username || 'admin'})`;
      case 'LOGIN_2FA':
      case 'LOGIN_PASSKEY':
      case 'LOGIN_FAILED':
      case 'PASSKEY_ADDED':
      case 'PASSKEY_REMOVED':
      case '2FA_DEVICE_ADDED':
      case '2FA_DEVICE_REMOVED':
      case '2FA_DISABLED':
      case 'ADMIN_RESET_2FA':
        return typeof details === 'string' && details ? details : (JSON.stringify(details) || action);
      case 'PANEL_USER_CREATED':
        return `Utworzono konto panelu: @${details?.username || target_id} (${details?.role || 'OPERATOR'}, ${details?.enabledCount ?? '?'}/${details?.totalCount ?? 17} uprawnień)`;
      case 'PANEL_USER_UPDATED': {
        const parts = [];
        if (details?.roleChanged) parts.push(`rola: ${details.role}`);
        if (details?.permissionsChanged) parts.push(`uprawnienia: ${details.enabledCount ?? '?'}/${details.totalCount ?? 17}`);
        if (details?.passwordChanged) parts.push('nowe hasło');
        return `Zaktualizowano konto panelu: @${details?.username || target_id}` + (parts.length ? ` (${parts.join(', ')})` : '');
      }
      case 'PANEL_USER_DELETED':
        return `Usunięto konto panelu: @${details?.username || target_id}`;
      default:
        if (typeof details === 'object' && Object.keys(details).length > 0) {
          return JSON.stringify(details);
        }
        return String(log.details || '—');
    }
  };

  return (
    <div>
      <div className="toolbar">
        <div>
          <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Dziennik Operacji i Zdarzeń</h3>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            Rejestr zmian konfiguracji, użytkowników, transponderów zbliżeniowych i operacji sterowania.
          </p>
        </div>
        <div className="action-panel-group">
          <button
            type="button"
            className="action-panel-btn"
            onClick={fetchLogs}
            disabled={loading}
            title="Odśwież dziennik operacji"
          >
            <RefreshIcon size={14} className={loading ? 'spin' : ''} />
            <span>Odśwież</span>
          </button>
        </div>
      </div>

      <div className="filter-bar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <div className="search-input-wrapper" style={{ position: 'relative', display: 'flex', alignItems: 'center', flex: '1 1 300px', maxWidth: '500px' }}>
          <span className="search-icon">
            <SearchIcon size={15} />
          </span>
          <input
            type="text"
            className="search-input"
            style={{ paddingRight: search ? '2rem' : undefined }}
            placeholder="Szukaj w audycie (akcja, użytkownik, karta 40/24/8,16, cel, data)..."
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
                right: '10px',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '2px 6px'
              }}
              title="Wyczyść filtr wyszukiwania"
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.85rem' }}>
          <span style={{ color: 'var(--text-dim)' }}>Na stronę:</span>
          <select
            className="select-filter"
            style={{ padding: '0.3rem 0.5rem', fontSize: '0.82rem' }}
            value={pageSize}
            onChange={e => {
              setPageSize(Number(e.target.value));
              setCurrentPage(1);
            }}
          >
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={250}>250</option>
            <option value={500}>500</option>
          </select>

          <span style={{ color: 'var(--text-dim)', marginLeft: '0.5rem' }}>
            Znaleziono: <strong>{filteredLogs.length}</strong>
          </span>
        </div>
      </div>

      {/* Kontener tabeli o zwiększonej wysokości, z zachowaniem nagłówków sticky i przewijania */}
      <div
        className="table-container"
        style={{
          width: '100%',
          minHeight: '620px',
          maxHeight: 'calc(100vh - 220px)',
          overflowY: 'auto',
          overflowX: 'auto',
          position: 'relative'
        }}
      >
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Data i Czas</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Szczegóły Operacji</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%', textAlign: 'center' }}>Status / Akcja</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Przejście / Cel</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Użytkownik</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }}>Grupa</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }} title="Format 40-bit dziesiętny Roger">Karta (40-bit)</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }} title="Format 24-bit dziesiętny z nadruku">Karta (24-bit)</th>
              <th style={{ whiteSpace: 'nowrap', width: '1%' }} title="Format 8,16-bit Wiegand (Facility,Card)">Karta (8,16)</th>
              {/* Pusta kolumna rozszerzająca się w poziomie */}
              <th style={{ width: '100%', padding: 0 }}></th>
              <th style={{ whiteSpace: 'nowrap', width: '1%', textAlign: 'center' }}>Wykonawca</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan="11" style={{ textAlign: 'center', padding: '3.5rem', color: 'var(--text-muted)' }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.5rem' }}>
                    <RefreshIcon size={32} className="spin" color="#38bdf8" />
                  </div>
                  <div>Ładowanie dziennika operacji i zdarzeń...</div>
                </td>
              </tr>
            ) : filteredLogs.length === 0 ? (
              <tr>
                <td colSpan="11" style={{ textAlign: 'center', padding: '3.5rem', color: 'var(--text-muted)' }}>
                  <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '0.5rem' }}>
                    <SearchIcon size={32} color="var(--text-dim)" />
                  </div>
                  <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text)' }}>
                    {search ? 'Brak operacji spełniających kryteria wyszukiwania.' : 'Brak zarejestrowanych operacji w bazie.'}
                  </div>
                  <div style={{ fontSize: '0.85rem', color: 'var(--text-dim)', marginTop: '0.3rem' }}>
                    {search ? 'Zmień wpisane hasło lub wyczyść pole wyszukiwarki.' : 'Wszelkie operacje w systemie będą rejestrowane w tym miejscu.'}
                  </div>
                </td>
              </tr>
            ) : (
              paginatedLogs.map(log => {
                const hasCard = Boolean(log.cardFormats.card40);
                const hasUser = Boolean(log.userName);

                return (
                  <tr key={log.id}>
                    {/* Data i Czas */}
                    <td style={{ fontFamily: 'monospace', fontSize: '0.8rem', whiteSpace: 'nowrap', width: '1%' }}>
                      {log.datePart && (
                        <span style={{ color: 'var(--text-dim)', marginRight: '0.4rem', whiteSpace: 'nowrap' }}>
                          {log.datePart}
                        </span>
                      )}
                      <strong>{log.timePart}</strong>
                    </td>

                    {/* Szczegóły Operacji */}
                    <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', whiteSpace: 'nowrap' }}>
                        <span>{getActionIcon(log.action)}</span>
                        <span style={{ fontWeight: 500, whiteSpace: 'nowrap', color: 'var(--text)' }}>
                          {getDetailsDescription(log)}
                        </span>
                      </div>
                    </td>

                    {/* Status / Akcja */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', width: '1%' }}>
                      {getActionBadge(log.action)}
                    </td>

                    {/* Przejście / Cel */}
                    <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                      {log.doorName ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap', fontWeight: 500 }}>
                          <DoorIcon size={13} color="#a78bfa" /> {log.doorName}
                        </span>
                      ) : log.target_id === 'ALL' ? (
                        <span style={{ color: '#38bdf8', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap' }}>
                          <DoorIcon size={13} color="#38bdf8" /> Wszystkie przejścia
                        </span>
                      ) : log.action?.startsWith('PANEL_USER_') && log.details?.username ? (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>@{log.details.username}</span>
                      ) : log.target_id && log.target_id !== '-' && !hasUser ? (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>{log.target_id}</span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                      )}
                    </td>

                    {/* Użytkownik */}
                    <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                      {hasUser ? (
                        <span
                          style={{
                            fontWeight: 600,
                            color: '#f8fafc',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.35rem',
                            whiteSpace: 'nowrap',
                            cursor: canViewUserHistory ? 'pointer' : 'default'
                          }}
                          onClick={() => {
                            if (!canViewUserHistory) return;
                            setSelectedHistoryTarget({
                              user: {
                                id: log.target_id && !isNaN(Number(log.target_id)) ? Number(log.target_id) : null,
                                name: log.userName,
                                card40: log.cardFormats.card40,
                                card24: log.cardFormats.card24,
                                card8_16: log.cardFormats.card8_16,
                                group: log.group
                              },
                              cardCode: log.cardFormats.card40
                            });
                          }}
                          title={canViewUserHistory ? 'Kliknij, aby otworzyć historię zdarzeń tego użytkownika' : undefined}
                        >
                          <UserIcon size={13} color="#38bdf8" />
                          <span style={{ textDecoration: canViewUserHistory ? 'underline' : 'none', textUnderlineOffset: '2px', textDecorationColor: 'rgba(56, 189, 248, 0.4)' }}>
                            {log.userName}
                          </span>
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                      )}
                    </td>

                    {/* Grupa */}
                    <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                      {log.group && log.group !== '-' ? (
                        <span className="badge badge-group" style={{ whiteSpace: 'nowrap' }}>
                          {log.group}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                      )}
                    </td>

                    {/* Karta 40-bit */}
                    <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                      {log.cardFormats.card40 ? (
                        <span
                          className="badge-card40"
                          style={{ whiteSpace: 'nowrap', cursor: canViewUserHistory ? 'pointer' : 'default' }}
                          onClick={() => {
                            if (!canViewUserHistory) return;
                            setSelectedHistoryTarget({
                              cardCode: log.cardFormats.card40,
                              user: {
                                id: log.target_id && !isNaN(Number(log.target_id)) ? Number(log.target_id) : null,
                                name: log.userName,
                                card40: log.cardFormats.card40,
                                card24: log.cardFormats.card24,
                                card8_16: log.cardFormats.card8_16,
                                group: log.group
                              }
                            });
                          }}
                          title={canViewUserHistory ? 'Format 40-bit dziesiętny Roger. Kliknij, aby zobaczyć historię użycia tej karty.' : 'Format 40-bit dziesiętny Roger'}
                        >
                          {log.cardFormats.card40}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                      )}
                    </td>

                    {/* Karta 24-bit */}
                    <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                      {log.cardFormats.card24 ? (
                        <span
                          className="badge-card24"
                          style={{ whiteSpace: 'nowrap', cursor: canViewUserHistory ? 'pointer' : 'default' }}
                          onClick={() => {
                            if (!canViewUserHistory) return;
                            setSelectedHistoryTarget({
                              cardCode: log.cardFormats.card40 || log.cardFormats.card24,
                              user: {
                                id: log.target_id && !isNaN(Number(log.target_id)) ? Number(log.target_id) : null,
                                name: log.userName,
                                card40: log.cardFormats.card40,
                                card24: log.cardFormats.card24,
                                card8_16: log.cardFormats.card8_16,
                                group: log.group
                              }
                            });
                          }}
                          title={canViewUserHistory ? 'Format 24-bit dziesiętny (nadruk). Kliknij, aby zobaczyć historię użycia.' : 'Format 24-bit dziesiętny (nadruk)'}
                        >
                          {log.cardFormats.card24}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                      )}
                    </td>

                    {/* Karta 8,16 */}
                    <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                      {log.cardFormats.card8_16 ? (
                        <span
                          className="badge-card8_16"
                          style={{ whiteSpace: 'nowrap', cursor: canViewUserHistory ? 'pointer' : 'default' }}
                          onClick={() => {
                            if (!canViewUserHistory) return;
                            setSelectedHistoryTarget({
                              cardCode: log.cardFormats.card40 || log.cardFormats.card24,
                              user: {
                                id: log.target_id && !isNaN(Number(log.target_id)) ? Number(log.target_id) : null,
                                name: log.userName,
                                card40: log.cardFormats.card40,
                                card24: log.cardFormats.card24,
                                card8_16: log.cardFormats.card8_16,
                                group: log.group
                              }
                            });
                          }}
                          title={canViewUserHistory ? 'Format 8,16 Wiegand (Facility,Card). Kliknij, aby zobaczyć historię użycia.' : 'Format 8,16 Wiegand (Facility,Card)'}
                        >
                          {log.cardFormats.card8_16}
                        </span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>—</span>
                      )}
                    </td>

                    {/* Pusta kolumna rozszerzająca się w poziomie */}
                    <td style={{ width: '100%', padding: 0 }}></td>

                    {/* Wykonawca */}
                    <td style={{ textAlign: 'center', whiteSpace: 'nowrap', width: '1%' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
                        <UserIcon size={12} color="#94a3b8" />
                        <span style={{ color: 'var(--text-dim)', fontWeight: 500 }}>
                          {log.performed_by || log.username || 'admin'}
                        </span>
                        {log.ip && (
                          <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', opacity: 0.75 }}>
                            ({log.ip})
                          </span>
                        )}
                        {(hasCard || hasUser) && canViewUserHistory && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => {
                              setSelectedHistoryTarget({
                                user: {
                                  id: log.target_id && !isNaN(Number(log.target_id)) ? Number(log.target_id) : null,
                                  name: log.userName,
                                  card40: log.cardFormats.card40,
                                  card24: log.cardFormats.card24,
                                  card8_16: log.cardFormats.card8_16,
                                  group: log.group
                                },
                                cardCode: log.cardFormats.card40
                              });
                            }}
                            title="Otwórz historię zdarzeń dla tej pozycji"
                            style={{
                              marginLeft: '0.4rem',
                              padding: '0.15rem 0.45rem',
                              fontSize: '0.72rem',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '0.25rem',
                              color: '#38bdf8',
                              borderColor: 'rgba(56, 189, 248, 0.3)'
                            }}
                          >
                            <HistoryIcon size={12} color="#38bdf8" /> Historia
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {filteredLogs.length > 0 && (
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
            Wyświetlanie: <strong>{paginatedLogs.length}</strong> z <strong>{filteredLogs.length}</strong> operacji (Strona {currentPage} z {totalPages})
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
              <span>Na stronę:</span>
              <select
                className="select-filter"
                style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem' }}
                value={pageSize}
                onChange={e => {
                  setPageSize(Number(e.target.value));
                  setCurrentPage(1);
                }}
              >
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={250}>250</option>
                <option value={500}>500</option>
              </select>
            </div>

            <div className="action-panel-group">
              <button
                type="button"
                className="action-panel-btn compact"
                disabled={currentPage <= 1 || loading}
                onClick={() => {
                  setCurrentPage(prev => Math.max(1, prev - 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <ChevronLeftIcon size={13} /> Poprzednia
              </button>

              <span className="action-panel-label" style={{ color: 'var(--text-main)' }}>
                {currentPage} / {totalPages}
              </span>

              <button
                type="button"
                className="action-panel-btn compact"
                disabled={currentPage >= totalPages || loading}
                onClick={() => {
                  setCurrentPage(prev => Math.min(totalPages, prev + 1));
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                Następna <ChevronRightIcon size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal historii użycia karty/użytkownika */}
      {selectedHistoryTarget && canViewUserHistory && (
        <UserHistoryModal
          user={selectedHistoryTarget.user}
          cardCode={selectedHistoryTarget.cardCode}
          canExport={canExportUsers}
          onClose={() => setSelectedHistoryTarget(null)}
        />
      )}
    </div>
  );
}
