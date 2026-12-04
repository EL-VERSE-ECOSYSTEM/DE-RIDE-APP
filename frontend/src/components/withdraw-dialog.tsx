'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Clock3, KeyRound, Lock, ShieldCheck, Wallet, X } from 'lucide-react';
import { AccountProfile, ApiError, apiPost } from '@/lib/api-client';
import { useDialogA11y } from '@/lib/dialog-a11y';
import { useLanguage } from '@/components/language-provider';
import {
  BankAccount, MIN_WITHDRAWAL_NGN, WITHDRAWAL_FEE_NGN, bankAccountLabel,
  formatCountdown, lockoutDeadline, money, secondsUntil, withdrawalBreakdown, withdrawalAmountValid,
} from '@/lib/withdrawals';
import { WalletSecurityDialog, type WalletSecurityMode } from '@/components/wallet-security-dialog';

type WithdrawResult = {
  id: string; status: string; amount_ngn: number; fee_ngn: number;
  net_amount_ngn: number; debit_amount_ngn: number; wallet_balance_ngn: number; replayed?: boolean;
};

type WithdrawDialogProps = {
  open: boolean;
  profile: AccountProfile | null;
  accounts: BankAccount[];
  selectedAccountId: string;
  onSelectAccount: (id: string) => void;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onSecurityChange: () => void;
};

function pinDigits(value: string): string {
  return value.replace(/\D/g, '').slice(0, 6);
}

export function WithdrawDialog({
  open, profile, accounts, selectedAccountId, onSelectAccount, onClose, onSuccess, onSecurityChange,
}: WithdrawDialogProps) {
  const { t } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [amount, setAmount] = useState('5000');
  const [pin, setPin] = useState('');
  const [accountId, setAccountId] = useState(selectedAccountId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [securityMode, setSecurityMode] = useState<WalletSecurityMode | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [retryAt, setRetryAt] = useState<number | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  useDialogA11y(open && securityMode === null, dialogRef, onClose, busy);

  useEffect(() => {
    if (!open) return;
    setPin(''); setError('');
    setRetryAt(profile?.wallet_pin_locked_until ? lockoutDeadline(secondsUntil(profile.wallet_pin_locked_until)) : null);
    setAccountId((current) => current || selectedAccountId);
    if (!idempotencyKey) setIdempotencyKey(crypto.randomUUID());
  }, [open, selectedAccountId, profile?.wallet_pin_locked_until, idempotencyKey]);

  useEffect(() => { setAccountId(selectedAccountId); }, [selectedAccountId]);

  useEffect(() => {
    if (!retryAt) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [retryAt]);

  const remaining = retryAt ? Math.max(0, Math.ceil((retryAt - clock) / 1000)) : 0;
  const amountNumber = Number(amount);
  const amountValid = withdrawalAmountValid(amountNumber);
  const breakdown = withdrawalBreakdown(amountValid ? amountNumber : 0);
  const account = accounts.find((item) => item.id === accountId) ?? null;
  const balance = profile?.wallet_balance_ngn ?? 0;
  const insufficient = amountValid && breakdown.debit > balance;
  const pinReady = pin.length >= 4;
  const canSubmit = !busy && remaining === 0 && amountValid && !insufficient && pinReady && Boolean(account);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !account) return;
    setBusy(true); setError('');
    try {
      const result = await apiPost<WithdrawResult>('/wallet/withdraw', {
        amount_ngn: amountNumber,
        bank_account_id: account.id,
        pin,
      }, { headers: { 'X-Idempotency-Key': idempotencyKey } });
      setIdempotencyKey(crypto.randomUUID());
      setPin('');
      onSuccess(result.replayed
        ? `This withdrawal was already submitted. Current status: ${result.status.replaceAll('_', ' ').toLowerCase()}.`
        : `${money(result.net_amount_ngn)} is on its way to ${bankAccountLabel(account)}. ${money(result.debit_amount_ngn)} was debited (including ${money(result.fee_ngn)} fee). New balance: ${money(result.wallet_balance_ngn)}.`);
      onClose();
    } catch (submitError) {
      if (submitError instanceof ApiError) {
        const seconds = Number(submitError.data?.retry_after_seconds ?? 0);
        if (submitError.status === 429 || seconds > 0) {
          setRetryAt(lockoutDeadline(seconds > 0 ? seconds : 15 * 60));
          setError(t('Too many incorrect PIN attempts. Withdrawals are paused for 15 minutes.'));
        } else if (submitError.code === 'ERR_WALLET_PIN_NOT_SET') {
          onSecurityChange();
          setSecurityMode('set');
        } else if (submitError.code === 'ERR_WALLET_LOCKED') {
          onSecurityChange();
          setSecurityMode('unlock');
        } else {
          setError(submitError.message);
        }
      } else {
        setError(submitError instanceof Error ? submitError.message : 'Withdrawal could not be submitted.');
      }
    } finally {
      setBusy(false);
    }
  }

  if (!open) return null;

  if (securityMode) {
    return (
      <WalletSecurityDialog
        open
        mode={securityMode}
        pinSet={Boolean(profile?.wallet_pin_set)}
        onClose={() => setSecurityMode(null)}
        onSuccess={(state, message) => {
          setSecurityMode(null);
          setError('');
          setRetryAt(state.wallet_pin_locked_until ? lockoutDeadline(secondsUntil(state.wallet_pin_locked_until)) : null);
          onSecurityChange();
          if (!state.pin_set) setError(message);
        }}
      />
    );
  }

  if (remaining > 0) {
    return (
      <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <div ref={dialogRef} tabIndex={-1} className="dialog-card" role="alertdialog" aria-modal="true" aria-labelledby="withdraw-lockout-title" aria-describedby="withdraw-lockout-copy">
          <button type="button" className="dialog-close" onClick={onClose} aria-label={t('Close')}><X size={20} /></button>
          <span className="dialog-icon is-destructive" aria-hidden="true"><Lock size={22} /></span>
          <h2 id="withdraw-lockout-title">{t('Withdrawals paused')}</h2>
          <p id="withdraw-lockout-copy">{t('Three incorrect PIN attempts paused withdrawals for your safety. We also emailed a security alert to {email}. No money left your wallet.', { email: profile?.email ?? 'your verified email' })}</p>
          <p className="wallet-lock-countdown" role="status"><Clock3 size={15} /> {t('Try again in {time}.', { time: formatCountdown(remaining) })}</p>
          <div className="dialog-actions">
            <button type="button" className="button-secondary" onClick={onClose}>{t('Close')}</button>
            <button type="button" className="button-primary" disabled={remaining > 0} onClick={() => { setRetryAt(null); setError(''); }}>{t('Try again')}</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div ref={dialogRef} tabIndex={-1} className="dialog-card withdraw-dialog" role="dialog" aria-modal="true" aria-labelledby="withdraw-dialog-title" aria-describedby="withdraw-dialog-copy">
        <button type="button" className="dialog-close" onClick={onClose} disabled={busy} aria-label={t('Close')}><X size={20} /></button>
        <span className="dialog-icon" aria-hidden="true"><Wallet size={22} /></span>
        <h2 id="withdraw-dialog-title">{t('Withdraw to bank')}</h2>
        <p id="withdraw-dialog-copy">{t('A flat {fee} platform fee applies. Your bank receives the full amount you enter.', { fee: money(WITHDRAWAL_FEE_NGN) })}</p>

        <form className="support-form withdraw-dialog-form" onSubmit={(event) => void submit(event)}>
          <label className="field"><span>{t('Amount to send (₦)')}</span>
            <input type="number" inputMode="numeric" min={MIN_WITHDRAWAL_NGN} max={5_000_000} step="50" value={amount} onChange={(event) => setAmount(event.target.value)} autoFocus required />
          </label>
          <div className="ticket-filters">
            {[1_000, 5_000, 10_000, 50_000].map((value) => (
              <button type="button" key={value} className={amount === String(value) ? 'is-active' : ''} onClick={() => setAmount(String(value))}>{money(value)}</button>
            ))}
          </div>

          {accounts.length > 1 ? (
            <label className="field"><span>{t('Send to')}</span>
              <select value={accountId} onChange={(event) => { setAccountId(event.target.value); onSelectAccount(event.target.value); }}>
                {accounts.map((item) => <option key={item.id} value={item.id}>{bankAccountLabel(item)} · {item.account_name}</option>)}
              </select>
            </label>
          ) : account ? (
            <div className="withdraw-destination"><ShieldCheck size={15} /><span><b>{bankAccountLabel(account)}</b><small>{account.account_name}</small></span></div>
          ) : (
            <p className="inline-error" role="alert">{t('Add and verify a bank account before withdrawing.')}</p>
          )}

          <div className="withdraw-summary" aria-live="polite">
            <span>{t('Amount to bank')} <b>{amountValid ? money(breakdown.payout) : '—'}</b></span>
            <span>{t('Platform fee')} <b>{money(breakdown.fee)}</b></span>
            <span>{t('Total debited')} <b>{amountValid ? money(breakdown.debit) : '—'}</b></span>
            <span>{t('Available balance')} <b>{money(balance)}</b></span>
          </div>
          {insufficient && <p className="inline-error" role="alert">{t('Your balance covers withdrawals up to {max}. Lower the amount or add funds.', { max: money(Math.max(0, balance - WITHDRAWAL_FEE_NGN)) })}</p>}
          {!amountValid && amount !== '' && <p className="inline-hint">{t('Enter an amount from {min} to {max}.', { min: money(MIN_WITHDRAWAL_NGN), max: money(5_000_000) })}</p>}

          <label className="field"><span>{t('Withdrawal PIN')}</span>
            <input type="password" inputMode="numeric" autoComplete="current-password" maxLength={6} value={pin} onChange={(event) => setPin(pinDigits(event.target.value))} placeholder="4–6 digits" required />
          </label>
          <button type="button" className="inline-link withdraw-forgot" onClick={() => setSecurityMode('reset')}><KeyRound size={14} /> {t('Forgot PIN?')}</button>

          {error && <p className="inline-error" role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" className="button-secondary" onClick={onClose} disabled={busy}>{t('Cancel')}</button>
            <button type="submit" className="button-primary" disabled={!canSubmit}>
              {busy ? t('Submitting…') : <>{t('Withdraw')} {amountValid ? money(breakdown.payout) : ''} <ArrowUpRight size={15} /></>}
            </button>
          </div>
          {!profile?.email_verified && <p className="inline-hint">{t('Verify your email before withdrawing funds.')}</p>}
        </form>
      </div>
    </div>
  );
}
