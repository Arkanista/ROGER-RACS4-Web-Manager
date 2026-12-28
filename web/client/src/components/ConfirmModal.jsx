import React from 'react';
import { createPortal } from 'react-dom';

export default function ConfirmModal({
  isOpen,
  title = 'Potwierdzenie operacji',
  message,
  confirmText = 'Potwierdź',
  cancelText = 'Anuluj',
  confirmType = 'danger', // 'danger' | 'warning' | 'info'
  onConfirm,
  onCancel,
  loading = false
}) {
  React.useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && isOpen && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel, loading]);

  if (!isOpen) return null;

  const typeColors = {
    danger: {
      border: 'rgba(239, 68, 68, 0.4)',
      bgIcon: 'rgba(239, 68, 68, 0.15)',
      textIcon: '#ef4444',
      btnBg: 'linear-gradient(135deg, #ef4444 0%, #dc2626 100%)',
      btnHover: '#dc2626'
    },
    warning: {
      border: 'rgba(245, 158, 11, 0.4)',
      bgIcon: 'rgba(245, 158, 11, 0.15)',
      textIcon: '#f59e0b',
      btnBg: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
      btnHover: '#d97706'
    },
    info: {
      border: 'rgba(99, 102, 241, 0.4)',
      bgIcon: 'rgba(99, 102, 241, 0.15)',
      textIcon: '#818cf8',
      btnBg: 'linear-gradient(135deg, #6366f1 0%, #4f46e5 100%)',
      btnHover: '#4f46e5'
    }
  };

  const currentType = typeColors[confirmType] || typeColors.danger;

  const modalNode = (
    <div className="modal-overlay" style={{ zIndex: 10050 }} onClick={() => { if (!loading) onCancel(); }}>
      <div
        className="modal-content"
        style={{
          maxWidth: '460px',
          borderColor: currentType.border
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* NAGŁÓWEK */}
        <div className="modal-header">
          <div className="modal-header-left">
            <div
              className="modal-header-icon"
              style={{
                background: currentType.bgIcon,
                borderColor: currentType.border,
                color: currentType.textIcon
              }}
            >
              {confirmType === 'danger' ? (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 6h18M19 6v14a2 2 0 01-2 2H5a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2M10 11v6M14 11v6"/>
                </svg>
              ) : (
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                  <line x1="12" y1="9" x2="12" y2="13"/>
                  <line x1="12" y1="17" x2="12.01" y2="17"/>
                </svg>
              )}
            </div>
            <div>
              <h3 className="modal-title">{title}</h3>
              <p className="modal-subtitle">
                {confirmType === 'danger' ? 'Operacja wymaga potwierdzenia' : 'Potwierdź wykonanie akcji'}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onCancel}
            disabled={loading}
            title="Zamknij"
            aria-label="Zamknij"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        {/* TREŚĆ WIADOMOŚCI */}
        <div className="modal-body" style={{ color: '#cbd5e1', fontSize: '0.88rem', lineHeight: 1.55 }}>
          {message}
        </div>

        {/* STOPKA Z PRZYCISKAMI */}
        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCancel}
            disabled={loading}
            style={{ padding: '7px 16px' }}
          >
            {cancelText}
          </button>

          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            style={{
              padding: '7px 16px',
              borderRadius: '8px',
              border: 'none',
              background: currentType.btnBg,
              color: '#ffffff',
              fontSize: '0.82rem',
              fontWeight: 600,
              cursor: loading ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              opacity: loading ? 0.7 : 1,
              transition: 'all 0.15s ease'
            }}
          >
            {loading ? (
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="spin">
                <circle cx="12" cy="12" r="10" strokeOpacity="0.25"/>
                <path d="M12 2a10 10 0 0 1 10 10" strokeOpacity="0.75"/>
              </svg>
            ) : null}
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
