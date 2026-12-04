'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BusFront, MessageCircle, ShieldAlert } from 'lucide-react';
import { apiGet, AccountProfile } from '@/lib/api-client';
import { WorkspaceShell } from '@/components/workspace-shell';

type Row = { trip_id: string; park_name: string; departure_at: string; status: string };
export default function MessagesPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const me = await apiGet<AccountProfile>('/me');
        let trips: Row[] = [];
        if (me.active_role === 'ADMIN') {
          const data = await apiGet<{ escalations: { trip_id: string; reporter_name: string; created_at: string }[] }>('/admin/escalations');
          trips = data.escalations.filter((item) => item.trip_id).map((item) => ({
            trip_id: item.trip_id, park_name: `Urgent report · ${item.reporter_name}`, departure_at: item.created_at, status: 'OPEN',
          }));
        } else {
          const tickets = await apiGet<{ tickets: { trip_id: string; park_name: string; departure_at: string; status: string }[] }>('/my-tickets');
          trips = tickets.tickets.filter((item) => ['CONFIRMED', 'BOARDED'].includes(item.status));
          if (['DRIVER', 'DISPATCHER', 'PARK_OPERATOR'].includes(me.active_role)) {
            const assigned = await apiGet<{ trips: Row[] }>('/my-trips');
            trips = [...trips, ...(assigned.trips ?? [])];
          }
        }
        const unique = Array.from(new Map(trips.filter((trip) => trip.trip_id).map((trip) => [trip.trip_id, trip])).values());
        if (alive) setRows(unique);
      } catch (error) {
        if (alive) setError(error instanceof Error ? error.message : 'Trip chats could not be loaded.');
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []);

  return (
    <WorkspaceShell title="Trip chats" subtitle="Open the live room for a booked trip, assigned departure or urgent report." backHref="/dashboard">
      {error && <p className="inline-error" role="alert">{error}</p>}
      <section className="surface-card">
        <h2 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><MessageCircle size={17} /> Available rooms</h2>
        <p style={{ marginBottom: 14 }}>Chat is available only for trips you can access. Messages are removed six minutes after arrival unless an urgent report keeps them.</p>
        {loading ? <div className="loading-state">Finding your trip chats…</div> : rows.length === 0 ? (
          <div className="empty-state">No trip chats are available yet. Confirmed tickets and assigned departures will appear here.</div>
        ) : (
          <div className="timeline">
            {rows.map((row) => (
              <Link key={row.trip_id} href={`/trips/${row.trip_id}/chat`} className="timeline-row" style={{ textDecoration: 'none' }}>
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <BusFront size={17} />
                  <span style={{ display: 'grid', gap: 3 }}><strong>{row.park_name}</strong><small>{new Date(row.departure_at).toLocaleString('en-NG')}</small></span>
                </span>
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="badge">{row.status}</span><ArrowRight size={16} /></span>
              </Link>
            ))}
          </div>
        )}
      </section>
      <section className="surface-card" style={{ marginTop: 16 }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ShieldAlert size={16} /> Need urgent help?</h3>
        <p>Open any trip chat and use the red escalation button to alert a live DE RIDE admin.</p>
      </section>
    </WorkspaceShell>
  );
}
