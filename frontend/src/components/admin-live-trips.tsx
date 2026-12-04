'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { apiGet } from '@/lib/api-client';
import { realtimeLabel, useRealtime } from '@/lib/realtime';
import { ParkMap } from '@/components/landing/ParkMap';

type Row = {
  trip_id: string; status: string; gps_source: string; gps_updated_at: string | null;
  latitude: number | null; longitude: number | null; park_name: string; departure_at: string | null;
};
type Park = { id: string; name: string; state_code: string };

const states = [
  'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta',
  'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'FCT', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi',
  'Kogi', 'Kwara', 'Lagos', 'Nasarawa', 'Niger', 'Ogun', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers',
  'Sokoto', 'Taraba', 'Yobe', 'Zamfara',
];
const sourceLabels: Record<string, string> = { HARDWARE: 'Hardware GPS', DRIVER_APP: 'Driver GPS', DISPATCHER_APP: 'Park manual' };

export function AdminLiveTrips() {
  const { status, channel, subscribe } = useRealtime();
  const [rows, setRows] = useState<Row[]>([]);
  const [stateFilter, setStateFilter] = useState('');
  const [parkNames, setParkNames] = useState<string[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await apiGet<{ trips: Row[] }>('/admin/live-trips');
      setRows(data.trips ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Live trip feed unavailable.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => void load(), 30_000);
    return () => window.clearInterval(timer);
  }, [load]);
  useEffect(() => {
    let active = true;
    if (!stateFilter) { setParkNames([]); return () => { active = false; }; }
    void apiGet<{ parks: Park[] }>(`/parks?state=${encodeURIComponent(stateFilter)}`)
      .then((data) => { if (active) setParkNames((data.parks ?? []).map((park) => park.name)); })
      .catch(() => { if (active) setParkNames([]); });
    return () => { active = false; };
  }, [stateFilter]);
  useEffect(() => subscribe((message) => {
    if (message.event !== 'gps:telemetry') return;
    const tripId = String(message.trip_id ?? '');
    setRows((current) => current.map((row) => row.trip_id === tripId ? {
      ...row,
      latitude: typeof message.lat === 'number' ? message.lat : row.latitude,
      longitude: typeof message.lng === 'number' ? message.lng : row.longitude,
      gps_source: typeof message.source === 'string' ? message.source : row.gps_source,
      gps_updated_at: typeof message.updated_at === 'string' ? message.updated_at : new Date().toISOString(),
    } : row));
  }), [subscribe]);

  const visibleRows = useMemo(() => parkNames.length ? rows.filter((row) => parkNames.includes(row.park_name)) : rows, [rows, parkNames]);
  const mappedTrips = visibleRows.filter((row) => row.latitude !== null && row.longitude !== null);

  return (
    <section className="surface-card">
      <div className="realtime-bar">
        {status === 'online' ? <Wifi size={15} /> : <WifiOff size={15} />}
        <span className={`dot is-${status}`} aria-hidden="true" />
        <span>Nationwide telemetry · {realtimeLabel(status)}</span>
        <span>{visibleRows.length} active trip{visibleRows.length === 1 ? '' : 's'}</span>
        <button type="button" className="retry-button" onClick={() => { channel.reconnectNow(); void load(); }}><RefreshCw size={13} /> Refresh</button>
      </div>
      <div className="workspace-pagehead" style={{ marginTop: 14 }}>
        <div><span className="eyebrow">LIVE COMMAND FEED</span><h2>Active nationwide trips</h2><p>Live positions update through the admin telemetry room and refresh every 30 seconds.</p></div>
        <label className="field" style={{ minWidth: 190 }}><span>Nationwide filter</span><select value={stateFilter} onChange={(event) => setStateFilter(event.target.value)}><option value="">All 36 states + FCT</option>{states.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {mappedTrips.length > 0 ? (
        <div className="map-frame" style={{ marginTop: 14 }}>
          <ParkMap parks={mappedTrips.map((row) => ({
            id: row.trip_id, name: `${row.park_name} · ${row.status}`, latitude: row.latitude, longitude: row.longitude,
          }))} origin={null} destination={null} />
        </div>
      ) : <div className="empty-state" style={{ marginTop: 14 }}>No mapped trips match this filter.</div>}
      <div className="table-wrap" style={{ marginTop: 14 }}>
        <table><thead><tr><th>Park</th><th>Status</th><th>GPS source</th><th>Last report</th><th>Position</th></tr></thead>
          <tbody>{visibleRows.map((row) => (
            <tr key={row.trip_id}>
              <td><strong>{row.park_name}</strong><small style={{ display: 'block', color: '#7f959c' }}>{row.trip_id.slice(0, 8)}</small></td>
              <td><span className="badge">{row.status.replace(/_/g, ' ')}</span></td>
              <td>{sourceLabels[row.gps_source] ?? row.gps_source ?? 'Unknown'}</td>
              <td>{row.gps_updated_at ? new Date(row.gps_updated_at).toLocaleTimeString('en-NG') : 'No live report'}</td>
              <td>{row.latitude !== null && row.longitude !== null ? (
                <a href={`https://www.openstreetmap.org/?mlat=${row.latitude}&mlon=${row.longitude}#map=15/${row.latitude}/${row.longitude}`} target="_blank" rel="noreferrer" style={{ color: '#9fe8e2' }}><MapPin size={13} /> View</a>
              ) : 'Unavailable'}</td>
            </tr>
          ))}</tbody>
        </table>
        {!visibleRows.length && <div className="wallet-ledger-empty">No live trips are currently registered.</div>}
      </div>
    </section>
  );
}
