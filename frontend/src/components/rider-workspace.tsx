'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { ArrowRight, Bike, CreditCard, Package, RefreshCw, Send, ShieldCheck, Wallet } from 'lucide-react';
import { AccountProfile, ApiError, apiGet, apiPost } from '@/lib/api-client';
import { useConfirm } from '@/components/confirm-provider';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type Job = {
  id: string; type: 'RIDE' | 'PARCEL'; pickup_address: string; dropoff_address: string;
  description: string; fare_ngn: number; total_paid_ngn: number; status: string; created_at: string;
  assigned_user_id?: string | null;
};
type Mode = 'PASSENGER' | 'BIKER' | 'DISPATCH_RIDER';

const money = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);

const titles: Record<Mode, { title: string; subtitle: string }> = {
  PASSENGER: { title: 'Bike & dispatch', subtitle: 'Request a bike ride or send a parcel. Pay by wallet or secure Paystack checkout.' },
  BIKER: { title: 'Live radar', subtitle: 'Ride requests are refreshed automatically while this page is open.' },
  DISPATCH_RIDER: { title: 'Deliveries', subtitle: 'Parcel jobs are refreshed automatically while this page is open.' },
};

/** Rider order desk. There is no rider-order WebSocket event, so jobs are fetched on an interval. */
export function RiderWorkspace({ mode }: { mode: Mode }) {
  const { t } = useLanguage();
  const { confirmAction } = useConfirm();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [pickup, setPickup] = useState('');
  const [dropoff, setDropoff] = useState('');
  const [description, setDescription] = useState('');
  const [phone, setPhone] = useState('');
  const [fare, setFare] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'WALLET' | 'PAYSTACK'>('WALLET');
  const orderRequestKeys = useRef(new Map<string, { fingerprint: string; key: string }>());
  const [otp, setOtp] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setError('');
    try {
      const [me, data] = await Promise.all([apiGet<AccountProfile>('/me'), apiGet<{ jobs: Job[] }>('/rider/jobs')]);
      setProfile(me);
      setJobs(data.jobs ?? []);
      setUpdatedAt(new Date());
    } catch (error) {
      if (!quiet) setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : 'Rider jobs are unavailable.');
    }
  }, [t]);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(true); }, 20_000);
    return () => window.clearInterval(timer);
  }, [load]);

  const relevant = useMemo(() => jobs.filter((job) => (
    mode === 'PASSENGER' ? job.status !== 'COMPLETED'
      : mode === 'BIKER' ? job.type === 'RIDE'
        : job.type === 'PARCEL'
  )), [jobs, mode]);

  async function create(event: FormEvent<HTMLFormElement>, kind: 'RIDE' | 'PARCEL') {
    event.preventDefault();
    setBusy('create'); setError(''); setNotice('');
    try {
      const payload = {
        pickup_address: pickup.trim(), dropoff_address: dropoff.trim(), fare_ngn: Number(fare),
        payment_method: paymentMethod,
        ...(kind === 'PARCEL' ? { parcel_description: description.trim(), receiver_phone: phone.trim() } : {}),
      };
      const fingerprint = JSON.stringify(payload);
      const previous = orderRequestKeys.current.get(kind);
      const key = previous?.fingerprint === fingerprint ? previous.key : crypto.randomUUID();
      orderRequestKeys.current.set(kind, { fingerprint, key });
      const result = await apiPost<{ receiver_otp?: string; authorization_url?: string; payment_status?: string }>(kind === 'RIDE' ? '/ride-orders' : '/parcel-orders', {
        ...payload,
      }, { headers: { 'Idempotency-Key': key } });
      orderRequestKeys.current.delete(kind);
      if (result.authorization_url) {
        setNotice(result.receiver_otp ? `Opening secure checkout. Receiver code: ${result.receiver_otp}` : 'Opening secure Paystack checkout…');
        window.location.assign(result.authorization_url);
        return;
      }
      setNotice(kind === 'PARCEL' && result.receiver_otp
        ? `Request posted. Share receiver code ${result.receiver_otp} with the recipient.`
        : result.payment_status === 'PAID' ? 'Payment confirmed. A verified rider can now accept the request.'
          : 'Bike request posted. A verified rider can now accept it.');
      setPickup(''); setDropoff(''); setDescription(''); setPhone(''); setFare('');
      await load(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Request could not be created.');
    } finally { setBusy(''); }
  }

  async function transition(job: Job, action: 'accept' | 'start' | 'complete' | 'cancel') {
    setBusy(job.id); setError(''); setNotice('');
    try {
      const approved = action === 'complete' || action === 'cancel' ? await confirmAction({
        title: action === 'cancel' && mode === 'PASSENGER' ? 'Cancel this order?' : action === 'cancel' ? 'Release this job?' : 'Complete this job?',
        message: action === 'cancel' && mode === 'PASSENGER'
          ? `The full ${money(job.total_paid_ngn)} will be returned to your DE RIDE wallet and a signed refund receipt will be recorded.`
          : action === 'cancel' ? 'The order will return to the open queue for another rider. No passenger payment changes.'
            : job.type === 'PARCEL' ? 'Confirm the receiver code before completing this delivery.' : 'The order will be marked completed and the rider payout recorded.',
        confirmLabel: action === 'cancel' && mode === 'PASSENGER' ? 'Cancel and refund' : action === 'cancel' ? 'Release job' : 'Complete job',
        destructive: action === 'cancel',
      }) : true;
      if (!approved) return;
      const result = await apiPost<{ status: string; refund_amount_ngn?: number }>(`/rider/jobs/${job.type.toLowerCase()}/${job.id}/${action}`,
        action === 'complete' && job.type === 'PARCEL' ? { receiver_otp: otp[job.id] ?? '' } : { reason: 'CUSTOMER_CANCELLED' },
        action === 'cancel' && mode === 'PASSENGER' ? { headers: { 'Idempotency-Key': crypto.randomUUID() } } : {});
      setNotice(action === 'cancel' && mode === 'PASSENGER' && result.refund_amount_ngn
        ? `${money(result.refund_amount_ngn)} was refunded to your wallet.`
        : `Job ${result.status.toLowerCase()}.`);
      await load(true);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Job update failed.');
    } finally { setBusy(''); }
  }

  return (
    <WorkspaceShell title={t(titles[mode].title)} subtitle={t(titles[mode].subtitle)} role={mode === 'PASSENGER' ? 'PASSENGER' : mode}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <div className="support-actions-bar" style={{ marginBottom: 14 }}>
        <span><ShieldCheck size={14} /> Wallet and Paystack checkout · verified payment before rider visibility</span>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
      </div>
      {mode === 'PASSENGER' && (
        <div className="rider-request-grid">
          {(['RIDE', 'PARCEL'] as const).map((kind) => (
            <form className="surface-card" key={kind} onSubmit={(event) => void create(event, kind)}>
              <div className="workspace-pagehead"><div><span className="eyebrow">{kind === 'RIDE' ? 'LAST-MILE RIDE' : 'PARCEL DELIVERY'}</span><h2>{kind === 'RIDE' ? 'Request a bike' : 'Send a parcel'}</h2></div>{kind === 'RIDE' ? <Bike size={20} /> : <Package size={20} />}</div>
              <div className="support-form" style={{ marginTop: 14 }}>
                <label className="field"><span>Pickup address</span><input required minLength={3} maxLength={300} value={pickup} onChange={(event) => setPickup(event.target.value)} placeholder="Street, area, city" /></label>
                <label className="field"><span>Drop-off address</span><input required minLength={3} maxLength={300} value={dropoff} onChange={(event) => setDropoff(event.target.value)} placeholder="Street, area, city" /></label>
                {kind === 'PARCEL' && <>
                  <label className="field"><span>Parcel description</span><input required minLength={2} maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What is being delivered?" /></label>
                  <label className="field"><span>Receiver phone</span><input required type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="08012345678" /></label>
                </>}
                <label className="field"><span>Agreed base fare (₦)</span><input required type="number" min="100" max="500000" value={fare} onChange={(event) => setFare(event.target.value)} placeholder="100 – 500,000" /></label>
                <label className="field"><span>Payment method</span><select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value === 'PAYSTACK' ? 'PAYSTACK' : 'WALLET')}><option value="WALLET">DE RIDE wallet</option><option value="PAYSTACK">Card / Paystack</option></select></label>
                <p className="inline-hint">{paymentMethod === 'WALLET' ? <Wallet size={14} /> : <CreditCard size={14} />} DE RIDE fee ₦20 · Total {fare ? money(Number(fare) + 20) : '—'}{paymentMethod === 'PAYSTACK' ? ' · riders see the order only after provider verification' : ''}</p>
                <button type="submit" className="button-primary" disabled={Boolean(busy) || !profile || !profile.email_verified}>{busy === 'create' ? 'Submitting…' : 'Post request'} <Send size={15} /></button>
                {!profile?.email_verified && <p className="inline-hint">Verify your email before posting an order.</p>}
              </div>
            </form>
          ))}
        </div>
      )}
      <section className="surface-card" style={{ marginTop: 14 }}>
        <div className="workspace-pagehead">
          <div><span className="eyebrow">ORDERS</span><h2>{mode === 'PASSENGER' ? 'Your requests' : mode === 'BIKER' ? 'Ride requests' : 'Parcel jobs'}</h2><p>{updatedAt ? `Last checked ${updatedAt.toLocaleTimeString('en-NG')} · refreshes every 20 seconds` : 'Checking for orders…'}</p></div>
          <span className="badge">{relevant.length} in view</span>
        </div>
        <div className="rider-job-list">
          {relevant.length === 0 ? <div className="empty-state">No matching rider jobs right now.</div> : relevant.map((job) => (
            <article className="rider-job-card" key={job.id}>
              <span className="rider-job-icon">{job.type === 'RIDE' ? <Bike size={18} /> : <Package size={18} />}</span>
              <div className="rider-job-info">
                <b>{job.type === 'RIDE' ? 'Bike ride' : 'Parcel delivery'} · {job.status.replaceAll('_', ' ')}</b>
                <small>{job.pickup_address} → {job.dropoff_address}{job.description ? ` · ${job.description}` : ''}</small>
                <small>{new Date(job.created_at).toLocaleString('en-NG')} · {money(job.total_paid_ngn)}</small>
                {job.status === 'PAYMENT_PENDING' && <small>Waiting for Paystack confirmation. Riders cannot see this request yet.</small>}
                {job.status === 'IN_PROGRESS' && job.type === 'PARCEL' && mode === 'DISPATCH_RIDER' && (
                  <input aria-label="Receiver code" inputMode="numeric" maxLength={6} value={otp[job.id] ?? ''} onChange={(event) => setOtp((current) => ({ ...current, [job.id]: event.target.value.replace(/\D/g, '') }))} placeholder="Receiver code" />
                )}
              </div>
              <div className="console-actions">
                {mode !== 'PASSENGER' && job.status === 'OPEN' && <button type="button" className="button-primary" disabled={Boolean(busy)} onClick={() => void transition(job, 'accept')}>Accept <ArrowRight size={14} /></button>}
                {mode !== 'PASSENGER' && job.status === 'ACCEPTED' && <button type="button" className="button-secondary" disabled={Boolean(busy)} onClick={() => void transition(job, 'start')}>Start</button>}
                {mode !== 'PASSENGER' && job.status === 'IN_PROGRESS' && (
                  <button type="button" className="button-primary" disabled={Boolean(busy) || (job.type === 'PARCEL' && (otp[job.id] ?? '').length !== 6)} onClick={() => void transition(job, 'complete')}>
                    {job.type === 'PARCEL' && <ShieldCheck size={14} />} Complete
                  </button>
                )}
                {mode === 'PASSENGER' && ['OPEN', 'ACCEPTED'].includes(job.status) && (
                  <button type="button" className="button-secondary" disabled={Boolean(busy)} onClick={() => void transition(job, 'cancel')}>Cancel &amp; refund</button>
                )}
                {mode !== 'PASSENGER' && ['ACCEPTED', 'IN_PROGRESS'].includes(job.status) && profile?.id === job.assigned_user_id && (
                  <button type="button" className="button-secondary" disabled={Boolean(busy)} onClick={() => void transition(job, 'cancel')}>Release</button>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
      <p className="inline-hint">Job updates are fetched while this page stays open. Rider navigation and proof-of-delivery scanning are not available in this release.</p>
    </WorkspaceShell>
  );
}
