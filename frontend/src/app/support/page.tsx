'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, Headphones, LifeBuoy, RefreshCw, Send, ShieldAlert } from 'lucide-react';
import { ApiError, apiGet, apiPost } from '@/lib/api-client';
import { connectNeonLiveQuery } from '@/lib/neon-realtime';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useConfirm } from '@/components/confirm-provider';

type SupportCase = { id: string; subject: string; category: string; status: string; priority: string; created_at: string; updated_at: string };
type Dispute = { id: string; reason: string; status: string; resolution: string | null; created_at: string; resolved_at: string | null };
type DisputeReference = { value: string; label: string };
type Transaction = { id: string; payment_intent_id?: string; category: string; created_at: string };
type Escalation = { id: string; issue: string; created_at: string };

const CATEGORIES = ['ACCOUNT', 'PAYMENT', 'TRIP', 'KYC', 'SAFETY', 'OTHER'];

export default function SupportPage() {
  const { t } = useLanguage();
  const { confirmAction } = useConfirm();
  const [items, setItems] = useState<SupportCase[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [references, setReferences] = useState<DisputeReference[]>([]);
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('ACCOUNT');
  const [message, setMessage] = useState('');
  const [disputeRef, setDisputeRef] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [caseData, transactionData, escalationData, disputeData] = await Promise.all([
        apiGet<{ cases: SupportCase[] }>('/support/cases'),
        apiGet<{ transactions: Transaction[] }>('/transactions'),
        apiGet<{ escalations: Escalation[] }>('/my-escalations'),
        apiGet<{ disputes: Dispute[] }>('/disputes'),
      ]);
      setItems(caseData.cases ?? []);
      setDisputes(disputeData.disputes ?? []);
      const refs: DisputeReference[] = [];
      for (const row of transactionData.transactions ?? []) {
        if (row.payment_intent_id) {
          refs.push({ value: `payment:${row.payment_intent_id}`, label: `${row.category.replaceAll('_', ' ')} · ${new Date(row.created_at).toLocaleDateString('en-NG')}` });
        }
      }
      for (const row of escalationData.escalations ?? []) {
        refs.push({ value: `escalation:${row.id}`, label: `${t('Safety report')} · ${new Date(row.created_at).toLocaleDateString('en-NG')}` });
      }
      setReferences(refs);
      setDisputeRef((current) => current || refs[0]?.value || '');
      setError('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setNotice(t('Sign in to view your support requests.'));
      } else {
        setError(error instanceof Error ? error.message : t('Support centre') + ' unavailable.');
      }
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const disconnect = connectNeonLiveQuery<Dispute>('disputes', (rows) => setDisputes(rows));
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 10_000);
    return () => { window.clearInterval(timer); disconnect(); };
  }, [load]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await apiPost('/support/cases', { subject: subject.trim(), category, message: message.trim() });
      setSubject(''); setMessage('');
      setNotice(t('Your request is open. The DE RIDE team will follow up here.'));
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : t('New support request') + ' failed.');
    } finally {
      setBusy(false);
    }
  }

  async function fileDispute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const [kind, id] = disputeRef.split(':');
    if (!kind || !id || reason.trim().length < 10) {
      setError(t('Explain the issue and the outcome you are requesting.'));
      return;
    }
    const approved = await confirmAction({
      title: t('File dispute'),
      message: `${t('Disputes are reviewed by the DE RIDE team. Status updates appear here.')} ${t('Reviewing the related record is required before a decision.')}`,
      confirmLabel: t('File dispute'),
    });
    if (!approved) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiPost('/disputes', {
        payment_intent_id: kind === 'payment' ? id : '',
        escalation_id: kind === 'escalation' ? id : '',
        reason: reason.trim(),
      });
      setReason('');
      setNotice(t('Dispute filed. The review team will respond here.'));
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : t('File dispute') + ' failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell title={t('Support centre')} subtitle={t('Private help for your account, payments, trips and safety.')}>
      <div className="support-actions-bar">
        <span><LifeBuoy size={14} /> {items.length} {t('Your requests').toLowerCase()} · {disputes.length} {t('Your disputes').toLowerCase()}</span>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}

      <div className="support-desk-grid">
        <section className="surface-card">
          <div className="workspace-pagehead">
            <div><span className="eyebrow">DE RIDE CARE</span><h2>{t('New support request')}</h2><p>{t('Replies stay attached to this case.')}</p></div>
            <Headphones size={20} />
          </div>
          <form className="support-form" style={{ marginTop: 14 }} onSubmit={(event) => void submit(event)}>
            <label className="field"><span>{t('What do you need help with?')}</span>
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                {CATEGORIES.map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
            <label className="field"><span>{t('Subject')}</span><input required minLength={4} maxLength={180} value={subject} onChange={(event) => setSubject(event.target.value)} placeholder={t('A short summary')} /></label>
            <label className="field"><span>{t('Details')}</span><textarea required minLength={1} maxLength={5000} rows={5} value={message} onChange={(event) => setMessage(event.target.value)} placeholder={t('Tell us what happened and how we can help.')} /></label>
            <button type="submit" className="button-primary" disabled={busy}><Send size={15} /> {busy ? t('Sending…') : t('Send to support')}</button>
            <p className="inline-hint"><ShieldAlert size={13} /> {t('For immediate danger, use the in-app SOS on your active trip.')}</p>
          </form>
        </section>

        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">CASE HISTORY</span><h2>{t('Your requests')}</h2><p>{t('Updates from DE RIDE support')}</p></div></div>
          <div className="support-case-list">
            {items.length === 0 ? <div className="empty-state">{t('No support requests yet.')}</div> : items.map((item) => (
              <Link className="support-case-row" key={item.id} href={`/support/cases/${item.id}`}>
                <span><strong>{item.subject}</strong><small>{item.category.replaceAll('_', ' ')} · {new Date(item.updated_at).toLocaleDateString('en-NG')}</small></span>
                <span className={`badge ${item.status === 'RESOLVED' || item.status === 'CLOSED' ? 'badge--ok' : 'badge--warn'}`}>{item.status.replaceAll('_', ' ')}</span>
              </Link>
            ))}
          </div>
          <Link className="inline-link" href="/notifications"><ArrowRight size={14} /> {t('Notifications')}</Link>
        </section>
      </div>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">FORMAL REVIEW</span><h2>{t('Payment or safety dispute')}</h2><p>{t('Disputes are reviewed by the DE RIDE team. Status updates appear here.')}</p></div><ShieldAlert size={20} /></div>
        {references.length === 0 ? (
          <div className="empty-state" style={{ marginTop: 14 }}>{t('No linked transaction or safety report yet.')}</div>
        ) : (
          <form className="support-form" style={{ marginTop: 14 }} onSubmit={(event) => void fileDispute(event)}>
            <label className="field"><span>{t('Related transaction or safety report')}</span>
              <select value={disputeRef} onChange={(event) => setDisputeRef(event.target.value)}>
                {references.map((ref) => <option key={ref.value} value={ref.value}>{ref.label}</option>)}
              </select>
            </label>
            <label className="field"><span>{t('What happened?')}</span><textarea required minLength={10} maxLength={3000} rows={4} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t('Explain the issue and the outcome you are requesting.')} /></label>
            <button type="submit" className="button-primary" disabled={busy}>{busy ? t('Submitting…') : t('File dispute')}</button>
          </form>
        )}
        {disputes.length > 0 && (
          <div className="support-dispute-updates">
            {disputes.map((dispute) => (
              <article key={dispute.id}>
                <div><strong>{dispute.status.replaceAll('_', ' ')}</strong><small>{new Date(dispute.created_at).toLocaleString('en-NG')}</small></div>
                <p>{dispute.reason}</p>
                {dispute.resolution && <p className="support-dispute-resolution"><strong>{t('Review team response')}</strong>{dispute.resolution}</p>}
              </article>
            ))}
          </div>
        )}
      </section>
      <p className="inline-hint" style={{ marginTop: 12 }}><span className={`dot is-${'online'}`} aria-hidden="true" /> {t('Refreshing case updates automatically')}</p>
    </WorkspaceShell>
  );
}
