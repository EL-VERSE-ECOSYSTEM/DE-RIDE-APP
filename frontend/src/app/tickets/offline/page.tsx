'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, Ticket, Trash2, WifiOff } from 'lucide-react';
import { WorkspaceShell } from '@/components/workspace-shell';
import { PremiumTicketQR } from '@/components/premium-ticket-qr';
import { type CachedOfflineTicket, readOfflineTickets, removeOfflineTicket, verifyOfflineTicket } from '@/lib/offline-ticket';

export default function OfflineTicketsPage() {
  const [tickets, setTickets] = useState<CachedOfflineTicket[]>([]);
  const [valid, setValid] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const cached = await readOfflineTickets();
      setTickets(cached);
      const checks = await Promise.all(cached.map(async (ticket) => {
        try { return [ticket.id, await verifyOfflineTicket(ticket.signed)] as const; }
        catch { return [ticket.id, false] as const; }
      }));
      setValid(Object.fromEntries(checks));
    } catch {
      setNotice('Offline tickets are unavailable in this browser.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  return (
    <WorkspaceShell title="Offline passes" subtitle="Signed boarding passes saved on this device for use without a network." backHref="/tickets" role="PASSENGER">
      <div className="support-actions-bar">
        <span><WifiOff size={14} /> Saved locally · no account data is sent when you open this page</span>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
      </div>
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <section className="surface-card" style={{ marginTop: 14 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">OFFLINE VAULT</span><h2>Your saved passes</h2><p>{tickets.length} pass{tickets.length === 1 ? '' : 'es'} on this device</p></div><Ticket size={20} /></div>
        {tickets.length === 0 ? (
          <div className="empty-state">
            No passes are saved yet. Open a confirmed ticket once while online to add it to this device.
            <div style={{ marginTop: 12 }}><Link className="button-primary" href="/tickets">Go to my tickets</Link></div>
          </div>
        ) : (
          <div className="offline-ticket-grid">
            {tickets.map((ticket) => (
              <article className="offline-ticket-card" key={ticket.id}>
                <div className="workspace-pagehead">
                  <div><strong>{ticket.park_name}</strong><p>Seat {ticket.seat_code} · {new Date(ticket.departure_at).toLocaleString('en-NG')}</p></div>
                  <span className={`badge ${valid[ticket.id] ? 'badge--ok' : 'badge--bad'}`}>{valid[ticket.id] ? 'SIGNATURE OK' : 'EXPIRED / INVALID'}</span>
                </div>
                <PremiumTicketQR payload={ticket.signed} code={ticket.manual_code} />
                <div className="console-actions">
                  <Link className="button-secondary" href={`/passenger/tickets/${ticket.id}`}>Live ticket</Link>
                  <button type="button" className="button-secondary" onClick={() => void removeOfflineTicket(ticket.id).then(load)}><Trash2 size={14} /> Remove</button>
                </div>
                <small className="offline-ticket-saved">Saved {new Date(ticket.cached_at).toLocaleString('en-NG')}</small>
              </article>
            ))}
          </div>
        )}
      </section>
      <p className="inline-hint">Passes are verified against the DE RIDE public key before display. Expired or changed passes are marked invalid and must be refreshed online.</p>
    </WorkspaceShell>
  );
}
