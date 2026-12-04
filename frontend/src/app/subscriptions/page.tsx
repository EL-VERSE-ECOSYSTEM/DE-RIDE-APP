'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, RefreshCw, Sparkles, Wallet } from 'lucide-react';
import { ApiError, apiGet, apiPost } from '@/lib/api-client';
import { useConfirm } from '@/components/confirm-provider';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type Plan = { id: string; name: string; price_ngn: number; interval: string };
type Subscription = { plan_id: string; name: string; price_ngn: number; ends_at: string | null };
const money = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);

export default function SubscriptionsPage() {
  const { t } = useLanguage();
  const { confirmAction } = useConfirm();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [current, setCurrent] = useState<Subscription | null>(null);
  const [method, setMethod] = useState<'WALLET' | 'PAYSTACK'>('WALLET');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [planData, subscriptionData] = await Promise.all([
        apiGet<{ plans: Plan[] }>('/subscription-plans'),
        apiGet<{ subscription: Subscription | null }>('/subscriptions'),
      ]);
      setPlans(planData.plans ?? []);
      setCurrent(subscriptionData.subscription ?? null);
      setError('');
    } catch (error) {
      setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : t('Subscription plans') + ' unavailable.');
    }
  }, [t]);

  useEffect(() => { void load(); }, [load]);

  async function change(plan: Plan) {
    if (plan.id === current?.plan_id) return;
    const free = plan.price_ngn === 0;
    const approved = free ? await confirmAction({
      title: 'Switch to the free plan?',
      message: 'Paid benefits end immediately. You can upgrade again when you are ready.',
      confirmLabel: 'Switch plan',
      destructive: true,
    }) : true;
    if (!approved) return;
    setBusy(plan.id); setError(''); setNotice('');
    try {
      const result = await apiPost<{ authorization_url?: string }>(free ? '/subscriptions/downgrade' : '/subscriptions/upgrade', {
        plan_id: plan.id,
        payment_method: free ? 'WALLET' : method,
      }, { headers: free ? {} : { 'Idempotency-Key': crypto.randomUUID() } });
      if (result.authorization_url) { window.location.assign(result.authorization_url); return; }
      setNotice(free ? 'You moved to the free plan.' : 'Your plan is active and was paid from your DE RIDE wallet.');
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Subscription update failed.');
    } finally {
      setBusy('');
    }
  }

  return (
    <WorkspaceShell title={t('Subscription plans')} subtitle="Choose the plan that fits your role. Wallet payments settle immediately; Paystack is a one-time checkout." role={current ? undefined : undefined}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}
      <section className="surface-card">
        <div className="workspace-pagehead"><div><span className="eyebrow">MEMBERSHIP</span><h2>{t('Current plan')}</h2><p>{current ? `${current.name} · ${money(current.price_ngn)}` : 'No active subscription yet.'}</p></div><Sparkles size={20} /></div>
        {current && <p className="inline-hint">{current.ends_at ? `Ends ${new Date(current.ends_at).toLocaleDateString('en-NG')}` : 'Lifetime access'}</p>}
      </section>
      <div className="support-actions-bar" style={{ marginTop: 14 }}>
        <div className="ticket-filters">
          <button type="button" className={method === 'WALLET' ? 'is-active' : ''} onClick={() => setMethod('WALLET')}><Wallet size={14} /> {t('Wallet only')}</button>
          <button type="button" className={method === 'PAYSTACK' ? 'is-active' : ''} onClick={() => setMethod('PAYSTACK')}>{t('Paystack')}</button>
        </div>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
      </div>
      <div className="subscription-workspace-grid">
        {plans.filter((plan) => plan.interval !== 'per_trip').map((plan) => (
          <article className="surface-card subscription-workspace-card" key={plan.id}>
            <span className="eyebrow">{plan.interval.replaceAll('_', ' ')}</span>
            <h2>{plan.name}</h2>
            <strong>{plan.price_ngn === 0 ? 'Free' : money(plan.price_ngn)}</strong>
            <p>{plan.interval === 'one_time' ? 'One-time purchase' : '30-day access'}</p>
            {plan.id === current?.plan_id ? (
              <button type="button" className="button-primary" disabled>{t('Current plan')}</button>
            ) : (
              <button type="button" className={plan.price_ngn === 0 ? 'button-secondary' : 'button-primary'} disabled={busy !== ''} onClick={() => void change(plan)}>
                {busy === plan.id ? 'Processing…' : plan.price_ngn === 0 ? 'Switch to free plan' : `Upgrade with ${method}`}
                <ArrowUpRight size={14} />
              </button>
            )}
          </article>
        ))}
      </div>
      <p className="inline-hint">{t('No recurring card billing is active.')} Paystack checkout is a verified one-time purchase.</p>
    </WorkspaceShell>
  );
}
