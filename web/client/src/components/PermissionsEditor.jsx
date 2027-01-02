import React from 'react';
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_SECTIONS,
  PERMISSION_PRESETS,
  applyPermissionToggle,
  countEnabledPermissions
} from '../utils/permissions.js';
import {
  UsersIcon,
  DoorIcon,
  LiveIcon,
  ShieldIcon,
  LockIcon,
  CheckIcon
} from './Icons.jsx';

function SectionIcon({ id }) {
  switch (id) {
    case 'users':
      return <UsersIcon size={14} color="#38bdf8" />;
    case 'doors':
      return <DoorIcon size={14} color="#34d399" />;
    case 'events':
      return <LiveIcon size={14} color="#a78bfa" />;
    default:
      return <ShieldIcon size={14} color="#fbbf24" />;
  }
}

function ToggleSwitch({ checked, onChange, disabled = false, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={Boolean(checked)}
      aria-label={label}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      style={{
        position: 'relative',
        width: '38px',
        height: '20px',
        borderRadius: '999px',
        border: checked ? '1px solid rgba(56, 189, 248, 0.7)' : '1px solid var(--border-panel)',
        background: checked ? '#0284c7' : 'rgba(51, 65, 85, 0.85)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        padding: 0,
        flexShrink: 0,
        opacity: disabled ? 0.5 : 1,
        transition: 'background 0.18s ease, border-color 0.18s ease'
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: '2px',
          left: checked ? '20px' : '2px',
          width: '14px',
          height: '14px',
          borderRadius: '50%',
          background: '#ffffff',
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.35)',
          transition: 'left 0.18s ease'
        }}
      />
    </button>
  );
}

export default function PermissionsEditor({ role, permissions, onChange }) {
  if (role === 'ADMIN') {
    return (
      <div
        className="settings-card"
        style={{
          marginTop: '4px',
          marginBottom: '12px',
          borderColor: 'rgba(217, 70, 239, 0.35)',
          background: 'rgba(217, 70, 239, 0.06)'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '10px' }}>
          <div style={{ marginTop: '2px', color: '#e879f9', flexShrink: 0 }}>
            <ShieldIcon size={16} color="#e879f9" />
          </div>
          <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', lineHeight: 1.45 }}>
            <strong style={{ color: '#f0abfc', display: 'block', marginBottom: '2px' }}>
              Pełne uprawnienia administratora (stałe)
            </strong>
            Rola <strong>ADMIN</strong> zawsze posiada pełny dostęp do wszystkich sekcji programu, w tym zarządzania kontami panelu, opcji serwera, konfiguracji połączenia PR Master oraz resetowania 2FA/Passkey.
          </div>
        </div>
      </div>
    );
  }

  const safePerms = permissions && typeof permissions === 'object' ? permissions : {};
  const enabledCount = countEnabledPermissions(safePerms);
  const totalCount = ALL_PERMISSION_KEYS.length;

  const isPresetActive = (preset) => {
    return ALL_PERMISSION_KEYS.every((k) => Boolean(safePerms[k]) === Boolean(preset.permissions[k]));
  };

  const handleToggle = (key, nextValue) => {
    if (!onChange) return;
    onChange(applyPermissionToggle(safePerms, key, nextValue));
  };

  const handleApplyPreset = (preset) => {
    if (!onChange) return;
    onChange({ ...preset.permissions });
  };

  return (
    <div style={{ marginTop: '6px', marginBottom: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {/* Pasek nagłówka i presetów */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-main)' }}>
          <LockIcon size={14} color="#38bdf8" />
          <span>Szczegółowe uprawnienia</span>
          <span className="badge badge-group" style={{ fontSize: '0.7rem', padding: '0.1rem 0.45rem' }}>
            {enabledCount} / {totalCount}
          </span>
        </div>

        <div className="action-panel-group" style={{ flexWrap: 'wrap' }}>
          {PERMISSION_PRESETS.map((preset) => {
            const active = isPresetActive(preset);
            return (
              <button
                key={preset.id}
                type="button"
                className={`action-panel-btn compact ${active ? 'active' : ''} ${preset.id === 'none' ? 'danger' : ''}`}
                title={preset.description}
                onClick={() => handleApplyPreset(preset)}
              >
                {active && <CheckIcon size={11} color="#38bdf8" />}
                <span>{preset.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Siatka sekcji */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '10px'
        }}
      >
        {PERMISSION_SECTIONS.map((section) => {
          const parentItem = section.items.find((it) => it.isViewParent);
          const parentEnabled = parentItem ? Boolean(safePerms[parentItem.key]) : true;

          return (
            <div
              key={section.id}
              className="settings-card"
              style={{
                padding: '10px 12px',
                gap: '8px',
                background: 'rgba(15, 23, 42, 0.55)'
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '6px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-main)' }}>
                  <SectionIcon id={section.id} />
                  <span>{section.title}</span>
                </div>
                <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                  {section.description}
                </span>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {section.items.map((item) => {
                  const checked = Boolean(safePerms[item.key]);
                  const isChild = !item.isViewParent && Boolean(parentItem);
                  const dimmed = isChild && !parentEnabled;

                  return (
                    <div
                      key={item.key}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: item.isViewParent ? '5px 7px' : '3px 7px',
                        borderRadius: '7px',
                        background: item.isViewParent
                          ? (checked ? 'rgba(56, 189, 248, 0.08)' : 'rgba(255, 255, 255, 0.02)')
                          : 'transparent',
                        border: item.isViewParent
                          ? (checked ? '1px solid rgba(56, 189, 248, 0.25)' : '1px solid rgba(255, 255, 255, 0.05)')
                          : '1px solid transparent',
                        opacity: dimmed ? 0.62 : 1,
                        transition: 'opacity 0.15s ease'
                      }}
                    >
                      <div
                        style={{ display: 'flex', flexDirection: 'column', minWidth: 0, cursor: 'pointer' }}
                        onClick={() => handleToggle(item.key, !checked)}
                      >
                        <span style={{ fontSize: '0.78rem', fontWeight: item.isViewParent ? 700 : 500, color: checked ? 'var(--text-main)' : 'var(--text-muted)' }}>
                          {item.label}
                        </span>
                        <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                          {item.description}
                        </span>
                      </div>

                      <ToggleSwitch
                        checked={checked}
                        label={item.label}
                        onChange={(val) => handleToggle(item.key, val)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
        Uprawnienia są egzekwowane po stronie serwera (HTTP 403 i filtrowanie strumienia SSE). Zapis zmiany uprawnień unieważnia aktywną sesję tego konta.
      </div>
    </div>
  );
}
