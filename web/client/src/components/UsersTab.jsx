import React, { useState, useEffect, useMemo, useCallback } from 'react';
import UserModal from './UserModal.jsx';
import UserHistoryModal from './UserHistoryModal.jsx';
import { useConfirm } from './ConfirmContext.jsx';
import { authFetch } from '../utils/api.js';
import { printCleanReport } from '../utils/printReport.js';
import { formatDate } from '../utils/dateUtils.js';
import {
  SearchIcon,
  RefreshIcon,
  PlusIcon,
  CardIcon,
  EditIcon,
  TrashIcon,
  HistoryIcon,
  SortAscIcon,
  SortDescIcon,
  SortBothIcon,
  PrinterIcon,
  NoteIcon,
  CloseIcon
} from './Icons.jsx';

export default function UsersTab({ groups = [], canEdit = true, permissions = null }) {
  const canCreate = permissions ? Boolean(permissions.canCreate) : canEdit;
  const canEditUsers = permissions ? Boolean(permissions.canEdit) : canEdit;
  const canDelete = permissions ? Boolean(permissions.canDelete) : canEdit;
  const canViewHistory = permissions ? Boolean(permissions.canViewHistory) : true;
  const canExport = permissions ? Boolean(permissions.canExport) : true;
  const canUseReader = permissions ? Boolean(permissions.canUseReader) : canEdit;
  const { confirm } = useConfirm();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');

  // Sortowanie tabeli - domyślnie alfabetycznie wg nazwiska
  const [sortField, setSortField] = useState('lastName');
  const [sortAsc, setSortAsc] = useState(true);

  // Modal edycji i historii
  const [modalOpen, setModalOpen] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [selectedHistoryUser, setSelectedHistoryUser] = useState(null);

  // Usuwanie
  const [deletingId, setDeletingId] = useState(null);

  const fetchUsers = useCallback(async (isSilent = false) => {
    if (!isSilent) setLoading(true);
    setError(null);
    try {
      const res = await authFetch('/api/users');
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Błąd pobierania użytkowników');
      }
      const data = await res.json();
      setUsers(data);
    } catch (err) {
      setError(err.message);
    } finally {
      if (!isSilent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers(false);
  }, [fetchUsers]);

  useEffect(() => {
    // Nasłuchiwanie na aktualizację użytkowników z modalu lub centrali PR Master
    // Wywołanie z isSilent = true zachowuje aktywny stan filtrów, wyszukiwania i pozycji przewijania
    const handleUpdate = () => fetchUsers(true);
    window.addEventListener('roger_users_updated', handleUpdate);
    return () => window.removeEventListener('roger_users_updated', handleUpdate);
  }, [fetchUsers]);

  // Obsługa kliknięcia w nagłówek do sortowania
  const handleSort = (field) => {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  };

  // Filtrowanie użytkowników w pamięci - natychmiastowe i odporne na edycje/dodawanie
  const filteredUsers = useMemo(() => {
    const q = (search || '').toLowerCase().trim();
    const grp = selectedGroup;

    if (!q && !grp) return users;

    return users.filter(u => {
      if (grp && (u.group || '') !== grp) return false;
      if (!q) return true;

      const nameMatch = (u.name || '').toLowerCase().includes(q);
      const idMatch = String(u.id).includes(q);
      const groupMatch = (u.group || '').toLowerCase().includes(q);
      const c40Match = (u.card40 || '').toLowerCase().includes(q);
      const c24Match = (u.card24 || '').toLowerCase().includes(q);
      const c8_16Match = (u.card8_16 || '').toLowerCase().includes(q);
      const evMatch = (u.evidence || '').toLowerCase().includes(q);
      const c1Match = (u.custom1 || '').toLowerCase().includes(q);
      const c2Match = (u.custom2 || '').toLowerCase().includes(q);
      const c3Match = (u.custom3 || '').toLowerCase().includes(q);
      const c4Match = (u.custom4 || '').toLowerCase().includes(q);
      const cardNumsMatch = Array.isArray(u.cardNumbers) && u.cardNumbers.some(c => (c || '').toLowerCase().includes(q));

      return nameMatch || idMatch || groupMatch || c40Match || c24Match || c8_16Match || evMatch || c1Match || c2Match || c3Match || c4Match || cardNumsMatch;
    });
  }, [users, search, selectedGroup]);

  // Posortowana lista przefiltrowanych użytkowników
  const sortedUsers = useMemo(() => {
    return [...filteredUsers].sort((a, b) => {
      if (sortField === 'lastName') {
        const lnA = (a.lastName || a.name || '').trim();
        const lnB = (b.lastName || b.name || '').trim();
        const cmpLn = lnA.localeCompare(lnB, 'pl', { numeric: true, sensitivity: 'base' });
        if (cmpLn !== 0) return sortAsc ? cmpLn : -cmpLn;

        const fnA = (a.firstName || '').trim();
        const fnB = (b.firstName || '').trim();
        const cmpFn = fnA.localeCompare(fnB, 'pl', { numeric: true, sensitivity: 'base' });
        if (cmpFn !== 0) return sortAsc ? cmpFn : -cmpFn;

        return sortAsc ? (a.id - b.id) : (b.id - a.id);
      }

      if (sortField === 'hasPin') {
        const valA = a.hasPin ? 1 : 0;
        const valB = b.hasPin ? 1 : 0;
        return sortAsc ? valA - valB : valB - valA;
      }

      if (sortField === 'lastActivity') {
        const valA = a.lastActivity?.timestamp || '';
        const valB = b.lastActivity?.timestamp || '';
        const cmp = valA.localeCompare(valB);
        return sortAsc ? cmp : -cmp;
      }

      let valA = a[sortField];
      let valB = b[sortField];

      if (valA === undefined || valA === null) valA = '';
      if (valB === undefined || valB === null) valB = '';

      if (typeof valA === 'string' && typeof valB === 'string') {
        const cmp = valA.localeCompare(valB, 'pl', { numeric: true, sensitivity: 'base' });
        return sortAsc ? cmp : -cmp;
      }

      if (valA < valB) return sortAsc ? -1 : 1;
      if (valA > valB) return sortAsc ? 1 : -1;
      return 0;
    });
  }, [filteredUsers, sortField, sortAsc]);

  const handleAdd = () => {
    setCurrentUser(null);
    setModalOpen(true);
  };

  const handleEdit = (user) => {
    setCurrentUser(user);
    setModalOpen(true);
  };

  const handleDelete = async (user) => {
    const ok = await confirm({
      title: 'Usunąć użytkownika?',
      message: `Czy na pewno chcesz bezpowrotnie usunąć użytkownika #${user.id} (${user.name}) z bazy kontrolera PR Master?`,
      confirmText: 'Usuń użytkownika',
      cancelText: 'Anuluj',
      confirmType: 'danger'
    });
    if (!ok) return;

    const actionTitle = `Usuwanie użytkownika #${user.id} (${user.name})`;
    if (window.startTransmissionConsole) {
      window.startTransmissionConsole(actionTitle, `Rozpoczęcie operacji: ${actionTitle}...`);
    }

    setDeletingId(user.id);
    try {
      const res = await authFetch(`/api/users/${user.id}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Błąd podczas usuwania użytkownika');
      }
      if (window.finishTransmissionConsole) {
        window.finishTransmissionConsole({
          success: true,
          hasWarnings: data.hasWarnings,
          lines: data.lines,
          log: data.log
        });
      }
      fetchUsers(true);
    } catch (err) {
      if (window.finishTransmissionConsole) {
        window.finishTransmissionConsole({
          success: false,
          error: err.message
        });
      }
    } finally {
      setDeletingId(null);
    }
  };

  const renderSortArrow = (field) => {
    if (sortField !== field) {
      return <SortBothIcon size={12} />;
    }
    return sortAsc ? <SortAscIcon size={12} color="#38bdf8" /> : <SortDescIcon size={12} color="#38bdf8" />;
  };

  // Czarno-biały wydruk tabeli użytkowników zgodnie z filtrami
  const handlePrint = () => {
    const columns = [
      { key: 'id', label: 'ID', width: '50px' },
      { key: 'name', label: 'Imię i Nazwisko', width: '160px' },
      { key: 'group', label: 'Grupa Dostępu', width: '110px' },
      { key: 'pin', label: 'PIN', width: '45px' },
      { key: 'card40', label: 'Karta (40-bit)' },
      { key: 'card24', label: 'Karta (24-bit)' },
      { key: 'card8_16', label: 'Karta (8,16)' },
      { key: 'lastActivity', label: 'Ostatnie użycie' },
      { key: 'status', label: 'Status' }
    ];

    const rows = sortedUsers.map(u => ({
      id: `#${u.id}`,
      name: u.name + (u.status === 'MASTER' ? ' (MASTER)' : ''),
      group: u.group || '—',
      pin: u.hasPin ? 'Tak' : 'Nie',
      card40: u.card40 || 'Brak karty',
      card24: u.card24 || '—',
      card8_16: u.card8_16 || '—',
      lastActivity: u.lastActivity ? `${formatDate(u.lastActivity.date || u.lastActivity.timestamp)} ${u.lastActivity.time || ''} (${u.lastActivity.doorName || ''})`.trim() : '—',
      status: u.active ? 'Aktywna' : 'Zablokowana'
    }));

    const filters = [];
    if (selectedGroup) filters.push({ label: 'Grupa', value: selectedGroup });
    if (search.trim()) filters.push({ label: 'Wyszukiwanie', value: search.trim() });
    if (filters.length === 0) filters.push({ label: 'Filtr', value: 'Wszystkie grupy i użytkownicy' });

    printCleanReport({
      title: 'Tabela Użytkowników i Kart Kontroli Dostępu',
      subtitle: 'System Roger PR Master',
      filters,
      totalCount: rows.length,
      columns,
      rows,
      orientation: 'landscape'
    });
  };

  return (
    <div>
      <div className="toolbar">
        <div className="search-input-wrapper" style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <span className="search-icon">
            <SearchIcon size={15} />
          </span>
          <input
            type="text"
            className="search-input"
            placeholder="Szukaj po nazwisku, ID, karcie, notatkach lub grupie..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ paddingRight: search ? '2rem' : undefined }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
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
                padding: '4px',
                borderRadius: '50%'
              }}
              title="Wyczyść filtr wyszukiwania"
            >
              <CloseIcon size={12} />
            </button>
          )}
        </div>

        <div className="toolbar-actions">
          <select
            className="select-filter"
            value={selectedGroup}
            onChange={e => setSelectedGroup(e.target.value)}
          >
            <option value="">Wszystkie grupy ({groups.length})</option>
            {groups.map(g => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>

          <div className="action-panel-group">
            {canExport && (
              <button
                type="button"
                className="action-panel-btn"
                onClick={handlePrint}
                disabled={sortedUsers.length === 0}
                title="Drukuj czarno-białą tabelę użytkowników (wszystkie pozycje pasujące do filtrów)"
              >
                <PrinterIcon size={14} />
                <span>Drukuj tabelę</span>
              </button>
            )}

            <button
              type="button"
              className="action-panel-btn"
              onClick={fetchUsers}
              title="Odśwież listę użytkowników"
            >
              <RefreshIcon size={14} className={loading ? 'spin' : ''} />
              <span>Odśwież</span>
            </button>
          </div>

          {canCreate && (
            <button className="btn btn-primary" onClick={handleAdd} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <PlusIcon size={14} /> Dodaj Użytkownika / Kartę
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert-box error">{error}</div>}

      <div className="table-container">
        <table className="data-table">
          <thead>
            <tr>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('id')}>
                ID {renderSortArrow('id')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('name')}>
                Imię i Nazwisko {renderSortArrow('name')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('group')}>
                Grupa Dostępu {renderSortArrow('group')}
              </th>
              <th style={{ width: '1%', textAlign: 'center', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('hasPin')}>
                PIN {renderSortArrow('hasPin')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('card40')} title="Format 40-bit dziesiętny Roger">
                Karta (40-bit) {renderSortArrow('card40')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('card24')} title="Format 24-bit dziesiętny z nadruku">
                Karta (24-bit) {renderSortArrow('card24')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('card8_16')} title="Format 8,16-bit Wiegand (Facility,Card)">
                Karta (8,16-bit) {renderSortArrow('card8_16')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('lastActivity')}>
                Ostatnie użycie {renderSortArrow('lastActivity')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('active')}>
                Status {renderSortArrow('active')}
              </th>
              <th style={{ width: '1%', whiteSpace: 'nowrap', cursor: 'pointer', userSelect: 'none' }} onClick={() => handleSort('validUntil')}>
                Ważność {renderSortArrow('validUntil')}
              </th>
              {/* Pusta kolumna rozszerzająca się w celu wypełnienia miejsca w poziomie */}
              <th style={{ width: '100%', padding: 0 }}></th>
              <th style={{ width: '1%', textAlign: 'right', whiteSpace: 'nowrap' }}>Akcje</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={12} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                  Ładowanie bazy użytkowników i kart PR Master...
                </td>
              </tr>
            ) : sortedUsers.length === 0 ? (
              <tr>
                <td colSpan={12} style={{ textAlign: 'center', padding: '2.5rem', color: 'var(--text-muted)' }}>
                  Brak użytkowników spełniających kryteria.
                </td>
              </tr>
            ) : (
              sortedUsers.map(u => (
                <tr key={u.id + '_' + u.name}>
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}><strong>#{u.id}</strong></td>
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', whiteSpace: 'nowrap' }}>
                        <span style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>{u.name}</span>
                        {u.status === 'MASTER' && (
                          <span className="badge badge-warning" style={{ fontSize: '0.65rem', whiteSpace: 'nowrap' }}>MASTER</span>
                        )}
                        {u.evidence && (
                          <span className="badge" style={{ fontSize: '0.68rem', padding: '0.1rem 0.35rem', background: 'rgba(255,255,255,0.06)', color: 'var(--text-muted)', whiteSpace: 'nowrap' }} title={`Nr ewidencyjny: ${u.evidence}`}>
                            {u.evidence}
                          </span>
                        )}
                      </div>
                      {(u.custom1 || u.custom2 || u.custom3) && (
                        <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginTop: '0.15rem', display: 'flex', alignItems: 'center', gap: '0.35rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '300px' }} title={[u.custom2, u.custom1, u.custom3].filter(Boolean).join(' • ')}>
                          {u.custom1 && <NoteIcon size={11} color="#f59e0b" style={{ flexShrink: 0 }} />}
                          <span style={{ whiteSpace: 'nowrap' }}>{[u.custom2, u.custom1, u.custom3].filter(Boolean).join(' • ')}</span>
                        </div>
                      )}
                    </div>
                  </td>
                  {/* Grupa Dostępu bezpośrednio po prawej stronie Imię i Nazwisko */}
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                    <span className="badge badge-group" style={{ whiteSpace: 'nowrap' }}>{u.group || 'Bez grupy'}</span>
                  </td>
                  {/* Kolumna PIN (tak/nie) */}
                  <td style={{ textAlign: 'center', whiteSpace: 'nowrap', width: '1%' }}>
                    {u.hasPin ? (
                      <span className="badge badge-success" style={{ padding: '0.15rem 0.5rem', fontSize: '0.75rem', fontWeight: 600, whiteSpace: 'nowrap' }}>
                        Tak
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem', opacity: 0.5, whiteSpace: 'nowrap' }}>
                        Nie
                      </span>
                    )}
                  </td>
                  {/* Kolumna: Postać 40-bit (Roger) */}
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                    {u.card40 ? (
                      <span
                        className="badge-card40"
                        style={{ whiteSpace: 'nowrap', cursor: canViewHistory ? 'pointer' : 'default' }}
                        onClick={() => canViewHistory && setSelectedHistoryUser(u)}
                        title={canViewHistory ? 'Kliknij, aby otworzyć historię użycia karty' : undefined}
                      >
                        <CardIcon size={12} color="#38bdf8" /> {u.card40}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-dim)', fontSize: '0.78rem', fontStyle: 'italic', opacity: 0.75, whiteSpace: 'nowrap' }}>
                        Brak karty
                      </span>
                    )}
                  </td>
                  {/* Kolumna: Postać 24-bit (dziesiętna) */}
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                    {u.card24 ? (
                      <span
                        className="badge-card24"
                        style={{ whiteSpace: 'nowrap', cursor: canViewHistory ? 'pointer' : 'default' }}
                        onClick={() => canViewHistory && setSelectedHistoryUser(u)}
                        title={canViewHistory ? 'Kliknij, aby otworzyć historię użycia karty' : undefined}
                      >
                        {u.card24}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem', opacity: 0.4, whiteSpace: 'nowrap' }}>—</span>
                    )}
                  </td>
                  {/* Kolumna: Postać 8,16-bit (Wiegand) */}
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                    {u.card8_16 ? (
                      <span
                        className="badge-card8_16"
                        style={{ whiteSpace: 'nowrap', cursor: canViewHistory ? 'pointer' : 'default' }}
                        onClick={() => canViewHistory && setSelectedHistoryUser(u)}
                        title={canViewHistory ? 'Kliknij, aby otworzyć historię użycia karty' : undefined}
                      >
                        {u.card8_16}
                      </span>
                    ) : (
                      <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem', opacity: 0.4, whiteSpace: 'nowrap' }}>—</span>
                    )}
                  </td>
                  {/* Kolumna: Ostatnie użycie */}
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                    {u.lastActivity ? (
                      <div
                        onClick={() => canViewHistory && setSelectedHistoryUser(u)}
                        style={{ display: 'flex', flexDirection: 'column', fontSize: '0.8rem', cursor: canViewHistory ? 'pointer' : 'default' }}
                        title={canViewHistory ? 'Kliknij, aby otworzyć pełną historię użycia dla tej osoby' : undefined}
                      >
                        <span style={{ fontWeight: 600, color: '#38bdf8', whiteSpace: 'nowrap', textDecoration: canViewHistory ? 'underline' : 'none', textUnderlineOffset: '2px' }}>
                          {formatDate(u.lastActivity.date || u.lastActivity.timestamp)} {u.lastActivity.time || ''}
                        </span>
                        {u.lastActivity.doorName && (
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '140px' }} title={`${u.lastActivity.doorName} - ${u.lastActivity.description || ''}`}>
                            {u.lastActivity.doorName}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem', opacity: 0.4, whiteSpace: 'nowrap' }}>—</span>
                    )}
                  </td>
                  <td style={{ whiteSpace: 'nowrap', width: '1%' }}>
                    {u.active ? (
                      <span className="badge badge-success" style={{ whiteSpace: 'nowrap' }}>
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#34d399', display: 'inline-block' }} />
                        Aktywna
                      </span>
                    ) : (
                      <span className="badge badge-danger" style={{ whiteSpace: 'nowrap' }}>
                        <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#f87171', display: 'inline-block' }} />
                        Zablokowana
                      </span>
                    )}
                  </td>
                  <td style={{ color: 'var(--text-dim)', fontSize: '0.85rem', whiteSpace: 'nowrap', width: '1%' }}>
                    {u.validUntil ? u.validUntil.slice(0, 10) : 'Bezterminowo'}
                  </td>
                  {/* Pusta kolumna rozszerzająca się w poziomie */}
                  <td style={{ width: '100%', padding: 0 }}></td>
                  <td style={{ textAlign: 'right', whiteSpace: 'nowrap', width: '1%' }}>
                    <div style={{ display: 'inline-flex', gap: '0.4rem', whiteSpace: 'nowrap' }}>
                      {canViewHistory && (
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}
                          onClick={() => setSelectedHistoryUser(u)}
                          title="Zobacz historię użycia karty i wejść użytkownika"
                        >
                          <HistoryIcon size={13} color="#38bdf8" /> Historia
                        </button>
                      )}
                      {canEditUsers && (
                        <button
                          className="btn btn-secondary btn-sm"
                          style={{ whiteSpace: 'nowrap' }}
                          onClick={() => handleEdit(u)}
                          title="Edytuj dane, kartę i PIN"
                        >
                          <EditIcon size={13} /> Edytuj
                        </button>
                      )}
                      {canDelete && (
                        <button
                          className="btn btn-danger btn-sm"
                          style={{ whiteSpace: 'nowrap' }}
                          onClick={() => handleDelete(u)}
                          disabled={deletingId === u.id}
                          title="Usuń użytkownika"
                        >
                          {deletingId === u.id ? '...' : <TrashIcon size={13} />}
                        </button>
                      )}
                      {!canViewHistory && !canEditUsers && !canDelete && (
                        <span style={{ color: 'var(--text-dim)', fontSize: '0.78rem' }}>—</span>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div style={{ marginTop: '0.75rem', fontSize: '0.8rem', color: 'var(--text-dim)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
        <span>
          {search || selectedGroup ? (
            <>
              Pokazano: <strong style={{ color: 'var(--text-primary)' }}>{sortedUsers.length}</strong> z {users.length} użytkowników
              <span style={{ marginLeft: '0.4rem', color: '#38bdf8' }}>(filtr aktywny)</span>
              <button
                type="button"
                onClick={() => { setSearch(''); setSelectedGroup(''); }}
                style={{
                  marginLeft: '0.65rem',
                  background: 'none',
                  border: 'none',
                  color: '#94a3b8',
                  textDecoration: 'underline',
                  cursor: 'pointer',
                  fontSize: '0.78rem'
                }}
              >
                Pokaż wszystkich
              </button>
            </>
          ) : (
            <>Łącznie w bazie: <strong style={{ color: 'var(--text-primary)' }}>{users.length}</strong> użytkowników</>
          )}
        </span>
        <span>Kliknij w dowolny nagłówek tabeli, aby posortować rosnąco / malejąco</span>
      </div>

      {modalOpen && (
        <UserModal
          user={currentUser}
          groups={groups}
          canDelete={canDelete}
          canEditUsers={canEditUsers}
          canUseReader={canUseReader}
          canViewHistory={canViewHistory}
          canExportHistory={canExport}
          onClose={() => setModalOpen(false)}
          onSave={() => {
            setModalOpen(false);
            fetchUsers(true);
          }}
          onSwitchUser={(u) => setCurrentUser(u)}
        />
      )}

      {selectedHistoryUser && canViewHistory && (
        <UserHistoryModal
          user={selectedHistoryUser}
          canExport={canExport}
          onClose={() => setSelectedHistoryUser(null)}
          onEditUser={canEditUsers ? (u) => {
            setSelectedHistoryUser(null);
            handleEdit(u);
          } : null}
        />
      )}
    </div>
  );
}
