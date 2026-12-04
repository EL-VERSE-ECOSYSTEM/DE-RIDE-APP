'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BusFront, MapPin, RefreshCw, Ticket } from 'lucide-react';
import { apiGet } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import { ParkMap } from '@/components/landing/ParkMap';

type Park = { id: string; name: string; state_code: string; latitude: number | null; longitude: number | null; launch_enabled: boolean };
type Trip = { id: string; park_id: string; park_name: string; state_code: string; fare_ngn: number; capacity: number; seats_sold: number; seats_available: number; departure_at: string; status: string };
type Summary = { active_parks: number; nationwide_parks: number; verified_buses: number; online_riders: number; average_wait_saved: number | null };

const STATES: Array<[string, string]> = [
  ['AB', 'Abia'], ['AD', 'Adamawa'], ['AK', 'Akwa Ibom'], ['AN', 'Anambra'], ['BA', 'Bauchi'], ['BY', 'Bayelsa'],
  ['BE', 'Benue'], ['BO', 'Borno'], ['CR', 'Cross River'], ['DE', 'Delta'], ['EB', 'Ebonyi'], ['ED', 'Edo'],
  ['EK', 'Ekiti'], ['EN', 'Enugu'], ['FC', 'FCT'], ['GO', 'Gombe'], ['IM', 'Imo'], ['JI', 'Jigawa'],
  ['KD', 'Kaduna'], ['KN', 'Kano'], ['KT', 'Katsina'], ['KE', 'Kebbi'], ['KO', 'Kogi'], ['KW', 'Kwara'],
  ['LA', 'Lagos'], ['NA', 'Nasarawa'], ['NI', 'Niger'], ['OG', 'Ogun'], ['ON', 'Ondo'], ['OS', 'Osun'],
  ['OY', 'Oyo'], ['PL', 'Plateau'], ['RI', 'Rivers'], ['SO', 'Sokoto'], ['TA', 'Taraba'], ['YO', 'Yobe'], ['ZA', 'Zamfara'],
];

export default function PassengerExplorePage() {
  const { t } = useLanguage();
  const [stateCode, setStateCode] = useState('');
  const [parkFilter, setParkFilter] = useState('');
  const [parks, setParks] = useState<Park[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const query = stateCode ? `?state=${stateCode}` : '';
      const [parkData, tripData, summaryData] = await Promise.all([
        apiGet<{ parks: Park[] }>(`/parks${query}`),
        apiGet<{ trips: Trip[] }>(`/trips${query}`),
        apiGet<Summary>('/parks/summary'),
      ]);
      setParks(parkData.parks ?? []);
      setTrips(tripData.trips ?? []);
      setSummary(summaryData);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : t('Live parks') + ' unavailable.');
    } finally {
      setLoading(false);
    }
  }, [stateCode, t]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const visibleTrips = useMemo(() => parkFilter ? trips.filter((trip) => trip.park_id === parkFilter) : trips, [trips, parkFilter]);
  const mappedParks = parks.filter((park) => park.latitude !== null && park.longitude !== null);

  return (
    <WorkspaceShell title={t('Explore Parks')} subtitle={`${parks.length} ${t('Live parks').toLowerCase()} · ${trips.length} ${t('Live buses').toLowerCase()}`} role="PASSENGER">
      <div className="stat-grid">
        <article className="stat-card"><span>{t('Active parks')}</span><strong>{summary?.active_parks ?? '—'}</strong><small>{summary?.nationwide_parks ?? '—'} nationwide</small></article>
        <article className="stat-card"><span>{t('Verified buses')}</span><strong>{summary?.verified_buses ?? '—'}</strong><small>{t('Live buses')}</small></article>
        <article className="stat-card"><span>{t('Riders online')}</span><strong>{summary?.online_riders ?? '—'}</strong><small>Bike & dispatch</small></article>
        <article className="stat-card"><span>{t('Average wait saved')}</span><strong>{summary?.average_wait_saved !== null && summary?.average_wait_saved !== undefined ? `${Math.round(summary.average_wait_saved)}m` : '—'}</strong><small>Live departure data</small></article>
      </div>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead">
          <div><span className="eyebrow">NATIONWIDE NETWORK</span><h2>{t('Map view')}</h2><p>{t('Live positions appear for trips you can access.')}</p></div>
          <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
        </div>
        <div className="explore-filters">
          <label className="field"><span>{t('State')}</span>
            <select value={stateCode} onChange={(event) => { setStateCode(event.target.value); setParkFilter(''); }} style={{ minHeight: 46 }}>
              <option value="">{t('All states + FCT')}</option>
              {STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <div className="quick-filters"><span className="eyebrow">{t('Quick filters')}</span>
            <button type="button" className={stateCode === 'LA' ? 'is-active' : ''} onClick={() => { setStateCode('LA'); setParkFilter(''); }}>Lagos</button>
            <button type="button" className={stateCode === 'OG' ? 'is-active' : ''} onClick={() => { setStateCode('OG'); setParkFilter(''); }}>Ogun</button>
            <button type="button" className={!stateCode ? 'is-active' : ''} onClick={() => { setStateCode(''); setParkFilter(''); }}>All</button>
          </div>
        </div>
        {error && <p className="inline-error" role="alert">{error}</p>}
        <div className="map-frame" style={{ marginTop: 14 }}>
          {mappedParks.length > 0 ? <ParkMap parks={mappedParks} origin={null} destination={null} /> : <div className="map-fallback"><MapPin size={22} /><span>{loading ? 'Loading live parks…' : t('No trips match this filter.')}</span></div>}
        </div>
      </section>

      <div className="explore-content">
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">DEPARTURES</span><h2>{t('Trip list')}</h2><p>{visibleTrips.length} available trip{visibleTrips.length === 1 ? '' : 's'}</p></div><BusFront size={20} /></div>
          <div className="explore-trips">
            {visibleTrips.length === 0 ? <div className="empty-state">{t('No trips match this filter.')}</div> : visibleTrips.map((trip) => {
              const total = Math.max(trip.capacity, 1);
              const percent = Math.min(100, Math.round((trip.seats_sold / total) * 100));
              return (
                <article className="explore-trip" key={trip.id}>
                  <div className="workspace-pagehead">
                    <div><strong>{trip.park_name}</strong><p>{trip.state_code} · {new Date(trip.departure_at).toLocaleString('en-NG')}</p></div>
                    <span className="badge">{trip.status.replaceAll('_', ' ')}</span>
                  </div>
                  <div className="seat-progress" role="img" aria-label={`${trip.seats_available} ${t('Seats available').toLowerCase()}`}>
                    <span style={{ width: `${percent}%` }} />
                  </div>
                  <div className="explore-trip-meta">
                    <span>{t('Seats available')}: <b>{trip.seats_available}/{trip.capacity}</b></span>
                    <span>{t('Fare')}: <b>₦{trip.fare_ngn.toLocaleString('en-NG')}</b></span>
                  </div>
                  <Link className="button-primary" href={`/passenger/trips/${trip.id}/book`}><Ticket size={15} /> {t('Book seats')} <ArrowRight size={14} /></Link>
                </article>
              );
            })}
          </div>
        </section>

        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">PARK DIRECTORY</span><h2>{t('Park directory')}</h2><p>{t('Select a park to see its trips.')}</p></div></div>
          <div className="park-directory">
            {parks.length === 0 ? <div className="empty-state">{t('No trips match this filter.')}</div> : parks.map((park) => (
              <button type="button" key={park.id} className={parkFilter === park.id ? 'is-active' : ''} onClick={() => setParkFilter((current) => current === park.id ? '' : park.id)}>
                <MapPin size={15} /><span><strong>{park.name}</strong><small>{park.state_code}{park.launch_enabled ? ' · live' : ''}</small></span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </WorkspaceShell>
  );
}
