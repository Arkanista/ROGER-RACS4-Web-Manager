import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { UserIcon, CloseIcon } from './Icons.jsx';

export default function AvatarPreviewModal({ isOpen, avatarUrl, userName, onClose }) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !avatarUrl) return null;

  return createPortal(
    <div
      className="modal-overlay"
      style={{ zIndex: 10080 }}
      onClick={onClose}
    >
      <div
        className="modal-content"
        style={{ maxWidth: '440px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-header-left">
            <div className="modal-header-icon">
              <UserIcon size={18} />
            </div>
            <div>
              <h3 className="modal-title">Podgląd awatara</h3>
              {userName && <p className="modal-subtitle">{userName}</p>}
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            title="Zamknij podgląd"
            aria-label="Zamknij podgląd"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div
          className="modal-body"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '28px 24px',
            background: 'var(--bg-surface)'
          }}
        >
          <div
            style={{
              width: '300px',
              height: '300px',
              maxWidth: '72vw',
              maxHeight: '72vw',
              borderRadius: '50%',
              overflow: 'hidden',
              border: '3px solid rgba(59, 130, 246, 0.55)',
              boxShadow: '0 18px 40px rgba(0, 0, 0, 0.55)',
              background: 'var(--bg-card-solid)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            <img
              src={avatarUrl}
              alt={userName || 'Awatar użytkownika'}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClose}
            style={{ padding: '7px 18px' }}
          >
            Zamknij
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
