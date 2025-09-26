'use client';

import { useCallback, useEffect } from 'react';

interface DialogProps {
  open: boolean;
  onOpenChange?: (next: boolean) => void;
  title?: string;
  children: React.ReactNode;
}

export function Dialog({ open, onOpenChange, title, children }: DialogProps) {
  const handleClose = useCallback(() => {
    onOpenChange?.(false);
  }, [onOpenChange]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        handleClose();
      }
    }

    if (open) {
      document.addEventListener('keydown', onKeyDown);
    }

    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, handleClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1.5rem'
      }}
      onClick={handleClose}
    >
      <div
        style={{
          minWidth: 'min(640px, 100%)',
          maxHeight: '80vh',
          overflowY: 'auto',
          backgroundColor: '#ffffff',
          borderRadius: '1rem',
          padding: '1.75rem',
          boxShadow: '0 25px 50px -12px rgba(15, 23, 42, 0.4)'
        }}
        onClick={(event) => event.stopPropagation()}
      >
        {title ? <h2 style={{ fontSize: '1.25rem', fontWeight: 600, marginBottom: '1rem' }}>{title}</h2> : null}
        {children}
      </div>
    </div>
  );
}
