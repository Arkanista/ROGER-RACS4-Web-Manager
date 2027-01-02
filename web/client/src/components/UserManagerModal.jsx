import React, { useState, useEffect, useRef } from 'react';
import ConfirmModal from './ConfirmModal.jsx';
import AvatarPreviewModal from './AvatarPreviewModal.jsx';
import PermissionsEditor from './PermissionsEditor.jsx';
import { authFetch } from '../utils/api.js';
import {
  getDefaultPermissionsForRole,
  normalizePermissions,
  summarizePermissions
} from '../utils/permissions.js';
import { formatDateTime } from '../utils/dateUtils.js';
import {
  generateRandomAvatarUrl,
  uploadAvatarImage,
  getInitials,
  getAvatarColor
} from '../utils/avatarUtils.js';
import {
  UsersIcon,
  CloseIcon,
  CameraIcon,
  ShuffleIcon,
  TrashIcon,
  EditIcon,
  PlusIcon,
  ShieldIcon,
  CheckIcon,
  ErrorIcon
} from './Icons.jsx';

export default function UserManagerModal({ isOpen, onClose, currentUser, onCurrentUserUpdated }) {
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [previewTarget, setPreviewTarget] = useState(null);

  const newAvatarInputRef = useRef(null);
  const editAvatarInputRef = useRef(null);

  // Stan formularza nowego użytkownika
  const [showAddForm, setShowAddForm] = useState(false);
  const [newUser, setNewUser] = useState({
    username: '',
    password: '',
    name: '',
    role: 'OPERATOR',
    avatar: null,
    permissions: getDefaultPermissionsForRole('OPERATOR')
  });

  // Stan edycji użytkownika
  const [editingUser, setEditingUser] = useState(null);
  const [editFormData, setEditFormData] = useState({
    name: '',
    role: 'OPERATOR',
    password: '',
    avatar: null,
    permissions: getDefaultPermissionsForRole('OPERATOR')
  });

  // Stan modali potwierdzenia
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [reset2FaTarget, setReset2FaTarget] = useState(null);

  // Pobranie danych aktualnie zalogowanego użytkownika
  const storedUserStr = typeof window !== 'undefined' ? localStorage.getItem('roger_user') : null;
  let activeUser = currentUser;
  if (!activeUser && storedUserStr) {
    try { activeUser = JSON.parse(storedUserStr); } catch (_) {}
  }

  const fetchUsers = async () => {
    setLoading(true);
    try {
      const res = await authFetch('/api/auth/users');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd pobierania użytkowników');
      setUsers(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen && !deleteTarget && !reset2FaTarget && !previewTarget) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, deleteTarget, reset2FaTarget, previewTarget]);

  useEffect(() => {
    if (isOpen) {
      fetchUsers();
      setShowAddForm(false);
      setEditingUser(null);
      setError('');
      setSuccessMsg('');
      setPreviewTarget(null);
    }
  }, [isOpen]);

  const handleAvatarUpload = async (file, targetForm) => {
    if (!file) return;
    setAvatarUploading(true);
    setError('');
    try {
      const url = await uploadAvatarImage(file, 500);
      if (targetForm === 'new') {
        setNewUser((prev) => ({ ...prev, avatar: url }));
      } else {
        setEditFormData((prev) => ({ ...prev, avatar: url }));
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setAvatarUploading(false);
    }
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    if (!newUser.username || !newUser.password || !newUser.name) {
      setError('Wypełnij wszystkie pola formularza');
      return;
    }

    setLoading(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await authFetch('/api/auth/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(newUser)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd tworzenia użytkownika');

      const createdName = newUser.name;
      setNewUser({
        username: '',
        password: '',
        name: '',
        role: 'OPERATOR',
        avatar: null,
        permissions: getDefaultPermissionsForRole('OPERATOR')
      });
      setShowAddForm(false);
      setSuccessMsg(`Użytkownik "${createdName}" został pomyślnie utworzony.`);
      await fetchUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleEditUser = async (e) => {
    e.preventDefault();
    if (!editingUser) return;

    setLoading(true);
    setError('');
    setSuccessMsg('');

    try {
      const res = await authFetch(`/api/auth/users/${editingUser.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(editFormData)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd edycji użytkownika');

      const editedId = editingUser.id;
      const editedName = editFormData.name || editingUser.name;
      const editedRole = editFormData.role;
      const editedAvatar = editFormData.avatar ?? null;
      const editedPermissions = data.permissions || editFormData.permissions;

      setEditingUser(null);
      setSuccessMsg(`Dane użytkownika "${editedName}" zostały zaktualizowane.`);
      if (onCurrentUserUpdated && activeUser && editedId === activeUser.id) {
        onCurrentUserUpdated({
          name: editedName,
          role: editedRole,
          avatar: editedAvatar,
          permissions: editedPermissions
        });
      }
      await fetchUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteTarget) return;
    setLoading(true);
    setError('');
    try {
      const res = await authFetch(`/api/auth/users/${deleteTarget.id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd usuwania użytkownika');
      
      setSuccessMsg(`Użytkownik "${deleteTarget.name}" został usunięty.`);
      setDeleteTarget(null);
      await fetchUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReset2Fa = async () => {
    if (!reset2FaTarget) return;
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/auth/2fa/admin/reset-user-2fa', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ targetUserId: reset2FaTarget.id })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Błąd resetowania 2FA');

      setSuccessMsg(`Uwierzytelnianie 2FA dla użytkownika "${reset2FaTarget.name}" zostało zresetowane.`);
      setReset2FaTarget(null);
      await fetchUsers();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <>
      <div className="modal-overlay" style={{ zIndex: 10020 }}>
        <div className="modal-content" style={{ maxWidth: '1120px', width: '95vw', maxHeight: '92vh' }}>
          {/* Header */}
          <div className="modal-header">
            <div className="modal-header-left">
              <div
                className="modal-header-icon"
                style={{
                  background: 'rgba(99, 102, 241, 0.16)',
                  borderColor: 'rgba(99, 102, 241, 0.35)',
                  color: '#818cf8'
                }}
              >
                <UsersIcon size={18} />
              </div>
              <div>
                <h2 className="modal-title">Zarządzanie użytkownikami panelu</h2>
                <p className="modal-subtitle">
                  Konta administratorów, operatorów, role uprawnień, awatary oraz resetowanie 2FA/Passkey
                </p>
              </div>
            </div>

            <button
              type="button"
              className="modal-close-btn"
              onClick={onClose}
              title="Zamknij"
              aria-label="Zamknij"
            >
              <CloseIcon size={16} />
            </button>
          </div>

          {/* Body */}
          <div className="modal-body">
            {error && (
              <div className="alert-box error" style={{ marginBottom: '14px', padding: '10px 12px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ErrorIcon size={16} />
                <span>{error}</span>
              </div>
            )}

            {successMsg && (
              <div style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                background: 'rgba(16, 185, 129, 0.12)',
                border: '1px solid rgba(16, 185, 129, 0.3)',
                color: '#34d399',
                padding: '10px 12px',
                borderRadius: '8px',
                fontSize: '0.84rem',
                marginBottom: '14px'
              }}>
                <CheckIcon size={16} color="#10b981" />
                <span>{successMsg}</span>
              </div>
            )}

            {/* Pasek akcji */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                Zarejestrowani operatorzy ({users.length})
              </div>
              {!showAddForm && !editingUser && (
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    setNewUser({ username: '', password: '', name: '', role: 'OPERATOR', avatar: null });
                    setShowAddForm(true);
                  }}
                  style={{ fontSize: '0.8rem', padding: '7px 14px', display: 'flex', alignItems: 'center', gap: '6px' }}
                >
                  <PlusIcon size={14} />
                  <span>Dodaj użytkownika</span>
                </button>
              )}
            </div>

            {/* Formularz dodawania użytkownika */}
            {showAddForm && (
              <form onSubmit={handleCreateUser} className="settings-card" style={{ marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-main)', fontWeight: 700 }}>
                    Nowe konto użytkownika
                  </h4>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.8rem' }}
                  >
                    Anuluj
                  </button>
                </div>

                {/* Wybór awatara dla nowego użytkownika */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', padding: '6px 0' }}>
                  <div
                    onClick={() => newUser.avatar && setPreviewTarget({ url: newUser.avatar, name: newUser.name || newUser.username })}
                    style={{
                      width: '56px',
                      height: '56px',
                      borderRadius: '50%',
                      overflow: 'hidden',
                      flexShrink: 0,
                      border: '2px solid rgba(59, 130, 246, 0.6)',
                      background: newUser.avatar ? 'var(--bg-card-solid)' : getAvatarColor(newUser.name || newUser.username || 'N'),
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: newUser.avatar ? 'pointer' : 'default'
                    }}
                  >
                    {newUser.avatar ? (
                      <img src={newUser.avatar} alt="Podgląd" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <span style={{ fontWeight: 700, color: '#ffffff', fontSize: '1.15rem' }}>
                        {getInitials(newUser.name || newUser.username || 'N')}
                      </span>
                    )}
                  </div>
                  <input
                    ref={newAvatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleAvatarUpload(f, 'new');
                    }}
                  />
                  <div className="action-panel-group">
                    <button
                      type="button"
                      className="action-panel-btn compact primary"
                      disabled={avatarUploading}
                      onClick={() => newAvatarInputRef.current?.click()}
                    >
                      <CameraIcon size={13} /> <span>Zmień zdjęcie</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn compact"
                      disabled={avatarUploading}
                      onClick={() => setNewUser((prev) => ({ ...prev, avatar: generateRandomAvatarUrl(prev.username || prev.name) }))}
                    >
                      <ShuffleIcon size={13} /> <span>Losuj</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn compact danger"
                      disabled={avatarUploading || !newUser.avatar}
                      onClick={() => setNewUser((prev) => ({ ...prev, avatar: null }))}
                    >
                      <TrashIcon size={13} /> <span>Usuń</span>
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.78rem' }}>Login</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newUser.username}
                      onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
                      placeholder="np. jkowalski"
                      required
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.78rem' }}>Imię i nazwisko</label>
                    <input
                      type="text"
                      className="form-input"
                      value={newUser.name}
                      onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
                      placeholder="np. Jan Kowalski"
                      required
                    />
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.78rem' }}>Hasło (min. 6 znaków)</label>
                    <input
                      type="password"
                      className="form-input"
                      value={newUser.password}
                      onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
                      placeholder="••••••••"
                      required
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.78rem' }}>Rola</label>
                    <select
                      className="form-input"
                      value={newUser.role}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        setNewUser({
                          ...newUser,
                          role: nextRole,
                          permissions: getDefaultPermissionsForRole(nextRole)
                        });
                      }}
                    >
                      <option value="ADMIN">ADMIN (Pełny dostęp)</option>
                      <option value="OPERATOR">OPERATOR (Konfigurowalne uprawnienia)</option>
                      <option value="VIEWER">VIEWER (Domyślnie tylko podgląd)</option>
                    </select>
                  </div>
                </div>

                <PermissionsEditor
                  role={newUser.role}
                  permissions={newUser.permissions}
                  onChange={(perms) => setNewUser((prev) => ({ ...prev, permissions: perms }))}
                />

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="submit" className="btn btn-primary" style={{ fontSize: '0.82rem', padding: '6px 14px' }} disabled={loading}>
                    Zapisz użytkownika
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setShowAddForm(false)} style={{ fontSize: '0.82rem' }}>
                    Anuluj
                  </button>
                </div>
              </form>
            )}

            {/* Formularz edycji użytkownika */}
            {editingUser && (
              <form onSubmit={handleEditUser} className="settings-card" style={{ borderColor: 'rgba(99, 102, 241, 0.4)', marginBottom: '16px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h4 style={{ margin: 0, fontSize: '0.92rem', color: '#818cf8', fontWeight: 700 }}>
                    Edycja użytkownika: @{editingUser.username}
                  </h4>
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', fontSize: '0.8rem' }}
                  >
                    Anuluj
                  </button>
                </div>

                {/* Edycja awatara użytkownika */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', padding: '6px 0' }}>
                  <div
                    onClick={() => editFormData.avatar && setPreviewTarget({ url: editFormData.avatar, name: editFormData.name || editingUser.username })}
                    title={editFormData.avatar ? 'Kliknij, aby powiększyć awatar' : undefined}
                    style={{
                      width: '56px',
                      height: '56px',
                      borderRadius: '50%',
                      overflow: 'hidden',
                      flexShrink: 0,
                      border: '2px solid rgba(99, 102, 241, 0.65)',
                      background: editFormData.avatar ? 'var(--bg-card-solid)' : getAvatarColor(editFormData.name || editingUser.username),
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: editFormData.avatar ? 'pointer' : 'default'
                    }}
                  >
                    {editFormData.avatar ? (
                      <img src={editFormData.avatar} alt={editFormData.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <span style={{ fontWeight: 700, color: '#ffffff', fontSize: '1.15rem' }}>
                        {getInitials(editFormData.name || editingUser.username)}
                      </span>
                    )}
                  </div>
                  <input
                    ref={editAvatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleAvatarUpload(f, 'edit');
                    }}
                  />
                  <div className="action-panel-group">
                    <button
                      type="button"
                      className="action-panel-btn compact primary"
                      disabled={avatarUploading}
                      onClick={() => editAvatarInputRef.current?.click()}
                    >
                      <CameraIcon size={13} /> <span>Zmień zdjęcie</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn compact"
                      disabled={avatarUploading}
                      onClick={() => setEditFormData((prev) => ({ ...prev, avatar: generateRandomAvatarUrl(editingUser.username || prev.name) }))}
                    >
                      <ShuffleIcon size={13} /> <span>Losuj</span>
                    </button>
                    <button
                      type="button"
                      className="action-panel-btn compact danger"
                      disabled={avatarUploading || !editFormData.avatar}
                      onClick={() => setEditFormData((prev) => ({ ...prev, avatar: null }))}
                    >
                      <TrashIcon size={13} /> <span>Usuń</span>
                    </button>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.78rem' }}>Imię i nazwisko</label>
                    <input
                      type="text"
                      className="form-input"
                      value={editFormData.name}
                      onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                      required
                    />
                  </div>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label className="form-label" style={{ fontSize: '0.78rem' }}>Rola</label>
                    <select
                      className="form-input"
                      value={editFormData.role}
                      disabled={editingUser.is_system_account === 1 || editingUser.id === 1}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        setEditFormData({
                          ...editFormData,
                          role: nextRole,
                          permissions: getDefaultPermissionsForRole(nextRole)
                        });
                      }}
                    >
                      <option value="ADMIN">ADMIN (Pełny dostęp)</option>
                      <option value="OPERATOR">OPERATOR (Konfigurowalne uprawnienia)</option>
                      <option value="VIEWER">VIEWER (Domyślnie tylko podgląd)</option>
                    </select>
                  </div>
                </div>

                <div className="form-group" style={{ marginBottom: '12px' }}>
                  <label className="form-label" style={{ fontSize: '0.78rem' }}>Nowe hasło (pozostaw puste, aby nie zmieniać)</label>
                  <input
                    type="password"
                    className="form-input"
                    placeholder="Wpisz nowe hasło (min. 6 znaków)..."
                    value={editFormData.password}
                    onChange={(e) => setEditFormData({ ...editFormData, password: e.target.value })}
                  />
                </div>

                <PermissionsEditor
                  role={editFormData.role}
                  permissions={editFormData.permissions}
                  onChange={(perms) => setEditFormData((prev) => ({ ...prev, permissions: perms }))}
                />

                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="submit" className="btn btn-primary" style={{ fontSize: '0.82rem', padding: '6px 14px' }} disabled={loading}>
                    Zapisz zmiany
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setEditingUser(null)} style={{ fontSize: '0.82rem' }}>
                    Anuluj
                  </button>
                </div>
              </form>
            )}

            {/* Tabela użytkowników */}
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-color)', textAlign: 'left', color: 'var(--text-muted)' }}>
                  <th style={{ padding: '8px 10px' }}>Użytkownik</th>
                  <th style={{ padding: '8px 10px' }}>Login</th>
                  <th style={{ padding: '8px 10px' }}>Rola</th>
                  <th style={{ padding: '8px 10px' }}>2FA</th>
                  <th style={{ padding: '8px 10px' }}>Ostatnie logowanie</th>
                  <th style={{ padding: '8px 10px', textAlign: 'right' }}>Akcje</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => {
                  const isBuiltInAdmin = u.is_system_account === 1 || u.username === 'admin' || u.id === 1;
                  const isCurrent = u.id === activeUser?.id;

                  return (
                    <tr key={u.id} style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.05)' }}>
                      <td style={{ padding: '10px', fontWeight: 500, color: 'var(--text-main)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                          <div
                            onClick={() => u.avatar && setPreviewTarget({ url: u.avatar, name: u.name || u.username })}
                            title={u.avatar ? 'Kliknij, aby powiększyć awatar' : undefined}
                            style={{
                              width: '34px',
                              height: '34px',
                              borderRadius: '50%',
                              overflow: 'hidden',
                              flexShrink: 0,
                              border: '1px solid rgba(59, 130, 246, 0.45)',
                              background: u.avatar ? 'var(--bg-card-solid)' : getAvatarColor(u.name || u.username),
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: u.avatar ? 'pointer' : 'default'
                            }}
                          >
                            {u.avatar ? (
                              <img src={u.avatar} alt={u.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                            ) : (
                              <span style={{ fontWeight: 700, color: '#ffffff', fontSize: '0.78rem' }}>
                                {getInitials(u.name || u.username)}
                              </span>
                            )}
                          </div>
                          <span>{u.name}</span>
                          {isBuiltInAdmin && (
                            <span style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '3px',
                              padding: '2px 6px',
                              borderRadius: '4px',
                              background: 'rgba(99, 102, 241, 0.18)',
                              color: '#818cf8',
                              fontSize: '0.68rem',
                              fontWeight: 700,
                              textTransform: 'uppercase',
                              letterSpacing: '0.03em'
                            }}>
                              <ShieldIcon size={10} />
                              Wbudowany
                            </span>
                          )}
                        </div>
                      </td>
                      <td style={{ padding: '10px', color: 'var(--text-muted)' }}>
                        <code>{u.username}</code>
                      </td>
                      <td style={{ padding: '10px' }}>
                        {(() => {
                          const summary = summarizePermissions(u.role, u.permissions);
                          return (
                            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', alignItems: 'flex-start' }}>
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                <span style={{
                                  padding: '2px 8px',
                                  borderRadius: '12px',
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  background: u.role === 'ADMIN' ? 'rgba(217, 70, 239, 0.15)' : 'rgba(99, 102, 241, 0.15)',
                                  color: u.role === 'ADMIN' ? '#d946ef' : '#818cf8'
                                }}>
                                  {u.role}
                                </span>
                                {u.has_custom_permissions && (
                                  <span style={{
                                    padding: '1px 6px',
                                    borderRadius: '10px',
                                    fontSize: '0.66rem',
                                    fontWeight: 600,
                                    background: 'rgba(56, 189, 248, 0.14)',
                                    color: '#38bdf8'
                                  }}>
                                    Własne
                                  </span>
                                )}
                              </div>
                              <span style={{
                                fontSize: '0.69rem',
                                color: summary.tone === 'none' ? '#f87171' : summary.tone === 'readonly' ? '#fbbf24' : 'var(--text-dim)'
                              }}>
                                {summary.label}
                              </span>
                            </div>
                          );
                        })()}
                      </td>
                      <td style={{ padding: '10px' }}>
                        {u.two_factor_enabled ? (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{
                              padding: '2px 6px',
                              borderRadius: '4px',
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              background: 'rgba(16, 185, 129, 0.15)',
                              color: '#34d399'
                            }}>
                              {[
                                u.totp_devices_count > 0 ? `TOTP (${u.totp_devices_count})` : null,
                                u.webauthn_keys_count > 0 ? `Passkey (${u.webauthn_keys_count})` : null
                              ].filter(Boolean).join(' + ') || 'Aktywne'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setReset2FaTarget(u)}
                              title="Zresetuj 2FA i klucze Passkey dla tego użytkownika"
                              style={{
                                background: 'transparent',
                                border: 'none',
                                color: '#f59e0b',
                                cursor: 'pointer',
                                fontSize: '0.72rem',
                                padding: '2px 4px',
                                textDecoration: 'underline'
                              }}
                            >
                              Reset
                            </button>
                          </div>
                        ) : (
                          <span style={{
                            padding: '2px 6px',
                            borderRadius: '4px',
                            fontSize: '0.72rem',
                            color: '#64748b',
                            background: 'rgba(255, 255, 255, 0.04)'
                          }}>
                            Wyłączone
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                        {u.last_login ? formatDateTime(u.last_login) : (u.last_login_at ? formatDateTime(u.last_login_at) : 'Nigdy')}
                      </td>
                      <td style={{ padding: '10px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                          <div className="action-panel-group">
                            <button
                              type="button"
                              className="action-panel-btn compact"
                              onClick={() => {
                                setEditingUser(u);
                                setEditFormData({
                                  name: u.name,
                                  role: u.role,
                                  password: '',
                                  avatar: u.avatar || null,
                                  permissions: normalizePermissions(u.permissions, u.role)
                                });
                                setShowAddForm(false);
                              }}
                            >
                              <EditIcon size={12} /> <span>Edytuj</span>
                            </button>
                            {!isBuiltInAdmin && !isCurrent && (
                              <button
                                type="button"
                                className="action-panel-btn compact danger"
                                onClick={() => setDeleteTarget(u)}
                              >
                                <TrashIcon size={12} /> <span>Usuń</span>
                              </button>
                            )}
                          </div>

                          {isBuiltInAdmin ? (
                            <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Chroniony</span>
                          ) : isCurrent ? (
                            <span style={{ fontSize: '0.7rem', color: '#64748b' }}>Twoje konto</span>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Footer */}
          <div className="modal-footer">
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Łączna liczba kont panelu: <strong style={{ color: 'var(--text-main)' }}>{users.length}</strong>
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onClose}
              style={{ fontSize: '0.82rem', padding: '7px 18px' }}
            >
              Zamknij
            </button>
          </div>
        </div>
      </div>

      {/* Podgląd awatara */}
      <AvatarPreviewModal
        isOpen={Boolean(previewTarget)}
        avatarUrl={previewTarget?.url}
        userName={previewTarget?.name}
        onClose={() => setPreviewTarget(null)}
      />

      {/* Modal usunięcia */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Usunąć użytkownika?"
        message={`Czy na pewno chcesz usunąć konto "${deleteTarget?.name}" (@${deleteTarget?.username})? Tej operacji nie można cofnąć.`}
        confirmText="Usuń konto"
        confirmType="danger"
        loading={loading}
        onConfirm={handleDeleteUser}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Modal resetu 2FA */}
      <ConfirmModal
        isOpen={Boolean(reset2FaTarget)}
        title="Zresetować 2FA i Passkey?"
        message={`Czy na pewno chcesz zresetować uwierzytelnianie dwuskładnikowe (wszystkie urządzenia TOTP i klucze Passkey) dla "${reset2FaTarget?.name}" (@${reset2FaTarget?.username})? Istniejące sesje zostaną unieważnione.`}
        confirmText="Zresetuj 2FA"
        confirmType="warning"
        loading={loading}
        onConfirm={handleReset2Fa}
        onCancel={() => setReset2FaTarget(null)}
      />
    </>
  );
}
