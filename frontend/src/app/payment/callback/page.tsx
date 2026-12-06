'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, CircleHelp, LoaderCircle, ShieldCheck, TriangleAlert } from 'lucide-react';
import { ApiError, apiGet } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type PaymentResult = {
  status: 'SUCCEEDED'; reference: string; amount_ngn: number; intent_type: string;
  payment_intent_id: string; ticket_id?: string; receiver_otp?: string;
};

const destinations: Record<string, { href: string; label: string }> = {
  WALLET_FUNDING: { href: '/wallet', label: 'Open wallet' },
  TICKET_CHECKOUT: { href: '/tickets', label: 'View tickets' },
  SUBSCRIPTION: { href: '/subscriptions', label: 'View subscriptions' },
  AMEBO_TOKENS: { href: '/amebo', label: 'Return to Amebo' },
  VTU_DATA: { href: '/data', label: 'View data purchases' },
  RIDER_ORDER: { href: '/mobility', label: 'View your order' },
};

export default function PaymentCallbackPage() {
  const { t } = useLanguage();
  const started = useRef(false);
  const [status, setStatus] = useState<'checking' | 'success' | 'error'>('checking');
  const [result, setResult] = useState<PaymentResult | null>(null);
  const [message, setMessage] = useState('Confirming your payment with DE RIDE…');

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const params = new URLSearchParams(window.location.search);
    const reference = params.get('reference') || params.get('trxref');
    if (!reference || reference.length > 160) {
      setStatus('error');
      setMessage('The payment reference is missing or invalid. Check your transaction history before trying again.');
      return;
    }
    let active = true;
    void (async () => {
      try {
        let lastError = 'Payment is not confirmed yet. If you were charged, wait briefly and try again.';
        for (let attempt = 0; attempt < 4; attempt += 1) {
          try {
            const body = await apiGet<PaymentResult>(`/payments/verify?reference=${encodeURIComponent(reference)}`);
            if (!active) return;
            setResult(body);
            setStatus('success');
            setMessage('Payment verified securely.');
            window.history.replaceState({}, '', '/payment/callback');
            return;
          } catch (error) {
            lastError = error instanceof ApiError ? error.message : error instanceof Error ? error.message : lastError;
            if (!(error instanceof ApiError && error.status === 409) || attempt === 3) break;
            await new Promise((resolve) => window.setTimeout(resolve, 1500));
          }
        }
        throw new Error(lastError);
      } catch (error) {
        if (active) {
          setStatus('error');
          setMessage(error instanceof Error ? error.message : 'Payment status could not be checked.');
        }
      }
    })();
    return () => { active = false; };
  }, []);

  const destination = result ? destinations[result.intent_type] ?? destinations.WALLET_FUNDING : null;
  const destinationHref = destination && result ? `${destination.href}?payment=return&reference=${encodeURIComponent(result.reference)}` : undefined;

  return (
    <WorkspaceShell title="Payment status" subtitle="Every payment is confirmed by the DE RIDE API before your balance, ticket or plan changes." role={undefined}>
      <section className="surface-card payment-result-card" aria-live="polite">
        <div className={`payment-callback-icon is-${status}`}>
          {status === 'checking' ? <LoaderCircle size={28} className="payment-callback-spin" />
            : status === 'success' ? <CheckCircle2 size={28} /> : <TriangleAlert size={28} />}
        </div>
        <span className="eyebrow">DE RIDE · PAYSTACK</span>
        <h2>{status === 'checking' ? 'Confirming your payment' : status === 'success' ? 'Payment confirmed' : 'Payment needs attention'}</h2>
        <p>{message}</p>
        {result && <div className="payment-callback-receipt">
          <span>Amount confirmed <b>₦{result.amount_ngn.toLocaleString('en-NG')}</b></span>
          <span>Payment reference <code>{result.reference}</code></span>
          {result.receiver_otp && <span>Parcel receiver code <b>{result.receiver_otp}</b></span>}
        </div>}
        <div className="console-actions" style={{ marginTop: 18 }}>
          {destination && destinationHref && <Link className="button-primary" href={destinationHref}>{destination.label}</Link>}
          <Link className="button-secondary" href="/transactions"><CircleHelp size={15} /> Check payment history</Link>
        </div>
        <p className="inline-hint"><ShieldCheck size={14} /> Returning to this page alone never marks a payment as successful. The backend verifies the provider transaction first.</p>
      </section>
    </WorkspaceShell>
  );
}
