'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LoaderCircle, LockKeyhole, Mail, ShieldCheck, TriangleAlert } from 'lucide-react';
import { AuthShell } from '@/components/auth-shell';
import { useLanguage } from '@/components/language-provider';
import { ApiError, apiPost, fetchProfile, saveSession } from '@/lib/api-client';
import { languages, type Language } from '@/lib/translations';

type TokenResponse = { access_token: string; refresh_token: string; active_role: string };
const destinations: Record<string, string> = {
  PASSENGER: '/passenger/explore',
  DRIVER: '/driver/dashboard',
  DISPATCHER: '/park-operator/terminal',
  BIKER: '/biker/radar',
  DISPATCH_RIDER: '/dispatch-rider/deliveries',
  PARK_OPERATOR: '/park-operator/terminal',
  ADMIN: '/admin/command-map',
};

export default function VerifyOtpPage() {
  const { t, setLanguage } = useLanguage();
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const fromQuery = new URLSearchParams(window.location.search).get('email');
    setEmail(fromQuery ?? sessionStorage.getItem('deride_pending_email') ?? '');
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError(t('Enter a valid email')); return; }
    if (otp.length !== 6) { setError(t('Enter the six-digit code')); return; }
    setBusy(true);
    setError('');
    try {
      const tokens = await apiPost<TokenResponse>('/auth/verify-otp', {
        email: email.trim().toLowerCase(),
        code: otp,
      });
      saveSession(tokens);
      sessionStorage.removeItem('deride_pending_email');
      const profile = await fetchProfile();
      if (profile?.language_pref && languages.includes(profile.language_pref as Language)) {
        setLanguage(profile.language_pref as Language);
      }
      window.location.assign(destinations[tokens.active_role] || '/passenger/explore');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t('We could not finish registration. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      eyebrow={t('Verify your email')}
      title={<>{t('One code.')}<br /><em>{t('Then you’re in.')}</em></>}
      description={t('Enter the six-digit code sent to your email to activate your DE RIDE account.')}
      points={[
        { icon: <Mail size={17} />, label: t('Email verification required') },
        { icon: <ShieldCheck size={17} />, label: t('Password protected account') },
        { icon: <LockKeyhole size={17} />, label: t('Your information is encrypted in transit') },
      ]}
      backLabel={t('Back to DE RIDE')}
      cardEyebrow={t('Verify your email')}
      cardTitle={t('Verify email')}
      cardDescription={email ? t('Enter the six-digit code sent to {email}.', { email }) : t('Enter the email address used for your registration.')}
      footer={<Link href="/auth/register">{t('Choose a registration')}</Link>}
    >
      <form onSubmit={submit} className="auth-form" noValidate>
        <label className="auth-field">
          <span className="auth-field__label"><Mail size={15} />{t('Email address')}</span>
          <input required type="email" inputMode="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
        </label>
        <label className="auth-field">
          <span className="auth-field__label"><ShieldCheck size={15} />{t('Six-digit email code')}</span>
          <input className="auth-otp" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" autoComplete="one-time-code" />
        </label>
        {error && <div className="auth-feedback is-error" role="alert" aria-live="polite"><TriangleAlert size={19} /><span><b>{t('We couldn’t continue')}</b><small>{error}</small></span></div>}
        <button className="auth-button auth-button--primary" disabled={busy} type="submit">
          {busy ? <LoaderCircle size={16} className="auth-spin" /> : <ArrowRight size={16} />}
          {busy ? t('Verifying…') : t('Verify email')}
        </button>
      </form>
    </AuthShell>
  );
}
