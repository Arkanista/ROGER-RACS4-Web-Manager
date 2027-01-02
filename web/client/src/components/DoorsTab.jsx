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
  RefreshIcon
} from './Icons.jsx';

export default function DoorsTab({ canEdit = true, permissions = null }) {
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
    const interval = setInterval(fetchDoors, 3000);
    return () => clearInterval(interval);
  }, []);

  // Otwarcie impulsowe rygla
  const handlePulse = async (door) => {
    setActionInProgress(prev => ({ ...prev, [door.id]: 'pulse' }));
    try {
      const res = await authFetch(`/api/doors/${door.id}/pulse`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ duration: 3500 })
      });
      if (!res.ok) throw new Error('Błąd wysyłania komendy');
      setTimeout(fetchDoors, 400);
    } catch (err) {
      setError('Błąd otwarcia rygla: ' + err.message);
    } finally {
      setTimeout(() => {
        setActionInProgress(prev => ({ ...prev, [door.id]: null }));
        fetchDoors();
      }, 3500);
    }
  };

  // Bezpośrednie ustawienie wybranego trybu
  const handleSetMode = async (door, targetMode) => {
    setActionInProgress(prev => ({ ...prev, [door.id]: 'mode' }));

    // Natychmiastowy update optymistyczny w UI
    setDoors(prevDoors => prevDoors.map(d => {
      if (d.id === door.id) {
        return {
          ...d,
          mode: targetMode === 'unlock' ? 'Odblokowane' : 'Normalny'
        };
      }
      return d;
    }));

    try {
      const res = await authFetch(`/api/doors/${door.id}/mode`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: targetMode })
      });
      if (!res.ok) throw new Error('Błąd zmiany trybu');
      setTimeout(fetchDoors, 500);
    } catch (err) {
      setError('Błąd zmiany trybu: ' + err.message);
      fetchDoors();
    } finally {
      setActionInProgress(prev => ({ ...prev, [door.id]: null }));
    }
  };

  // Globalne otwarcie / normalizacja
  const handleEntireMode = async (mode) => {
    const isUnlock = mode === 'unlock';
    const ok = await confirm({
      title: isUnlock ? 'Odblokować wszystkie przejścia?' : 'Przywrócić tryb normalny?',
      message: isUnlock
        ? 'UWAGA: Czy na pewno chcesz ODBLOKOWAĆ NA STAŁE wszystkie drzwi w całym obiekcie? Kontrola dostępu zostanie wstrzymana.'
        : 'Czy na pewno chcesz przywrócić tryb NORMALNY (aktywną kontrolę dostępu kartami) dla wszystkich drzwi w obiekcie?',
      confirmText: isUnlock ? 'Odblokuj wszystkie drzwi' : 'Przywróć tryb normalny',
      cancelText: 'Anuluj',
      confirmType: isUnlock ? 'danger' : 'info'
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
      { key: 'commStatus', label: 'Status Łączności' },
      { key: 'lastTest', label: 'Ostatnia Diagnostyka RS485' }
    ];

    const rows = doors.map(d => {
      const test = testResults[d.id];
      const isUnlocked = /odblokowan/i.test(d.mode || '');
      return {
        id: `#${d.id}`,
        name: d.name,
        group: d.group || '—',
        mode: isUnlocked ? 'Odblokowane' : (d.mode || 'Normalny'),
        doorStatus: d.doorStatus || 'OK',
        commStatus: test ? (test.success ? `OK (${test.responseTimeMs} ms)` : 'BŁĄD KOMUNIKACJI') : (d.commStatus || 'OK'),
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
            {canChangeEntireMode && (
              <div className="action-panel-group">
                <button
                  type="button"
                  className="action-panel-btn"
                  onClick={() => handleEntireMode('normal')}
                  title="Przywróć wszystkie drzwi do normalnej kontroli dostępu"
                >
                  <LockIcon size={14} />
                  <span>Wszystkie: Normalny</span>
                </button>
                <button
                  type="button"
                  className="action-panel-btn danger"
                  onClick={() => handleEntireMode('unlock')}
                  title="Natychmiastowe odblokowanie wszystkich przejść"
                >
                  <UnlockIcon size={14} />
                  <span>Wszystkie: Odblokuj</span>
                </button>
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

      <div className="doors-grid">
        {doors.map(d => {
          // Odporne na odmiany językowe wykrywanie stanu odblokowanego
          const isUnlocked = /odblokowan/i.test(d.mode || '');
          const isPulsing = actionInProgress[d.id] === 'pulse';
          const isChangingMode = actionInProgress[d.id] === 'mode';
          const isTestingThis = actionInProgress[d.id] === 'test';
          const test = testResults[d.id];

          return (
            <div key={d.id} className="door-card" style={{
              borderLeft: isUnlocked ? '4px solid #f59e0b' : '4px solid #10b981'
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

                {isUnlocked ? (
                  <span className="badge badge-warning">
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#fbbf24', display: 'inline-block' }} />
                    Odblokowane
                  </span>
                ) : (
                  <span className="badge badge-success">
                    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#34d399', display: 'inline-block' }} />
                    Tryb Normalny
                  </span>
                )}
              </div>

              <div style={{ background: 'rgba(0,0,0,0.25)', padding: '0.75rem', borderRadius: '8px', fontSize: '0.85rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.3rem' }}>
                  <span style={{ color: 'var(--text-dim)' }}>Stan czujnika:</span>
                  <span style={{ fontWeight: 600 }}>{d.doorStatus || 'OK'}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: 'var(--text-dim)' }}>Bieżący tryb:</span>
                  <span style={{ fontWeight: 600, color: isUnlocked ? '#fbbf24' : '#34d399' }}>
                    {d.mode || 'Normalny'}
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

              {/* Bezpośredni wybór trybu pracy drzwi */}
              <div style={{ marginTop: '0.75rem' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginBottom: '0.4rem' }}>
                  Wybierz tryb pracy kontrolera:
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.4rem' }}>
                  <button
                    type="button"
                    className={`btn btn-sm ${!isUnlocked ? 'btn-primary' : 'btn-secondary'}`}
                    style={{
                      fontSize: '0.8rem',
                      padding: '0.35rem 0.5rem',
                      background: !isUnlocked ? '#10b981' : undefined,
                      borderColor: !isUnlocked ? '#10b981' : undefined,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.3rem'
                    }}
                    onClick={() => handleSetMode(d, 'normal')}
                    disabled={!canChangeMode || isChangingMode || isTestingThis || !isUnlocked}
                    title={!canChangeMode ? 'Brak uprawnienia do zmiany trybu drzwi' : undefined}
                  >
                    <LockIcon size={13} /> Normalny
                  </button>

                  <button
                    type="button"
                    className={`btn btn-sm ${isUnlocked ? 'btn-danger' : 'btn-secondary'}`}
                    style={{
                      fontSize: '0.8rem',
                      padding: '0.35rem 0.5rem',
                      background: isUnlocked ? '#ef4444' : undefined,
                      borderColor: isUnlocked ? '#ef4444' : undefined,
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.3rem'
                    }}
                    onClick={() => handleSetMode(d, 'unlock')}
                    disabled={!canChangeMode || isChangingMode || isTestingThis || isUnlocked}
                    title={!canChangeMode ? 'Brak uprawnienia do zmiany trybu drzwi' : undefined}
                  >
                    <UnlockIcon size={13} /> Odblokowane
                  </button>
                </div>
              </div>

              {/* Impulsowe otwarcie rygla */}
              <div style={{ marginTop: '0.75rem' }}>
                <button
                  className="btn btn-pulse"
                  style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}
                  onClick={() => handlePulse(d)}
                  disabled={!canPulse || isPulsing || isChangingMode || isTestingThis}
                  title={!canPulse ? 'Brak uprawnienia do otwierania impulsowego' : undefined}
                >
                  <PulseIcon size={14} />
                  {isPulsing ? 'Zamek zwolniony (3.5s)...' : 'Otwórz na chwilę (3.5s)'}
                </button>
              </div>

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
