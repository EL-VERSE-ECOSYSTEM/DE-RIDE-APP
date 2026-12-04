'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Activity, CircleHelp, MapPin, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { apiGet } from '@/lib/api-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { AdminLiveTrips } from '@/components/admin-live-trips';

type Summary = { active_parks: number; nationwide_parks: number; verified_buses: number; online_riders: number; average_wait_saved: number | null };

export default function AdminCommandMapPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [counts, setCounts] = useState({ escalations: 0, disputes: 0, support: 0 });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [parkSummary, escalations, disputes, support] = await Promise.all([
        apiGet<Summary>('/parks/summary'),
        apiGet<{ escalations: unknown[] }>('/admin/escalations'),
        apiGet<{ disputes: unknown[] }>('/admin/disputes'),
        apiGet<{ cases: unknown[] }>('/admin/support/cases'),
      ]);
      setSummary(parkSummary);
      setCounts({ escalations: escalations.escalations?.length ?? 0, disputes: disputes.disputes?.length ?? 0, support: support.cases?.length ?? 0 });
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Command centre data could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <WorkspaceShell title="Command centre" subtitle="Nationwide live trips, safety cases, KYC review and dispute oversight." backHref="/dashboard" role="ADMIN">
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="stat-grid">
        <article className="stat-card"><span>Active parks</span><strong>{summary?.active_parks ?? '—'}</strong><small>{summary?.nationwide_parks ?? '—'} nationwide</small></article>
        <article className="stat-card"><span>Verified buses</span><strong>{summary?.verified_buses ?? '—'}</strong><small>{summary?.online_riders ?? '—'} riders online</small></article>
        <article className="stat-card"><span>Open escalations</span><strong style={{ color: counts.escalations ? '#ff9f96' : undefined }}>{counts.escalations}</strong><small>Safety queue</small></article>
        <article className="stat-card"><span>Open disputes</span><strong>{counts.disputes}</strong><small>{counts.support} support cases</small></article>
      </div>
      <div style={{ marginTop: 16 }}><AdminLiveTrips /></div>
      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">ADMIN WORKSPACES</span><h2>Operational desks</h2><p>Each desk reads the live backend; no mock records are shown.</p></div><button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh counts</button></div>
        <div className="card-grid" style={{ marginTop: 14 }}>
          <Link className="desk-card" href="/admin/escalations"><ShieldAlert size={19} /><strong>Safety escalations</strong><small>{counts.escalations} open · mediate in live trip chat</small></Link>
          <Link className="desk-card" href="/admin/roles"><Users size={19} /><strong>Roles & KYC</strong><small>Review role requests and vehicle documents</small></Link>
          <Link className="desk-card" href="/admin/disputes"><Activity size={19} /><strong>Disputes</strong><small>{counts.disputes} open · record auditable decisions</small></Link>
          <Link className="desk-card" href="/admin/support"><CircleHelp size={19} /><strong>Support</strong><small>{counts.support} cases · reply and update priority</small></Link>
          <Link className="desk-card" href="/transactions"><MapPin size={19} /><strong>Signed receipts</strong><small>Your account ledger and verification records</small></Link>
        </div>
      </section>
    </WorkspaceShell>
  );
}
