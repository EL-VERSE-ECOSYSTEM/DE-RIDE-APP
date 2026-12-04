'use client';

import { useState } from 'react';
import { ArrowLeftRight, LoaderCircle } from 'lucide-react';
import { apiRequest, saveSession } from '@/lib/api-client';
import { useRouter } from 'next/navigation';

export function RiderModeSwitcher({ target, compact = false }: { target: 'BIKER' | 'DISPATCH_RIDER'; compact?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const label = `Switch to ${target === 'BIKER' ? 'Biker' : 'Dispatch Rider'} mode`;

  async function switchMode() {
    setBusy(true); setMessage('');
    try {
      const response = await apiRequest('/users/switch-rider-mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: target }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message || result.error || 'Mode switch failed');
      saveSession(result);
      router.replace(target === 'BIKER' ? '/biker/radar' : '/dispatch-rider/deliveries');
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Mode switch failed');
    } finally {
      setBusy(false);
    }
  }

  if (compact) {
    return (
      <button type="button" className="icon-button mode-switch-compact" onClick={() => void switchMode()} disabled={busy} aria-label={label} title={label}>
        {busy ? <LoaderCircle size={18} className="spin" /> : <ArrowLeftRight size={18} />}
        {message && <span className="sr-only" role="alert">{message}</span>}
      </button>
    );
  }

  return (
    <div className="rider-mode-switcher">
      <button type="button" className="button-primary" onClick={() => void switchMode()} disabled={busy}>
        {busy ? <LoaderCircle size={17} className="spin" /> : <ArrowLeftRight size={17} />}
        {busy ? 'Switching…' : label}
      </button>
      {message && <p role="alert" className="inline-error">{message}</p>}
    </div>
  );
}
