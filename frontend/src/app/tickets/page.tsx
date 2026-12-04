'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw, Ticket } from 'lucide-react';
import { ApiError, apiGet } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type TicketRow = {
  id: string; trip_id: string; seat_code: string; manual_code: string; total_paid_ngn: number;
  status: string; park_name: string; departure_at: string; authorization_url: string | null;
};

export default function TicketsPage() {
  const { t } = useLanguage();
  const [tickets, setTickets] = useState<TicketRow[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiGet<{ tickets: TicketRow[] }>('/my-tickets');
      setTickets(data.tickets ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : t('My tickets') + ' unavailable.');
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  const visible = useMemo(() => {
    if (filter === 'ALL') return tickets;
    if (filter === 'UPCOMING') return tickets.filter((row) => row.status === 'CONFIRMED' || row.status === 'PENDING');
    return tickets.filter((row) => ['CANCELLED', 'REFUNDED', 'BOARDED', 'EXPIRED'].includes(row.status));
  }, [tickets, filter]);

  return (
    <WorkspaceShell title={t('My tickets')} subtitle="Signed boarding passes, manual backup codes and live refund windows." role="PASSENGER">
      <div className="support-actions-bar">
        <div className="ticket-filters">
          {[['ALL', 'All'], ['UPCOMING', 'Upcoming'], ['PAST', 'Past']].map(([value, label]) => (
            <button type="button" key={value} className={filter === value ? 'is-active' : ''} onClick={() => setFilter(value)}>{label}</button>
          ))}
        </div>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <section className="surface-card" style={{ marginTop: 14 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">BOARDING PASSES</span><h2>{t('My tickets')}</h2><p>{visible.length} ticket{visible.length === 1 ? '' : 's'}</p></div><Ticket size={20} /></div>
        <div className="ticket-list">
          {visible.length === 0 ? (
            <div className="empty-state">
              {t('No tickets yet.')}
              <div style={{ marginTop: 12 }}><Link className="button-primary" href="/passenger/explore">{t('Find a ride')} <ArrowRight size={14} /></Link></div>
            </div>
          ) : visible.map((item) => (
            <article className="ticket-row" key={item.id}>
              <div className="workspace-pagehead">
                <div><strong>{item.park_name}</strong><p>{new Date(item.departure_at).toLocaleString('en-NG')} · Seat {item.seat_code}</p></div>
                <span className={`badge ${item.status === 'CONFIRMED' ? 'badge--ok' : item.status === 'PENDING' ? 'badge--warn' : ''}`}>{item.status.replaceAll('_', ' ')}</span>
              </div>
              <div className="ticket-row-meta">
                <span>{t('Fare')}: <b>₦{item.total_paid_ngn.toLocaleString('en-NG')}</b></span>
                <code>{item.manual_code}</code>
              </div>
              <div className="console-actions">
                <Link className="button-primary" href={`/passenger/tickets/${item.id}`}>{t('Boarding pass')}</Link>
                {item.status === 'PENDING' && item.authorization_url && <a className="button-secondary" href={item.authorization_url} target="_blank" rel="noreferrer">{t('Verify payment')}</a>}
                <Link className="button-secondary" href={`/trips/${item.trip_id}/chat`}>{t('Open trip chat')}</Link>
              </div>
            </article>
          ))}
        </div>
      </section>
      {loading && <p className="inline-hint">Loading tickets…</p>}
    </WorkspaceShell>
  );
}
