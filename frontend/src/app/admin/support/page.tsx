'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { RefreshCw, Send, ShieldCheck } from 'lucide-react';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';
import { connectNeonLiveQuery } from '@/lib/neon-realtime';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useConfirm } from '@/components/confirm-provider';

type Case = { id: string; requester_id: string; requester_name: string; subject: string; category: string; status: string; priority: string; created_at: string; updated_at: string };
type Message = { id: string; sender_id: string; body: string; internal_note?: boolean; attachment_media_id: string | null; created_at: string };

const STATUSES = ['OPEN', 'IN_PROGRESS', 'WAITING_FOR_USER', 'RESOLVED', 'CLOSED'];
const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];

export default function AdminSupportPage() {
  const { t } = useLanguage();
  const { confirmAction } = useConfirm();
  const [cases, setCases] = useState<Case[]>([]);
  const [selected, setSelected] = useState<Case | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState('');
  const [internal, setInternal] = useState(false);
  const [status, setStatus] = useState('IN_PROGRESS');
  const [priority, setPriority] = useState('NORMAL');
  const [filter, setFilter] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const data = await apiGet<{ cases: Case[] }>('/admin/support/cases');
    setCases(data.cases ?? []);
    setError('');
  }, []);

  const openCase = useCallback(async (item: Case) => {
    setSelected(item);
    setStatus(item.status);
    setPriority(item.priority);
    const data = await apiGet<{ messages: Message[] }>(`/support/cases/${item.id}/messages`);
    setMessages(data.messages ?? []);
  }, []);

  useEffect(() => { void load().catch((error: unknown) => setError(error instanceof Error ? error.message : t('Support queue') + ' unavailable.')); }, [load, t]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible' && selected) void openCase(selected).catch(() => undefined); }, 10_000);
    return () => window.clearInterval(timer);
  }, [openCase, selected]);
  useEffect(() => {
    if (!selected) return;
    return connectNeonLiveQuery<Message>('support-messages', (rows) => setMessages((current) => rows.length >= current.length ? rows : current), selected.id);
  }, [selected]);

  const visible = useMemo(() => filter === 'ALL' ? cases : cases.filter((item) => item.priority === filter), [cases, filter]);
  const urgentCount = cases.filter((item) => item.priority === 'URGENT').length;

  async function reply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await apiPost(`/admin/support/cases/${selected.id}/messages`, { body: body.trim(), internal_note: internal });
      setBody(''); setInternal(false);
      setNotice(internal ? t('Internal note saved.') : t('Reply sent to customer.'));
      await Promise.all([openCase(selected), load()]);
    } catch (error) {
      setError(error instanceof Error ? error.message : t('Send reply') + ' failed.');
    } finally {
      setBusy(false);
    }
  }

  async function updateCase() {
    if (!selected) return;
    if (status === 'RESOLVED' || status === 'CLOSED') {
      const approved = await confirmAction({
        title: status === 'CLOSED' ? 'Close this support case?' : 'Resolve this support case?',
        message: 'The customer will no longer be able to add messages once the case is closed. Internal notes remain in the record.',
        confirmLabel: status === 'CLOSED' ? 'Close case' : 'Resolve case',
      });
      if (!approved) return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      await apiPatch(`/admin/support/cases/${selected.id}`, { status, priority });
      setNotice(t('Case status updated.'));
      await load();
      setSelected(null);
    } catch (error) {
      setError(error instanceof Error ? error.message : t('Update case') + ' failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell title={t('Support queue')} subtitle={t('Review customer cases, reply privately and update priority.')} backHref="/admin/command-map" role="ADMIN">
      <div className="stat-grid">
        <article className="stat-card"><span>{t('Open cases')}</span><strong>{cases.length}</strong><small>{t('Active queue')}</small></article>
        <article className="stat-card"><span>{t('Priority')}</span><strong style={{ color: urgentCount ? '#ff9f96' : undefined }}>{urgentCount}</strong><small>Urgent cases</small></article>
        <article className="stat-card"><span>Live updates</span><strong>10s</strong><small>{t('Refreshing case updates automatically')}</small></article>
      </div>
      <div className="support-actions-bar" style={{ marginTop: 14 }}>
        <select aria-label={t('Priority')} value={filter} onChange={(event) => setFilter(event.target.value)} style={{ minHeight: 42 }}>
          <option value="ALL">All priorities</option>
          {PRIORITIES.map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}
        </select>
        <button type="button" className="button-secondary" onClick={() => void load().catch(() => undefined)}><RefreshCw size={14} /> {t('Refresh')}</button>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <div className="support-desk-grid" style={{ marginTop: 14 }}>
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">CUSTOMER CASES</span><h2>{t('Open cases')}</h2><p>{visible.length} visible</p></div><ShieldCheck size={20} /></div>
          <div className="support-case-list">
            {visible.length === 0 ? <div className="empty-state">{t('Select a case to read and reply.')}</div> : visible.map((item) => (
              <button type="button" className={`support-case-row ${selected?.id === item.id ? 'is-selected' : ''}`} key={item.id} onClick={() => void openCase(item).catch((error: unknown) => setError(error instanceof Error ? error.message : 'Case could not be opened.'))}>
                <span><strong>{item.subject}</strong><small>{item.requester_name} · {item.category.replaceAll('_', ' ')} · {new Date(item.updated_at).toLocaleString('en-NG')}</small></span>
                <span className={`badge ${item.priority === 'URGENT' ? 'badge--bad' : item.priority === 'HIGH' ? 'badge--warn' : ''}`}>{item.priority}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="surface-card">
          {selected ? (
            <>
              <div className="workspace-pagehead"><div><span className="eyebrow">CASE THREAD</span><h2>{selected.subject}</h2><p>{selected.requester_name} · {selected.category.replaceAll('_', ' ')} · {selected.status.replaceAll('_', ' ')}</p></div></div>
              <div className="support-messages">
                {messages.map((item) => (
                  <article key={item.id} className={item.internal_note ? 'support-message--internal' : undefined}>
                    <small>{item.internal_note ? t('Internal note (hidden from customer)') : t('Support team')} · {new Date(item.created_at).toLocaleString('en-NG')}</small>
                    <p>{item.body}</p>
                    {item.attachment_media_id && <span className="badge">Attachment</span>}
                  </article>
                ))}
              </div>
              <form className="support-form" onSubmit={(event) => void reply(event)}>
                <label className="field"><span>{t('Reply or internal note')}</span><textarea required maxLength={5000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} /></label>
                <label className="check-row"><input type="checkbox" checked={internal} onChange={(event) => setInternal(event.target.checked)} /> {t('Internal note (hidden from customer)')}</label>
                <button type="submit" className="button-primary" disabled={busy}><Send size={15} /> {internal ? t('Save note') : t('Send reply')}</button>
              </form>
              <div className="support-admin-controls">
                <label className="field"><span>{t('Status')}</span><select value={status} onChange={(event) => setStatus(event.target.value)}>{STATUSES.map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label>
                <label className="field"><span>{t('Priority')}</span><select value={priority} onChange={(event) => setPriority(event.target.value)}>{PRIORITIES.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
                <button type="button" className="button-primary" disabled={busy} onClick={() => void updateCase()}>{t('Update case')}</button>
              </div>
            </>
          ) : <div className="empty-state">{t('Select a case to read and reply.')}</div>}
        </section>
      </div>
      <Link className="inline-link" href="/admin/command-map" style={{ marginTop: 12 }}>← Command centre</Link>
    </WorkspaceShell>
  );
}
