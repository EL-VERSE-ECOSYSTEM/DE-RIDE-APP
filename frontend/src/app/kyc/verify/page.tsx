'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Camera, CheckCircle2, FileCheck2, RefreshCw, ShieldCheck, UploadCloud } from 'lucide-react';
import { AccountProfile, apiGet, apiPost } from '@/lib/api-client';
import { uploadMedia } from '@/lib/media-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { LiveSelfieCapture } from '@/components/live-selfie-capture';

type Registration = {
  id: string; vehicle_type: string; plate_number: string; seat_capacity: number;
  make: string; model: string; verification_status: string; created_at: string;
};
type FormFiles = { drivers: File | null; license: File | null; roadworthiness: File | null; facePhoto: File | null; dispatchBox: File | null; dispatchPermit: File | null };

const uploadFields: { key: keyof FormFiles; title: string; hint: string; required: boolean }[] = [
  { key: 'drivers', title: 'Driver’s licence', hint: 'Clear photo or scan · JPG, PNG, WEBP or PDF · 5 MB max', required: true },
  { key: 'license', title: 'Vehicle licence', hint: 'Clear photo or scan · JPG, PNG, WEBP or PDF · 5 MB max', required: true },
  { key: 'roadworthiness', title: 'Roadworthiness certificate', hint: 'Clear photo or scan · JPG, PNG, WEBP or PDF · 5 MB max', required: true },
];

export default function VerifyKYCPage() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [vehicleType, setVehicleType] = useState('BIKE');
  const [plate, setPlate] = useState('');
  const [make, setMake] = useState('');
  const [model, setModel] = useState('');
  const [year, setYear] = useState(() => String(new Date().getFullYear()));
  const [seats, setSeats] = useState('1');
  const [imei, setImei] = useState('');
  const [files, setFiles] = useState<FormFiles>({ drivers: null, license: null, roadworthiness: null, facePhoto: null, dispatchBox: null, dispatchPermit: null });
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [message, setMessage] = useState('');
  const [registrationId, setRegistrationId] = useState('');
  const [error, setError] = useState('');
  const isDispatch = vehicleType === 'DISPATCH_BIKE';

  const load = useCallback(async () => {
    try {
      const [me, list] = await Promise.all([
        apiGet<AccountProfile>('/me'),
        apiGet<{ registrations: Registration[] }>('/my-vehicle-registrations'),
      ]);
      setProfile(me);
      setRegistrations(list.registrations ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'KYC status could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(''); setMessage(''); setProgress('Preparing secure uploads…');
    try {
      if (!files.drivers || !files.license || !files.roadworthiness) throw new Error('Upload all three required verification documents.');
      if (isDispatch && (!files.dispatchBox || !files.dispatchPermit)) throw new Error('Dispatch bikes require a courier box photo and state dispatch permit.');
      if (!plate.trim() || !make.trim() || !model.trim()) throw new Error('Complete the vehicle details before submitting.');

      const media: Record<string, string> = {};
      const required: [string, File][] = [
        ['drivers_license_media_id', files.drivers],
        ['vehicle_license_media_id', files.license],
        ['road_worthiness_media_id', files.roadworthiness],
      ];
      if (isDispatch) {
        required.push(['dispatch_box_media_id', files.dispatchBox as File], ['dispatch_permit_media_id', files.dispatchPermit as File]);
      }
      for (const [key, file] of required) {
        setProgress(`Uploading ${key.replace(/_/g, ' ').replace(' media id', '')} securely…`);
        media[key] = (await uploadMedia(file, 'KYC_DOCUMENT')).id;
      }
      if (files.facePhoto) {
        setProgress('Attaching your selfie…');
        const uploaded = await uploadMedia(files.facePhoto, 'PROFILE_PHOTO');
        await apiPost('/me/profile-photo', { media_id: uploaded.id });
        media.profile_photo_media_id = uploaded.id;
      }

      setProgress('Submitting registration for admin review…');
      const result = await apiPost<{ registration_id: string; status: string }>('/vehicle-registrations', {
        vehicle_type: vehicleType,
        plate_number: plate.trim().toUpperCase(),
        seat_capacity: Number(seats),
        make: make.trim(),
        model: model.trim(),
        model_year: Number(year),
        hardware_gps_imei: imei.trim() || undefined,
        ...media,
      });
      setRegistrationId(result.registration_id);
      setMessage('Your documents are securely stored and queued for review. You will receive an in-app notification when a reviewer updates the case.');
      setProgress('');
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Verification could not be submitted.');
      setProgress('');
    } finally {
      setBusy(false);
    }
  }

  function fileField(field: (typeof uploadFields)[number] | { key: keyof FormFiles; title: string; hint: string; required: boolean }) {
    return (
      <label className="data-card kyc-file" key={field.key}>
        <span className="kyc-file-icon"><UploadCloud size={18} /></span>
        <strong>{field.title}{field.required && <i style={{ color: '#ff9f96', fontStyle: 'normal' }}> · Required</i>}</strong>
        <small>{files[field.key]?.name || field.hint}</small>
        <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" required={field.required} onChange={(event) => setFiles((current) => ({ ...current, [field.key]: event.target.files?.[0] ?? null }))} />
      </label>
    );
  }

  if (registrationId) {
    return (
      <WorkspaceShell title="Verification submitted" subtitle="Your documents are queued for admin review." backHref="/dashboard" role={profile?.active_role}>
        <section className="surface-card">
          <div className="empty-state">
            <CheckCircle2 size={34} style={{ color: '#7bd8a8', marginBottom: 10 }} />
            <h2 style={{ color: '#f1f7f8' }}>Submitted for review</h2>
            <p>{message}</p>
            <p style={{ color: '#9fe8e2' }}>Reference · {registrationId}</p>
            <Link className="button-primary" style={{ marginTop: 12 }} href="/dashboard">Return to dashboard <ArrowRight size={15} /></Link>
          </div>
        </section>
      </WorkspaceShell>
    );
  }

  return (
    <WorkspaceShell title="Vehicle verification" subtitle="Register your vehicle or bike with secure, signed Cloudinary uploads." backHref="/dashboard" role={profile?.active_role}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {message && <p className="inline-success" role="status">{message}</p>}

      <div className="stat-grid">
        <article className="stat-card"><span>Current status</span><strong style={{ fontSize: 14 }}>{registrations[0]?.verification_status ?? 'Not submitted'}</strong><small>{registrations[0]?.plate_number ?? 'No registration on file'}</small></article>
        <article className="stat-card"><span>Biker mode</span><strong style={{ fontSize: 14 }}>{profile?.biker_approved ? 'Approved' : 'Pending'}</strong><small>Unlocked after KYC approval</small></article>
        <article className="stat-card"><span>Dispatch mode</span><strong style={{ fontSize: 14 }}>{profile?.dispatch_approved ? 'Approved' : 'Pending'}</strong><small>Requires box and state permit</small></article>
        <article className="stat-card"><span>Dual upgrade</span><strong style={{ fontSize: 14 }}><Link href="/biker/dual-upgrade" style={{ color: '#9fe8e2' }}>Open</Link></strong><small>Switch Biker ↔ Dispatch</small></article>
      </div>

      <form className="surface-card kyc-workspace" style={{ marginTop: 16 }} onSubmit={(event) => void submit(event)}>
        <div className="workspace-pagehead"><div><span className="eyebrow">VEHICLE ONBOARDING</span><h2>Registration details</h2><p>Enter details exactly as they appear on your official documents.</p></div><button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh status</button></div>

        <div className="field-row" style={{ marginTop: 14 }}>
          <label className="field"><span>Vehicle type</span><select value={vehicleType} onChange={(event) => setVehicleType(event.target.value)}><option value="BIKE">Bike</option><option value="DISPATCH_BIKE">Dispatch bike</option><option value="BUS_14_SEATER">14-seat bus</option><option value="BUS_18_SEATER">18-seat bus</option><option value="COASTER">Coaster</option><option value="SIENNA">Sienna</option></select></label>
          <label className="field"><span>Plate number</span><input required maxLength={20} value={plate} placeholder="ABC 123 XY" onChange={(event) => setPlate(event.target.value.toUpperCase())} /></label>
          <label className="field"><span>Make</span><input required maxLength={80} value={make} placeholder="e.g. Honda" onChange={(event) => setMake(event.target.value)} /></label>
          <label className="field"><span>Model</span><input required maxLength={80} value={model} placeholder="e.g. Ace" onChange={(event) => setModel(event.target.value)} /></label>
          <label className="field"><span>Model year</span><input required type="number" min={1970} max={2100} value={year} onChange={(event) => setYear(event.target.value)} /></label>
          <label className="field"><span>Seat capacity</span><input required type="number" min={1} max={100} value={seats} onChange={(event) => setSeats(event.target.value)} /></label>
          <label className="field"><span>Hardware GPS IMEI (optional)</span><input maxLength={30} value={imei} placeholder="15-digit IMEI" onChange={(event) => setImei(event.target.value)} /></label>
        </div>

        <div className="kyc-section-label" style={{ marginTop: 18 }}>LIVE SELFIE</div>
        <div className="split-view" style={{ marginTop: 10 }}>
          <LiveSelfieCapture file={files.facePhoto} onCapture={(file) => setFiles((current) => ({ ...current, facePhoto: file }))} />
          <label className="field"><span>Or upload a face photo</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => setFiles((current) => ({ ...current, facePhoto: event.target.files?.[0] ?? null }))} /><small style={{ color: '#7f959c', lineHeight: 1.6 }}>The camera feed stays on your device until you capture the photo. The current upload contract stores this as your profile photo; automated face-crop transforms are not exposed by the backend.</small></label>
        </div>

        <div className="kyc-section-label" style={{ marginTop: 18 }}>REQUIRED DOCUMENTS</div>
        <div className="data-grid" style={{ marginTop: 10 }}>{uploadFields.map((field) => fileField(field))}</div>

        {isDispatch && (
          <>
            <div className="kyc-section-label" style={{ marginTop: 18 }}>DISPATCH RIDER VERIFICATION</div>
            <div className="data-grid" style={{ marginTop: 10 }}>
              {fileField({ key: 'dispatchBox', title: 'Courier box photo', hint: 'Show the attached delivery box clearly', required: true })}
              {fileField({ key: 'dispatchPermit', title: 'State dispatch permit', hint: 'Clear photo or scan · 5 MB max', required: true })}
            </div>
          </>
        )}

        {progress && <p className="inline-success" role="status"><ShieldCheck size={14} /> {progress}</p>}
        <button type="submit" className="button-primary" style={{ marginTop: 16 }} disabled={busy}>{busy ? 'Uploading securely…' : <><FileCheck2 size={16} /> Submit for admin review</>}</button>
        <p style={{ marginTop: 10, color: '#7f959c', fontSize: 9, lineHeight: 1.6 }}>KYC files are retained for verification obligations. Other uploaded media expires after 30 days. Only you and authorized DE RIDE reviewers can open these documents.</p>
      </form>

      {registrations.length > 0 && (
        <section className="surface-card" style={{ marginTop: 16 }}>
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><FileCheck2 size={16} /> Previous submissions</h3>
          <div className="table-wrap" style={{ marginTop: 12 }}>
            <table><thead><tr><th>Vehicle</th><th>Plate</th><th>Type</th><th>Status</th><th>Submitted</th></tr></thead>
              <tbody>{registrations.map((row) => <tr key={row.id}><td>{row.make} {row.model}</td><td>{row.plate_number}</td><td>{row.vehicle_type.replace(/_/g, ' ')}</td><td>{row.verification_status}</td><td>{new Date(row.created_at).toLocaleDateString('en-NG')}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}

      <section className="surface-card" style={{ marginTop: 16 }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Camera size={16} /> After approval</h3>
        <p>Dual-verified riders can switch instantly from the header when no ride or delivery is active. Open the dual upgrade page to see the courier-box and state-permit requirements.</p>
        <Link className="button-secondary" style={{ marginTop: 10 }} href="/biker/dual-upgrade">Open dual rider upgrade <ArrowRight size={15} /></Link>
      </section>
    </WorkspaceShell>
  );
}
