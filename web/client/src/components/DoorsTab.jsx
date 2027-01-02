import React, { useState, useEffect } from 'react';
import { useConfirm } from './ConfirmContext.jsx';
import { authFetch } from '../utils/api.js';
import { printCleanReport } from '../utils/printReport.js';
import {
  DoorIcon,
  LockIcon,
  UnlockIcon,
  PulseIcon,
  ActivityIcon,
  PrinterIcon,
  RefreshIcon,
  ClockIcon,
  ShieldIcon,
  GearIcon,
  WarningIcon
} from './Icons.jsx';

const MODE_META = {
  normal: {
    key: 'normal',
    label: 'Normalny',
    badgeLabel: 'Tryb Normalny',
    badgeClass: 'badge-success',
    color: '#10b981',
    textColor: '#34d399',
    dotColor: '#34d399'
  },
  unlock: {
    key: 'unlock',
    label: 'Odblokowane',
    badgeLabel: 'Odblokowane',
    badgeClass: 'badge-warning',
    color: '#f59e0b',
    textColor: '#fbbf24',
    dotColor: '#fbbf24'
  },
  conditional_unlock: {
    key: 'conditional_unlock',
    label: 'War. Odblokowane',
    badgeLabel: 'War. Odblokowane',
    badgeClass: 'badge-info',
    color: '#0ea5e9',
    textColor: '#38bdf8',
    dotColor: '#38bdf8'
  },
  lock: {
    key: 'lock',
    label: 'Zablokowane',
    badgeLabel: 'Zablokowane',
    badgeClass: 'badge-danger',
    color: '#ef4444',
    textColor: '#f87171',
    dotColor: '#f87171'
  }
};

function detectDoorModeKey(modeText) {
  const s = String(modeText || '');
  if (/zablokowan/i.test(s)) return 'lock';
  if (/war.*odblokowan/i.test(s)) return 'conditional_unlock';
  if (/odblokowan/i.test(s)) return 'unlock';
  return 'normal';
}

function formatSensorStatus(door) {
  if (door.sensorEnabled === false) {
    return { text: 'Brak czujnika', muted: true, inverted: false, raw: door.doorStatus || '—' };
  }
  const raw = String(door.doorStatus || '').trim();
  if (!raw || raw === '-') {
    return { text: '—', muted: true, inverted: Boolean(door.sensorInverted), raw };
  }
  if (!door.sensorInverted) {
    return { text: raw, muted: false, inverted: false, raw };
  }
  let flipped = raw;
  if (/^otwart[eay]$/i.test(raw)) {
    flipped = raw.toLowerCase().endsWith('a') ? 'Zamknięta' : (raw.toLowerCase().endsWith('y') ? 'Zamknięty' : 'Zamknięte');
  } else if (/^zamkni[eę]t[eay]$/i.test(raw)) {
    flipped = raw.toLowerCase().endsWith('a') ? 'Otwarta' : (raw.toLowerCase().endsWith('y') ? 'Otwarty' : 'Otwarte');
  }
  return { text: flipped, muted: false, inverted: true, raw };
}

export default function DoorsTab({ isAdmin = false, canEdit = true, permissions = null }) {
  const canPulse = permissions ? Boolean(permissions.canPulse) : canEdit;
  const canChangeMode = permissions ? Boolean(permissions.canChangeMode) : canEdit;
  const canChangeEntireMode = permissions ? Boolean(permissions.canChangeEntireMode) : canEdit;
  const canTest = permissions ? Boolean(permissions.canTest) : canEdit;
  const canExport = permissions ? Boolean(permissions.canExport) : true;
  const isReadOnly = !canPulse && !canChangeMode && !canChangeEntireMode && !canTest;
  const { confirm } = useConfirm();
  const [doors, setDoors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionInProgress, setActionInProgress] = useState({});
  const [testResults, setTestResults] = useState({});
  const [testingAll, setTestingAll] = useState(false);
  const [testSummary, setTestSummary] = useState(null);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [openSettingsId, setOpenSettingsId] = useState(null);
  const [savingSettings, setSavingSettings] = useState({});
  const [globalBusy, setGlobalBusy] = useState(false);
  const [zones, setZones] = useState([]);
  const [zonesOpen, setZonesOpen] = useState(false);
  const [zoneBusy, setZoneBusy] = useState({});

  const fetchZones = async (forceRefresh = false) => {
    try {
      const res = await authFetch(forceRefresh ? '/api/zones?refresh=1' : '/api/zones');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) setZones(data);
      }
    } catch (_) {}
  };

  const handleZoneMode = async (zone, mode) => {
    const label = MODE_META[mode]?.label || mode;
    if (mode === 'unlock' || mode === 'lock') {
      const ok = await confirm({
        title: `Zmienić tryb strefy "${zone.name}"?`,
        message: `Czy na pewno chcesz ustawić tryb "${label}" dla całej strefy "${zone.name}"?`,
        confirmText: `Ustaw: ${label}`,
        cancelText: 'Anuluj',
        confirmType: 'danger'
      });
      if (!ok) return;
    }

    setZoneBusy(prev => ({ ...prev, [zone.id]: 'mode' }));
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch(`/api/zones/${zone.id}/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, zoneName: zone.name })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Błąd zmiany trybu strefy');
      setSuccessMsg(`Wysłano polecenie trybu "${label}" dla strefy ${zone.name}.`);
      setTimeout(fetchDoors, 500);
    } catch (err) {
      setError('Błąd zmiany trybu strefy: ' + err.message);
    } finally {
      setZoneBusy(prev => ({ ...prev, [zone.id]: null }));
    }
  };

  const handleZoneArm = async (zone, armed) => {
    if (!armed) {
      const ok = await confirm({
        title: `Rozbroić strefę "${zone.name}"?`,
        message: `Rozbrojenie wyłącza nadzór alarmowy dla kontrolerów w strefie "${zone.name}". Czy kontynuować?`,
        confirmText: 'Rozbrój strefę',
        cancelText: 'Anuluj',
        confirmType: 'danger'
      });
      if (!ok) return;
    }

    setZoneBusy(prev => ({ ...prev, [zone.id]: 'arm' }));
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch(`/api/zones/${zone.id}/arm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ armed, zoneName: zone.name })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Błąd sterowania uzbrojeniem strefy');
      setSuccessMsg(`Wysłano polecenie ${armed ? 'uzbrojenia' : 'rozbrojenia'} strefy ${zone.name}.`);
      setTimeout(fetchDoors, 500);
    } catch (err) {
      setError('Błąd sterowania uzbrojeniem strefy: ' + err.message);
    } finally {
      setZoneBusy(prev => ({ ...prev, [zone.id]: null }));
    }
  };

  const fetchDoors = async () => {
    try {
      const res = await authFetch('/api/doors');
      if (!res.ok) throw new Error('Błąd pobierania stanu drzwi');
      const data = await res.json();
      setDoors(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDoors();
    fetchZones(false);
    const interval = setInterval(fetchDoors, 3000);
    return () => clearInterval(interval);
  }, []);

  // Natywne impulsowe otwarcie drzwi (Controller_OpenDoor)
  const handlePulse = async (door) => {
    setActionInProgress(prev => ({ ...prev, [door.id]: 'pulse' }));
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch(`/api/doors/${door.id}/pulse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Błąd wysyłania komendy');
      }
      setTimeout(fetchDoors, 400);
    } catch (err) {
      setError('Błąd otwarcia drzwi: ' + err.message);
    } finally {
      setTimeout(() => {
        setActionInProgress(prev => ({ ...prev, [door.id]: null }));
        fetchDoors();
      }, 1500);
    }
  };

  // Uzbrojenie lub rozbrojenie pojedynczego kontrolera
  const handleToggleArm = async (door, targetArmed) => {
    if (!targetArmed) {
      const ok = await confirm({
        title: `Rozbroić kontroler "${door.name}"?`,
        message: 'Rozbrojenie wyłącza nadzór alarmowy tego kontrolera (zdarzenie [006]). Czy na pewno chcesz kontynuować?',
        confirmText: 'Rozbrój kontroler',
        cancelText: 'Anuluj',
        confirmType: 'danger'
      });
      if (!ok) return;
    }

    setActionInProgress(prev => ({ ...prev, [door.id]: 'arm' }));
    setError(null);
    setSuccessMsg(null);
    setDoors(prevDoors => prevDoors.map(d => (
      d.id === door.id ? { ...d, armedStatus: targetArmed ? 'Uzbrojony' : 'Rozbrojony' } : d
    )));

    try {
      const res = await authFetch(`/api/doors/${door.id}/arm`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ armed: targetArmed })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Błąd zmiany stanu uzbrojenia');
      }
      setTimeout(fetchDoors, 500);
    } catch (err) {
      setError('Błąd zmiany stanu uzbrojenia: ' + err.message);
      fetchDoors();
    } finally {
      setActionInProgress(prev => ({ ...prev, [door.id]: null }));
    }
  };

  // Kasowanie alarmu pojedynczego kontrolera
  const handleCancelAlarm = async (door) => {
    setActionInProgress(prev => ({ ...prev, [door.id]: 'alarm' }));
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch(`/api/doors/${door.id}/cancel-alarm`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Błąd kasowania alarmu');
      setSuccessMsg(`Wysłano komendę kasowania alarmu dla: ${door.name}.`);
      setTimeout(fetchDoors, 500);
    } catch (err) {
      setError('Błąd kasowania alarmu: ' + err.message);
    } finally {
      setActionInProgress(prev => ({ ...prev, [door.id]: null }));
    }
  };

  // Kasowanie wszystkich aktywnych alarmów w systemie
  const handleCancelAllAlarms = async () => {
    const ok = await confirm({
      title: 'Skasować wszystkie alarmy?',
      message: 'Czy na pewno chcesz wysłać polecenie skasowania wszystkich aktywnych alarmów w systemie PR Master?',
      confirmText: 'Kasuj wszystkie alarmy',
      cancelText: 'Anuluj',
      confirmType: 'warning'
    });
    if (!ok) return;

    setGlobalBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch('/api/doors/cancel-all-alarms', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Błąd kasowania alarmów');
      setSuccessMsg(body.message || 'Wysłano komendę skasowania wszystkich alarmów.');
      setTimeout(fetchDoors, 500);
    } catch (err) {
      setError('Błąd kasowania alarmów: ' + err.message);
    } finally {
      setGlobalBusy(false);
    }
  };

  // Synchronizacja zegarów wszystkich kontrolerów z PR Master (tylko ADMIN)
  const handleSyncClocks = async () => {
    const ok = await confirm({
      title: 'Zsynchronizować zegary kontrolerów?',
      message: 'Czas wszystkich kontrolerów RACS 4 zostanie zsynchronizowany z aktualnym czasem serwera PR Master.',
      confirmText: 'Synchronizuj zegary',
      cancelText: 'Anuluj',
      confirmType: 'info'
    });
    if (!ok) return;

    setGlobalBusy(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await authFetch('/api/system/sync-clocks', { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Błąd synchronizacji zegarów');
      setSuccessMsg(body.message || 'Zegary kontrolerów zostały zsynchronizowane.');
    } catch (err) {
      setError('Błąd synchronizacji zegarów: ' + err.message);
    } finally {
      setGlobalBusy(false);
    }
  };

  // Bezpośrednie ustawienie wybranego trybu
  const handleSetMode = async (door, targetMode) => {
    setActionInProgress(prev => ({ ...prev, [door.id]: 'mode' }));
    setError(null);

    const optimisticLabel = MODE_META[targetMode]?.label || 'Normalny';
    setDoors(prevDoors => prevDoors.map(d => (
      d.id === door.id ? { ...d, mode: optimisticLabel } : d
    )));

    try {
      const res = await authFetch(`/api/doors/${door.id}/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: targetMode })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Błąd zmiany trybu');
      }
      setTimeout(fetchDoors, 500);
    } catch (err) {
      setError('Błąd zmiany trybu: ' + err.message);
      fetchDoors();
    } finally {
      setActionInProgress(prev => ({ ...prev, [door.id]: null }));
    }
  };

  // Zapis ustawień czujnika dla konkretnych drzwi
  const handleSaveSensorSettings = async (door, patch) => {
    const nextEnabled = patch.sensorEnabled !== undefined ? patch.sensorEnabled : (door.sensorEnabled !== false);
    const nextInverted = patch.sensorInverted !== undefined ? patch.sensorInverted : Boolean(door.sensorInverted);

    setSavingSettings(prev => ({ ...prev, [door.id]: true }));
    setError(null);
    setDoors(prevDoors => prevDoors.map(d => (
      d.id === door.id ? { ...d, sensorEnabled: nextEnabled, sensorInverted: nextInverted } : d
    )));

    try {
      const res = await authFetch(`/api/doors/${door.id}/settings`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doorName: door.name || '',
          sensorEnabled: nextEnabled,
          sensorInverted: nextInverted
        })
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Błąd zapisu ustawień czujnika');
      }
    } catch (err) {
      setError('Błąd zapisu ustawień czujnika: ' + err.message);
      fetchDoors();
    } finally {
      setSavingSettings(prev => ({ ...prev, [door.id]: false }));
    }
  };

  // Globalne ustawienie trybu wszystkich przejść
  const handleEntireMode = async (mode) => {
    const dialogConfig = {
      unlock: {
        title: 'Odblokować wszystkie przejścia?',
        message: 'UWAGA: Czy na pewno chcesz ODBLOKOWAĆ NA STAŁE wszystkie drzwi w całym obiekcie? Kontrola dostępu zostanie wstrzymana.',
        confirmText: 'Odblokuj wszystkie drzwi',
        confirmType: 'danger'
      },
      lock: {
        title: 'Zablokować wszystkie przejścia?',
        message: 'UWAGA: Czy na pewno chcesz ZABLOKOWAĆ wszystkie drzwi w całym obiekcie? Nawet ważne karty dostępu będą ignorowane.',
        confirmText: 'Zablokuj wszystkie drzwi',
        confirmType: 'danger'
      },
      normal: {
        title: 'Przywrócić tryb normalny?',
        message: 'Czy na pewno chcesz przywrócić tryb NORMALNY (aktywną kontrolę dostępu kartami) dla wszystkich drzwi w obiekcie?',
        confirmText: 'Przywróć tryb normalny',
        confirmType: 'info'
      }
    }[mode];
    if (!dialogConfig) return;

    const ok = await confirm({
      ...dialogConfig,
      cancelText: 'Anuluj'
    });
    if (!ok) return;

    try {
      const res = await authFetch('/api/doors/entire-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode })
      });
      if (!res.ok) throw new Error('Błąd polecenia globalnego');
      await fetchDoors();
    } catch (err) {
      setError('Błąd: ' + err.message);
    }
  };

  // Test komunikacji z pojedynczym zamkiem
  const handleTestDoor = async (door) => {
    setActionInProgress(prev => ({ ...prev, [door.id]: 'test' }));
    try {
      const res = await authFetch(`/api/doors/${door.id}/test`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd testowania kontrolera');
      setTestResults(prev => ({ ...prev, [door.id]: data }));
      fetchDoors();
    } catch (err) {
      setTestResults(prev => ({
        ...prev,
        [door.id]: {
          success: false,
          doorId: door.id,
          commStatus: 'Błąd',
          message: err.message,
          responseTimeMs: null,
          timestamp: new Date().toISOString()
        }
      }));
      setError(`Błąd testu kontrolera #${door.id}: ${err.message}`);
    } finally {
      setActionInProgress(prev => ({ ...prev, [door.id]: null }));
    }
  };

  // Test komunikacji ze wszystkimi zamkami
  const handleTestAllDoors = async () => {
    setTestingAll(true);
    setTestSummary(null);
    try {
      const res = await authFetch('/api/doors/test-all', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd zbiorczego testu zamków');

      const newResults = {};
      data.results.forEach(r => {
        newResults[r.doorId] = r;
      });
      setTestResults(prev => ({ ...prev, ...newResults }));

      const validTimes = data.results.map(r => r.responseTimeMs).filter(t => typeof t === 'number');
      const avg = validTimes.length > 0
        ? Math.round(validTimes.reduce((a, b) => a + b, 0) / validTimes.length)
        : null;

      setTestSummary({
        total: data.total,
        successCount: data.successCount,
        failCount: data.failCount,
        avgTime: avg
      });
      fetchDoors();
    } catch (err) {
      setError(`Błąd testowania zamków: ${err.message}`);
    } finally {
      setTestingAll(false);
    }
  };

  // Wydruk zestawienia przejść (czarno na białym)
  const handlePrintDoors = () => {
    const columns = [
      { key: 'id', label: 'ID', style: 'width: 55px; text-align: center;', cellStyle: 'text-align: center; font-weight: bold;' },
      { key: 'name', label: 'Nazwa Przejścia', cellStyle: 'font-weight: 600;' },
      { key: 'group', label: 'Strefa / Grupa' },
      { key: 'mode', label: 'Bieżący Tryb' },
      { key: 'doorStatus', label: 'Stan Czujnika' },
      { key: 'armedStatus', label: 'Uzbrojenie' },
      { key: 'commStatus', label: 'Status Łączności' },
      { key: 'lastTest', label: 'Ostatnia Diagnostyka RS485' }
    ];

    const rows = doors.map(d => {
      const test = testResults[d.id];
      const modeKey = detectDoorModeKey(d.mode);
      const sensor = formatSensorStatus(d);
      return {
        id: `#${d.id}`,
        name: d.name,
        group: d.group || '—',
        mode: MODE_META[modeKey].label,
        doorStatus: sensor.inverted ? `${sensor.text} (odwr.)` : sensor.text,
        armedStatus: d.armedStatus || '—',
        commStatus: test ? (test.success ? `OK (${test.responseTimeMs} ms)` : 'BŁĄD KOMUNIKACJI') : (d.commStatus || '—'),
        lastTest: test ? `${new Date(test.timestamp).toLocaleTimeString()} - ${test.message || 'OK'}` : 'Brak testu w tej sesji'
      };
    });

    printCleanReport({
      title: 'Zestawienie Stanu Przejść i Kontrolerów Zamków',
      subtitle: 'System Kontroli Dostępu Roger PR Master',
      filters: [{ label: 'Liczba skonfigurowanych przejść', value: String(doors.length) }],
      totalCount: doors.length,
      columns,
      rows,
      orientation: 'landscape'
    });
  };

  return (
    <div>
      <div style={{ marginBottom: '0.85rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Sterowanie Przejściami i Zamkami</h3>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
              Bezpośrednia kontrola rygli elektromagnetycznych, diagnostyka łączności RS485 i trybów pracy kontrolerów.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.65rem', alignItems: 'center' }}>
            {isReadOnly && (
              <span className="badge badge-group" style={{ alignSelf: 'center', fontSize: '0.75rem' }}>
                Tylko podgląd
              </span>
            )}

            {/* Panel 1: Diagnostyka i raport */}
            <div className="action-panel-group">
              {canTest && (
                <button
                  type="button"
                  className="action-panel-btn"
                  onClick={handleTestAllDoors}
                  disabled={testingAll || loading}
                  title="Przetestuj łączność po magistrali RS485 ze wszystkimi zamkami"
                >
                  <ActivityIcon size={14} color="#38bdf8" />
                  <span>{testingAll ? 'Testowanie...' : 'Testuj wszystkie'}</span>
                </button>
              )}

              {canExport && (
                <button
                  type="button"
                  className="action-panel-btn"
                  onClick={handlePrintDoors}
                  disabled={doors.length === 0}
                  title="Wydrukuj czarno-białe zestawienie przejść i stanu kontrolerów"
                >
                  <PrinterIcon size={14} />
                  <span>Drukuj</span>
                </button>
              )}

              <button
                type="button"
                className="action-panel-btn"
                onClick={fetchDoors}
                disabled={loading}
                title="Odśwież stan przejść"
              >
                <RefreshIcon size={14} className={loading ? 'spin' : ''} />
                <span>Odśwież</span>
              </button>
            </div>

            {/* Panel 2: Globalne sterowanie trybem drzwi */}
            {(canChangeEntireMode || isAdmin) && (
              <div className="action-panel-group">
                {canChangeEntireMode && (
                  <>
                    <button
                      type="button"
                      className="action-panel-btn"
                      onClick={() => handleEntireMode('normal')}
                      disabled={globalBusy}
                      title="Przywróć wszystkie drzwi do normalnej kontroli dostępu"
                    >
                      <ShieldIcon size={14} />
                      <span>Wszystkie: Normalny</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn"
                      onClick={() => handleEntireMode('unlock')}
                      disabled={globalBusy}
                      title="Natychmiastowe odblokowanie wszystkich przejść"
                      style={{ color: '#fbbf24' }}
                    >
                      <UnlockIcon size={14} />
                      <span>Wszystkie: Odblokuj</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn danger"
                      onClick={() => handleEntireMode('lock')}
                      disabled={globalBusy}
                      title="Natychmiastowa blokada wszystkich przejść (ignoruje ważne karty)"
                    >
                      <LockIcon size={14} />
                      <span>Wszystkie: Zablokuj</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn"
                      onClick={handleCancelAllAlarms}
                      disabled={globalBusy}
                      title="Skasuj wszystkie aktywne alarmy w systemie"
                      style={{ color: '#f87171' }}
                    >
                      <WarningIcon size={14} />
                      <span>Kasuj alarmy</span>
                    </button>
                  </>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    className="action-panel-btn"
                    onClick={handleSyncClocks}
                    disabled={globalBusy}
                    title="Zsynchronizuj zegary wszystkich kontrolerów z czasem serwera PR Master (tylko Administrator)"
                    style={{ color: '#38bdf8' }}
                  >
                    <ClockIcon size={14} />
                    <span>Synchronizuj zegary</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {testSummary && (
        <div
          className={`alert-box ${testSummary.failCount === 0 ? 'success' : 'warning'}`}
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}
        >
          <div>
            <strong>Wynik testu komunikacji:</strong> Kontrolery odpowiadające: <strong>{testSummary.successCount}/{testSummary.total}</strong>.
            {testSummary.avgTime !== null && (
              <> Średni czas odpowiedzi magistrali RS485: <strong>{testSummary.avgTime} ms</strong>.</>
            )}
            {testSummary.failCount > 0 && (
              <span style={{ color: '#f87171', marginLeft: '0.5rem' }}>
                (Brak odpowiedzi z {testSummary.failCount} kontrolera/ów!)
              </span>
            )}
          </div>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => setTestSummary(null)}
            style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
          >
            Zamknij
          </button>
        </div>
      )}

      {error && <div className="alert-box error">{error}</div>}
      {successMsg && (
        <div
          className="alert-box success"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.85rem' }}
        >
          <span>{successMsg}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setSuccessMsg(null)}
            style={{ padding: '0.2rem 0.5rem', fontSize: '0.75rem' }}
          >
            Zamknij
          </button>
        </div>
      )}

      {zones.some(z => Array.isArray(z.readers) && z.readers.length > 1) && (
        <div style={{
          marginBottom: '0.85rem',
          background: 'rgba(15, 23, 42, 0.55)',
          border: '1px solid var(--border-panel)',
          borderRadius: '10px',
          overflow: 'hidden'
        }}>
          <button
            type="button"
            onClick={() => setZonesOpen(o => !o)}
            style={{
              width: '100%',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              padding: '0.6rem 0.9rem',
              background: 'transparent',
              border: 'none',
              color: 'var(--text-main)',
              cursor: 'pointer',
              fontSize: '0.85rem',
              fontWeight: 600
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <ShieldIcon size={14} color="#38bdf8" />
              Sterowanie strefami ({zones.filter(z => Array.isArray(z.readers) && z.readers.length > 0).length})
            </span>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
              {zonesOpen ? 'Zwiń' : 'Rozwiń'}
            </span>
          </button>

          {zonesOpen && (
            <div style={{
              padding: '0 0.9rem 0.85rem',
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: '0.6rem'
            }}>
              {zones.filter(z => Array.isArray(z.readers) && z.readers.length > 0).map(z => {
                const isBusy = Boolean(zoneBusy[z.id]);
                return (
                  <div
                    key={z.id}
                    style={{
                      padding: '0.6rem 0.75rem',
                      background: 'rgba(0,0,0,0.25)',
                      border: '1px solid rgba(148, 163, 184, 0.16)',
                      borderRadius: '8px',
                      fontSize: '0.8rem'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '0.5rem', marginBottom: '0.25rem' }}>
                      <strong style={{ color: '#e2e8f0' }}>{z.name}</strong>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>Strefa #{z.id}</span>
                    </div>
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.5rem' }}>
                      Czytniki: {z.readers.join(', ')}
                    </div>
                    {canChangeMode && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ fontSize: '0.72rem', padding: '0.22rem 0.45rem' }} disabled={isBusy} onClick={() => handleZoneMode(z, 'normal')}>Normalny</button>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ fontSize: '0.72rem', padding: '0.22rem 0.45rem', color: '#fbbf24' }} disabled={isBusy} onClick={() => handleZoneMode(z, 'unlock')}>Odblokuj</button>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ fontSize: '0.72rem', padding: '0.22rem 0.45rem', color: '#38bdf8' }} disabled={isBusy} onClick={() => handleZoneMode(z, 'conditional_unlock')}>War. Odblok.</button>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ fontSize: '0.72rem', padding: '0.22rem 0.45rem', color: '#f87171' }} disabled={isBusy} onClick={() => handleZoneMode(z, 'lock')}>Zablokuj</button>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ fontSize: '0.72rem', padding: '0.22rem 0.45rem', color: '#34d399' }} disabled={isBusy} onClick={() => handleZoneArm(z, true)}>Uzbrój</button>
                        <button type="button" className="btn btn-secondary btn-sm" style={{ fontSize: '0.72rem', padding: '0.22rem 0.45rem', color: '#fbbf24' }} disabled={isBusy} onClick={() => handleZoneArm(z, false)}>Rozbrój</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="doors-grid">
        {doors.map(d => {
          const modeKey = detectDoorModeKey(d.mode);
          const meta = MODE_META[modeKey];
          const sensor = formatSensorStatus(d);
          const isPulsing = actionInProgress[d.id] === 'pulse';
          const isChangingMode = actionInProgress[d.id] === 'mode';
          const isTestingThis = actionInProgress[d.id] === 'test';
          const isSettingsOpen = openSettingsId === d.id;
          const isSavingThis = Boolean(savingSettings[d.id]);
          const test = testResults[d.id];

          const renderModeButton = (targetKey, IconComponent, label) => {
            const isActive = modeKey === targetKey;
            const targetMeta = MODE_META[targetKey];
            return (
              <button
                key={targetKey}
                type="button"
                className={`btn btn-sm ${isActive ? 'btn-primary' : 'btn-secondary'}`}
                style={{
                  fontSize: '0.78rem',
                  padding: '0.38rem 0.45rem',
                  background: isActive ? targetMeta.color : undefined,
                  borderColor: isActive ? targetMeta.color : undefined,
                  color: isActive ? '#ffffff' : undefined,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.3rem',
                  whiteSpace: 'nowrap'
                }}
                onClick={() => handleSetMode(d, targetKey)}
                disabled={!canChangeMode || isChangingMode || isTestingThis || isActive}
                title={!canChangeMode ? 'Brak uprawnienia do zmiany trybu drzwi' : `Ustaw tryb: ${label}`}
              >
                <IconComponent size={13} /> {label}
              </button>
            );
          };

          return (
            <div key={d.id} className="door-card" style={{
              borderLeft: `4px solid ${meta.color}`
            }}>
              <div className="door-card-header">
                <div>
                  <div className="door-name" style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <DoorIcon size={17} color="#60a5fa" />
                    {d.name}
                  </div>
                  <div className="door-sub">
                    Kontroler #{d.id} {d.group ? `• ${d.group}` : ''}
                  </div>
                </div>

                <span className={`badge ${meta.badgeClass}`}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: meta.dotColor, display: 'inline-block' }} />
                  {meta.badgeLabel}
                </span>
              </div>

              <div style={{ background: 'rgba(0,0,0,0.25)', padding: '0.75rem', borderRadius: '8px', fontSize: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem', gap: '0.4rem' }}>
                  <span style={{ color: 'var(--text-dim)', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    Stan czujnika:
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => setOpenSettingsId(isSettingsOpen ? null : d.id)}
                        title="Konfiguracja czujnika drzwi (tylko Administrator)"
                        style={{
                          background: isSettingsOpen ? 'rgba(56, 189, 248, 0.18)' : 'transparent',
                          border: '1px solid transparent',
                          borderColor: isSettingsOpen ? 'rgba(56, 189, 248, 0.4)' : 'transparent',
                          borderRadius: '4px',
                          padding: '1px 3px',
                          cursor: 'pointer',
                          color: isSettingsOpen ? '#38bdf8' : 'var(--text-dim)',
                          display: 'inline-flex',
                          alignItems: 'center'
                        }}
                      >
                        <GearIcon size={12} />
                      </button>
                    )}
                  </span>
                  <span
                    style={{ fontWeight: 600, color: sensor.muted ? 'var(--text-muted)' : undefined }}
                    title={sensor.inverted ? `Wartość surowa z PR Master: ${sensor.raw}` : undefined}
                  >
                    {sensor.text}
                    {sensor.inverted && !sensor.muted && (
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 400, marginLeft: '0.3rem' }}>
                        (odwr.)
                      </span>
                    )}
                  </span>
                </div>

                {isSettingsOpen && isAdmin && (
                  <div style={{
                    margin: '0.45rem 0 0.5rem',
                    padding: '0.5rem 0.6rem',
                    background: 'rgba(15, 23, 42, 0.75)',
                    border: '1px solid rgba(148, 163, 184, 0.2)',
                    borderRadius: '6px',
                    fontSize: '0.78rem',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '0.35rem'
                  }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer', userSelect: 'none' }}>
                      <input
                        type="checkbox"
                        checked={d.sensorEnabled !== false}
                        disabled={isSavingThis}
                        onChange={(e) => handleSaveSensorSettings(d, { sensorEnabled: e.target.checked })}
                      />
                      <span>Czujnik drzwi obecny</span>
                    </label>
                    <label style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.45rem',
                      cursor: d.sensorEnabled === false ? 'not-allowed' : 'pointer',
                      opacity: d.sensorEnabled === false ? 0.5 : 1,
                      userSelect: 'none'
                    }}>
                      <input
                        type="checkbox"
                        checked={Boolean(d.sensorInverted)}
                        disabled={isSavingThis || d.sensorEnabled === false}
                        onChange={(e) => handleSaveSensorSettings(d, { sensorInverted: e.target.checked })}
                      />
                      <span>Odwróć logikę (Otwarte ↔ Zamknięte)</span>
                    </label>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.3rem' }}>
                  <span style={{ color: 'var(--text-dim)' }}>Bieżący tryb:</span>
                  <span style={{ fontWeight: 600, color: meta.textColor }}>
                    {d.mode || meta.label}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.3rem' }}>
                  <span style={{ color: 'var(--text-dim)' }}>Stan uzbrojenia:</span>
                  <span style={{
                    fontWeight: 600,
                    color: /rozbrojon/i.test(d.armedStatus || '')
                      ? '#fbbf24'
                      : (/uzbrojon/i.test(d.armedStatus || '') ? '#34d399' : 'var(--text-muted)')
                  }}>
                    {d.armedStatus || '—'}
                  </span>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-dim)' }}>Łączność:</span>
                  <span style={{
                    fontWeight: 600,
                    color: /^ok$/i.test(d.commStatus || '')
                      ? '#34d399'
                      : (d.commStatus ? '#f87171' : 'var(--text-muted)')
                  }}>
                    {d.commStatus || '—'}
                  </span>
                </div>

                {test && (
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginTop: '0.4rem',
                    paddingTop: '0.4rem',
                    borderTop: '1px solid rgba(255,255,255,0.08)',
                    fontSize: '0.8rem'
                  }}>
                    <span style={{ color: 'var(--text-dim)', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      <ActivityIcon size={12} color={test.success ? '#34d399' : '#f87171'} /> Łączność RS485:
                    </span>
                    <span style={{
                      fontWeight: 600,
                      color: test.success ? '#34d399' : '#f87171'
                    }}>
                      {test.success ? `OK (${test.responseTimeMs} ms)` : 'Brak odpowiedzi'}
                    </span>
                  </div>
                )}
              </div>

              {/* Bezpośredni wybór trybu pracy drzwi (pełen komplet 4 trybów PR Master) */}
              <div style={{ marginTop: '0.75rem' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginBottom: '0.4rem' }}>
                  Wybierz tryb pracy kontrolera:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem' }}>
                  {renderModeButton('normal', ShieldIcon, 'Normalny')}
                  {renderModeButton('unlock', UnlockIcon, 'Odblokowane')}
                  {renderModeButton('conditional_unlock', ClockIcon, 'War. Odblokowane')}
                  {renderModeButton('lock', LockIcon, 'Zablokowane')}
                </div>
              </div>

              {/* Natywne impulsowe otwarcie drzwi (Controller_OpenDoor) */}
              <div style={{ marginTop: '0.75rem' }}>
                <button
                  className="btn btn-pulse"
                  style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                  onClick={() => handlePulse(d)}
                  disabled={!canPulse || isPulsing || isChangingMode || isTestingThis}
                  title={!canPulse ? 'Brak uprawnienia do otwierania impulsowego' : 'Natywne zwolnienie zamka (Controller_OpenDoor — bez rozbrajania kontrolera)'}
                >
                  <PulseIcon size={14} />
                  {isPulsing ? 'Wysyłanie impulsu...' : 'Otwórz drzwi (impuls)'}
                </button>
              </div>

              {/* Uzbrajanie / rozbrajanie i kasowanie alarmu */}
              {canChangeMode && (() => {
                const isDisarmed = /rozbrojon/i.test(d.armedStatus || '');
                const hasAlarm = /alarm/i.test(d.alarmStatus || '');
                const isArming = actionInProgress[d.id] === 'arm';
                const isCancelingAlarm = actionInProgress[d.id] === 'alarm';
                return (
                  <div style={{ marginTop: '0.45rem', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem' }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.3rem',
                        fontSize: '0.78rem',
                        padding: '0.35rem 0.45rem',
                        color: isDisarmed ? '#34d399' : '#fbbf24',
                        borderColor: isDisarmed ? 'rgba(16, 185, 129, 0.35)' : undefined
                      }}
                      onClick={() => handleToggleArm(d, isDisarmed)}
                      disabled={isArming || isChangingMode || isTestingThis}
                      title={isDisarmed ? 'Uzbrój kontroler (Controller_SwitchToOFF)' : 'Rozbrój kontroler (Controller_SwitchToON)'}
                    >
                      <ShieldIcon size={13} />
                      {isArming ? 'Wysyłanie...' : (isDisarmed ? 'Uzbrój' : 'Rozbrój')}
                    </button>

                    <button
                      type="button"
                      className={`btn btn-sm ${hasAlarm ? 'btn-danger' : 'btn-secondary'}`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '0.3rem',
                        fontSize: '0.78rem',
                        padding: '0.35rem 0.45rem',
                        color: hasAlarm ? '#ffffff' : '#f87171',
                        borderColor: hasAlarm ? '#ef4444' : 'rgba(239, 68, 68, 0.3)'
                      }}
                      onClick={() => handleCancelAlarm(d)}
                      disabled={isCancelingAlarm || isChangingMode || isTestingThis}
                      title="Skasuj aktywny alarm kontrolera (Controller_CancelControllerAlarm)"
                    >
                      <WarningIcon size={13} />
                      {isCancelingAlarm ? 'Kasowanie...' : 'Kasuj alarm'}
                    </button>
                  </div>
                );
              })()}

              {/* Test komunikacji z zamkiem */}
              <div style={{ marginTop: '0.45rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{
                    width: '100%',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.35rem',
                    fontSize: '0.8rem',
                    padding: '0.35rem 0.5rem'
                  }}
                  onClick={() => handleTestDoor(d)}
                  disabled={!canTest || Boolean(actionInProgress[d.id]) || testingAll}
                  title={!canTest ? 'Brak uprawnienia do testowania kontrolerów' : 'Przetestuj łączność po magistrali RS485 z kontrolerem tego przejścia'}
                >
                  <ActivityIcon size={13} color="#38bdf8" />
                  {isTestingThis ? 'Testowanie łączności...' : 'Testuj połączenie'}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
