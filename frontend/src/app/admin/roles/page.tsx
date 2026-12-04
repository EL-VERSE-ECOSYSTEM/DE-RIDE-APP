'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, FileCheck2, RefreshCw, ShieldCheck, UserRoundCheck } from 'lucide-react';
import { apiGet, apiPost } from '@/lib/api-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { useConfirm } from '@/components/confirm-provider';

type RoleRequest = { id: string; user_id: string; display_name: string; email: string; role: string; requested_at: string };
type KycRow = {
  registration_id: string; user_id: string; vehicle_type: string; plate_number: string; seat_capacity: number;
  make: string; model: string; model_year: number; submitted_at: string; display_name: string; email: string;
  drivers_license_media_id: string; vehicle_license_media_id: string; road_worthiness_media_id: string;
  dispatch_box_media_id?: string; dispatch_permit_media_id?: string;
};
type Park = { id: string; name: string; state_code: string };
type OpenTrip = { id: string; park_name: string; departure_at: string };

export default function AdminRolesPage() {
  const { confirmAction } = useConfirm();
  const [requests, setRequests] = useState<RoleRequest[]>([]);
  const [kycQueue, setKycQueue] = useState<KycRow[]>([]);
  const [parks, setParks] = useState<Park[]>([]);
  const [trips, setTrips] = useState<OpenTrip[]>([]);
  const [scope, setScope] = useState<Record<string, { park_id: string; trip_id: string; note: string }>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [roleData, kycData, parkData, tripData] = await Promise.all([
        apiGet<{ requests: RoleRequest[] }>('/admin/role-requests'),
        apiGet<{ registrations: KycRow[] }>('/admin/kyc/queue'),
        apiGet<{ parks: Park[] }>('/parks'),
        apiGet<{ trips: OpenTrip[] }>('/trips'),
      ]);
      setRequests(roleData.requests ?? []);
      setKycQueue(kycData.registrations ?? []);
      setParks(parkData.parks ?? []);
      setTrips(tripData.trips ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Admin queues could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const roleCounts = useMemo(() => requests.reduce<Record<string, number>>((counts, item) => {
    counts[item.role] = (counts[item.role] ?? 0) + 1;
    return counts;
  }, {}), [requests]);

  async function reviewRole(item: RoleRequest, decision: 'APPROVED' | 'REJECTED') {
    const values = scope[item.id] ?? { park_id: '', trip_id: '', note: '' };
    if (decision === 'REJECTED' && values.note.trim().length < 4) { setError('Add a short note explaining why this role request was declined.'); return; }
    const permitted = await confirmAction({
      title: `${decision === 'APPROVED' ? 'Approve' : 'Decline'} ${item.role.replace(/_/g, ' ')} request?`,
      message: `This decision is written to the role audit log and ${item.display_name} will be notified.`,
      confirmLabel: decision === 'APPROVED' ? 'Approve role' : 'Decline role',
      destructive: decision === 'REJECTED',
    });
    if (!permitted) return;
    setBusy(item.id); setError(''); setNotice('');
    try {
      await apiPost(`/admin/role-requests/${item.id}/review`, {
        decision,
        note: values.note.trim() || (decision === 'APPROVED' ? 'Role request approved by administrator.' : 'Role request declined.'),
        ...(values.park_id ? { park_id: values.park_id } : {}),
        ...(values.trip_id ? { trip_id: values.trip_id } : {}),
      });
      setNotice(`${item.role.replace(/_/g, ' ')} request ${decision.toLowerCase()} for ${item.display_name}.`);
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Review could not be saved.');
    } finally {
      setBusy('');
    }
  }

  async function openMedia(mediaID: string, label: string) {
    try {
      const result = await apiGet<{ url: string }>(`/media/${mediaID}/access`);
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      setError(error instanceof Error ? error.message : `${label} could not be opened.`);
    }
  }

  async function reviewKyc(item: KycRow, decision: 'APPROVED' | 'REJECTED') {
    const reason = (reasons[item.registration_id] ?? '').trim();
    if (decision === 'REJECTED' && reason.length < 4) { setError('Add a rejection reason so the applicant knows what to correct.'); return; }
    const permitted = await confirmAction({
      title: `${decision === 'APPROVED' ? 'Approve' : 'Reject'} KYC for ${item.plate_number}?`,
      message: decision === 'APPROVED'
        ? 'Approval grants the eligible operational roles and unlocks rider mode switching where documents are complete.'
        : 'The applicant will be notified with your reason and can submit new documents.',
      confirmLabel: decision === 'APPROVED' ? 'Approve KYC' : 'Reject KYC',
      destructive: decision === 'REJECTED',
    });
    if (!permitted) return;
    setBusy(item.registration_id); setError(''); setNotice('');
    try {
      await apiPost(`/admin/kyc/${item.registration_id}/review`, { decision, reason: reason || undefined });
      setNotice(`KYC for ${item.plate_number} marked ${decision.toLowerCase()}.`);
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'KYC review could not be saved.');
    } finally {
      setBusy('');
    }
  }

  return (
    <WorkspaceShell title="Roles & KYC" subtitle="Review role requests and vehicle verification documents from the live queues." backHref="/admin/command-map" role="ADMIN">
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <div className="stat-grid">
        <article className="stat-card"><span>Role requests</span><strong>{requests.length}</strong><small>Waiting for a decision</small></article>
        <article className="stat-card"><span>KYC queue</span><strong>{kycQueue.length}</strong><small>Vehicle documents pending</small></article>
        <article className="stat-card"><span>Dispatcher requests</span><strong>{roleCounts.DISPATCHER ?? 0}</strong><small>Require assignment</small></article>
        <article className="stat-card"><span>Operator requests</span><strong>{roleCounts.PARK_OPERATOR ?? 0}</strong><small>Require park assignment</small></article>
      </div>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">VEHICLE DOCUMENTS</span><h2>KYC approval queue</h2><p>Documents are opened from signed Cloudinary links. Approval grants eligible roles immediately.</p></div><button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh queues</button></div>
        {kycQueue.length === 0 ? <div className="empty-state" style={{ marginTop: 12 }}><FileCheck2 size={22} style={{ marginBottom: 8 }} /><br />No vehicle registrations are waiting for review.</div> : (
          <div className="table-wrap" style={{ marginTop: 14 }}>
            <table><thead><tr><th>Applicant</th><th>Vehicle</th><th>Documents</th><th>Reason</th><th>Decision</th></tr></thead>
              <tbody>{kycQueue.map((item) => (
                <tr key={item.registration_id}>
                  <td><strong>{item.display_name}</strong><small style={{ display: 'block', color: '#7f959c' }}>{item.email}</small></td>
                  <td>{item.make} {item.model}<small style={{ display: 'block', color: '#7f959c' }}>{item.vehicle_type.replace(/_/g, ' ')} · {item.plate_number} · {item.seat_capacity} seats</small></td>
                  <td>
                    <button type="button" className="media-link" onClick={() => void openMedia(item.drivers_license_media_id, 'Driver licence')}>Licence</button> ·{' '}
                    <button type="button" className="media-link" onClick={() => void openMedia(item.vehicle_license_media_id, 'Vehicle licence')}>Vehicle</button> ·{' '}
                    <button type="button" className="media-link" onClick={() => void openMedia(item.road_worthiness_media_id, 'Roadworthiness certificate')}>Roadworthy</button>
                    {item.dispatch_box_media_id ? <> · <button type="button" className="media-link" onClick={() => void openMedia(item.dispatch_box_media_id as string, 'Courier box photo')}>Box</button></> : null}
                    {item.dispatch_permit_media_id ? <> · <button type="button" className="media-link" onClick={() => void openMedia(item.dispatch_permit_media_id as string, 'State dispatch permit')}>Permit</button></> : null}
                  </td>
                  <td><input aria-label={`Reason for ${item.plate_number}`} value={reasons[item.registration_id] ?? ''} placeholder="Required when rejecting" onChange={(event) => setReasons((current) => ({ ...current, [item.registration_id]: event.target.value }))} /></td>
                  <td><div className="console-actions"><button type="button" className="button-primary" disabled={busy !== ''} onClick={() => void reviewKyc(item, 'APPROVED')}><CheckCircle2 size={14} /> Approve</button><button type="button" className="button-danger" disabled={busy !== ''} onClick={() => void reviewKyc(item, 'REJECTED')}>Reject</button></div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <p style={{ marginTop: 12, color: '#7f959c', fontSize: 9 }}>Documents open through a signed, short-lived URL generated by the backend access endpoint. Only authorized reviewers can open KYC files.</p>
      </section>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead"><div><span className="eyebrow">ACCESS CONTROL</span><h2>Role requests</h2><p>Operational roles require verified identity or an explicit park or trip assignment.</p></div></div>
        {requests.length === 0 ? <div className="empty-state" style={{ marginTop: 12 }}>No pending role requests.</div> : (
          <div className="timeline" style={{ marginTop: 14 }}>{requests.map((item) => {
            const values = scope[item.id] ?? { park_id: '', trip_id: '', note: '' };
            return (
              <article className="role-request-row" key={item.id}>
                <div className="workspace-pagehead"><div><strong>{item.display_name} · {item.role.replaceAll('_', ' ')}</strong><p>{item.email} · Requested {new Date(item.requested_at).toLocaleString('en-NG')}</p></div><span className="badge badge--warn">Pending</span></div>
                <div className="field-row" style={{ marginTop: 12 }}>
                  {item.role === 'DISPATCHER' && <label className="field"><span>Trip assignment</span><select value={values.trip_id} onChange={(event) => setScope((current) => ({ ...current, [item.id]: { ...values, trip_id: event.target.value } }))}><option value="">No trip assignment</option>{trips.map((trip) => <option key={trip.id} value={trip.id}>{trip.park_name} · {new Date(trip.departure_at).toLocaleString('en-NG')}</option>)}</select></label>}
                  {item.role === 'PARK_OPERATOR' && <label className="field"><span>Park assignment</span><select value={values.park_id} onChange={(event) => setScope((current) => ({ ...current, [item.id]: { ...values, park_id: event.target.value } }))}><option value="">No park assignment</option>{parks.map((park) => <option key={park.id} value={park.id}>{park.name} · {park.state_code}</option>)}</select></label>}
                  <label className="field"><span>Review note</span><input value={values.note} placeholder="Optional for approval, required for decline" onChange={(event) => setScope((current) => ({ ...current, [item.id]: { ...values, note: event.target.value } }))} /></label>
                </div>
                <div className="console-actions" style={{ marginTop: 12 }}><button type="button" className="button-primary" disabled={busy !== ''} onClick={() => void reviewRole(item, 'APPROVED')}><UserRoundCheck size={15} /> Approve</button><button type="button" className="button-danger" disabled={busy !== ''} onClick={() => void reviewRole(item, 'REJECTED')}>Decline</button></div>
              </article>
            );
          })}</div>
        )}
      </section>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}><ShieldCheck size={16} /> Audit note</h3>
        <p>Role decisions are written to the backend role audit log. There is no public read endpoint for that log yet, so this screen intentionally does not invent an audit table.</p>
        <Link className="button-secondary" style={{ marginTop: 10 }} href="/transactions">View signed financial receipts</Link>
      </section>
    </WorkspaceShell>
  );
}
