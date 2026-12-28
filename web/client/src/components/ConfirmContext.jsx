import React, { createContext, useContext, useState, useRef } from 'react';
import ConfirmModal from './ConfirmModal.jsx';

const ConfirmContext = createContext(null);

export function ConfirmProvider({ children }) {
  const [modalState, setModalState] = useState({
    isOpen: false,
    title: '',
    message: '',
    confirmText: 'Potwierdź',
    cancelText: 'Anuluj',
    confirmType: 'danger',
    loading: false
  });

  const resolverRef = useRef(null);

  const confirm = ({
    title = 'Potwierdzenie operacji',
    message,
    confirmText = 'Potwierdź',
    cancelText = 'Anuluj',
    confirmType = 'danger'
  }) => {
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setModalState({
        isOpen: true,
        title,
        message,
        confirmText,
        cancelText,
        confirmType,
        loading: false
      });
    });
  };

  const handleConfirm = () => {
    setModalState(s => ({ ...s, isOpen: false }));
    if (resolverRef.current) {
      resolverRef.current(true);
      resolverRef.current = null;
    }
  };

  const handleCancel = () => {
    setModalState(s => ({ ...s, isOpen: false }));
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
  };

  return (
    <ConfirmContext.Provider value={{ confirm }}>
      {children}
      <ConfirmModal
        isOpen={modalState.isOpen}
        title={modalState.title}
        message={modalState.message}
        confirmText={modalState.confirmText}
        cancelText={modalState.cancelText}
        confirmType={modalState.confirmType}
        loading={modalState.loading}
        onConfirm={handleConfirm}
        onCancel={handleCancel}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) {
    throw new Error('useConfirm must be used within ConfirmProvider');
  }
  return ctx;
}
