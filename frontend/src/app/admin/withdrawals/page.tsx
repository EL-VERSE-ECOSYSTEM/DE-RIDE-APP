'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, ShieldAlert, ShieldCheck, Wallet } from 'lucide-react';
import { ApiError, apiGet, apiPost } from '@/lib/api-client';
import { useConfirm } from '@/components/confirm-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import { Withdrawal, bankAccountLabel, money, statusBadgeClass, statusCopy, canReview } from '@/lib/withdrawals';

type Filter = 'PENDING_REVIEW' | 'APPROVED' | 'PROCESSING' | 'ALL' | 'COMPLETED' | 'PROBLEMS';
const FILTERS: Filter[] = ['PENDING_REVIEW', 'APPROVED', 'PROCESSING', 'ALL', 'COMPLETED', 'PROBLEMS'];

export default function AdminWithdrawalsPage() {
  const { confirmAction } = useConfirm();
  const [items, setItems] = useState<Withdrawal[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<Filter>('PENDING_REVIEW');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (silent = false) => {
    try {
      const data = await apiGet<{ withdrawals: Withdrawal[] }>('/admin/withdrawals');
      setItems(data.withdrawals ?? []);
      if (!silent) setError('');
    } catch (loadError) {
      setError(loadError instanceof ApiError && loadError.status === 401
        ? 'Sign in to continue.'
        : loadError instanceof Error ? loadError.message : 'Withdrawal queue could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const hasPending = items.some((item) => ['PENDING_REVIEW', 'APPROVED', 'PROCESSING'].includes(item.status));
  useEffect(() => {
    if (!hasPending) return;
    const timer = window.setInterval(() => { void load(true); }, 15_000);
    return () => window.clearInterval(timer);
  }, [hasPending, load]);

  const visible = useMemo(() => items.filter((item) => {
    if (filter === 'ALL') return true;
    if (filter === 'COMPLETED') return item.status === 'SUCCEEDED';
    if (filter === 'PROBLEMS') return ['FAILED', 'REJECTED', 'REVERSED'].includes(item.status);
    return item.status === filter;
  }), [items, filter]);
  const pendingCount = items.filter((item) => item.status === 'PENDING_REVIEW').length;
  const reviewValue = (id: string) => (reasons[id] ?? '').trim();

  async function decide(item: Withdrawal, decision: 'APPROVED' | 'REJECTED') {
    const reason = reviewValue(item.id);
    if (decision === 'REJECTED' && reason.length < 5) {
      setError('Record a rejection reason of at least five characters.');
      return;
    }
    const confirmed = await confirmAction({
      title: decision === 'APPROVED' ? `Approve ${money(item.amount_ngn)} bank payout?` : `Reject ${money(item.amount_ngn)} payout?`,
      message: decision === 'APPROVED'
        ? `Approving sends ${money(item.amount_ngn)} to ${bankAccountLabel(item)} through Paystack. The user was debited ${money(item.debit_amount_ngn ?? item.amount_ngn + item.fee_ngn)} (including the ${money(item.fee_ngn)} platform fee). This moves real money and cannot be undone after settlement.`
        : 'Rejecting returns the full debit — payout plus platform fee — to the user wallet immediately and records the reason for audit.',
      confirmLabel: decision === 'APPROVED' ? 'Approve payout' : 'Reject and refund',
      destructive: decision === 'REJECTED',
    });
    if (!confirmed) return;
    setBusy(item.id); setError(''); setNotice('');
    try {
      await apiPost(`/admin/withdrawals/${item.id}/review`, { decision, reason });
      setNotice(decision === 'APPROVED'
        ? 'Payout approved. The transfer worker will submit it to Paystack shortly.'
        : 'Withdrawal rejected and the wallet was re-credited.');
      setReasons((current) => ({ ...current, [item.id]: '' }));
      await load();
    } catch (decisionError) {
      setError(decisionError instanceof Error ? decisionError.message : 'Review could not be recorded.');
    } finally {
      setBusy('');
    }
  }

  return (
    <WorkspaceShell
      title="Withdrawal approvals"
      subtitle="Review bank payouts before they are sent through Paystack Transfers."
      backHref="/admin"
      role="ADMIN"
    >
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status"><ShieldCheck size={14} /> {notice}</p>}
      <div className="stat-grid">
        <div className="stat-card"><span>Awaiting review</span><strong>{pendingCount}</strong><small>Requests blocking payout</small></div>
        <div className="stat-card"><span>Approved / processing</span><strong>{items.filter((item) => ['APPROVED', 'PROCESSING'].includes(item.status)).length}</strong><small>Handed to Paystack worker</small></div>
        <div className="stat-card"><span>Completed</span><strong>{items.filter((item) => item.status === 'SUCCEEDED').length}</strong><small>Settled bank transfers</small></div>
        <div className="stat-card"><span>Problems</span><strong>{items.filter((item) => ['FAILED', 'REJECTED', 'REVERSED'].includes(item.status)).length}</strong><small>Failed or returned to wallet</small></div>
      </div>
      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead">
          <div><span className="eyebrow">RISK QUEUE</span><h2>Withdrawal requests</h2><p>Approval is irreversible once Paystack settles. Rejections refund the user immediately.</p></div>
          <div className="console-actions">
            <select aria-label="Filter withdrawals" value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
              {FILTERS.map((key) => <option key={key} value={key}>{key === 'PENDING_REVIEW' ? 'Awaiting review' : key.toLowerCase()}</option>)}
            </select>
            <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>
          </div>
        </div>
        {hasPending && <p className="inline-hint" role="status"><RefreshCw size={14} /> The queue refreshes automatically every 15 seconds.</p>}
        {visible.length === 0 ? <div className="empty-state" style={{ marginTop: 14 }}><ShieldAlert size={22} style={{ marginBottom: 8 }} /><br />No withdrawals match this filter.</div> : (
          <div className="timeline" style={{ marginTop: 14 }}>
            {visible.map((item) => (
              <article className="role-request-row" key={item.id}>
                <div className="workspace-pagehead">
                  <div>
                    <strong>{item.display_name || 'DE RIDE user'} · {statusCopy(item.status)}</strong>
                    <p>{item.email || 'Email unavailable'} · {new Date(item.created_at).toLocaleString('en-NG')}</p>
                  </div>
                  <span className={statusBadgeClass(item.status)}>{statusCopy(item.status)}</span>
                </div>
                <div className="withdrawal-amounts">
                  <div><span>Amount to bank</span><strong>{money(item.amount_ngn)}</strong></div>
                  <div><span>Platform fee</span><strong>{money(item.fee_ngn)}</strong></div>
                  <div><span>Total debited</span><strong>{money(item.debit_amount_ngn ?? item.amount_ngn + item.fee_ngn)}</strong></div>
                </div>
                <div className="withdrawal-meta">
                  <code>{item.reference}</code>
                  <span><Wallet size={13} /> {bankAccountLabel(item)}</span>
                  <span>{item.account_name}</span>
                  {item.transfer_code && <span>{item.transfer_code}</span>}
                </div>
                {item.failure_reason && <p className="inline-error" role="status">{item.failure_reason}</p>}
                {canReview(item) && (
                  <>
                    <label className="field" style={{ marginTop: 12 }}>
                      <span>Review note {item.status === 'PENDING_REVIEW' ? '(required to reject)' : ''}</span>
                      <textarea rows={2} value={reasons[item.id] ?? ''} placeholder="Record what you verified before making a decision" onChange={(event) => setReasons((current) => ({ ...current, [item.id]: event.target.value }))} />
                    </label>
                    <div className="console-actions" style={{ marginTop: 12 }}>
                      <button type="button" className="button-primary" disabled={busy !== ''} onClick={() => void decide(item, 'APPROVED')}>Approve payout</button>
                      <button type="button" className="button-danger" disabled={busy !== ''} onClick={() => void decide(item, 'REJECTED')}>Reject and refund</button>
                    </div>
                  </>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
      <p className="inline-hint"><ShieldCheck size={14} /> Only verified bank accounts can be paid. Transfer success, failure and reversal are driven by Paystack webhooks, never by browser callbacks.</p>
    </WorkspaceShell>
  );
}
