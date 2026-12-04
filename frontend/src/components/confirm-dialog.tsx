'use client';

import { useRef } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { useDialogA11y } from '@/lib/dialog-a11y';

type ConfirmDialogProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

/** Accessible in-app replacement for native confirm()/prompt() dialogs. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogA11y(open, dialogRef, onCancel, busy);

  if (!open) return null;

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-message">
        <button type="button" className="dialog-close" onClick={onCancel} disabled={busy} aria-label="Close dialog"><X size={20} /></button>
        <span className={`dialog-icon ${destructive ? 'is-destructive' : ''}`} aria-hidden="true"><AlertTriangle size={22} /></span>
        <h2 id="confirm-title">{title}</h2>
        <p id="confirm-message">{message}</p>
        <div className="dialog-actions">
          <button type="button" className="button-secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
          <button type="button" className={destructive ? 'button-danger' : 'button-primary'} onClick={onConfirm} disabled={busy}>
            {busy ? 'Working…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
