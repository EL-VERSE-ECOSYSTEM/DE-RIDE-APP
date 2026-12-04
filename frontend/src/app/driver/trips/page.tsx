'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BusFront, Plus, RefreshCw } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { TripLifecycle } from '@/components/trip-lifecycle';

type Park = { id: string; name: string; state_code: string };
type Vehicle = { id: string; plate_number: string; seat_capacity: number; verification_status: string; vehicle_type: string };

export default function DriverTripsPage() {
  const [parks, setParks] = useState<Park[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [park, setPark] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [fare, setFare] = useState('');
  const [departure, setDeparture] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [parkData, vehicleData] = await Promise.all([
        apiGet<{ parks: Park[] }>('/parks'),
        apiGet<{ registrations: Vehicle[] }>('/my-vehicle-registrations'),
      ]);
      const approved = (vehicleData.registrations ?? []).filter((item) => item.verification_status === 'APPROVED' && !['BIKE', 'DISPATCH_BIKE'].includes(item.vehicle_type));
      setParks(parkData.parks ?? []);
      setVehicles(approved);
      setPark((current) => current || parkData.parks?.[0]?.id || '');
      setVehicle((current) => current || approved[0]?.id || '');
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Trip form could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!departure || Number.isNaN(new Date(departure).getTime())) { setError('Choose a valid departure date and time.'); return; }
    setBusy(true); setError(''); setMessage('');
    try {
      const result = await apiPost<{ id: string; capacity: number; departure_at: string }>('/trips', {
        park_id: park,
        vehicle_registration_id: vehicle,
        fare_ngn: Number(fare),
        departure_at: new Date(departure).toISOString(),
      });
      setMessage(`Trip published with ${result.capacity} seats. Reference ${result.id.slice(0, 8)}.`);
      setFare(''); setDeparture('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Trip could not be published.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell title="Trip operations" subtitle="Publish a departure, then manage seats, GPS and the full trip lifecycle." backHref="/driver/dashboard" role="DRIVER">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {message && <p className="inline-success" role="status">{message}</p>}

      <TripLifecycle gpsSource="DRIVER_APP" />

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead">
          <div><span className="eyebrow">PUBLISH DEPARTURE</span><h2>Open a new trip</h2><p>Only approved bus registrations can publish a trip. Capacity comes from the verified vehicle record.</p></div>
          <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh records</button>
        </div>
        {vehicles.length ? (
          <form className="field-row" style={{ marginTop: 14 }} onSubmit={(event) => void submit(event)}>
            <label className="field"><span>Departure park</span><select required value={park} onChange={(event) => setPark(event.target.value)}>{parks.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.state_code}</option>)}</select></label>
            <label className="field"><span>Approved bus</span><select required value={vehicle} onChange={(event) => setVehicle(event.target.value)}>{vehicles.map((item) => <option key={item.id} value={item.id}>{item.plate_number} · {item.seat_capacity} seats</option>)}</select></label>
            <label className="field"><span>Fare (₦)</span><input required type="number" min="0" step="1" value={fare} placeholder="1200" onChange={(event) => setFare(event.target.value)} /></label>
            <label className="field"><span>Departure date and time</span><input required type="datetime-local" value={departure} onChange={(event) => setDeparture(event.target.value)} /></label>
            <button type="submit" className="button-primary" disabled={busy || !parks.length || !park} style={{ alignSelf: 'end' }}>{busy ? 'Publishing…' : <><Plus size={16} /> Publish trip</>}</button>
          </form>
        ) : (
          <div className="empty-state"><BusFront size={22} style={{ marginBottom: 8 }} /><br />No approved bus is linked to your account yet.<br /><Link className="button-secondary" style={{ marginTop: 12 }} href="/kyc/verify">Register a vehicle</Link></div>
        )}
      </section>
    </WorkspaceShell>
  );
}
