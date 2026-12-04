'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowDownLeft, ArrowUpRight, Clock3, KeyRound, Lock, Mail, RefreshCw, ShieldCheck,
  Unlock, Wallet as WalletIcon,
} from 'lucide-react';
import { AccountProfile, ApiError, apiGet, apiPatch, apiPost } from '@/lib/api-client';
import { useConfirm } from '@/components/confirm-provider';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import { WalletSecurityDialog, type WalletSecurityMode } from '@/components/wallet-security-dialog';
import { WalletSecurityState, money } from '@/lib/withdrawals';

type Ledger = {
  id: string; category: string; amount_ngn: number; created_at: string;
  receipt_id?: string | null; platform_fee_ngn?: number; payout_amount_ngn?: number | null;
};
const naira = money;

export default function WalletPage() {
  const { t } = useLanguage();
  const { confirmAction } = useConfirm();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [security, setSecurity] = useState<WalletSecurityState | null>(null);
  const [ledger, setLedger] = useState<Ledger[]>([]);
  const [amount, setAmount] = useState('2000');
  const [busy, setBusy] = useState(false);
  const [securityMode, setSecurityMode] = useState<WalletSecurityMode | null>(null);
  const [securityBusy, setSecurityBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [me, tx, walletSecurity] = await Promise.all([
        apiGet<AccountProfile>('/me'),
        apiGet<{ transactions: Ledger[] }>('/transactions?category=WALLET_FUNDING'),
        apiGet<WalletSecurityState>('/wallet/security'),
      ]);
      setProfile(me);
      setSecurity(walletSecurity);
      setLedger(tx.transactions ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : t('Your wallet') + ' unavailable.');
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') !== 'return') return;
    const reference = params.get('reference');
    if (!reference) { setError('Payment reference was not returned.'); return; }
    setMessage(t('Confirming your Paystack payment…'));
    void (async () => {
      try {
        await apiGet(`/payments/verify?reference=${encodeURIComponent(reference)}`);
        setMessage(t('Payment verified.'));
        window.history.replaceState({}, '', '/wallet');
        await load();
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Payment has not settled yet.');
      }
    })();
  }, [load, t]);

  async function fund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = Number(amount);
    if (!Number.isSafeInteger(parsed) || parsed < 100 || parsed > 5_000_000) {
      setError('Enter an amount from ₦100 to ₦5,000,000.');
      return;
    }
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await apiPost<{ authorization_url: string }>('/wallet/fund', { amount_ngn: parsed }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      if (!result.authorization_url) throw new Error('Payment authorization is still being prepared. Please try again.');
      window.location.assign(result.authorization_url);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Wallet funding failed.');
    } finally {
      setBusy(false);
    }
  }

  async function lockWallet() {
    const approved = await confirmAction({
      title: 'Lock your wallet?',
      message: 'New withdrawals will be blocked immediately. You will need your withdrawal PIN to unlock it.',
      confirmLabel: 'Lock wallet',
    });
    if (!approved) return;
    setSecurityBusy(true); setError(''); setMessage('');
    try {
      setSecurity(await apiPost<WalletSecurityState>('/wallet/lock', { locked: true }));
      setMessage(t('Wallet locked. Withdrawals are paused until you unlock it.'));
    } catch (lockError) {
      setError(lockError instanceof Error ? lockError.message : 'Your wallet could not be locked.');
    } finally {
      setSecurityBusy(false);
    }
  }

  async function toggleEmailAlerts() {
    if (!security) return;
    setSecurityBusy(true); setError(''); setMessage('');
    try {
      setSecurity(await apiPatch<WalletSecurityState>('/wallet/security', { email_alerts: !security.email_alerts }));
      setMessage(security.email_alerts ? 'Security email alerts turned off.' : 'Security email alerts turned on.');
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Email alert preference could not be saved.');
    } finally {
      setSecurityBusy(false);
    }
  }

  const pinSet = Boolean(security?.pin_set ?? profile?.wallet_pin_set);
  const walletLocked = Boolean(security?.is_wallet_locked ?? profile?.is_wallet_locked);

  return (
    <WorkspaceShell title={t('Your wallet')} subtitle="Fund your balance securely and review activity with signed receipts." role={profile?.active_role}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {message && <p className="inline-success" role="status"><ShieldCheck size={14} /> {message}</p>}

      {walletLocked && (
        <section className="wallet-locked-banner" role="alert">
          <span className="wallet-locked-icon"><Lock size={20} /></span>
          <div>
            <b>{t('Wallet locked')}</b>
            <p>{t('Your money is safe and still in your wallet. Unlock with your withdrawal PIN to send funds to your bank.')}</p>
          </div>
          <button type="button" className="button-primary" onClick={() => setSecurityMode('unlock')}><Unlock size={15} /> {t('Unlock wallet')}</button>
        </section>
      )}

      <div className="wallet-workspace-grid">
        <section className="wallet-workspace-balance">
          <span className="eyebrow"><WalletIcon size={15} /> {t('Available balance')}</span>
          <strong>{profile ? naira(profile.wallet_balance_ngn) : '—'}</strong>
          <p>Balance updates only after payment verification.</p>
          <div className="wallet-workspace-foot">
            <span><ShieldCheck size={14} /> Verified account ledger</span>
            <span>{profile?.email_verified ? 'Email verified' : 'Verification required'}</span>
          </div>
          <Link href="/withdraw" className="button-primary wallet-withdraw-cta"><ArrowUpRight size={15} /> Withdraw to bank</Link>
        </section>
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">ADD MONEY</span><h2>{t('Fund wallet')}</h2><p>Pay securely through Paystack. Credits settle only after confirmation.</p></div><ArrowDownLeft size={20} /></div>
          <form className="support-form" style={{ marginTop: 14 }} onSubmit={(event) => void fund(event)}>
            <label className="field"><span>{t('Amount (₦)')}</span><input type="number" min="100" max="5000000" step="100" value={amount} onChange={(event) => setAmount(event.target.value)} required /></label>
            <div className="ticket-filters">
              {[1000, 2000, 5000, 10000].map((value) => <button type="button" key={value} className={amount === String(value) ? 'is-active' : ''} onClick={() => setAmount(String(value))}>₦{value.toLocaleString('en-NG')}</button>)}
            </div>
            <button type="submit" className="button-primary" disabled={busy || !profile?.email_verified}>{busy ? 'Preparing payment…' : t('Continue to Paystack')} <ArrowUpRight size={15} /></button>
            {!profile?.email_verified && <p className="inline-hint">Verify your email before funding your wallet.</p>}
          </form>
        </section>
      </div>

      <section className="surface-card wallet-security-panel" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead">
          <div><span className="eyebrow">WALLET SECURITY</span><h2>{t('PIN, lock and alerts')}</h2><p>{t('Withdrawals require a PIN. Three wrong attempts pause payouts for 15 minutes and trigger a security email.')}</p></div>
          <ShieldCheck size={20} />
        </div>
        <div className="wallet-security-grid">
          <article className="wallet-security-item">
            <span className={`wallet-security-icon ${pinSet ? 'is-ok' : ''}`}><KeyRound size={18} /></span>
            <div><b>{pinSet ? t('Withdrawal PIN is set') : t('No withdrawal PIN yet')}</b><p>{pinSet ? 'You can change it using your current PIN.' : t('Protect your wallet with a 4–6 digit PIN before your first bank payout. Three wrong attempts pause withdrawals for 15 minutes.')}</p></div>
            <button type="button" className="button-secondary" onClick={() => setSecurityMode('set')}>{pinSet ? t('Change PIN') : t('Set PIN')}</button>
          </article>
          <article className="wallet-security-item">
            <span className={`wallet-security-icon ${walletLocked ? 'is-locked' : ''}`}>{walletLocked ? <Lock size={18} /> : <Unlock size={18} />}</span>
            <div><b>{walletLocked ? t('Wallet locked') : t('Wallet unlocked')}</b><p>{walletLocked ? 'Withdrawals are blocked until you enter your PIN.' : 'Lock withdrawals instantly if you notice unusual activity.'}</p></div>
            {walletLocked ? (
              <button type="button" className="button-secondary" onClick={() => setSecurityMode('unlock')}><Unlock size={14} /> {t('Unlock wallet')}</button>
            ) : (
              <button type="button" className="button-secondary" disabled={!pinSet || securityBusy} onClick={() => void lockWallet()}><Lock size={14} /> {securityBusy ? 'Working…' : t('Lock wallet')}</button>
            )}
          </article>
          <article className="wallet-security-item">
            <span className={`wallet-security-icon ${security?.email_alerts ? 'is-ok' : ''}`}><Mail size={18} /></span>
            <div><b>Security email alerts</b><p>{security?.email_alerts ? 'We email you when a PIN lockout or payout change happens.' : 'Security alerts are turned off. Critical PIN lockout emails are still sent.'}</p></div>
            <button type="button" className="button-secondary" role="switch" aria-checked={Boolean(security?.email_alerts)} disabled={securityBusy} onClick={() => void toggleEmailAlerts()}>{security?.email_alerts ? 'Turn off' : 'Turn on'}</button>
          </article>
        </div>
        <button type="button" className="inline-link" onClick={() => setSecurityMode('reset')}><KeyRound size={14} /> Forgot your PIN? Reset it with your account password</button>
      </section>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">WALLET HISTORY</span><h2>{t('Recent activity')}</h2><p>{ledger.length} funding entr{ledger.length === 1 ? 'y' : 'ies'}</p></div><Link className="button-secondary" href="/transactions">All transactions <ArrowUpRight size={14} /></Link></div>
        <div className="transaction-list">
          {ledger.length === 0 ? <div className="empty-state"><WalletIcon size={22} style={{ marginBottom: 8 }} /><br />No completed wallet funding yet.</div> : ledger.map((row) => (
            <article className="transaction-row" key={row.id}>
              <span className="transaction-icon"><ArrowDownLeft size={18} /></span>
              <div className="transaction-info"><b>Wallet funding</b><small>{new Date(row.created_at).toLocaleString('en-NG')}</small></div>
              <strong className="transaction-credit">+{naira(row.amount_ngn)}</strong>
              {row.receipt_id ? <Link className="receipt-button" href={`/transactions?receipt=${encodeURIComponent(row.receipt_id)}`}><ShieldCheck size={15} /> {t('Receipt')}</Link> : <span className="receipt-unavailable"><Clock3 size={15} /></span>}
            </article>
          ))}
        </div>
      </section>
      <button type="button" className="inline-link" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>

      <WalletSecurityDialog
        open={securityMode !== null}
        mode={securityMode ?? 'set'}
        pinSet={pinSet}
        onClose={() => setSecurityMode(null)}
        onSuccess={(state, successMessage) => {
          setSecurity(state);
          setMessage(successMessage);
          setSecurityMode(null);
          void load();
        }}
      />
    </WorkspaceShell>
  );
}
