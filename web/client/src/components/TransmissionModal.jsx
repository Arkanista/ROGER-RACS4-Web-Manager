import React, { useState, useEffect, useRef } from 'react';
import {
  RefreshIcon,
  CheckIcon,
  WarningIcon,
  ErrorIcon,
  MinimizeIcon,
  CloseIcon,
  ExpandIcon
} from './Icons';

/**
 * Pływające, przesuwne okienko konsoli transmisji Roger PR Master.
 * Posiada ciemne, dopracowane tło, ramkę, cień, nagłówek z uchwytem przeciągania
 * oraz czytelny log z kolorowaniem linii i obsługą minimalizacji do paska.
 */
export default function TransmissionModal({
  isOpen,
  isMinimized,
  onToggleMinimize,
  onClose,
  title = 'Transmisja do kontrolerów Roger PR Master',
  status = 'running', // 'running' | 'success' | 'warning' | 'error'
  logs = [],
  summary = null
}) {
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const dragRef = useRef({ startX: 0, startY: 0, initialX: 0, initialY: 0 });
  const consoleRef = useRef(null);

  // Inicjalne wyśrodkowanie okienka po pierwszym otwarciu
  useEffect(() => {
    if (isOpen && position.x === 0 && position.y === 0) {
      const modalWidth = Math.min(640, window.innerWidth - 30);
      const modalHeight = 440;
      const initialX = Math.max(15, Math.floor((window.innerWidth - modalWidth) / 2));
      const initialY = Math.max(30, Math.floor((window.innerHeight - modalHeight) / 3));
      setPosition({ x: initialX, y: initialY });
    }
  }, [isOpen]);

  // Automatyczne przewijanie konsoli na dół przy napływie nowych linii logu
  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [logs]);

  // Obsługa przeciągania okna myszą (Drag & Drop)
  const handleMouseDown = (e) => {
    if (e.target.closest('button')) return; // Nie przeciągamy po kliknięciu w przyciski
    setIsDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialX: position.x,
      initialY: position.y
    };
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (!isDragging) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const newX = Math.max(10, Math.min(window.innerWidth - 320, dragRef.current.initialX + dx));
      const newY = Math.max(10, Math.min(window.innerHeight - 100, dragRef.current.initialY + dy));
      setPosition({ x: newX, y: newY });
    };

    const handleMouseUp = () => {
      if (isDragging) setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  if (!isOpen) return null;

  // Renderowanie zminimalizowanego paska w prawym dolnym rogu
  if (isMinimized) {
    return (
      <div
        className="trans-minibar"
        onClick={onToggleMinimize}
        title="Kliknij, aby rozwinąć konsolę transmisji"
      >
        {status === 'running' && (
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#38bdf8' }}>
            <span style={{
              width: '10px',
              height: '10px',
              borderRadius: '50%',
              background: '#38bdf8',
              boxShadow: '0 0 10px #38bdf8',
              display: 'inline-block'
            }} />
          </span>
        )}
        {status === 'success' && <CheckIcon size={16} color="#34d399" />}
        {status === 'warning' && <WarningIcon size={16} color="#fbbf24" />}
        {status === 'error' && <ErrorIcon size={16} color="#f87171" />}

        <div>
          <div style={{ fontWeight: 600, fontSize: '0.82rem', color: '#f8fafc' }}>
            {status === 'running' ? 'Programowanie kontrolerów...' : 'Transmisja zakończona'}
          </div>
          <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
            {logs.length} linii logu • kliknij, aby rozwinąć
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMinimize();
          }}
          className="trans-modal-btn"
          style={{ marginLeft: '0.5rem', padding: '0.25rem 0.5rem' }}
        >
          <ExpandIcon size={12} /> Rozwiń
        </button>
      </div>
    );
  }

  // Funkcja formatująca linię logu
  const renderLogLine = (line, idx) => {
    let lineClass = 'trans-modal-line';
    let icon = <span style={{ opacity: 0.5, fontSize: '0.75rem' }}>•</span>;

    const lower = line.toLowerCase();
    if (lower.includes(' - ok') || lower.includes('zakończono') || lower.includes('pomyśln')) {
      lineClass += ' ok';
      icon = <CheckIcon size={13} color="#34d399" />;
    } else if (lower.includes('nie powiodła się') || lower.includes('błąd') || lower.includes('nie powiodło') || lower.includes('odrzucon')) {
      lineClass += ' warn';
      icon = <WarningIcon size={13} color="#fbbf24" />;
    } else if (lower.includes('start podsystemu') || lower.includes('aktualizacja') || lower.includes('wysłano') || lower.includes('transmisja')) {
      lineClass += ' info';
      icon = <RefreshIcon size={13} color="#38bdf8" />;
    } else if (lower.includes('ponowna próba') || lower.includes('oczekiwanie') || lower.includes('próba')) {
      lineClass += ' retry';
      icon = <RefreshIcon size={13} color="#fde047" className="spin" />;
    }

    return (
      <div key={idx} className={lineClass}>
        <span style={{ display: 'inline-flex', alignItems: 'center', marginTop: '2px', flexShrink: 0 }}>
          {icon}
        </span>
        <span style={{ flex: 1 }}>{line}</span>
      </div>
    );
  };

  return (
    <div
      className="trans-modal-window"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        width: '640px',
        maxWidth: '94vw'
      }}
    >
      {/* Pasek nagłówka okna - służy do przeciągania */}
      <div className="trans-modal-header" onMouseDown={handleMouseDown}>
        <div className="trans-modal-title">
          <RefreshIcon size={18} color="#38bdf8" style={{ animation: status === 'running' ? 'spin 2s linear infinite' : 'none' }} />
          <div>
            <div>{title}</div>
            <div className="trans-modal-subtitle">
              {status === 'running'
                ? 'Trwa programowanie kontrolerów PR Master (czekaj do skutku)...'
                : status === 'success'
                ? 'Synchronizacja zakończona pomyślnie'
                : status === 'warning'
                ? 'Zapisano w PR Master z ostrzeżeniami'
                : 'Transmisja zakończona błędem'}
            </div>
          </div>
        </div>

        {/* Przyciski kontrolne nagłówka */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={onToggleMinimize}
            className="modal-close-btn"
            style={{ color: '#94a3b8' }}
            title="Zminimalizuj do małego paska w rogu"
          >
            <MinimizeIcon size={14} />
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={status === 'running'}
            className="modal-close-btn"
            title={status === 'running' ? 'Transmisja w toku - czekaj do zakończenia' : 'Zamknij okno'}
          >
            <CloseIcon size={15} />
          </button>
        </div>
      </div>

      {/* Podgląd stanu kontrolerów (jeśli summary jest dostępne) */}
      {summary && (
        <div style={{
          padding: '0.6rem 1rem',
          background: 'rgba(255, 255, 255, 0.03)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          fontSize: '0.78rem',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center'
        }}>
          <div style={{ display: 'flex', gap: '1rem' }}>
            <span>Kontrolery zaktualizowane: <strong style={{ color: '#34d399' }}>{summary.successCount || 0}</strong></span>
            {summary.failCount > 0 && (
              <span>Błędy kontrolerów: <strong style={{ color: '#fbbf24' }}>{summary.failCount}</strong></span>
            )}
          </div>
          <span style={{ color: '#94a3b8' }}>
            Podsystemy: {summary.subsystems ? summary.subsystems.join(', ') : 'Wszystkie'}
          </span>
        </div>
      )}

      {/* Konsola logu transmisji */}
      <div className="trans-modal-console" ref={consoleRef}>
        {logs.length === 0 ? (
          <div style={{ color: '#64748b', fontStyle: 'italic', padding: '1rem 0' }}>
            Inicjalizacja połączenia z PR Master...
          </div>
        ) : (
          logs.map((line, idx) => renderLogLine(line, idx))
        )}
      </div>

      {/* Pasek stopki konsoli */}
      <div className="trans-modal-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          {status === 'running' ? (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', color: '#38bdf8' }}>
              <span style={{
                width: '8px',
                height: '8px',
                borderRadius: '50%',
                background: '#38bdf8',
                boxShadow: '0 0 8px #38bdf8',
                display: 'inline-block'
              }} />
              Przesyłanie danych do kontrolerów w toku...
            </span>
          ) : (
            <span style={{ color: '#cbd5e1' }}>
              {logs.length} zdarzeń transmisji
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            type="button"
            onClick={onToggleMinimize}
            className="trans-modal-btn"
          >
            Zminimalizuj
          </button>
          <button
            type="button"
            onClick={onClose}
            disabled={status === 'running'}
            className="trans-modal-btn"
            style={{
              background: status === 'running' ? 'rgba(255, 255, 255, 0.05)' : '#2563eb',
              color: 'white',
              borderColor: status === 'running' ? 'transparent' : '#3b82f6',
              fontWeight: 600
            }}
          >
            {status === 'running' ? 'Oczekiwanie...' : 'Gotowe'}
          </button>
        </div>
      </div>
    </div>
  );
}
