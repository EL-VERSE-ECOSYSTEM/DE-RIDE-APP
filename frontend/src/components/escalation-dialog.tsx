'use client';

import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, MapPin, Send, X } from 'lucide-react';
import { useDialogA11y } from '@/lib/dialog-a11y';

const categories = [
  { value: 'SAFETY', label: 'Safety or harassment' },
  { value: 'DRIVER_CONDUCT', label: 'Driver conduct' },
  { value: 'ROUTE', label: 'Wrong route or location' },
  { value: 'PAYMENT', label: 'Payment or ticket issue' },
  { value: 'OTHER', label: 'Something else' },
];

export function EscalationDialog({ open, busy, error, onCancel, onSubmit }: {
  open: boolean;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSubmit: (data: { category: string; description: string }) => void;
}) {
  const [category, setCategory] = useState('SAFETY');
  const [description, setDescription] = useState('');
  const dialogRef = useRef<HTMLElement>(null);
  useDialogA11y(open, dialogRef, onCancel, busy);

  useEffect(() => {
    if (!open) return;
    setCategory('SAFETY');
    setDescription('');
  }, [open]);

  if (!open) return null;

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
      <section ref={dialogRef} tabIndex={-1} className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="escalation-title">
        <button type="button" className="dialog-close" onClick={onCancel} disabled={busy} aria-label="Close"><X size={20} /></button>
        <span className="dialog-icon is-destructive" aria-hidden="true"><AlertTriangle size={22} /></span>
        <h2 id="escalation-title">Report an urgent issue</h2>
        <p>An open DE RIDE admin will join this case immediately. Give enough detail for the team to act.</p>
        <div style={{ display: 'grid', gap: 12, marginTop: 18 }}>
          <label className="field">
            <span>Category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)} disabled={busy}>
              {categories.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>What is happening?</span>
            <textarea value={description} maxLength={600} placeholder="Describe the issue briefly" onChange={(event) => setDescription(event.target.value)} disabled={busy} />
          </label>
          {error && <p className="inline-error" role="alert">{error}</p>}
          <p className="inline-success" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><MapPin size={14} /> Your current location is included when available.</p>
        </div>
        <div className="dialog-actions">
          <button type="button" className="button-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="button-danger" disabled={busy || description.trim().length < 8} onClick={() => onSubmit({ category, description: description.trim() })}>
            {busy ? 'Sending…' : <><Send size={15} /> Send to DE RIDE Admin</>}
          </button>
        </div>
      </section>
    </div>
  );
}
