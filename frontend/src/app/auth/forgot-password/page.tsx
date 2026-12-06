'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2, LoaderCircle, LockKeyhole, Mail, ShieldCheck, TriangleAlert } from 'lucide-react';
import { AuthShell } from '@/components/auth-shell';
import { useLanguage } from '@/components/language-provider';
import { ApiError, apiPost } from '@/lib/api-client';

export default function ForgotPasswordPage() {
  const { t } = useLanguage();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (!address) { setError(t('Email is required')); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) { setError(t('Enter a valid email')); return; }
    setBusy(true);
    setError('');
    try {
      await apiPost('/auth/password/forgot', { email: address });
      setSent(true);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t('We could not send the reset link. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      eyebrow={t('Account access')}
      title={<>{t('Reset your')}<br /><em>{t('password.')}</em></>}
      description={t('Enter your account email and we will send a one-time reset link.')}
      points={[
        { icon: <LockKeyhole size={17} />, label: t('Protected, rotating sessions') },
        { icon: <ShieldCheck size={17} />, label: t('Private account access') },
        { icon: <Mail size={17} />, label: t('Email verification required') },
      ]}
      backLabel={t('Back to DE RIDE')}
      cardEyebrow={t('Account recovery')}
      cardTitle={sent ? t('Check your email') : t('Forgot password?')}
      cardDescription={sent ? t('If an account exists for {email}, a reset link is on its way. Check your inbox and spam folder.', { email: email.trim().toLowerCase() }) : t('Enter the email connected to your account.')}
      footer={<Link href="/auth/login">{t('Back to sign in')}</Link>}
    >
      {sent ? (
        <div className="auth-complete">
          <span><CheckCircle2 size={30} /></span>
          <h3>{t('Check your email')}</h3>
          <p>{t('The link expires in 30 minutes and can be used once.')}</p>
          <Link className="auth-button auth-button--primary" href="/auth/login">
            <ArrowLeft size={16} /> {t('Back to sign in')}
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="auth-form" noValidate>
          <label className="auth-field">
            <span className="auth-field__label"><Mail size={15} />{t('Email address')}</span>
            <input
              className="auth-field__control"
              required
              type="email"
              inputMode="email"
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              aria-invalid={Boolean(error)}
            />
          </label>
          <button className="auth-button auth-button--primary" disabled={busy} type="submit">
            {busy ? <LoaderCircle size={17} className="auth-spin" /> : <ArrowRight size={17} />}
            {busy ? t('Sending…') : t('Send reset link')}
          </button>
        </form>
      )}

      {error && (
        <div className="auth-feedback is-error" role="alert" aria-live="polite">
          <TriangleAlert size={19} />
          <span><b>{t('We couldn’t continue')}</b><small>{error}</small></span>
        </div>
      )}
    </AuthShell>
  );
}
