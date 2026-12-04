'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bike, CheckCircle2, Package, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import { AccountProfile, apiGet, apiPost } from '@/lib/api-client';
import { uploadMedia } from '@/lib/media-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { LiveSelfieCapture } from '@/components/live-selfie-capture';
import { RiderModeSwitcher } from '@/components/rider-mode-switcher';

type Registration = {
  id: string; vehicle_type: string; plate_number: string; seat_capacity: number;
  make: string; model: string; verification_status: string; created_at: string;
};
type UploadKey = 'drivers_license' | 'vehicle_license' | 'roadworthiness' | 'dispatch_box' | 'dispatch_permit';
const uploadFields: { key: UploadKey; label: string; hint: string; required: boolean }[] = [
  { key: 'drivers_license', label: 'Driver’s licence', hint: 'JPG, PNG, WEBP or PDF · 5 MB max', required: true },
  { key: 'vehicle_license', label: 'Vehicle licence', hint: 'JPG, PNG, WEBP or PDF · 5 MB max', required: true },
  { key: 'roadworthiness', label: 'Roadworthiness certificate', hint: 'JPG, PNG, WEBP or PDF · 5 MB max', required: true },
  { key: 'dispatch_box', label: 'Courier box photo', hint: 'Required to unlock Dispatch Rider mode', required: true },
  { key: 'dispatch_permit', label: 'State dispatch permit', hint: 'Required to unlock Dispatch Rider mode', required: true },
];

export default function DualUpgradePage() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [form, setForm] = useState({ plate_number: '', seat_capacity: '1', make: '', model: '', model_year: String(new Date().getFullYear()), hardware_gps_imei: '' });
  const [files, setFiles] = useState<Partial<Record<UploadKey, File>>>({});
  const [selfie, setSelfie] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [me, list] = await Promise.all([apiGet<AccountProfile>('/me'), apiGet<{ registrations: Registration[] }>('/my-vehicle-registrations')]);
      setProfile(me);
      setRegistrations(list.registrations ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Verification status could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submit() {
    setBusy(true); setError(''); setNotice('');
    try {
      const missing = uploadFields.filter((field) => !files[field.key]);
      if (missing.length) throw new Error(`Upload ${missing.map((field) => field.label.toLowerCase()).join(', ')} before submitting.`);
      if (!form.plate_number.trim() || !form.make.trim() || !form.model.trim()) throw new Error('Complete the bike details before submitting.');

      const [driversLicense, vehicleLicense, roadworthiness, dispatchBox, dispatchPermit] = await Promise.all([
        uploadMedia(files.drivers_license as File, 'KYC_DOCUMENT'),
        uploadMedia(files.vehicle_license as File, 'KYC_DOCUMENT'),
        uploadMedia(files.roadworthiness as File, 'KYC_DOCUMENT'),
        uploadMedia(files.dispatch_box as File, 'KYC_DOCUMENT'),
        uploadMedia(files.dispatch_permit as File, 'KYC_DOCUMENT'),
      ]);

      let profilePhoto: string | undefined;
      if (selfie) {
        const uploaded = await uploadMedia(selfie, 'PROFILE_PHOTO');
        await apiPost('/me/profile-photo', { media_id: uploaded.id });
        profilePhoto = uploaded.id;
      }

      await apiPost('/vehicle-registrations', {
        vehicle_type: 'DISPATCH_BIKE',
        plate_number: form.plate_number.trim().toUpperCase(),
        seat_capacity: Number(form.seat_capacity),
        make: form.make.trim(),
        model: form.model.trim(),
        model_year: Number(form.model_year),
        hardware_gps_imei: form.hardware_gps_imei.trim() || undefined,
        drivers_license_media_id: driversLicense.id,
        vehicle_license_media_id: vehicleLicense.id,
        road_worthiness_media_id: roadworthiness.id,
        profile_photo_media_id: profilePhoto,
        dispatch_box_media_id: dispatchBox.id,
        dispatch_permit_media_id: dispatchPermit.id,
      });
      setNotice('Dual rider verification submitted. An admin will review your documents.');
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Verification could not be submitted.');
    } finally {
      setBusy(false);
    }
  }

  const approved = registrations.some((item) => item.vehicle_type === 'DISPATCH_BIKE' && item.verification_status === 'APPROVED');

  return (
    <WorkspaceShell title="Dual rider upgrade" subtitle="Verify once to switch between Biker and Dispatch Rider modes instantly." backHref="/dashboard" role={profile?.active_role}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}

      <div className="card-grid">
        <section className="surface-card"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Bike size={17} /> Biker mode</h3><p>Passenger rides and parcel pickup from the biker radar.</p><span className={`badge ${profile?.biker_approved ? 'badge--ok' : 'badge--warn'}`}>{profile?.biker_approved ? 'Approved' : 'Pending'}</span></section>
        <section className="surface-card"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Package size={17} /> Dispatch mode</h3><p>State-permitted courier deliveries with a verified dispatch box.</p><span className={`badge ${profile?.dispatch_approved ? 'badge--ok' : 'badge--warn'}`}>{profile?.dispatch_approved ? 'Approved' : 'Pending'}</span></section>
        <section className="surface-card"><h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ShieldCheck size={17} /> KYC status</h3><p>{registrations[0]?.verification_status ?? 'Not submitted'}</p><button type="button" className="retry-button" style={{ marginTop: 10 }} onClick={() => void load()}><RefreshCw size={13} /> Refresh status</button></section>
      </div>

      {approved && (
        <section className="surface-card" style={{ marginTop: 16 }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#7bd8a8' }}><CheckCircle2 size={17} /> Dual verification approved</h3>
          <p style={{ marginBottom: 12 }}>You can switch modes from the header at any time when no ride or delivery is active.</p>
          <RiderModeSwitcher target={profile?.active_role === 'DISPATCH_RIDER' ? 'BIKER' : 'DISPATCH_RIDER'} />
        </section>
      )}

      <div className="split-view" style={{ marginTop: 16 }}>
        <section className="surface-card">
          <h2>Live selfie</h2>
          <p style={{ marginBottom: 14 }}>Capture a clear face photo. The camera feed stays on your device until you save the selfie.</p>
          <LiveSelfieCapture file={selfie} onCapture={setSelfie} />
        </section>
        <section className="surface-card">
          <h2>Bike details</h2>
          <div className="field-row" style={{ marginTop: 14 }}>
            <label className="field"><span>Plate number</span><input value={form.plate_number} maxLength={20} placeholder="AB 123 CD" onChange={(event) => setForm({ ...form, plate_number: event.target.value.toUpperCase() })} /></label>
            <label className="field"><span>Seat capacity</span><input type="number" min={1} max={2} value={form.seat_capacity} onChange={(event) => setForm({ ...form, seat_capacity: event.target.value })} /></label>
            <label className="field"><span>Make</span><input value={form.make} placeholder="Honda" onChange={(event) => setForm({ ...form, make: event.target.value })} /></label>
            <label className="field"><span>Model</span><input value={form.model} placeholder="CB 150" onChange={(event) => setForm({ ...form, model: event.target.value })} /></label>
            <label className="field"><span>Model year</span><input type="number" min={1970} max={2100} value={form.model_year} onChange={(event) => setForm({ ...form, model_year: event.target.value })} /></label>
            <label className="field"><span>Hardware GPS IMEI (optional)</span><input value={form.hardware_gps_imei} placeholder="15-digit IMEI" onChange={(event) => setForm({ ...form, hardware_gps_imei: event.target.value })} /></label>
          </div>
        </section>
      </div>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <h2>Verification documents</h2>
        <div className="data-grid" style={{ marginTop: 14 }}>
          {uploadFields.map((field) => (
            <label key={field.key} className="data-card">
              <strong style={{ display: 'flex', alignItems: 'center', gap: 7 }}><Upload size={13} /> {field.label}</strong>
              <small>{field.hint}</small>
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => setFiles({ ...files, [field.key]: event.target.files?.[0] ?? undefined })} />
              {files[field.key] && <span className="badge badge--ok">{files[field.key]?.name}</span>}
            </label>
          ))}
        </div>
        <button type="button" className="button-primary" style={{ marginTop: 16 }} disabled={busy} onClick={() => void submit()}>{busy ? 'Uploading securely…' : 'Submit for admin review'}</button>
      </section>

      {registrations.length > 0 && (
        <section className="surface-card" style={{ marginTop: 16 }}>
          <h2>Previous submissions</h2>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table><thead><tr><th>Vehicle</th><th>Plate</th><th>Type</th><th>Status</th><th>Submitted</th></tr></thead>
              <tbody>{registrations.map((row) => <tr key={row.id}><td>{row.make} {row.model}</td><td>{row.plate_number}</td><td>{row.vehicle_type.replace(/_/g, ' ')}</td><td>{row.verification_status}</td><td>{new Date(row.created_at).toLocaleDateString('en-NG')}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <section className="surface-card" style={{ marginTop: 16 }}>
        <h3>Need the standard vehicle form?</h3>
        <p>Use the general verification page for buses, coasters and Siennas.</p>
        <Link className="button-secondary" style={{ marginTop: 10 }} href="/kyc/verify">Open vehicle verification</Link>
      </section>
    </WorkspaceShell>
  );
}
