'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw, ShieldCheck, Smartphone, Wallet } from 'lucide-react';
import { AccountProfile, apiGet, apiPost } from '@/lib/api-client';
import { WorkspaceShell } from '@/components/workspace-shell';
import { ConfirmDialog } from '@/components/confirm-dialog';

type Plan = { code: string; network: string; allowance: string; price_ngn: number };
type Order = { id: string; network: string; plan_code?: string; allowance: string; phone: string; amount_ngn: number; status: string; provider_reference?: string; created_at: string };
const networks = ['MTN', 'AIRTEL', 'GLO', '9MOBILE'] as const;
const money = (n: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(n);

function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.startsWith('234') && digits.length >= 12) return `+${digits}`;
  if (digits.startsWith('0') && digits.length >= 10) return `+234${digits.slice(1)}`;
  return digits ? `+234${digits}` : '';
}

function categoryOf(plan: Plan): string {
  const code = `${plan.code} ${plan.allowance}`.toUpperCase();
  if (/GIFT|SHARE/.test(code)) return 'Gifting';
  if (/DIRECT|DATA\s*ONLY/.test(code)) return 'Direct';
  if (/SME|BUSINESS|CORPORATE/.test(code)) return 'SME';
  return 'Bundles';
}

export default function DataStorePage() {
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [network, setNetwork] = useState<string>('MTN');
  const [category, setCategory] = useState('All');
  const [plans, setPlans] = useState<Plan[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selected, setSelected] = useState('');
  const [phone, setPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'WALLET' | 'PAYSTACK'>('WALLET');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [planData, orderData, me] = await Promise.all([
        apiGet<{ plans: Plan[] }>(`/data/plans?network=${network}`),
        apiGet<{ orders: Order[] }>('/data/orders'),
        apiGet<AccountProfile>('/me'),
      ]);
      setPlans(planData.plans ?? []);
      setOrders(orderData.orders ?? []);
      setProfile(me);
      setSelected((current) => (planData.plans ?? []).some((plan) => plan.code === current) ? current : (planData.plans ?? [])[0]?.code ?? '');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Data plans could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [network]);

  useEffect(() => { void load(); }, [load]);

  const categories = useMemo(() => ['All', ...Array.from(new Set(plans.map(categoryOf)))], [plans]);
  const visiblePlans = useMemo(() => category === 'All' ? plans : plans.filter((plan) => categoryOf(plan) === category), [plans, category]);
  const chosen = plans.find((plan) => plan.code === selected) ?? null;
  const beneficiary = normalizePhone(phone);

  async function buy() {
    if (!chosen || !beneficiary || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiPost<{ status: string; authorization_url?: string; allowance?: string }>('/data/purchase', {
        network, plan_code: chosen.code, beneficiary_phone: beneficiary, payment_method: paymentMethod,
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      if (result.authorization_url) {
        setNotice('Paystack checkout opened in a secure window. Return here after payment to see the order status.');
        window.open(result.authorization_url, '_blank', 'noopener,noreferrer');
      } else if (result.status === 'PROCESSING') {
        setNotice('Your order is with the VTU provider. Check order history shortly for the final status.');
      } else {
        setNotice(`${result.allowance ?? chosen.allowance} was sent to ${beneficiary}.`);
      }
      setConfirmOpen(false);
      setPhone('');
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'The data purchase could not be completed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell title="Buy mobile data" subtitle="Live VTU bundles from the connected provider, paid from your wallet or Paystack." backHref="/dashboard" role={profile?.active_role ?? 'PASSENGER'}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}

      <div className="stat-grid">
        <article className="stat-card"><span>Wallet balance</span><strong>{profile ? money(profile.wallet_balance_ngn) : '—'}</strong><small>Used for instant wallet checkout</small></article>
        <article className="stat-card"><span>Selected network</span><strong style={{ fontSize: 14 }}>{network}</strong><small>{plans.length} live plan{plans.length === 1 ? '' : 's'}</small></article>
        <article className="stat-card"><span>Orders</span><strong>{orders.length}</strong><small>Synced from the VTU provider</small></article>
        <article className="stat-card"><span>Receipts</span><strong><Link href="/transactions" style={{ color: '#9fe8e2' }}>View</Link></strong><small>Signed payment records</small></article>
      </div>

      <div className="split-view" style={{ marginTop: 16 }}>
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">AVAILABLE BUNDLES</span><h2>Choose a plan</h2><p>Plans and prices are fetched live from the VTU provider. Category filters appear when plan codes include them.</p></div><button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh</button></div>
          <div className="network-pills" style={{ marginTop: 12 }}>
            {networks.map((item) => <button key={item} type="button" className={network === item ? 'is-active' : ''} onClick={() => { setNetwork(item); setCategory('All'); }}>{item}</button>)}
          </div>
          <div className="network-pills" style={{ marginTop: 8 }}>
            {categories.map((item) => <button key={item} type="button" className={category === item ? 'is-active' : ''} onClick={() => setCategory(item)}>{item}</button>)}
          </div>
          {loading ? <div className="loading-state">Loading current provider plans…</div> : visiblePlans.length === 0 ? (
            <div className="empty-state">No plans are available for this network right now.<br /><button type="button" className="button-secondary" style={{ marginTop: 10 }} onClick={() => void load()}><RefreshCw size={14} /> Retry</button></div>
          ) : (
            <div className="data-grid" style={{ marginTop: 14 }}>
              {visiblePlans.map((plan) => (
                <button key={`${plan.network}-${plan.code}`} type="button" className={`plan-card ${selected === plan.code ? 'is-selected' : ''}`} onClick={() => setSelected(plan.code)} aria-pressed={selected === plan.code}>
                  <span className="plan-network">{plan.network} · {categoryOf(plan)}</span>
                  <strong>{plan.allowance}</strong>
                  <small>{plan.code}</small>
                  <span className="plan-price">{money(plan.price_ngn)}</span>
                </button>
              ))}
            </div>
          )}
        </section>

        <aside className="surface-card">
          <h2>Recipient & checkout</h2>
          <p style={{ marginBottom: 14 }}>Nigerian numbers only. DE RIDE normalizes 080… to +23480… before sending.</p>
          <label className="field"><span>Beneficiary phone</span><input type="tel" inputMode="tel" autoComplete="tel" value={phone} placeholder="08012345678" onChange={(event) => setPhone(event.target.value)} /></label>
          {phone && <p className="inline-success" style={{ marginTop: 8 }}>Sends to <strong>{beneficiary}</strong></p>}
          <div className="field" style={{ marginTop: 14 }}><span>Payment method</span><div className="network-pills"><button type="button" className={paymentMethod === 'WALLET' ? 'is-active' : ''} onClick={() => setPaymentMethod('WALLET')}><Wallet size={13} /> Wallet</button><button type="button" className={paymentMethod === 'PAYSTACK' ? 'is-active' : ''} onClick={() => setPaymentMethod('PAYSTACK')}>Paystack</button></div></div>
          <button type="button" className="button-primary" style={{ width: '100%', marginTop: 16 }} disabled={!chosen || !beneficiary || busy} onClick={() => setConfirmOpen(true)}>{busy ? 'Submitting…' : <><ArrowRight size={15} /> Buy {chosen ? money(chosen.price_ngn) : ''} bundle</>}</button>
          <p style={{ display: 'flex', gap: 7, marginTop: 12, color: '#7f959c', fontSize: 9, lineHeight: 1.6 }}><ShieldCheck size={14} style={{ flex: '0 0 auto' }} /> Provider confirmation is required before an order is marked complete. If the result is ambiguous, DE RIDE retries automatically and refunds rejected orders.</p>
        </aside>
      </div>

      <section className="surface-card" style={{ marginTop: 16 }}>
        <div className="workspace-pagehead"><div><h2>Order history</h2><p>Every order is read from your account on the server, not stored in this browser.</p></div></div>
        {orders.length === 0 ? <div className="empty-state" style={{ marginTop: 12 }}>No data orders yet.</div> : (
          <div className="table-wrap" style={{ marginTop: 12 }}><table><thead><tr><th>Network</th><th>Bundle</th><th>Recipient</th><th>Amount</th><th>Status</th><th>Date</th></tr></thead>
            <tbody>{orders.map((order) => <tr key={order.id}><td>{order.network}</td><td>{order.allowance}<small style={{ display: 'block', color: '#7f959c' }}>{order.plan_code}</small></td><td>{order.phone}</td><td>{money(order.amount_ngn)}</td><td><span className={`badge ${order.status === 'SUCCEEDED' ? 'badge--ok' : order.status === 'FAILED' ? 'badge--bad' : 'badge--warn'}`}>{order.status}</span></td><td>{new Date(order.created_at).toLocaleString('en-NG')}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>

      <ConfirmDialog
        open={confirmOpen}
        title="Confirm data purchase"
        message={`Send ${chosen?.allowance ?? 'this bundle'} to ${beneficiary} on ${network} for ${chosen ? money(chosen.price_ngn) : ''} using ${paymentMethod === 'WALLET' ? 'your DE RIDE wallet' : 'Paystack checkout'}?`}
        confirmLabel="Buy data"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void buy()}
      />
    </WorkspaceShell>
  );
}
