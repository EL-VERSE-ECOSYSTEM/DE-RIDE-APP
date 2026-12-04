'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, ShieldAlert, ShieldCheck } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useConfirm } from '@/components/confirm-provider';

type Dispute = {
  id: string; opened_by: string; display_name: string; payment_intent_id: string | null;
  escalation_id: string | null; reason: string; status: string; funds_held: boolean; created_at: string;
};

export default function AdminDisputesPage() {
  const { confirmAction } = useConfirm();
  const [items, setItems] = useState<Dispute[]>([]);
  const [resolutions, setResolutions] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('OPEN');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await apiGet<{ disputes: Dispute[] }>('/admin/disputes');
      setItems(data.disputes ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Disputes could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  const visible = useMemo(() => filter === 'ALL' ? items : items.filter((item) => item.status === filter), [items, filter]);

  async function decide(item: Dispute, decision: 'RESOLVED' | 'REJECTED') {
    const resolution = (resolutions[item.id] ?? '').trim();
    if (resolution.length < 5) { setError('Record a resolution of at least five characters.'); return; }
    const approved = await confirmAction({
      title: `${decision === 'RESOLVED' ? 'Resolve' : 'Reject'} this dispute?`,
      message: 'This decision is recorded for audit. The backend does not move funds or start provider refunds from this screen.',
      confirmLabel: decision === 'RESOLVED' ? 'Resolve dispute' : 'Reject dispute',
      destructive: decision === 'REJECTED',
    });
    if (!approved) return;
    setBusy(item.id); setError(''); setNotice('');
    try {
      await apiPost(`/admin/disputes/${item.id}/resolve`, { decision, resolution });
      setNotice(`Dispute marked ${decision.toLowerCase()}.`);
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Decision could not be recorded.');
    } finally {
      setBusy('');
    }
  }

  return (
    <WorkspaceShell title="Disputes" subtitle="Record evidence-based decisions on payment and escalation disputes." backHref="/admin/command-map" role="ADMIN">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <section className="surface-card">
        <div className="workspace-pagehead"><div><span className="eyebrow">RISK & RESOLUTION</span><h2>Open disputes</h2><p>Decisions are stored with the reviewer and rationale. Funds are never moved from this console.</p></div><div style={{ display: 'flex', gap: 8 }}><select aria-label="Filter disputes" value={filter} onChange={(event) => setFilter(event.target.value)} style={{ minHeight: 46 }}><option value="OPEN">Open</option><option value="RESOLVED">Resolved</option><option value="REJECTED">Rejected</option><option value="ALL">All</option></select><button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button></div></div>
        {visible.length === 0 ? <div className="empty-state" style={{ marginTop: 14 }}><ShieldAlert size={22} style={{ marginBottom: 8 }} /><br />No disputes match this filter.</div> : (
          <div className="timeline" style={{ marginTop: 14 }}>{visible.map((item) => (
            <article className="role-request-row" key={item.id}>
              <div className="workspace-pagehead"><div><strong>{item.display_name} · {item.status}</strong><p>{new Date(item.created_at).toLocaleString('en-NG')} · {item.funds_held ? 'Funds marked held' : 'No funds held'}</p></div><ShieldCheck size={18} /></div>
              <p style={{ marginTop: 10, color: '#dce8ea', fontSize: 12, lineHeight: 1.6 }}>{item.reason}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                {item.payment_intent_id && <span className="badge">Intent {item.payment_intent_id.slice(0, 8)}</span>}
                {item.escalation_id && <Link className="badge" href="/admin/escalations" style={{ textDecoration: 'none' }}>Linked safety case</Link>}
              </div>
              <label className="field" style={{ marginTop: 12 }}><span>Resolution rationale</span><textarea rows={3} value={resolutions[item.id] ?? ''} placeholder="Record the evidence reviewed and the decision rationale" onChange={(event) => setResolutions((current) => ({ ...current, [item.id]: event.target.value }))} /></label>
              <div className="console-actions" style={{ marginTop: 12 }}><button type="button" className="button-primary" disabled={busy !== '' || item.status !== 'OPEN'} onClick={() => void decide(item, 'RESOLVED')}>Resolve</button><button type="button" className="button-danger" disabled={busy !== '' || item.status !== 'OPEN'} onClick={() => void decide(item, 'REJECTED')}>Reject</button></div>
            </article>
          ))}</div>
        )}
      </section>
      <p style={{ marginTop: 12, color: '#7f959c', fontSize: 9 }}>The current backend records dispute decisions only. Original-funding refunds and escrow releases are not implemented, so no monetary action is implied here.</p>
    </WorkspaceShell>
  );
}
