'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowRight, BusFront, Check, Clock3, Copy, Info, RefreshCw, ShieldCheck, Ticket as TicketIcon, TriangleAlert, Wallet } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';
import { cacheOfflineTicket, type SignedTicket } from '@/lib/offline-ticket';
import { WorkspaceShell } from '@/components/workspace-shell';
import { PremiumTicketQR } from '@/components/premium-ticket-qr';
import { ConfirmDialog } from '@/components/confirm-dialog';

type Ticket = {
  id: string; trip_id: string; seat_code: string; manual_code: string; qr_payload: unknown;
  total_paid_ngn: number; status: string; park_name: string; departure_at: string; authorization_url?: string | null;
};
type Claim = 'CANCEL' | 'LATE_ARRIVAL' | 'NO_SHOW';
const money = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);

function countdown(target: number, now: number) {
  if (target <= now) return 'Window open';
  const seconds = Math.floor((target - now) / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${seconds % 60}s`;
}

export default function TicketDetailPage() {
  const params = useParams<{ id: string }>();
  const ticketId = params.id;
  const router = useRouter();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const [copied, setCopied] = useState(false);
  const [claim, setClaim] = useState<Claim | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiGet<{ tickets: Ticket[] }>('/my-tickets');
      const found = data.tickets.find((item) => item.id === ticketId) ?? null;
      setTicket(found);
      if (!found) setError('We could not find that ticket in your account.');
      const signed = found?.qr_payload as SignedTicket | undefined;
      if (found && signed?.payload && signed?.signature) {
        void cacheOfflineTicket({
          id: found.id, manual_code: found.manual_code, park_name: found.park_name,
          departure_at: found.departure_at, seat_code: found.seat_code,
          signed, cached_at: new Date().toISOString(),
        }).catch(() => undefined);
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Ticket could not be loaded.');
    }
  }, [ticketId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const departure = ticket ? new Date(ticket.departure_at).getTime() : 0;
  const graceEnd = departure + 10 * 60_000;
  const windows = useMemo(() => [
    { claim: 'CANCEL' as const, title: '100% cancellation', detail: 'Before the bus departs', deadline: departure, percent: 100 },
    { claim: 'LATE_ARRIVAL' as const, title: '80% late arrival', detail: 'After a scan more than 10 minutes late', deadline: graceEnd, percent: 80 },
    { claim: 'NO_SHOW' as const, title: '40% no-show', detail: 'After arrival with no scan', deadline: graceEnd, percent: 40 },
  ], [departure, graceEnd]);

  async function copyCode() {
    if (!ticket) return;
    try {
      await navigator.clipboard.writeText(ticket.manual_code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Clipboard access was blocked. Select and copy the code manually.');
    }
  }

  async function requestRefund() {
    if (!claim || !ticket || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiPost<{ refund_amount_ngn: number; destination: string }>(`/tickets/${ticket.id}/refund`, {
        claim_type: claim,
        destination: 'WALLET',
        minutes_late: Math.max(0, Math.floor((now - departure) / 60_000)),
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      setNotice(`${money(result.refund_amount_ngn)} was credited to your DE RIDE wallet.`);
      setClaim(null);
      void load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Refund request could not be completed.');
      if (error instanceof ApiError && error.status === 422) setClaim(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell title="Boarding pass" subtitle="Signed QR, manual backup code and refund options" backHref="/tickets" role="PASSENGER">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      {!ticket ? <div className="empty-state">{error ? 'Return to Tickets to choose another pass.' : 'Loading your boarding pass…'}</div> : (
        <div className="split-view">
          <section className="surface-card">
            <div className="workspace-pagehead" style={{ marginBottom: 14 }}>
              <div>
                <h2>{ticket.park_name}</h2>
                <p>Seat {ticket.seat_code} · {new Date(ticket.departure_at).toLocaleString('en-NG')}</p>
              </div>
              <span className={`badge ${ticket.status === 'CONFIRMED' ? 'badge--ok' : ticket.status === 'PENDING' ? 'badge--warn' : 'badge--bad'}`}>{ticket.status.replace(/_/g, ' ')}</span>
            </div>
            <PremiumTicketQR payload={ticket.qr_payload} code={ticket.manual_code} />
            <div className="manual-code" style={{ marginTop: 14 }}>
              <code>{ticket.manual_code}</code>
              <button type="button" className="copy-button" onClick={() => void copyCode()}>{copied ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy code</>}</button>
            </div>
            {ticket.authorization_url && !['CONFIRMED', 'BOARDED'].includes(ticket.status) && (
              <a className="button-primary" style={{ width: '100%', marginTop: 14 }} href={ticket.authorization_url}>Complete payment <ArrowRight size={16} /></a>
            )}
          </section>

          <aside className="surface-card">
            <h2>Refund manager</h2>
            <p style={{ marginBottom: 14 }}>Refunds are calculated from base fare only and returned to your DE RIDE wallet. The backend enforces each window.</p>
            <div className="timeline">
              {windows.map((window) => {
                const open = now >= window.deadline;
                const alreadyRefunded = /CANCEL|REFUND/i.test(ticket.status);
                return (
                  <button key={window.claim} type="button" className="timeline-row" style={{ width: '100%', textAlign: 'left', cursor: open && !alreadyRefunded ? 'pointer' : 'not-allowed', opacity: open && !alreadyRefunded ? 1 : .55 }} disabled={!open || alreadyRefunded} onClick={() => setClaim(window.claim)}>
                    <span style={{ display: 'grid', gap: 3 }}><strong>{window.title}</strong><small>{window.detail}</small></span>
                    <span style={{ display: 'grid', gap: 3, textAlign: 'right' }}><strong>{window.percent}%</strong><small>{countdown(window.deadline, now)}</small></span>
                  </button>
                );
              })}
            </div>
            <p style={{ display: 'flex', gap: 8, marginTop: 14, color: '#8fa4ab', fontSize: 10, lineHeight: 1.6 }}>
              <Info size={15} style={{ flex: '0 0 auto' }} /> Bank-account refunds are not enabled in the current payment backend, so the only supported destination is Wallet.
            </p>
            <button type="button" className="button-secondary" style={{ width: '100%', marginTop: 14 }} onClick={() => void load()}><RefreshCw size={15} /> Refresh ticket status</button>
          </aside>
        </div>
      )}

      <div className="card-grid" style={{ marginTop: 16 }}>
        <section className="surface-card"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><BusFront size={16} /> Boarding</h3><p>Show the signed QR to the driver. If your screen is offline, read out the manual backup code.</p></section>
        <section className="surface-card"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ShieldCheck size={16} /> Verification</h3><p>Drivers verify the QR signature locally before marking your ticket as BOARDED.</p></section>
        <section className="surface-card"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Wallet size={16} /> Refunds</h3><p>Approved refunds are credited to your wallet and recorded in your transaction history.</p></section>
      </div>

      <ConfirmDialog
        open={claim !== null}
        title={`Request ${claim === 'CANCEL' ? '100%' : claim === 'LATE_ARRIVAL' ? '80%' : '40%'} refund`}
        message="The backend will verify the exact timing and boarding status before approving this refund. If the window is not valid, no money will be moved."
        confirmLabel="Request refund"
        destructive
        busy={busy}
        onCancel={() => setClaim(null)}
        onConfirm={() => void requestRefund()}
      />
    </WorkspaceShell>
  );
}
