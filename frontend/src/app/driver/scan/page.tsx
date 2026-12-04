'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Camera, CheckCircle2, Keyboard, RefreshCw, ScanLine, ShieldCheck } from 'lucide-react';
import { API_BASE, apiGet, apiRequest, getAccessToken } from '@/lib/api-client';
import { cacheOfflineAuth, cacheQRPublicKey, queueOfflineScan, readOfflineScans, registerScanBackgroundSync, removeOfflineScan, verifyOfflineTicket } from '@/lib/offline-ticket';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type Trip = { trip_id: string; park_name: string; departure_at: string; status: string };
type BarcodeResult = { rawValue: string };
type Detector = { detect: (source: HTMLVideoElement) => Promise<BarcodeResult[]> };
declare global { interface Window { BarcodeDetector?: new (options: { formats: string[] }) => Detector } }

export default function DriverScanPage() {
  const { t } = useLanguage();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [trip, setTrip] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [camera, setCamera] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const scanning = useRef(false);

  const load = async () => {
    try {
      const [tripData, keyData] = await Promise.all([apiGet<{ trips: Trip[] }>('/my-trips'), apiGet<{ public_key_pem: string; key_id: string }>('/keys/public')]);
      await Promise.all([
        cacheQRPublicKey(keyData.public_key_pem, keyData.key_id),
        cacheOfflineAuth(API_BASE, getAccessToken()),
      ]);
      const active = (tripData.trips ?? []).filter((item) => ['OPEN', 'BOARDING', 'DEPARTED', 'IN_TRANSIT'].includes(item.status));
      setTrips(active);
      setTrip((current) => current && active.some((item) => item.trip_id === current) ? current : active[0]?.trip_id ?? '');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Trips could not be loaded.');
    }
  };

  useEffect(() => { void load(); return () => { stream.current?.getTracks().forEach((track) => track.stop()); }; }, []);

  async function syncOffline() {
    if (!navigator.onLine) return;
    try {
      for (const item of await readOfflineScans()) {
        const saved = JSON.parse(item.scan.code) as { payload: { trip_id: string }; [key: string]: unknown };
        const token = item.scan.access_token ?? getAccessToken();
        if (!token) continue;
        const base = (item.scan.api_base ?? API_BASE).replace(/\/$/, '');
        const response = await fetch(`${base}/tickets/scan`, {
          method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ trip_id: saved.payload.trip_id, qr_payload: saved, offline_sync: true, scanned_at: item.scan.scanned_at }),
        });
        if (response.ok || response.status === 409) await removeOfflineScan(item.key);
      }
    } catch { /* Queued scans remain on this device until the next attempt. */ }
  }

  useEffect(() => {
    const onOnline = () => void syncOffline();
    window.addEventListener('online', onOnline);
    void syncOffline();
    void registerScanBackgroundSync();
    return () => window.removeEventListener('online', onOnline);
  }, []);

  async function submit(value = code) {
    if (!trip || !value.trim()) return;
    setBusy(true); setError(''); setMessage('');
    try {
      let qr: unknown;
      let manual = value.trim();
      try { qr = JSON.parse(manual); manual = ''; } catch { /* treat as manual code */ }
      if (!navigator.onLine) {
        if (!qr) throw new Error('Offline boarding requires the signed QR ticket. Manual codes need a live connection.');
        const valid = await verifyOfflineTicket(qr as { payload: Record<string, unknown>; signature: string; key_id?: string });
        if (!valid || (qr as { payload: Record<string, unknown> }).payload.trip_id !== trip) throw new Error('This signed QR ticket is invalid, expired or belongs to another trip.');
        await cacheOfflineAuth(API_BASE, getAccessToken());
        await queueOfflineScan(JSON.stringify(qr), API_BASE, getAccessToken());
        void registerScanBackgroundSync();
        setMessage('QR verified offline and saved on this device. It will sync automatically when the connection returns.');
        setCode('');
        return;
      }
      const response = await apiRequest('/tickets/scan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trip_id: trip, ...(qr ? { qr_payload: qr } : { manual_code: manual }) }),
      });
      const data = await response.json() as { message?: string; error?: string; seat_code?: string; manual_code?: string };
      if (!response.ok) throw new Error(data.message ?? data.error ?? 'Ticket could not be verified.');
      setMessage(`Ticket verified · Seat ${data.seat_code} · ${data.manual_code}`);
      setCode('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Scan failed.');
    } finally { setBusy(false); }
  }

  async function toggleCamera() {
    if (camera) {
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null; setCamera(false); scanning.current = false; return;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.BarcodeDetector) {
      setError('This browser does not support camera QR scanning. Use the manual code field.'); return;
    }
    try {
      const active = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      stream.current = active;
      if (video.current) { video.current.srcObject = active; await video.current.play(); }
      setCamera(true);
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      scanning.current = true;
      const frame = async () => {
        if (!scanning.current || !video.current) return;
        try {
          const found = await detector.detect(video.current);
          if (found[0]?.rawValue) { scanning.current = false; setCode(found[0].rawValue); await submit(found[0].rawValue); return; }
        } catch { /* keep scanning */ }
        requestAnimationFrame(() => void frame());
      };
      void frame();
    } catch { setError('Camera access was denied. Enter the manual boarding code instead.'); }
  }

  return (
    <WorkspaceShell title="Boarding scanner" subtitle="Verify a signed QR pass or manual code. Each ticket can be boarded once." role="DRIVER"
      actions={<button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {message && <p className="inline-success" role="status"><CheckCircle2 size={15} /> {message}</p>}
      <section className="surface-card scanner-workspace">
        <label className="field"><span>Active trip</span>
          <select value={trip} onChange={(event) => setTrip(event.target.value)}>
            {trips.length === 0 && <option value="">No active trips assigned</option>}
            {trips.map((item) => <option key={item.trip_id} value={item.trip_id}>{item.park_name} · {new Date(item.departure_at).toLocaleString('en-NG')}</option>)}
          </select>
        </label>
        {camera && <video ref={video} className="ticket-camera" playsInline muted aria-label="Passenger ticket QR code camera" />}
        <div className="console-actions" style={{ marginTop: 12 }}>
          <button type="button" className="button-secondary" onClick={() => void toggleCamera()}><Camera size={15} /> {camera ? 'Stop camera' : 'Scan QR code'}</button>
          <span className="inline-hint"><ShieldCheck size={14} /> The DE RIDE signature is checked by the server</span>
        </div>
        <form className="support-form" style={{ marginTop: 16 }} onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void submit(); }}>
          <label className="field"><span><Keyboard size={14} /> Manual code or pasted QR payload</span>
            <input required value={code} onChange={(event) => setCode(event.target.value)} placeholder="Example: DR-LA-7302-09" autoCapitalize="characters" />
          </label>
          <button type="submit" className="button-primary" disabled={busy || !trip || !code.trim()}>{busy ? 'Checking…' : 'Verify and board'} <ScanLine size={15} /></button>
        </form>
        {trips.length === 0 && <p className="inline-hint">No active trips are assigned to your account.</p>}
        <p className="inline-hint">Offline scans stay on this device until DE RIDE confirms them. Background Sync runs after you close this page where your browser supports it; otherwise reopen the scanner once online.</p>
      </section>
    </WorkspaceShell>
  );
}
