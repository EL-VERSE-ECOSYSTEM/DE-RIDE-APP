'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BusFront, Camera, Clock3, MapPin, Minus, Plus, Radio, RefreshCw, ScanLine, ShieldCheck, Wifi, WifiOff } from 'lucide-react';
import { ApiError, apiGet, apiPatch, apiPost, apiPut } from '@/lib/api-client';
import { friendlyError } from '@/lib/error-messages';
import { realtimeLabel, useRealtime } from '@/lib/realtime';
import { useConfirm } from '@/components/confirm-provider';

type Trip = {
  trip_id: string; park_name: string; departure_at: string; status: string;
  capacity?: number; seats_sold?: number; seats_available?: number; id?: string;
};
type SeatMap = { capacity: number; taken_seats: string[]; unavailable_seats: string[] };
type LifecycleAction = 'depart' | 'arrive' | 'cancel';

const COOLDOWN_MS = 120_000;
const CIRCUMFERENCE = 2 * Math.PI * 18;

function toLocalInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'That action could not be completed.';
}

/**
 * Driver / dispatcher / operator console. All controls use implemented Go
 * contracts, including the server-enforced 120-second capacity cooldown.
 */
export function TripLifecycle({ gpsSource = 'DRIVER_APP', multiBay = false }: { gpsSource?: 'DRIVER_APP' | 'DISPATCHER_APP'; multiBay?: boolean }) {
  const { confirmAction } = useConfirm();
  const { channel, status, subscribe } = useRealtime(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [selected, setSelected] = useState('');
  const [capacity, setCapacity] = useState(0);
  const [departure, setDeparture] = useState('');
  const [seatMap, setSeatMap] = useState<SeatMap | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [gpsTrip, setGpsTrip] = useState('');
  const watchRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const [mine, open] = await Promise.all([
        apiGet<{ trips: Trip[] }>('/my-trips'),
        apiGet<{ trips: { id: string; park_name: string; departure_at: string; capacity: number; seats_sold: number; seats_available: number; status: string }[] }>('/trips'),
      ]);
      const merged = new Map<string, Trip>();
      for (const trip of mine.trips ?? []) {
        if (trip.trip_id) merged.set(trip.trip_id, { ...trip, id: trip.trip_id });
      }
      for (const trip of open.trips ?? []) {
        const existing = merged.get(trip.id);
        merged.set(trip.id, {
          ...(existing ?? { trip_id: trip.id, park_name: trip.park_name, departure_at: trip.departure_at, status: trip.status }),
          id: trip.id, trip_id: trip.id, park_name: trip.park_name, departure_at: trip.departure_at,
          status: trip.status, capacity: trip.capacity, seats_sold: trip.seats_sold, seats_available: trip.seats_available,
        });
      }
      const rows = Array.from(merged.values()).sort((a, b) => new Date(a.departure_at).getTime() - new Date(b.departure_at).getTime());
      setTrips(rows);
      const nextId = rows.some((trip) => trip.trip_id === selected) ? selected : (rows[0]?.trip_id ?? '');
      const next = rows.find((trip) => trip.trip_id === nextId);
      setSelected(nextId);
      setCapacity(next?.capacity ?? 0);
      setDeparture(toLocalInput(next?.departure_at ?? ''));
    } catch (error) {
      setError(describe(error));
    }
  }, [selected]);

  const loadSeats = useCallback(async (tripId: string) => {
    setSeatMap(null);
    if (!tripId) return;
    try {
      const data = await apiGet<SeatMap>(`/trips/${tripId}/seats`);
      setSeatMap(data);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 404)) setError(describe(error));
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { void loadSeats(selected); }, [loadSeats, selected]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(() => Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => subscribe((message) => {
    if (message.event === 'error') setError(friendlyError(String(message.code ?? ''), 'A live update was rejected.'));
    if (message.event === 'gps:telemetry' && message.trip_id === selected && typeof message.updated_at === 'string') {
      setNotice(`Live GPS received from ${String(message.source ?? gpsSource)} at ${new Date(message.updated_at).toLocaleTimeString('en-NG')}.`);
    }
  }), [subscribe, selected, gpsSource]);
  useEffect(() => () => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    channel.disconnect();
  }, [channel]);

  const activeTrip = trips.find((trip) => trip.trip_id === selected) ?? null;
  const remaining = Math.max(0, cooldownUntil - now);
  const coolingDown = remaining > 0;
  const minCapacity = (seatMap?.taken_seats.length ?? 0) + (seatMap?.unavailable_seats.length ?? 0);
  const fraction = Math.min(1, remaining / COOLDOWN_MS);

  const bays = useMemo(() => {
    const groups = new Map<string, Trip[]>();
    for (const trip of trips) {
      const park = trip.park_name || 'Unassigned park';
      groups.set(park, [...(groups.get(park) ?? []), trip]);
    }
    return Array.from(groups, ([park, list], index) => ({
      park,
      label: `Bay ${index + 1}`,
      trips: list.sort((a, b) => new Date(a.departure_at).getTime() - new Date(b.departure_at).getTime()),
    }));
  }, [trips]);

  function stopGPS() {
    if (watchRef.current !== null) { navigator.geolocation.clearWatch(watchRef.current); watchRef.current = null; }
    channel.disconnect();
    setGpsTrip('');
    setNotice('Live GPS sharing stopped.');
  }

  async function toggleGPS() {
    if (gpsTrip === selected) { stopGPS(); return; }
    if (!selected) { setError('Choose a trip before sharing location.'); return; }
    if (!navigator.geolocation) { setError('This device does not provide location services.'); return; }
    const allowed = await confirmAction({
      title: 'Share live trip location?',
      message: `DE RIDE will stream ${gpsSource === 'DRIVER_APP' ? 'driver' : 'park'} GPS while this page is open. GPS uses your own mobile data and battery.`,
      confirmLabel: 'Share GPS',
    });
    if (!allowed) return;
    setError(''); setNotice('');
    try {
      await apiPatch('/me/preferences', { gps_opt_in: true });
      void channel.connect();
      await channel.waitForOpen(8000);
      watchRef.current = navigator.geolocation.watchPosition((position) => {
        if (!channel.isOpen) return;
        channel.send({
          event: 'gps:telemetry_push', trip_id: selected,
          lat: position.coords.latitude, lng: position.coords.longitude,
          speed: position.coords.speed ? position.coords.speed * 3.6 : 0,
          source: gpsSource,
        });
      }, (geoError) => setError(`Location unavailable: ${geoError.message}`), { enableHighAccuracy: true, maximumAge: 5000, timeout: 10_000 });
      setGpsTrip(selected);
      setNotice('Live GPS sharing is active. Administrators can see this trip on the command map.');
    } catch (error) {
      setError(describe(error));
    }
  }

  async function saveCapacity() {
    if (!selected || coolingDown || busy) return;
    if (capacity < minCapacity) { setError(`Capacity cannot be lower than the ${minCapacity} seats already sold or blocked.`); return; }
    const timestamp = new Date(departure).getTime();
    if (!departure || Number.isNaN(timestamp)) { setError('Choose a valid departure date and time.'); return; }
    setBusy('capacity'); setError(''); setNotice('');
    try {
      const result = await apiPost<{ cooldown_seconds: number }>(`/trips/${selected}/capacity`, { capacity, departure_at: new Date(timestamp).toISOString() });
      setCooldownUntil(Date.now() + (result.cooldown_seconds ?? 120) * 1000);
      setNotice('Capacity and departure saved. Controls unlock automatically in two minutes.');
      await load();
    } catch (error) {
      const retry = error instanceof ApiError ? Number(error.data?.retry_after_seconds ?? 0) : 0;
      if (retry > 0) setCooldownUntil(Date.now() + retry * 1000);
      setError(describe(error));
    } finally {
      setBusy('');
    }
  }

  async function toggleSeat(code: string) {
    if (!selected || !seatMap || busy) return;
    const unavailable = seatMap.unavailable_seats.includes(code);
    setBusy(`seat-${code}`); setError(''); setNotice('');
    try {
      await apiPut(`/trips/${selected}/seats/${code}/unavailable`, { unavailable: !unavailable, reason: 'UNAVAILABLE' });
      setNotice(`Seat ${code} marked ${unavailable ? 'available' : 'unavailable'}.`);
      await loadSeats(selected);
      await load();
    } catch (error) {
      setError(describe(error));
    } finally {
      setBusy('');
    }
  }

  async function runLifecycle(action: LifecycleAction) {
    if (!selected || busy) return;
    const approved = await confirmAction({
      title: action === 'depart' ? 'Depart this trip?' : action === 'arrive' ? 'Mark trip as arrived?' : 'Cancel this trip?',
      message: action === 'depart'
        ? 'Passengers will be notified and the per-bus fee may be charged to your wallet if no plan covers it.'
        : action === 'arrive'
          ? 'Arrival starts the six-minute chat retention window and enables late-arrival refund checks.'
          : 'All eligible passengers will receive an automatic wallet refund. This cannot be undone.',
      confirmLabel: action === 'cancel' ? 'Cancel trip' : action === 'depart' ? 'Depart now' : 'Mark arrived',
      destructive: action === 'cancel',
    });
    if (!approved) return;
    setBusy(action); setError(''); setNotice('');
    try {
      const result = await apiPost<{ status: string; fee_ngn?: number; tickets_refunded?: number }>(`/trips/${selected}/${action}`, action === 'cancel' ? { reason: 'Cancelled by trip operator' } : {});
      setNotice(action === 'cancel'
        ? `${result.tickets_refunded ?? 0} passenger tickets refunded.`
        : action === 'depart'
          ? `Trip departed. ${result.fee_ngn ? `₦${result.fee_ngn} per-bus fee charged.` : 'Covered by your subscription plan.'}`
          : 'Trip marked as arrived.');
      await load();
    } catch (error) {
      setError(describe(error));
    } finally {
      setBusy('');
    }
  }

  return (
    <section className="surface-card trip-console">
      <div className="realtime-bar">
        {status === 'online' ? <Wifi size={15} /> : <WifiOff size={15} />}
        <span className={`dot is-${status}`} aria-hidden="true" />
        <span>Live telemetry · {realtimeLabel(status)}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Radio size={13} /> Source: {gpsSource.replace('_', ' ')}</span>
        {status === 'offline' && <button type="button" className="retry-button" onClick={() => channel.reconnectNow()}><RefreshCw size={13} /> Reconnect</button>}
      </div>

      <div className="workspace-pagehead" style={{ marginTop: 14 }}>
        <div><span className="eyebrow">TRIP OPERATIONS</span><h2>Departure console</h2><p>Adjust capacity, manage seats and control the trip lifecycle with live feedback.</p></div>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button>
      </div>

      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}

      {multiBay && bays.length > 0 && (
        <div className="bay-board" aria-label="Terminal bays">
          {bays.map((bay) => (
            <button key={bay.park} type="button" className={`bay-card ${bay.park === activeTrip?.park_name ? 'is-active' : ''}`} onClick={() => {
              const first = bay.trips[0];
              setSelected(first.trip_id); setCapacity(first.capacity ?? 0); setDeparture(toLocalInput(first.departure_at));
            }}>
              <span>{bay.label}</span>
              <strong>{bay.park}</strong>
              <small>{bay.trips.length} trip{bay.trips.length === 1 ? '' : 's'} · next {new Date(bay.trips[0].departure_at).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })}</small>
            </button>
          ))}
        </div>
      )}

      <div className="field-row" style={{ marginTop: 14 }}>
        <label className="field">
          <span>Assigned trip</span>
          <select value={selected} onChange={(event) => {
            const id = event.target.value;
            const trip = trips.find((item) => item.trip_id === id);
            setSelected(id); setCapacity(trip?.capacity ?? 0); setDeparture(toLocalInput(trip?.departure_at ?? ''));
          }}>
            {!trips.length && <option value="">No assigned trips</option>}
            {bays.map((bay) => (
              <optgroup key={bay.park} label={multiBay ? `${bay.label} · ${bay.park}` : bay.park}>
                {bay.trips.map((trip) => (
                  <option key={trip.trip_id} value={trip.trip_id}>
                    {new Date(trip.departure_at).toLocaleString('en-NG')} · {trip.status}
                    {trip.seats_available !== undefined ? ` · ${trip.seats_available} seats free` : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <div className="field">
          <span>Cooldown</span>
          <div className="cooldown-control" aria-live="polite">
            <svg viewBox="0 0 44 44" className={`cooldown-dial ${coolingDown ? 'is-locked' : ''}`} aria-hidden="true">
              <circle cx="22" cy="22" r="18" className="cooldown-track" />
              <circle cx="22" cy="22" r="18" className="cooldown-progress" strokeDasharray={CIRCUMFERENCE} strokeDashoffset={CIRCUMFERENCE * (1 - fraction)} />
            </svg>
            <span>{coolingDown ? `${Math.ceil(remaining / 1000)}s lock` : 'Ready'}</span>
          </div>
        </div>
      </div>

      {activeTrip && (
        <div className="trip-stat-row">
          <span className="badge">{activeTrip.status.replace(/_/g, ' ')}</span>
          <span><BusFront size={14} /> {activeTrip.park_name}</span>
          <span><Clock3 size={14} /> {new Date(activeTrip.departure_at).toLocaleString('en-NG')}</span>
          {activeTrip.seats_sold !== undefined && <span><ShieldCheck size={14} /> {activeTrip.seats_sold} sold / {activeTrip.capacity} seats</span>}
        </div>
      )}

      <div className="capacity-editor">
        <div>
          <span className="field-label">Seat capacity</span>
          <div className="stepper">
            <button type="button" aria-label="Reduce capacity by one" disabled={coolingDown || busy !== '' || capacity <= minCapacity} onClick={() => setCapacity((value) => Math.max(minCapacity, value - 1))}><Minus size={18} /></button>
            <output aria-live="polite">{capacity || '—'}</output>
            <button type="button" aria-label="Increase capacity by one" disabled={coolingDown || busy !== '' || capacity >= 100} onClick={() => setCapacity((value) => Math.min(100, value + 1))}><Plus size={18} /></button>
          </div>
          <small>Minimum {minCapacity} to protect sold and blocked seats.</small>
        </div>
        <label className="field">
          <span>Scheduled departure</span>
          <input type="datetime-local" value={departure} disabled={coolingDown || busy !== ''} onChange={(event) => setDeparture(event.target.value)} />
        </label>
        <button type="button" className="button-primary" disabled={!selected || coolingDown || busy !== ''} onClick={() => void saveCapacity()}>
          {busy === 'capacity' ? 'Saving…' : 'Save capacity & departure'}
        </button>
      </div>

      {seatMap && (
        <div className="console-seatmap">
          <div className="workspace-pagehead" style={{ marginBottom: 10 }}>
            <div><h3>Seat control</h3><p>Booked seats are locked. Block a seat for accessibility, damage or crew use.</p></div>
            <Link className="button-secondary" href="/driver/scan"><ScanLine size={15} /> Boarding scanner</Link>
          </div>
          <div className="seat-manager-grid">
            {Array.from({ length: seatMap.capacity }, (_, index) => {
              const code = String(index + 1);
              const taken = seatMap.taken_seats.includes(code);
              const blocked = seatMap.unavailable_seats.includes(code);
              return (
                <button key={code} type="button" disabled={taken || busy !== ''} className={`bus-seat ${taken ? 'is-booked' : blocked ? 'is-unavailable' : 'is-free'}`} aria-label={`Seat ${code} ${taken ? 'booked' : blocked ? 'unavailable' : 'available'}`} onClick={() => void toggleSeat(code)}>{code}</button>
              );
            })}
          </div>
          <div className="bus-legend"><span><i className="legend-free" /> Available</span><span><i className="legend-booked" /> Booked</span><span><i className="legend-blocked" /> Blocked</span></div>
        </div>
      )}

      <div className="console-actions">
        <button type="button" className="button-secondary" onClick={() => void toggleGPS()} disabled={!selected || busy !== ''}>
          <MapPin size={16} /> {gpsTrip === selected ? 'Stop live GPS' : 'Start live GPS'}
        </button>
        <button type="button" className="button-secondary" onClick={() => void runLifecycle('depart')} disabled={!selected || busy !== '' || !['OPEN', 'BOARDING'].includes(activeTrip?.status ?? '')}><ArrowRight size={16} /> Depart</button>
        <button type="button" className="button-secondary" onClick={() => void runLifecycle('arrive')} disabled={!selected || busy !== '' || !['DEPARTED', 'IN_TRANSIT'].includes(activeTrip?.status ?? '')}><ShieldCheck size={16} /> Mark arrived</button>
        <button type="button" className="button-danger" onClick={() => void runLifecycle('cancel')} disabled={!selected || busy !== '' || ['ARRIVED', 'CANCELLED', 'DEPARTED', 'IN_TRANSIT'].includes(activeTrip?.status ?? '')}>Cancel trip</button>
        <Link className="button-secondary" href="/driver/scan"><Camera size={16} /> QR & manual scanner</Link>
      </div>
    </section>
  );
}
