'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BusFront, MapPin, ScanLine, Users } from 'lucide-react';
import { apiGet } from '@/lib/api-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { TripLifecycle } from '@/components/trip-lifecycle';

type Summary = { active_parks: number; nationwide_parks: number; verified_buses: number; online_riders: number; average_wait_saved: number | null };

export default function ParkTerminalPage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setSummary(await apiGet<Summary>('/parks/summary'));
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Terminal summary could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <WorkspaceShell title="Terminal board" subtitle="Multi-bay departure control with live GPS, cooldown-protected seat edits and QR boarding." backHref="/dashboard" role="PARK_OPERATOR">
      {error && <p className="inline-error" role="alert">{error}</p>}
      <div className="stat-grid">
        <article className="stat-card"><span>Active parks</span><strong>{summary?.active_parks ?? '—'}</strong><small>Live launch locations</small></article>
        <article className="stat-card"><span>Nationwide parks</span><strong>{summary?.nationwide_parks ?? '—'}</strong><small>Across 36 states + FCT</small></article>
        <article className="stat-card"><span>Verified buses</span><strong>{summary?.verified_buses ?? '—'}</strong><small>Approved vehicle records</small></article>
        <article className="stat-card"><span>Online riders</span><strong>{summary?.online_riders ?? '—'}</strong><small>Biker and dispatch modes</small></article>
      </div>
      <div style={{ marginTop: 16 }}><TripLifecycle gpsSource="DISPATCHER_APP" multiBay /></div>
      <section className="surface-card" style={{ marginTop: 16 }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ScanLine size={16} /> Boarding desk</h3>
        <p>Verify the signed QR pass or type the manual code. The scanner verifies RS256 signatures locally when the device is offline and queues the scan until the connection returns.</p>
        <div className="console-actions" style={{ marginTop: 12 }}>
          <Link className="button-secondary" href="/driver/scan"><ScanLine size={15} /> Open boarding scanner</Link>
          <Link className="button-secondary" href="/messages"><Users size={15} /> Trip chats</Link>
          <Link className="button-secondary" href="/admin/command-map"><MapPin size={15} /> Nationwide map</Link>
          <Link className="button-secondary" href="/driver/trips"><BusFront size={15} /> Publish a trip</Link>
        </div>
      </section>
    </WorkspaceShell>
  );
}
