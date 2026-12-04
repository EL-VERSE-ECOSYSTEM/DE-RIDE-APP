'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ArrowRight, BusFront, CheckCircle2, Clock3, CreditCard, Info, LockKeyhole, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import { apiGet, apiPost, getAccessToken } from '@/lib/api-client';
import { ApiError } from '@/lib/api-client';
import { useRealtime, realtimeLabel } from '@/lib/realtime';
import { WorkspaceShell } from '@/components/workspace-shell';
import { ConfirmDialog } from '@/components/confirm-dialog';

type Trip = {
  id: string; park_name: string; state_code: string; fare_ngn: number; capacity: number;
  seats_available: number; departure_at: string; status: string;
};
type SeatMap = { capacity: number; taken_seats: string[]; unavailable_seats: string[] };
type Subscription = { subscription: { plan_id: string } | null };
type CheckoutResult = {
  ticket_id: string; manual_code?: string; authorization_url?: string | null; status: string;
  total_paid_ngn: number; base_fare_ngn?: number; platform_fee_ngn?: number; paystack_fee_ngn?: number;
};

const money = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);
const WAIVED_PLANS = new Set(['swift_pass', 'executive_club', 'passenger_lifetime', 'sovereign_60k']);
function paystackFeeKobo(amountKobo: number) {
  let fee = Math.floor(amountKobo * 15 / 1000);
  if (amountKobo >= 250000) fee += 100;
  return Math.min(200000, fee);
}

export default function BookTripPage() {
  const params = useParams<{ id: string }>();
  const tripId = params.id;
  const router = useRouter();
  const { status, subscribe } = useRealtime();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [seatMap, setSeatMap] = useState<SeatMap | null>(null);
  const [waived, setWaived] = useState(false);
  const [seat, setSeat] = useState('');
  const [method, setMethod] = useState<'WALLET' | 'PAYSTACK'>('WALLET');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState('');

  const load = useCallback(async () => {
    const [tripResult, seatResult, subscriptionResult] = await Promise.allSettled([
      apiGet<{ trips: Trip[] }>('/trips'),
      apiGet<SeatMap>(`/trips/${tripId}/seats`),
      apiGet<Subscription>('/subscriptions'),
    ]);
    if (tripResult.status === 'fulfilled') {
      const found = tripResult.value.trips.find((item) => item.id === tripId) ?? null;
      setTrip(found);
      if (!found) setError('This trip is no longer open for booking. Return to explore and choose another departure.');
    } else setError(tripResult.reason instanceof Error ? tripResult.reason.message : 'Trip details could not be loaded.');
    if (seatResult.status === 'fulfilled') setSeatMap(seatResult.value);
    else if (seatResult.reason instanceof ApiError && seatResult.reason.status === 404) setError('This trip is no longer open for booking.');
    if (subscriptionResult.status === 'fulfilled') setWaived(Boolean(subscriptionResult.value.subscription && WAIVED_PLANS.has(subscriptionResult.value.subscription.plan_id)));
  }, [tripId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => void load(), 20_000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => subscribe((message) => {
    const event = String(message.event ?? '');
    if ((event.includes('ticket') || event.includes('seat')) && String(message.trip_id ?? '') === tripId) void load();
  }), [subscribe, load, tripId]);

  const taken = useMemo(() => new Set([...(seatMap?.taken_seats ?? []), ...(seatMap?.unavailable_seats ?? [])]), [seatMap]);
  const seats = useMemo(() => Array.from({ length: seatMap?.capacity ?? 0 }, (_, index) => String(index + 1)), [seatMap]);
  const platformFee = waived ? 0 : 20;
  const kobo = Math.round((trip?.fare_ngn ?? 0) * 100) + platformFee * 100;
  const paystackFee = method === 'PAYSTACK' ? Math.ceil(paystackFeeKobo(kobo) / 100) : 0;
  const total = (trip?.fare_ngn ?? 0) + platformFee + paystackFee;

  function chooseSeat(next: string) {
    if (taken.has(next)) return;
    setSeat(next);
    setIdempotencyKey(crypto.randomUUID());
    setError('');
  }

  async function checkout() {
    if (!seat || !trip || busy) return;
    if (!getAccessToken()) { router.replace('/auth/login?next=' + encodeURIComponent(`/passenger/trips/${tripId}/book`)); return; }
    setBusy(true); setError(''); setNotice('');
    try {
      const key = idempotencyKey || crypto.randomUUID();
      setIdempotencyKey(key);
      const result = await apiPost<CheckoutResult>('/tickets/checkout', {
        trip_id: tripId,
        seat_code: seat,
        payment_method: method,
      }, { headers: { 'Idempotency-Key': key } });
      if (method === 'PAYSTACK' && result.authorization_url) {
        window.location.assign(result.authorization_url);
        return;
      }
      setNotice(`Seat ${seat} confirmed. Your boarding pass is ready.`);
      router.push(`/passenger/tickets/${result.ticket_id}`);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Checkout could not be completed.');
      if (error instanceof ApiError && /seat|trip/i.test(error.message)) void load();
    } finally {
      setBusy(false);
      setConfirmOpen(false);
    }
  }

  return (
    <WorkspaceShell
      title="Choose your seat"
      subtitle={trip ? `${trip.park_name} · ${new Date(trip.departure_at).toLocaleString('en-NG')}` : 'Loading live seat availability…'}
      backHref="/passenger/explore"
      role="PASSENGER"
    >
      <div className="realtime-bar">
        <span className={`dot is-${status}`} aria-hidden="true" />
        <span>Seat availability · {realtimeLabel(status)}</span>
        <button type="button" className="retry-button" onClick={() => void load()}><RefreshCw size={13} /> Refresh</button>
      </div>

      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}

      <div className="split-view">
        <section className="surface-card">
          <div className="workspace-pagehead" style={{ marginBottom: 14 }}>
            <div>
              <h2>Bus cabin</h2>
              <p>Choose an available seat. Occupied seats stay anonymous for passenger privacy.</p>
            </div>
            <span className="badge"><BusFront size={13} /> {seatMap ? `${Math.max(0, seatMap.capacity - taken.size)} left` : 'Loading'}</span>
          </div>
          {!seatMap ? <div className="loading-state">Checking the live seat map…</div> : (
            <div className="seat-grid" role="group" aria-label="Bus seats">
              {seats.map((number) => {
                const disabled = taken.has(number);
                return (
                  <button key={number} type="button" className={`seat${seat === number ? ' is-selected' : ''}`} disabled={disabled} aria-pressed={seat === number} onClick={() => chooseSeat(number)}>
                    {number}
                  </button>
                );
              })}
            </div>
          )}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 14, color: '#8fa4ab', fontSize: 10 }}>
            <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: '#2a393f', marginRight: 6 }} /> Available</span>
            <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: '#1a7d82', marginRight: 6 }} /> Selected</span>
            <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 3, background: '#4a5b62', marginRight: 6 }} /> Taken</span>
          </div>
        </section>

        <aside className="surface-card">
          <h2>Fare breakdown</h2>
          <div className="timeline" style={{ marginBottom: 16 }}>
            <div className="timeline-row"><span>Base fare</span><strong>{money(trip?.fare_ngn ?? 0)}</strong></div>
            <div className="timeline-row"><span>DE RIDE fee {waived && <small className="badge badge--ok">Waived</small>}</span><strong>{money(platformFee)}</strong></div>
            {method === 'PAYSTACK' && <div className="timeline-row"><span>Paystack processing</span><strong>{money(paystackFee)}</strong></div>}
            <div className="timeline-row"><strong>Total</strong><strong style={{ color: '#7bd8d1' }}>{money(total)}</strong></div>
          </div>
          <div className="field" style={{ marginBottom: 12 }}>
            <span>Payment method</span>
            <div style={{ display: 'grid', gap: 8 }}>
              <button type="button" className={`button-secondary${method === 'WALLET' ? ' is-selected' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setMethod('WALLET')}><Wallet size={16} /> Wallet</button>
              <button type="button" className={`button-secondary${method === 'PAYSTACK' ? ' is-selected' : ''}`} style={{ justifyContent: 'flex-start' }} onClick={() => setMethod('PAYSTACK')}><CreditCard size={16} /> Card / Paystack</button>
            </div>
          </div>
          <button type="button" className="button-primary" style={{ width: '100%' }} disabled={!seat || busy || !trip} onClick={() => setConfirmOpen(true)}>
            {busy ? 'Securing your seat…' : <><LockKeyhole size={16} /> Continue · {money(total)} <ArrowRight size={16} /></>}
          </button>
          <p style={{ display: 'flex', gap: 8, marginTop: 12, color: '#8fa4ab', fontSize: 10, lineHeight: 1.6 }}>
            <ShieldCheck size={15} style={{ flex: '0 0 auto', color: '#7bd8a8' }} />
            Payment is processed by the DE RIDE backend. Your seat is held only after confirmation.
          </p>
        </aside>
      </div>

      {!seat && <p className="inline-success" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Info size={15} /> Pick a seat to see your final total.</p>}
      {seat && <p className="inline-success" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Clock3 size={15} /> Seat {seat} selected. Complete checkout to keep it.</p>}

      <ConfirmDialog
        open={confirmOpen}
        title={`Confirm seat ${seat}`}
        message={`Pay ${money(total)} with ${method === 'WALLET' ? 'your DE RIDE wallet' : 'Paystack card checkout'} for ${trip?.park_name ?? 'this trip'}. Your ticket will be issued after payment confirmation.`}
        confirmLabel="Pay and get ticket"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void checkout()}
      />
    </WorkspaceShell>
  );
}
