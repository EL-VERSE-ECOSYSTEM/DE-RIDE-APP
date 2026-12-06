'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bike, Building2, ClipboardList, Eye, EyeOff, LoaderCircle, LockKeyhole, Package, ShieldCheck, TriangleAlert, UserRound, BusFront } from 'lucide-react';
import { AuthShell } from '@/components/auth-shell';
import { useLanguage } from '@/components/language-provider';
import { ApiError, apiPost, fetchProfile, saveSession } from '@/lib/api-client';
import { languages, type Language } from '@/lib/translations';
import { destinationForRole } from '@/lib/workspace-nav';

type LoginResponse = { access_token: string; refresh_token: string; active_role: string };

const roleLinks = [
  { path: 'passenger', label: 'Passenger', icon: UserRound },
  { path: 'driver', label: 'Bus driver', icon: BusFront },
  { path: 'biker', label: 'Biker', icon: Bike },
  { path: 'dispatch-rider', label: 'Dispatch rider', icon: Package },
  { path: 'dispatcher', label: 'Dispatcher', icon: ClipboardList },
  { path: 'park-operator', label: 'Park operator', icon: Building2 },
] as const;

export default function LoginPage() {
  const { t, setLanguage } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [redirect, setRedirect] = useState('');

  useEffect(() => {
    const next = new URLSearchParams(window.location.search).get('next') ?? '';
    if (next.startsWith('/') && !next.startsWith('//')) setRedirect(next);
  }, []);

  function validate(): string {
    if (!email.trim()) return t('Email is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return t('Enter a valid email');
    if (!password) return t('Password is required');
    return '';
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validate();
    if (validationError) { setError(validationError); return; }
    setBusy(true);
    setError('');
    try {
      const result = await apiPost<LoginResponse>('/auth/login', {
        email: email.trim().toLowerCase(),
        password,
      });
      saveSession(result);
      const profile = await fetchProfile();
      if (profile?.language_pref && languages.includes(profile.language_pref as Language)) {
        setLanguage(profile.language_pref as Language);
      }
      window.location.assign(redirect || destinationForRole(result.active_role));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t('We could not sign you in. Try again.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthShell
      eyebrow={t('One account · every approved workspace')}
      title={<>{t('Good to have')}<br /><em>{t('you back.')}</em></>}
      description={t('Use the email and password you registered with DE RIDE.')}
      points={[
        { icon: <LockKeyhole size={17} />, label: t('Protected, rotating sessions') },
        { icon: <ShieldCheck size={17} />, label: t('Private account access') },
        { icon: <UserRound size={17} />, label: t('Nationwide coverage') },
      ]}
      backLabel={t('Back to DE RIDE')}
      cardEyebrow={t('Account access')}
      cardTitle={t('Sign in')}
      cardDescription={t('Use the email and password connected to your account.')}
      footer={<Link href="mailto:elversetechnologies@gmail.com">{t('Get help')}</Link>}
    >
      <form onSubmit={submit} className="auth-form" noValidate>
        <label className="auth-field">
          <span className="auth-field__label"><UserRound size={15} />{t('Email address')}</span>
          <input
            className="auth-field__control"
            required
            type="email"
            inputMode="email"
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
            aria-invalid={Boolean(error && !email.trim())}
          />
        </label>
        <label className="auth-field">
          <span className="auth-field__label"><LockKeyhole size={15} />{t('Password')}</span>
          <span className="auth-password-wrap">
            <input
              required
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder={t('Enter your password')}
            />
            <button
              type="button"
              aria-label={showPassword ? t('Hide password') : t('Show password')}
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
          </span>
        </label>
        <div className="auth-forgot">
          <Link href="/auth/forgot-password">{t('Forgot password?')}</Link>
        </div>
        <button className="auth-button auth-button--primary" disabled={busy} type="submit">
          {busy ? <LoaderCircle size={17} className="auth-spin" /> : <ArrowRight size={17} />}
          {busy ? t('Signing in…') : t('Continue securely')}
        </button>
      </form>

      {error && (
        <div className="auth-feedback is-error" role="alert" aria-live="polite">
          <TriangleAlert size={19} />
          <span><b>{t('Sign-in didn’t work')}</b><small>{error}</small></span>
        </div>
      )}

      <section className="auth-roles" aria-labelledby="auth-roles-title">
        <h3 id="auth-roles-title">{t('Join DE RIDE')}</h3>
        <p>{t('Choose the registration that matches how you travel or work.')}</p>
        <div className="auth-role-grid">
          {roleLinks.map(({ path, label, icon: Icon }) => (
            <Link key={path} href={`/auth/register/${path}`}>
              <Icon size={16} aria-hidden="true" />
              <span>{t(label)}</span>
              <ArrowRight size={14} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </section>

      <p className="auth-switch">{t('Already registered?')} <Link href="/auth/register">{t('New here? Create your account')}</Link></p>
    </AuthShell>
  );
}
