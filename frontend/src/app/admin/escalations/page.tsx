'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { MessageCircle, RefreshCw, ShieldAlert, Wifi, WifiOff } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api-client';
import { realtimeLabel, useRealtime } from '@/lib/realtime';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useConfirm } from '@/components/confirm-provider';

type Escalation = {
  id: string; reporter_name: string; trip_id: string; issue: string; status: string;
  created_at: string; frozen_at: string | null; preserved_chat_log: unknown;
};

export default function AdminEscalationsPage() {
  const { confirmAction } = useConfirm();
  const { status, channel, subscribe } = useRealtime();
  const [items, setItems] = useState<Escalation[]>([]);
  const [filter, setFilter] = useState('OPEN');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await apiGet<{ escalations: Escalation[] }>('/admin/escalations');
      setItems(data.escalations ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Safety queue could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => subscribe((message) => {
    if (message.event === 'escalation:urgent_alert') {
      void load();
      setNotice('A new urgent report arrived. The case is open in the live queue.');
    }
  }), [subscribe, load]);

  const visible = useMemo(() => filter === 'ALL' ? items : items.filter((item) => item.status === filter), [items, filter]);
  const openCount = items.filter((item) => item.status !== 'RESOLVED').length;

  async function resolve(item: Escalation) {
    const approved = await confirmAction({
      title: 'Resolve this escalation?',
      message: 'The case will be marked RESOLVED. Preserved chat history remains available for review; the six-minute purge stays blocked while the case is active.',
      confirmLabel: 'Resolve case',
    });
    if (!approved) return;
    setBusy(item.id); setError(''); setNotice('');
    try {
      await apiPost(`/admin/escalations/${item.id}/resolve`);
      setNotice('Escalation resolved. Preserved chat history remains available.');
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Escalation could not be resolved.');
    } finally {
      setBusy('');
    }
  }

  return (
    <WorkspaceShell title="Safety escalations" subtitle="Live reports from passengers and drivers, with immediate access to the trip room." backHref="/admin/command-map" role="ADMIN">
      <div className="realtime-bar">
        {status === 'online' ? <Wifi size={15} /> : <WifiOff size={15} />}
        <span className={`dot is-${status}`} aria-hidden="true" />
        <span>Live safety room · {realtimeLabel(status)}</span>
        <span>{openCount} open case{openCount === 1 ? '' : 's'}</span>
        <button type="button" className="retry-button" onClick={() => { channel.reconnectNow(); void load(); }}><RefreshCw size={13} /> Refresh</button>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <section className="surface-card" style={{ marginTop: 14 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">SAFETY QUEUE</span><h2>Urgent reports</h2><p>New reports arrive through the admin SOS room. Open the trip chat to mediate with the people involved.</p></div><select aria-label="Filter escalations" value={filter} onChange={(event) => setFilter(event.target.value)} style={{ minHeight: 46 }}><option value="OPEN">Open</option><option value="IN_PROGRESS">In progress</option><option value="RESOLVED">Resolved</option><option value="ALL">All</option></select></div>
        {visible.length === 0 ? <div className="empty-state" style={{ marginTop: 14 }}><ShieldAlert size={22} style={{ marginBottom: 8 }} /><br />No escalations match this filter.</div> : (
          <div className="timeline" style={{ marginTop: 14 }}>{visible.map((item) => (
            <article className="escalation-row" key={item.id}>
              <div className="workspace-pagehead">
                <div><strong>{item.reporter_name} · {item.status.replace(/_/g, ' ')}</strong><p>{new Date(item.created_at).toLocaleString('en-NG')} · Trip {item.trip_id.slice(0, 8)}</p></div>
                <span className={`badge ${item.status === 'RESOLVED' ? 'badge--ok' : 'badge--bad'}`}>{item.status.replace(/_/g, ' ')}</span>
              </div>
              <p style={{ marginTop: 10, color: '#dce8ea', fontSize: 12, lineHeight: 1.6 }}>{item.issue}</p>
              {item.frozen_at && <p className="inline-success" style={{ marginTop: 8 }}><ShieldAlert size={13} /> Chat frozen at {new Date(item.frozen_at).toLocaleString('en-NG')}</p>}
              {Array.isArray(item.preserved_chat_log) && item.preserved_chat_log.length > 0 && (
                <details style={{ marginTop: 10 }}><summary style={{ color: '#9fe8e2', fontSize: 10, cursor: 'pointer' }}>View preserved chat ({item.preserved_chat_log.length})</summary><pre style={{ overflow: 'auto', maxHeight: 220, padding: 12, borderRadius: 9, background: '#1d292e', color: '#b7c8cc', fontSize: 10, whiteSpace: 'pre-wrap' }}>{JSON.stringify(item.preserved_chat_log, null, 2)}</pre></details>
              )}
              <div className="console-actions" style={{ marginTop: 12 }}>
                <Link className="button-secondary" href={`/trips/${item.trip_id}/chat`}><MessageCircle size={15} /> Join live trip chat</Link>
                <button type="button" className="button-primary" disabled={busy !== '' || item.status === 'RESOLVED'} onClick={() => void resolve(item)}>Resolve escalation</button>
              </div>
            </article>
          ))}</div>
        )}
      </section>
    </WorkspaceShell>
  );
}
