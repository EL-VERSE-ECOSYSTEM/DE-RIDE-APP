'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, Download, FileCheck2, Filter, RefreshCw, ShieldCheck } from 'lucide-react';
import { ApiError, apiGet } from '@/lib/api-client';
import { ReceiptResponse, verifySignedReceipt } from '@/lib/receipt-verifier';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type Tx = {
  id: string; category: string; amount_ngn: number; created_at: string;
  platform_fee_ngn?: number; payout_amount_ngn?: number | null;
  receipt_id?: string | null; payment_intent_id?: string | null;
};
type Envelope = { claims: string; signature: string; key_id?: string };

const TABS = ['ALL', 'WALLET_FUNDING', 'WITHDRAWAL', 'WITHDRAWAL_REVERSAL', 'TICKET_PURCHASE', 'RIDER_ORDER', 'REFUND', 'SUBSCRIPTION', 'VTU_DATA', 'AMEBO_TOKENS'];
const money = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);

export default function TransactionsPage() {
  const { t } = useLanguage();
  const [items, setItems] = useState<Tx[]>([]);
  const [active, setActive] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [receiptMessage, setReceiptMessage] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGet<{ transactions: Tx[] }>('/transactions');
      setItems(data.transactions ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : t('Transactions') + ' unavailable.');
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);
  const visible = useMemo(() => active === 'ALL' ? items : items.filter((item) => item.category === active), [active, items]);

  async function downloadReceipt(tx: Tx) {
    if (!tx.receipt_id) { setReceiptMessage(t('A signed receipt is not available for this transaction.')); return; }
    setReceiptMessage(t('Verifying signed receipt…'));
    try {
      const response = await apiGet<ReceiptResponse>(`/transactions/${encodeURIComponent(tx.receipt_id)}/receipt`);
      const envelope = JSON.parse(response.signed_payload) as Envelope;
      if (!await verifySignedReceipt(response, envelope)) throw new Error(t('This receipt could not be verified.'));
      const blob = new Blob([JSON.stringify({ type: response.type, key_id: response.key_id, claims: response.claims, signed_payload: envelope, issued_at: response.issued_at }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `deride-receipt-${tx.id}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      setReceiptMessage(t('Signature verified. Receipt downloaded.'));
    } catch (error) {
      setReceiptMessage(error instanceof Error ? error.message : t('This receipt could not be verified.'));
    }
  }

  return (
    <WorkspaceShell title={t('Transactions')} subtitle="Payment activity by category with cryptographically verified receipts." role="PASSENGER">
      <div className="support-actions-bar">
        <div className="ticket-filters">
          {TABS.map((key) => <button type="button" key={key} className={active === key ? 'is-active' : ''} onClick={() => setActive(key)}>{key.replaceAll('_', ' ').toLowerCase()}</button>)}
        </div>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
      </div>
      {receiptMessage && <p className="inline-success" role="status"><ShieldCheck size={14} /> {receiptMessage}</p>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      <section className="surface-card" style={{ marginTop: 14 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">ACCOUNT ACTIVITY</span><h2>{t('Recent activity')}</h2><p>{visible.length} record{visible.length === 1 ? '' : 's'}</p></div><Filter size={20} /></div>
        <div className="transaction-list">
          {loading ? <div className="empty-state">Loading transaction history…</div> : visible.length === 0 ? (
            <div className="empty-state"><FileCheck2 size={22} style={{ marginBottom: 8 }} /><br />{t('No activity yet.')}</div>
          ) : visible.map((item) => (
            <article className="transaction-row" key={item.id}>
              <span className="transaction-icon">{item.amount_ngn >= 0 ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}</span>
              <div className="transaction-info">
                <b>{item.category.replaceAll('_', ' ')}</b>
                <small>{new Date(item.created_at).toLocaleString('en-NG')}</small>
                {item.category === 'WITHDRAWAL' && (
                  <small>Bank payout {money(item.payout_amount_ngn ?? 0)} · platform fee {money(item.platform_fee_ngn ?? 0)}</small>
                )}
                <code>{item.id}</code>
              </div>
              <strong className={item.amount_ngn >= 0 ? 'transaction-credit' : 'transaction-debit'}>{item.amount_ngn >= 0 ? '+' : ''}{money(item.amount_ngn)}</strong>
              {item.receipt_id ? (
                <button type="button" className="receipt-button" onClick={() => void downloadReceipt(item)}><FileCheck2 size={15} /> {t('Receipt')} <Download size={14} /></button>
              ) : <span className="receipt-unavailable">{t('No receipt')}</span>}
            </article>
          ))}
        </div>
      </section>
      <p className="inline-hint"><ShieldCheck size={14} /> Receipt signatures are checked in your browser against the current signed key ID. Rotated-out keys fail closed.</p>
      <Link className="inline-link" href="/wallet">{t('Your wallet')}</Link>
    </WorkspaceShell>
  );
}
