'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CheckCircle2, Eye, EyeOff, LoaderCircle, LockKeyhole, ShieldCheck, TriangleAlert } from 'lucide-react';
import { AuthShell } from '@/components/auth-shell';
import { useLanguage } from '@/components/language-provider';
import { ApiError, apiPost, clearSession } from '@/lib/api-client';

export default function ResetPasswordPage() {
  const { t } = useLanguage();
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get('token') ?? '');
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) { setError(t('This reset link is missing or invalid. Request a new one.')); return; }
    if (password.length < 10 || password.length > 128) { setError(t('Use 10–128 characters.')); return; }
    if (password !== confirmation) { setError(t('Passwords do not match')); return; }
    setBusy(true);
    setError('');
    try {
      await apiPost('/auth/password/reset', { token, password });
      clearSession();
      setDone(true);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t('We could not reset your password. Request a new link.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      eyebrow={t('Account access')}
      title={<>{t('Choose a new')}<br /><em>{t('password.')}</em></>}
      description={t('Use at least 10 characters. Signing in again will use the new password.')}
      points={[
        { icon: <LockKeyhole size={17} />, label: t('Password protected account') },
        { icon: <ShieldCheck size={17} />, label: t('Protected, rotating sessions') },
        { icon: <CheckCircle2 size={17} />, label: t('Your information is encrypted in transit') },
      ]}
      backLabel={t('Back to DE RIDE')}
      cardEyebrow={t('Account recovery')}
      cardTitle={done ? t('Password updated') : t('Choose a new password')}
      cardDescription={done ? t('Your password has been reset. Sign in with your new password.') : t('Enter and confirm your new password.')}
      footer={<Link href="/auth/login">{t('Back to sign in')}</Link>}
    >
      {done ? (
        <div className="auth-complete">
          <span><CheckCircle2 size={30} /></span>
          <h3>{t('Password updated')}</h3>
          <p>{t('Your password has been reset. Sign in with your new password.')}</p>
          <Link className="auth-button auth-button--primary" href="/auth/login">
            <ArrowRight size={16} /> {t('Back to sign in')}
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="auth-form" noValidate>
          {!token && (
            <div className="auth-feedback is-error" role="alert">
              <TriangleAlert size={19} />
              <span><b>{t('We couldn’t continue')}</b><small>{t('This reset link is missing or invalid. Request a new one.')}</small></span>
            </div>
          )}
          <label className="auth-field">
            <span className="auth-field__label"><LockKeyhole size={15} />{t('New password')}</span>
            <span className="auth-password-wrap">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={t('Enter your new password')}
              />
              <button
                type="button"
                aria-label={showPassword ? t('Hide password') : t('Show password')}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </span>
            <small>{t('Use 10–128 characters.')}</small>
          </label>
          <label className="auth-field">
            <span className="auth-field__label"><LockKeyhole size={15} />{t('Confirm password')}</span>
            <input
              required
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder={t('Enter the same password again')}
            />
          </label>
          <button className="auth-button auth-button--primary" disabled={busy || !token} type="submit">
            {busy ? <LoaderCircle size={17} className="auth-spin" /> : <ArrowRight size={17} />}
            {busy ? t('Resetting…') : t('Reset password')}
          </button>
        </form>
      )}

      {error && (
        <div className="auth-feedback is-error" role="alert" aria-live="polite">
          <TriangleAlert size={19} />
          <span><b>{t('We couldn’t continue')}</b><small>{error}</small></span>
          <Link href="/auth/forgot-password">{t('Request a new link')}</Link>
        </div>
      )}
    </AuthShell>
  );
}
