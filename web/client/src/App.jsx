import React, { useState, useEffect, useCallback, useRef } from 'react';
import UsersTab from './components/UsersTab.jsx';
import DoorsTab from './components/DoorsTab.jsx';
import LiveEventsTab from './components/LiveEventsTab.jsx';
import AuditTab from './components/AuditTab.jsx';
import Login from './components/Login.jsx';
import TwoFactorSetupModal from './components/TwoFactorSetupModal.jsx';
import UserManagerModal from './components/UserManagerModal.jsx';
import UserModal from './components/UserModal.jsx';
import UserHistoryModal from './components/UserHistoryModal.jsx';
import TransmissionModal from './components/TransmissionModal.jsx';
import ReaderDiagnosticModal from './components/ReaderDiagnosticModal.jsx';
import MyAccountModal from './components/MyAccountModal.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import PrMasterConfigModal from './components/PrMasterConfigModal.jsx';
import HeaderClock from './components/HeaderClock.jsx';
import { authFetch } from './utils/api.js';
import { hasPermission, hasAnyPermission } from './utils/permissions.js';
import {
  isDemoMode,
  setDemoMode,
  DEMO_CHANGED_EVENT,
  anonymizeCurrentUser,
  anonymizeSseEvent
} from './utils/demoMode.js';
import { getInitials, getAvatarColor } from './utils/avatarUtils.js';
import {
  UsersIcon,
  UserIcon,
  DoorIcon,
  LiveIcon,
  HistoryIcon,
  ShieldIcon,
  CardIcon,
  SettingsIcon,
  LogOutIcon,
  LockIcon
} from './components/Icons.jsx';

export default function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [demoMode, setDemoModeState] = useState(() => isDemoMode());

  useEffect(() => {
    const handleDemoChanged = (e) => {
      setDemoModeState(Boolean(e?.detail?.enabled ?? isDemoMode()));
    };
    window.addEventListener(DEMO_CHANGED_EVENT, handleDemoChanged);
    return () => window.removeEventListener(DEMO_CHANGED_EVENT, handleDemoChanged);
  }, []);

  const handleToggleDemoMode = useCallback((nextVal) => {
    const enabled = Boolean(nextVal);
    setDemoMode(enabled);
    setDemoModeState(enabled);
  }, []);

  const displayUser = currentUser
    ? (demoMode ? anonymizeCurrentUser(currentUser) : currentUser)
    : null;

  // Wyliczone uprawnienia zalogowanego użytkownika (egzekwowane także po stronie serwera)
  const canViewUsers = hasPermission(currentUser, 'users.view');
  const canCreateUsers = hasPermission(currentUser, 'users.create');
  const canEditUsers = hasPermission(currentUser, 'users.edit');
  const canDeleteUsers = hasPermission(currentUser, 'users.delete');
  const canViewUserHistory = hasPermission(currentUser, 'users.history');
  const canExportUsers = hasPermission(currentUser, 'users.export');

  const canViewDoors = hasPermission(currentUser, 'doors.view');
  const canPulseDoors = hasPermission(currentUser, 'doors.pulse');
  const canChangeDoorMode = hasPermission(currentUser, 'doors.mode');
  const canChangeEntireDoorMode = hasPermission(currentUser, 'doors.entire_mode');
  const canTestDoors = hasPermission(currentUser, 'doors.test');
  const canExportDoors = hasPermission(currentUser, 'doors.export');

  const canViewEvents = hasPermission(currentUser, 'events.view');
  const canViewEventsHistory = hasPermission(currentUser, 'events.history');
  const canExportEvents = hasPermission(currentUser, 'events.export');

  const canViewAudit = hasPermission(currentUser, 'audit.view');
  const canUseReader = hasPermission(currentUser, 'reader.use');
  const canAccessReaderBackend = hasAnyPermission(currentUser, ['reader.use', 'users.create', 'users.edit']);

  const availableTabs = [
    canViewUsers ? 'users' : null,
    canViewDoors ? 'doors' : null,
    canViewEvents ? 'live' : null,
    canViewAudit ? 'audit' : null
  ].filter(Boolean);

  // Pamiętanie aktywnej zakładki przy odświeżeniu strony
  const [activeTab, setActiveTab] = useState(() => {
    const saved = localStorage.getItem('roger_active_tab');
    return ['users', 'doors', 'live', 'audit'].includes(saved) ? saved : 'users';
  });

  useEffect(() => {
    if (!currentUser) return;
    if (availableTabs.length > 0 && !availableTabs.includes(activeTab)) {
      setActiveTab(availableTabs[0]);
    }
  }, [currentUser, activeTab, canViewUsers, canViewDoors, canViewEvents, canViewAudit]);

  useEffect(() => {
    if (activeTab) {
      localStorage.setItem('roger_active_tab', activeTab);
    }
  }, [activeTab]);

  const activeTabRef = useRef(activeTab);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  const [status, setStatus] = useState({ connected: false, ready: false });
  const [usbReaderStatus, setUsbReaderStatus] = useState({ connected: false });
  const [groups, setGroups] = useState([]);

  // Zdarzenia na żywo (SSE + bufor PR Master)
  const [liveEvents, setLiveEvents] = useState([]);
  const [unreadLiveCount, setUnreadLiveCount] = useState(0);

  // Modale
  const [is2FaModalOpen, setIs2FaModalOpen] = useState(false);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [isMyAccountOpen, setIsMyAccountOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isPrMasterConfigOpen, setIsPrMasterConfigOpen] = useState(false);
  const [editingRogerUser, setEditingRogerUser] = useState(null);
  const [historyModalTarget, setHistoryModalTarget] = useState(null);
  const [showReaderDiagnostic, setShowReaderDiagnostic] = useState(false);

  const handleCurrentUserUpdated = useCallback((patch) => {
    setCurrentUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem('roger_user', JSON.stringify(next));
      } catch (_) {}
      return next;
    });
  }, []);

  // Konsola transmisji PR Master (pływające, przesuwne okno z logami)
  const [transmission, setTransmission] = useState({
    isOpen: false,
    isMinimized: false,
    status: 'idle', // 'idle' | 'running' | 'success' | 'warning' | 'error'
    title: 'Transmisja do kontrolerów Roger PR Master',
    logs: []
  });

  // Wylogowanie (czyszczenie ciasteczka HttpOnly po stronie serwera)
  const handleLogout = useCallback(() => {
    fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    localStorage.removeItem('roger_token');
    localStorage.removeItem('roger_user');
    setCurrentUser(null);
  }, []);

  // Sprawdzenie sesji przy uruchomieniu (walidacja ciasteczka HttpOnly)
  useEffect(() => {
    const initAuth = async () => {
      // Usuń ewentualny stary token z localStorage po migracji do ciasteczka HttpOnly
      localStorage.removeItem('roger_token');

      try {
        const res = await fetch('/api/auth/me', { credentials: 'include' });
        if (res.ok) {
          const userData = await res.json();
          setCurrentUser(userData);
          localStorage.setItem('roger_user', JSON.stringify(userData));
        } else {
          localStorage.removeItem('roger_user');
          setCurrentUser(null);
        }
      } catch (err) {
        setCurrentUser(null);
      } finally {
        setIsAuthChecking(false);
      }
    };

    initAuth();

    // Nasłuchiwanie na zdarzenie wygaśnięcia sesji (401)
    window.addEventListener('roger_unauthorized', handleLogout);
    return () => window.removeEventListener('roger_unauthorized', handleLogout);
  }, [handleLogout]);

  const fetchRecentEvents = useCallback(async () => {
    if (!hasPermission(currentUser, 'events.view')) return;
    try {
      const res = await authFetch('/api/events/recent');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          setLiveEvents(data.filter(ev => ev.type !== 'DOOR_STATE' && ev.badge !== 'warning'));
        }
      }
    } catch (e) {
      console.error(e);
    }
  }, [currentUser]);

  const handleOpenRogerUser = useCallback(async (userId, userName, eventContext) => {
    if (userId) {
      if (!canEditUsers) return;
      setEditingRogerUser({ id: userId, name: userName });
      return;
    }
    if (userName && userName !== '-' && userName !== 'Użytkownik nieznany') {
      if (!canEditUsers) return;
      try {
        const res = await authFetch('/api/users');
        if (res.ok) {
          const list = await res.json();
          const found = list.find(u => u.name && u.name.toLowerCase().trim() === userName.toLowerCase().trim());
          if (found) {
            setEditingRogerUser(found);
            return;
          }
        }
      } catch (e) {}
    }
    // Nowy użytkownik / przypisanie nieznanej karty
    if (!canCreateUsers) return;
    setEditingRogerUser({
      id: -1,
      firstName: '',
      lastName: '',
      transponderCode: eventContext?.card40 || eventContext?.card24 || ''
    });
  }, [canEditUsers, canCreateUsers]);

  // Pobieranie statusu i grup po zalogowaniu (zgodnie z uprawnieniami konta)
  useEffect(() => {
    if (!currentUser) return;

    const checkStatus = async () => {
      try {
        const res = await authFetch('/api/status');
        if (res.ok) {
          const data = await res.json();
          setStatus(data);
        }
        if (canAccessReaderBackend) {
          const rRes = await authFetch('/api/reader/status');
          if (rRes.ok) {
            const rData = await rRes.json();
            setUsbReaderStatus(rData);
          }
        }
      } catch (e) {
        setStatus({ connected: false, ready: false });
      }
    };

    const fetchGroups = async () => {
      if (!canViewUsers && !canViewDoors) return;
      try {
        const res = await authFetch('/api/groups');
        if (res.ok) {
          const data = await res.json();
          setGroups(data);
        }
      } catch (e) {
        console.error(e);
      }
    };

    checkStatus();
    fetchGroups();
    if (canViewEvents) {
      fetchRecentEvents();
    }

    const interval = setInterval(checkStatus, 5000);
    return () => clearInterval(interval);
  }, [currentUser, fetchRecentEvents, demoMode, canAccessReaderBackend, canViewUsers, canViewDoors, canViewEvents]);

  // Globalne uchwyty do wywoływania konsoli transmisji z dowolnego komponentu
  useEffect(() => {
    window.startTransmissionConsole = (title, initialLog) => {
      setTransmission({
        isOpen: true,
        isMinimized: false,
        status: 'running',
        title: title || 'Transmisja do kontrolerów Roger PR Master',
        logs: initialLog ? [initialLog] : ['Inicjalizacja połączenia z centralą Roger PR Master...']
      });
    };

    window.finishTransmissionConsole = ({ success, hasWarnings, lines = [], log = '', error = null }) => {
      setTransmission(prev => {
        const newLogs = [...prev.logs];
        if (lines && lines.length > 0) {
          lines.forEach(l => {
            if (!newLogs.includes(l)) newLogs.push(l);
          });
        } else if (log) {
          log.split(/\r?\n/).forEach(l => {
            const trimmed = l.trim();
            if (trimmed && !newLogs.includes(trimmed)) newLogs.push(trimmed);
          });
        }
        if (error) {
          newLogs.push(`BŁĄD: ${error}`);
        }
        return {
          ...prev,
          isOpen: true,
          status: error ? 'error' : hasWarnings ? 'warning' : 'success',
          logs: newLogs
        };
      });
    };

    return () => {
      delete window.startTransmissionConsole;
      delete window.finishTransmissionConsole;
    };
  }, []);

  // SSE Stream zdarzeń PR Master (uwierzytelniony ciasteczkiem HttpOnly, bez restartu przy zmianie zakładki)
  useEffect(() => {
    if (!currentUser) return;

    const eventSource = new EventSource('/api/events', { withCredentials: true });
    eventSource.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        const payload = isDemoMode() ? anonymizeSseEvent(msg.type, msg.data) : msg.data;
        if (msg.type === 'status_change') {
          setStatus(prev => ({
            ...prev,
            host: payload.host !== undefined ? payload.host : prev.host,
            connected: payload.isConnected,
            ready: payload.isLoggedIn,
            tlsEnabled: payload.tlsEnabled !== undefined ? Boolean(payload.tlsEnabled) : prev.tlsEnabled,
            tlsProtocol: payload.tlsProtocol !== undefined ? payload.tlsProtocol : prev.tlsProtocol
          }));
        } else if (msg.type === 'transmission_progress') {
          setTransmission(prev => ({
            ...prev,
            isOpen: true,
            status: 'running',
            logs: [...prev.logs, payload.message]
          }));
        } else if (msg.type === 'transmission_log') {
          const report = payload;
          setTransmission(prev => {
            const newLogs = [...prev.logs];
            if (report.lines && report.lines.length > 0) {
              report.lines.forEach(l => {
                if (!newLogs.includes(l)) newLogs.push(l);
              });
            }
            return {
              ...prev,
              isOpen: true,
              status: report.hasWarnings ? 'warning' : 'success',
              logs: newLogs
            };
          });
          // Automatyczne odświeżenie danych po zakończeniu transmisji
          window.dispatchEvent(new CustomEvent('roger_users_updated'));
          fetchRecentEvents();
        } else if (msg.type === 'live_event') {
          const ev = payload;
          // Pokazuj tylko przejścia osób (ACCESS_GRANTED / ACCESS_DENIED)
          if (ev.type === 'DOOR_STATE' || ev.badge === 'warning') return;
          ev.receivedAt = Date.now();
          setLiveEvents(prev => {
            if (prev.some(p => p.id === ev.id || (p.doorName === ev.doorName && p.time === ev.time && p.description === ev.description))) return prev;
            const next = [ev, ...prev];
            return next;
          });
          setUnreadLiveCount(prev => (activeTabRef.current === 'live' ? 0 : prev + 1));
          window.dispatchEvent(new CustomEvent('roger_live_event', { detail: ev }));
        } else if (msg.type === 'usb_card_read') {
          window.dispatchEvent(new CustomEvent('roger_usb_card_read', { detail: payload }));
        } else if (msg.type === 'usb_reader_status') {
          setUsbReaderStatus(payload);
        }
      } catch (err) {}
    };

    return () => {
      eventSource.close();
    };
  }, [currentUser, fetchRecentEvents]);

  const handleLoginSuccess = (user) => {
    setCurrentUser(user);
  };

  // Ekran ładowania autoryzacji
  if (isAuthChecking) {
    return (
      <div className="auth-page">
        <div style={{ color: 'var(--text-muted)', fontSize: '1rem' }}>Ładowanie panelu...</div>
      </div>
    );
  }

  // Jeśli użytkownik nie jest zalogowany -> ekran logowania
  if (!currentUser) {
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  return (
    <div className="app-container">
      {/* Przyklejony górny pasek: nagłówek + główne zakładki */}
      <div className="app-top-sticky">
      {/* Górny pasek nawigacyjny */}
      <header className="app-header">
        <div className="header-left">
          <div className="brand-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect>
              <path d="M7 11V7a5 5 0 0 1 10 0v4"></path>
            </svg>
          </div>
          <div>
            <div className="brand-title">
              Roger Access Control
              <span className="brand-badge">RACS 4</span>
            </div>
            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
              Panel Zarządzania Użytkownikami i Przejściami
            </div>
          </div>

          <div className="header-clock-divider" />
          <HeaderClock />
        </div>

        <div className="header-right" style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          {/* Panel 1: Połączenia sprzętowe (PR Master | Czytnik USB RUD-2) */}
          <div className="action-panel-group">
            {currentUser.role === 'ADMIN' ? (
              <button
                type="button"
                className="action-panel-btn"
                onClick={() => setIsPrMasterConfigOpen(true)}
                title={`Kliknij, aby skonfigurować połączenie z Roger PR Master (${status.host || '—'}:${status.port || '64181'})${status.tlsEnabled ? ` • Szyfrowanie ${status.tlsProtocol || 'TLS'}` : ' • Nieszyfrowane TCP'}`}
              >
                <span className={`status-dot ${status.ready ? 'online' : 'offline'}`} style={{ width: '8px', height: '8px' }} />
                <span>{status.ready ? 'PR Master' : 'Brak PR Master'}</span>
                {status.tlsEnabled && status.ready && (
                  <LockIcon size={12} color="#34d399" />
                )}
                <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', fontWeight: 500 }}>
                  {status.host ? `${status.host}:${status.port || '64181'}` : 'konfiguruj'}
                </span>
              </button>
            ) : (
              <div
                className="action-panel-item"
                title={`Połączenie z centralą Roger PR Master: ${status.ready ? 'Połączono' : 'Rozłączono'} (${status.host || '—'}:${status.port || '64181'})${status.tlsEnabled ? ` • ${status.tlsProtocol || 'TLS'}` : ''}`}
              >
                <span className={`status-dot ${status.ready ? 'online' : 'offline'}`} style={{ width: '8px', height: '8px' }} />
                <span>{status.ready ? 'PR Master' : 'Brak PR Master'}</span>
                {status.tlsEnabled && status.ready && (
                  <LockIcon size={12} color="#34d399" />
                )}
                <span style={{ color: 'var(--text-dim)', fontSize: '0.72rem', fontWeight: 500 }}>
                  {status.host ? `${status.host}:${status.port || '64181'}` : 'nie skonfigurowano'}
                </span>
              </div>
            )}

            {canUseReader && (
              <button
                type="button"
                className="action-panel-btn"
                onClick={() => setShowReaderDiagnostic(true)}
                title="Otwórz diagnostykę czytnika USB RUD-2, testowanie kart i powiązanych użytkowników"
              >
                <span className={`status-dot ${usbReaderStatus?.connected ? 'online' : 'offline'}`} style={{ width: '8px', height: '8px' }} />
                <span>{usbReaderStatus?.connected ? 'Czytnik USB' : 'USB nieaktywny'}</span>
                <CardIcon size={14} color="var(--text-muted)" />
              </button>
            )}
          </div>

          {/* Panel 2: Administracja i bezpieczeństwo (Konta | Opcje | 2FA / Passkey) */}
          <div className="action-panel-group">
            {currentUser.role === 'ADMIN' && (
              <button
                type="button"
                className="action-panel-btn"
                onClick={() => setIsUserModalOpen(true)}
                title="Zarządzaj kontami operatorów i administratorów panelu"
              >
                <UsersIcon size={14} />
                <span>Konta</span>
              </button>
            )}

            {currentUser.role === 'ADMIN' && (
              <button
                type="button"
                className="action-panel-btn"
                onClick={() => setIsSettingsOpen(true)}
                title={demoMode ? 'Opcje programu (Tryb demo jest aktywny)' : 'Opcje programu, retencja bazy i diagnostyka serwera'}
                style={{ position: 'relative' }}
              >
                <SettingsIcon size={14} />
                <span>Opcje</span>
                {demoMode && (
                  <span
                    aria-label="Tryb demo aktywny"
                    style={{
                      width: '6px',
                      height: '6px',
                      borderRadius: '50%',
                      background: '#f59e0b',
                      display: 'inline-block',
                      flexShrink: 0
                    }}
                  />
                )}
              </button>
            )}

            <button
              type="button"
              className="action-panel-btn"
              onClick={() => setIs2FaModalOpen(true)}
              title="Konfiguracja uwierzytelniania dwuskładnikowego 2FA i kluczy Passkey"
            >
              <ShieldIcon size={14} />
              <span>2FA / Passkey</span>
            </button>
          </div>

          {/* Strefa profilu użytkownika */}
          <div className="header-profile-area">
            <button
              type="button"
              className="header-avatar-btn"
              onClick={() => setIsMyAccountOpen(true)}
              title="Kliknij, aby otworzyć Moje konto i zmienić awatar"
              style={{
                background: displayUser.avatar ? 'var(--bg-card-solid)' : getAvatarColor(displayUser.name || displayUser.username)
              }}
            >
              {displayUser.avatar ? (
                <img
                  src={displayUser.avatar}
                  alt={displayUser.name || displayUser.username}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                <span style={{ fontWeight: 700, fontSize: '0.9rem', color: '#ffffff' }}>
                  {getInitials(displayUser.name || displayUser.username)}
                </span>
              )}
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-main)', lineHeight: 1.2 }}>
                  {displayUser.name || displayUser.username}
                </span>
                <span
                  className={`badge ${currentUser.role === 'ADMIN' ? 'badge-warning' : 'badge-group'}`}
                  style={{ fontSize: '0.64rem', padding: '0.1rem 0.35rem', borderRadius: '4px' }}
                >
                  {currentUser.role}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button
                  type="button"
                  className="header-profile-link account"
                  onClick={() => setIsMyAccountOpen(true)}
                >
                  <UserIcon size={12} /> Moje konto
                </button>
                <span style={{ color: 'var(--border-panel)', fontSize: '0.7rem' }}>|</span>
                <button
                  type="button"
                  className="header-profile-link logout"
                  onClick={handleLogout}
                  title="Wyloguj się z panelu"
                >
                  <LogOutIcon size={12} /> Wyloguj
                </button>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Zakładki nawigacyjne */}
      {availableTabs.length > 0 && (
        <nav className="tabs-nav">
          {canViewUsers && (
            <button
              className={`tab-btn ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => setActiveTab('users')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <UsersIcon size={16} /> Użytkownicy & Karty
            </button>
          )}

          {canViewDoors && (
            <button
              className={`tab-btn ${activeTab === 'doors' ? 'active' : ''}`}
              onClick={() => setActiveTab('doors')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <DoorIcon size={16} /> Przejścia & Zamki
            </button>
          )}

          {canViewEvents && (
            <button
              className={`tab-btn ${activeTab === 'live' ? 'active' : ''}`}
              onClick={() => {
                setActiveTab('live');
                setUnreadLiveCount(0);
              }}
              style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <LiveIcon size={16} color={activeTab === 'live' ? '#38bdf8' : '#94a3b8'} /> Zdarzenia na żywo
              {unreadLiveCount > 0 && (
                <span
                  className="badge badge-danger"
                  style={{
                    marginLeft: '0.45rem',
                    padding: '0.15rem 0.45rem',
                    fontSize: '0.72rem',
                    borderRadius: '6px'
                  }}
                >
                  +{unreadLiveCount}
                </span>
              )}
            </button>
          )}

          {canViewAudit && (
            <button
              className={`tab-btn ${activeTab === 'audit' ? 'active' : ''}`}
              onClick={() => setActiveTab('audit')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
            >
              <HistoryIcon size={16} /> Dziennik Operacji
            </button>
          )}
        </nav>
      )}
      </div>

      {/* Główna treść */}
      <main className="main-content">
        {availableTabs.length === 0 ? (
          <div className="settings-card" style={{ maxWidth: '520px', margin: '3rem auto', textAlign: 'center', alignItems: 'center', padding: '2rem' }}>
            <LockIcon size={28} color="#f59e0b" />
            <h3 style={{ margin: '0.5rem 0 0.25rem', fontSize: '1.05rem', color: 'var(--text-main)' }}>
              Brak przypisanych sekcji
            </h3>
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-muted)' }}>
              To konto nie ma obecnie włączonego dostępu do żadnej zakładki panelu. Skontaktuj się z administratorem systemu.
            </p>
          </div>
        ) : (
          <>
            {activeTab === 'users' && canViewUsers && (
              <UsersTab
                key={`users-${demoMode ? 'demo' : 'real'}`}
                groups={groups}
                canEdit={canEditUsers}
                permissions={{
                  canCreate: canCreateUsers,
                  canEdit: canEditUsers,
                  canDelete: canDeleteUsers,
                  canViewHistory: canViewUserHistory,
                  canExport: canExportUsers,
                  canUseReader: canAccessReaderBackend
                }}
              />
            )}
            {activeTab === 'doors' && canViewDoors && (
              <DoorsTab
                key={`doors-${demoMode ? 'demo' : 'real'}`}
                isAdmin={currentUser?.role === 'ADMIN'}
                canEdit={canPulseDoors || canChangeDoorMode || canChangeEntireDoorMode || canTestDoors}
                permissions={{
                  canPulse: canPulseDoors,
                  canChangeMode: canChangeDoorMode,
                  canChangeEntireMode: canChangeEntireDoorMode,
                  canTest: canTestDoors,
                  canExport: canExportDoors
                }}
              />
            )}
            {activeTab === 'live' && canViewEvents && (
              <LiveEventsTab
                key={`live-${demoMode ? 'demo' : 'real'}`}
                events={liveEvents}
                isConnected={status.connected}
                onClearEvents={() => setLiveEvents([])}
                onOpenUser={(canEditUsers || canCreateUsers) ? handleOpenRogerUser : null}
                onOpenHistory={canViewUserHistory ? setHistoryModalTarget : null}
                permissions={{
                  canViewHistory: canViewEventsHistory,
                  canExport: canExportEvents,
                  canEditUsers,
                  canCreateUsers,
                  canViewUserHistory
                }}
              />
            )}
            {activeTab === 'audit' && canViewAudit && (
              <AuditTab
                key={`audit-${demoMode ? 'demo' : 'real'}`}
                permissions={{
                  canViewUserHistory,
                  canEditUsers,
                  canExportUsers
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Modale */}
      <MyAccountModal
        isOpen={isMyAccountOpen}
        currentUser={displayUser}
        onClose={() => setIsMyAccountOpen(false)}
        onUserUpdated={handleCurrentUserUpdated}
        onOpen2FA={() => {
          setIsMyAccountOpen(false);
          setIs2FaModalOpen(true);
        }}
      />

      {currentUser.role === 'ADMIN' && (
        <SettingsModal
          isOpen={isSettingsOpen}
          onClose={() => setIsSettingsOpen(false)}
          demoMode={demoMode}
          onToggleDemoMode={handleToggleDemoMode}
          onOpenPrMasterConfig={() => {
            setIsSettingsOpen(false);
            setIsPrMasterConfigOpen(true);
          }}
        />
      )}

      {currentUser.role === 'ADMIN' && (
        <PrMasterConfigModal
          isOpen={isPrMasterConfigOpen}
          onClose={() => setIsPrMasterConfigOpen(false)}
          onSaved={(cfg) => {
            if (cfg) {
              setStatus((prev) => ({
                ...prev,
                host: cfg.host,
                port: cfg.port,
                tlsEnabled: Boolean(cfg.tlsEnabled)
              }));
            }
          }}
        />
      )}

      <TwoFactorSetupModal
        isOpen={is2FaModalOpen}
        onClose={() => setIs2FaModalOpen(false)}
        onUpdated={() => {}}
      />

      {currentUser.role === 'ADMIN' && (
        <UserManagerModal
          isOpen={isUserModalOpen}
          onClose={() => setIsUserModalOpen(false)}
          currentUser={displayUser}
          onCurrentUserUpdated={handleCurrentUserUpdated}
        />
      )}

      {editingRogerUser && (
        <UserModal
          user={editingRogerUser}
          groups={groups}
          canDelete={canDeleteUsers}
          canEditUsers={canEditUsers}
          canUseReader={canAccessReaderBackend}
          canViewHistory={canViewUserHistory}
          canExportHistory={canExportUsers}
          onClose={() => setEditingRogerUser(null)}
          onSave={() => {
            setEditingRogerUser(null);
            fetchRecentEvents();
          }}
        />
      )}

      {/* Modal historii użycia karty / użytkownika */}
      {historyModalTarget && canViewUserHistory && (
        <UserHistoryModal
          user={historyModalTarget.user}
          cardCode={historyModalTarget.cardCode}
          canExport={canExportUsers}
          onClose={() => setHistoryModalTarget(null)}
          onEditUser={canEditUsers ? (user) => {
            setHistoryModalTarget(null);
            handleOpenRogerUser(user.id, user.name);
          } : null}
        />
      )}

      {/* Pływające okno konsoli transmisji PR Master */}
      <TransmissionModal
        isOpen={transmission.isOpen}
        isMinimized={transmission.isMinimized}
        onToggleMinimize={() => setTransmission(prev => ({ ...prev, isMinimized: !prev.isMinimized }))}
        onClose={() => setTransmission(prev => ({ ...prev, isOpen: false }))}
        title={transmission.title}
        status={transmission.status}
        logs={transmission.logs}
      />

      {/* Modal diagnostyki czytnika USB Roger RUD-2 */}
      {canUseReader && (
        <ReaderDiagnosticModal
          isOpen={showReaderDiagnostic}
          onClose={() => setShowReaderDiagnostic(false)}
          authFetch={authFetch}
          canEditUsers={canEditUsers}
          canCreateUsers={canCreateUsers}
          onEditUser={canEditUsers ? (user) => {
            setShowReaderDiagnostic(false);
            setEditingRogerUser(user);
          } : null}
          onCreateUserWithCard={canCreateUsers ? (card) => {
            setShowReaderDiagnostic(false);
            setEditingRogerUser({
              id: -1,
              firstName: '',
              lastName: '',
              transponderCode: card.card40 || card.hex || ''
            });
          } : null}
        />
      )}
    </div>
  );
}
