'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { KeyRound, Lock, ShieldCheck, Unlock, X } from 'lucide-react';
import { ApiError, apiPost } from '@/lib/api-client';
import { useDialogA11y } from '@/lib/dialog-a11y';
import { useLanguage } from '@/components/language-provider';
import { WalletSecurityState, formatCountdown, lockoutDeadline, secondsUntil } from '@/lib/withdrawals';

export type WalletSecurityMode = 'set' | 'reset' | 'unlock';

type WalletSecurityDialogProps = {
  open: boolean;
  mode: WalletSecurityMode;
  pinSet: boolean;
  onClose: () => void;
  onSuccess: (state: WalletSecurityState, message: string) => void;
};

const COPY: Record<WalletSecurityMode, { title: string; intro: string; confirm: string; icon: typeof KeyRound }> = {
  set: {
    title: 'Set your withdrawal PIN',
    intro: 'This 4–6 digit PIN is required before any money leaves your wallet. Never share it with anyone.',
    confirm: 'Save PIN',
    icon: KeyRound,
  },
  reset: {
    title: 'Reset a forgotten PIN',
    intro: 'Confirm your account password, then choose a new withdrawal PIN. We will clear the 15-minute PIN lockout.',
    confirm: 'Reset PIN',
    icon: ShieldCheck,
  },
  unlock: {
    title: 'Unlock your wallet',
    intro: 'Enter your withdrawal PIN to allow withdrawals again. Your balance was never moved while locked.',
    confirm: 'Unlock wallet',
    icon: Unlock,
  },
};

function pinDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6);
}

export function WalletSecurityDialog({ open, mode, pinSet, onClose, onSuccess }: WalletSecurityDialogProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  useDialogA11y(open, dialogRef, onClose, busy);

  useEffect(() => {
    if (!open) return;
    setPin(''); setConfirmPin(''); setCurrentPin(''); setPassword('');
    setError(''); setRetryAt(null);
  }, [open, mode]);

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  const remaining = retryAt ? Math.max(0, Math.ceil((retryAt - clock) / 1000)) : 0;
  const needsConfirm = mode !== 'unlock';
  const pinsMatch = !needsConfirm || pin === confirmPin;
  const canSubmit = !busy && remaining === 0 && pin.length >= 4
    && (!needsConfirm || (confirmPin.length >= 4 && pinsMatch))
    && (mode !== 'set' || !pinSet || currentPin.length >= 4)
    && (mode !== 'reset' || password.length > 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    setBusy(true); setError('');
    try {
      let state: WalletSecurityState;
      let message: string;
      if (mode === 'set') {
        state = await apiPost<WalletSecurityState>('/wallet/set-pin', { pin, current_pin: pinSet ? currentPin : undefined });
        message = t(pinSet ? 'Withdrawal PIN updated.' : 'Withdrawal PIN set. You can now withdraw to your bank.');
      } else if (mode === 'reset') {
        state = await apiPost<WalletSecurityState>('/wallet/pin/reset', { password, pin });
        message = t('PIN reset. Enter it to unlock your wallet or withdraw.');
      } else {
        state = await apiPost<WalletSecurityState>('/wallet/lock', { locked: false, pin });
        message = t('Wallet unlocked. Withdrawals are available again.');
      }
      onSuccess(state, message);
      onClose();
    } catch (submitError) {
      if (submitError instanceof ApiError) {
        const seconds = Number(submitError.data?.retry_after_seconds ?? 0);
        const until = submitError.data?.locked_until;
        if (submitError.status === 429 || seconds > 0) {
          setRetryAt(lockoutDeadline(seconds > 0 ? seconds : 15 * 60));
          setError(t('Too many incorrect PIN attempts. Withdrawals are paused for 15 minutes.'));
        } else if (typeof until === 'string') {
          const left = secondsUntil(until);
          if (left > 0) setRetryAt(lockoutDeadline(left));
          setError(submitError.message);
        } else {
          setError(submitError.message);
        }
      } else {
        setError(submitError instanceof Error ? submitError.message : 'The wallet security change could not be saved.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;
  const copy = COPY[mode];
  const Icon = copy.icon;

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog-card wallet-security-card" role="dialog" aria-modal="true" aria-labelledby="wallet-security-title" aria-describedby="wallet-security-intro">
        <button type="button" className="dialog-close" onClick={onClose} disabled={busy} aria-label={t('Close')}><X size={20} /></button>
        <span className="dialog-icon" aria-hidden="true"><Icon size={22} /></span>
        <h2 id="wallet-security-title">{t(copy.title)}</h2>
        <p id="wallet-security-intro">{t(copy.intro)}</p>
        <form className="support-form wallet-security-form" onSubmit={(event) => void submit(event)}>
          {mode === 'set' && pinSet && (
            <label className="field"><span>{t('Current PIN')}</span>
              <input type="password" inputMode="numeric" autoComplete="current-password" maxLength={6} value={currentPin} onChange={(event) => setCurrentPin(pinDigits(event.target.value))} placeholder="••••" required />
            </label>
          )}
          {mode === 'reset' && (
            <label className="field"><span>{t('Account password')}</span>
              <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Your DE RIDE password" required />
            </label>
          )}
          <label className="field"><span>{mode === 'unlock' ? t('Withdrawal PIN') : t('New withdrawal PIN')}</span>
            <input type="password" inputMode="numeric" autoComplete={mode === 'unlock' ? 'current-password' : 'new-password'} maxLength={6} value={pin} onChange={(event) => setPin(pinDigits(event.target.value))} placeholder="4–6 digits" required />
          </label>
          {needsConfirm && (
            <label className="field"><span>{t('Confirm new PIN')}</span>
              <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={6} value={confirmPin} onChange={(event) => setConfirmPin(pinDigits(event.target.value))} placeholder="Repeat the PIN" required />
            </label>
          )}
          {needsConfirm && confirmPin.length >= 4 && !pinsMatch && <p className="inline-error" role="alert">{t('Those PINs do not match yet.')}</p>}
          {error && <p className="inline-error" role="alert">{error}</p>}
          {remaining > 0 && <p className="inline-hint wallet-lock-countdown" role="status"><Lock size={14} /> {t('Try again in {time}.', { time: formatCountdown(remaining) })}</p>}
          <div className="dialog-actions">
            <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button>
            <button type="submit" className="button-primary" disabled={!canSubmit}>{busy ? t('Saving…') : t(copy.confirm)}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
