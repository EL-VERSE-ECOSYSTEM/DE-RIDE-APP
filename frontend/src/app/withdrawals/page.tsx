'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Banknote, Download, FileCheck2, RefreshCw, ShieldCheck } from 'lucide-react';
import { AccountProfile, ApiError, apiGet } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import {
  WITHDRAWAL_FEE_NGN, Withdrawal, downloadWithdrawalReceipt, money, statusBadgeClass, statusCopy,
  withdrawalNeedsAttention,
} from '@/lib/withdrawals';

type Filter = 'ALL' | 'PENDING' | 'COMPLETED' | 'PROBLEMS';
const FILTERS: Filter[] = ['ALL', 'PENDING', 'COMPLETED', 'PROBLEMS'];

export default function WithdrawalsPage() {
  const { t } = useLanguage();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [items, setItems] = useState<Withdrawal[]>([]);
  const [filter, setFilter] = useState<Filter>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receiptMessage, setReceiptMessage] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [me, data] = await Promise.all([
        apiGet<AccountProfile>('/me'),
        apiGet<{ withdrawals: Withdrawal[] }>('/wallet/withdrawals'),
      ]);
      setProfile(me);
      setItems(data.withdrawals ?? []);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof ApiError && loadError.status === 401
        ? t('Sign in to continue.')
        : loadError instanceof Error ? loadError.message : t('Withdrawals could not be loaded.'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const hasPending = items.some((item) => ['PENDING_REVIEW', 'APPROVED', 'PROCESSING'].includes(item.status));
  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(() => { void load(true); }, 15_000);
    return () => window.clearInterval(timer);
  }, [hasPending, load]);

  const visible = useMemo(() => items.filter((item) => {
    if (filter === 'ALL') return true;
    if (filter === 'PENDING') return ['PENDING_REVIEW', 'APPROVED', 'PROCESSING'].includes(item.status);
    if (filter === 'COMPLETED') return item.status === 'SUCCEEDED';
    return withdrawalNeedsAttention(item);
  }), [items, filter]);

  async function downloadReceipt(item: Withdrawal) {
    if (!item.receipt_id) { setReceiptMessage('A signed receipt is not available for this withdrawal.'); return; }
    try {
      setReceiptMessage(await downloadWithdrawalReceipt(item.receipt_id, item.id));
    } catch (receiptError) {
      setReceiptMessage(receiptError instanceof Error ? receiptError.message : 'This receipt could not be verified.');
    }
  }

  return (
    <WorkspaceShell
      title={t('Withdrawals')}
      subtitle="Track every bank payout from submission to final provider settlement."
      backHref="/wallet"
      role={profile?.active_role}
    >
      {error && <p className="inline-error" role="alert">{error}</p>}
      {receiptMessage && <p className="inline-success" role="status"><ShieldCheck size={14} /> {receiptMessage}</p>}
      <div className="support-actions-bar">
        <div className="ticket-filters">
          {FILTERS.map((key) => <button type="button" key={key} className={filter === key ? 'is-active' : ''} onClick={() => setFilter(key)}>{key.toLowerCase()}</button>)}
        </div>
        <div className="console-actions">
          <Link href="/withdraw" className="button-primary">New withdrawal <ArrowUpRight size={14} /></Link>
          <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
        </div>
      </div>
      {hasPending && <p className="inline-hint" role="status"><RefreshCw size={14} /> Pending payouts refresh automatically every 15 seconds.</p>}
      <section className="surface-card" style={{ marginTop: 14 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">PAYOUT LEDGER</span><h2>{t('Your withdrawal history')}</h2><p>{visible.length} record{visible.length === 1 ? '' : 's'}</p></div><Banknote size={20} /></div>
        {loading ? <div className="empty-state" style={{ marginTop: 12 }}>Loading withdrawal history…</div> : visible.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 12 }}><FileCheck2 size={22} style={{ marginBottom: 8 }} /><br />No withdrawals match this filter.</div>
        ) : (
          <div className="withdrawal-timeline">
            {visible.map((item) => (
              <article className="withdrawal-card" key={item.id}>
                <div className="withdrawal-card-head">
                  <div><strong>{item.bank_name} •••• {item.last4}</strong><p>{item.account_name} · {new Date(item.created_at).toLocaleString('en-NG')}</p></div>
                  <span className={statusBadgeClass(item.status)}>{statusCopy(item.status)}</span>
                </div>
                <div className="withdrawal-amounts">
                  <div><span>Amount to bank</span><strong>{money(item.amount_ngn)}</strong></div>
                  <div><span>Platform fee</span><strong>{money(item.fee_ngn)}</strong></div>
                  <div><span>Total debited</span><strong>{money(item.debit_amount_ngn ?? item.amount_ngn + item.fee_ngn)}</strong></div>
                </div>
                <div className="withdrawal-meta">
                  <code>{item.reference}</code>
                  {item.transfer_code && <span>Transfer {item.transfer_code}</span>}
                  {item.settled_at && <span>Settled {new Date(item.settled_at).toLocaleString('en-NG')}</span>}
                </div>
                {item.failure_reason && <p className="inline-error" role="status">{item.failure_reason}</p>}
                <div className="console-actions">
                  {item.receipt_id ? (
                    <button type="button" className="receipt-button" onClick={() => void downloadReceipt(item)}><FileCheck2 size={15} /> Signed receipt <Download size={14} /></button>
                  ) : <span className="receipt-unavailable">Receipt pending</span>}
                  {item.status === 'PENDING_REVIEW' && <Link className="button-secondary" href="/wallet">View wallet</Link>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <p className="inline-hint"><ShieldCheck size={14} /> Failed or rejected payouts return the full debit — amount plus the {money(WITHDRAWAL_FEE_NGN)} fee — to your wallet and create a signed reversal receipt.</p>
    </WorkspaceShell>
  );
}
