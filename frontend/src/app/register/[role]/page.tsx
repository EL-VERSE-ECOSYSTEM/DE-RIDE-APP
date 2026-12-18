'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useParams } from 'next/navigation';
import { ArrowLeft, ArrowRight, Bike, Building2, BusFront, Check, CheckCircle2, ClipboardList, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail, MapPin, Package, Phone, ShieldCheck, TriangleAlert, UserRound } from 'lucide-react';
import { AuthShell } from '@/components/auth-shell';
import { useLanguage } from '@/components/language-provider';
import { ApiError, apiPost, fetchProfile, OTP_REQUEST_TIMEOUT_MS, retryAfterSeconds, saveSession } from '@/lib/api-client';
import { languages, type Language } from '@/lib/translations';
import { languageNames } from '@/components/language-controls';
import { destinationForRole } from '@/lib/workspace-nav';

type TokenResponse = { access_token: string; refresh_token: string; active_role: string };

const ROLE_INFO: Record<string, { code: string; titleKey: string; introKey: string; icon: React.ReactNode; approvalRequired: boolean }> = {
  passenger: { code: 'PASSENGER', titleKey: 'Passenger', introKey: 'Passenger intro', icon: <UserRound size={22} />, approvalRequired: false },
  driver: { code: 'DRIVER', titleKey: 'Bus driver', introKey: 'Bus driver intro', icon: <BusFront size={22} />, approvalRequired: true },
  biker: { code: 'BIKER', titleKey: 'Biker', introKey: 'Biker intro', icon: <Bike size={22} />, approvalRequired: true },
  'dispatch-rider': { code: 'DISPATCH_RIDER', titleKey: 'Dispatch rider', introKey: 'Dispatch rider intro', icon: <Package size={22} />, approvalRequired: true },
  dispatcher: { code: 'DISPATCHER', titleKey: 'Dispatcher', introKey: 'Dispatcher intro', icon: <ClipboardList size={22} />, approvalRequired: true },
  'park-operator': { code: 'PARK_OPERATOR', titleKey: 'Park operator', introKey: 'Park operator intro', icon: <Building2 size={22} />, approvalRequired: true },
};

/** Accept the formats Nigerians actually type and store one canonical value. */
function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('234')) return `+${digits}`;
  if (digits.startsWith('0')) return `+234${digits.slice(1)}`;
  return `+234${digits}`;
}

export default function RoleRegistrationPage() {
  const params = useParams<{ role: string }>();
  const role = Array.isArray(params.role) ? params.role[0] : params.role;
  const info = ROLE_INFO[role];
  const { t, setLanguage } = useLanguage();

  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [language, setSelectedLanguage] = useState<Language>('EN');
  const [gpsOptIn, setGpsOptIn] = useState(false);
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [feePolicy, setFeePolicy] = useState(false);
  const [otp, setOtp] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rateLimitSeconds, setRateLimitSeconds] = useState(0);
  const [notice, setNotice] = useState('');
  const [showVerificationRecovery, setShowVerificationRecovery] = useState(false);
  const [verified, setVerified] = useState(false);
  const [grantedRole, setGrantedRole] = useState<string | null>(null);

  useEffect(() => {
    if (rateLimitSeconds <= 0) return;
    const timer = window.setInterval(() => setRateLimitSeconds((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [rateLimitSeconds]);

  function formatWait(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const remaining = seconds % 60;
    return minutes ? `${minutes}m ${remaining}s` : `${remaining}s`;
  }

  if (!info) {
    return (
      <main className="auth-shell">
        <section className="auth-shell__panel">
          <div className="auth-shell__card">
            <Link href="/" className="auth-shell__brand auth-shell__fallback-brand" aria-label={t('DE RIDE home')}>
              <Image src="/icons/deride.svg" alt="" width={44} height={44} priority />
              <span><b>DE <i>RIDE</i></b><small>{t('MOVE WITH CONFIDENCE')}</small></span>
            </Link>
            <h1>{t('Choose a registration')}</h1>
            <p>{t('This account type is unavailable. Select a role to continue.')}</p>
            <Link className="auth-button auth-button--primary" href="/auth/register">{t('Choose a registration')} <ArrowRight size={16} /></Link>
          </div>
        </section>
      </main>
    );
  }

  const stepTitle = step === 1 ? t('Your details') : step === 2 ? t('Secure your account') : t('Verify your email');

  function validateStep(): string {
    if (step === 1) {
      if (name.trim().length < 2) return t('Name is required');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return t('Enter a valid email');
      if (phone.replace(/\D/g, '').length < 10) return t('Enter a valid phone');
      return '';
    }
    if (step === 2) {
      if (password.length < 10 || password.length > 128) return t('Use 10–128 characters.');
      if (password !== confirm) return t('Passwords do not match');
      if (!terms || !privacy || !feePolicy) return t('Accept the policies to continue');
      return '';
    }
    return otp.length === 6 ? '' : t('Enter the six-digit code');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateStep();
    if (validationError) { setError(validationError); return; }
    setError('');
    setBusy(true);

    try {
      if (step === 1) { setStep(2); return; }

      if (step === 2) {
        setLanguage(language);
        sessionStorage.setItem('deride_pending_email', email.trim().toLowerCase());
        const result = await apiPost<{ status: string; expires_in_seconds: number; existing_account?: boolean }>('/auth/register', {
          name: name.trim(),
          email: email.trim().toLowerCase(),
          phone_number: normalizePhone(phone),
          password,
          role: info.code,
          language_pref: language,
          gps_opt_in: gpsOptIn,
          terms_accepted: terms,
          privacy_accepted: privacy,
        }, {}, OTP_REQUEST_TIMEOUT_MS);
        setNotice(result.existing_account
          ? t('A verification code was sent for your unfinished account at {email}.', { email: email.trim().toLowerCase() })
          : t('A six-digit code was sent to {email}. It expires in {minutes} minutes.', {
            email: email.trim().toLowerCase(),
            minutes: Math.ceil(result.expires_in_seconds / 60),
          }));
        setStep(3);
        return;
      }

      const tokens = await apiPost<TokenResponse>('/auth/verify-otp', {
        email: email.trim().toLowerCase(),
        code: otp,
      });
      saveSession(tokens);
      setGrantedRole(tokens.active_role);
      sessionStorage.removeItem('deride_pending_email');
      const profile = await fetchProfile();
      if (profile?.language_pref && languages.includes(profile.language_pref as Language)) {
        setLanguage(profile.language_pref as Language);
      }
      setVerified(true);
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : t('We could not finish registration. Try again.'));
      setRateLimitSeconds(retryAfterSeconds(cause));
      if (step === 2 && cause instanceof ApiError && cause.code === 'ERR_EMAIL_DELIVERY_FAILED') {
        setStep(3);
        setShowVerificationRecovery(true);
      }
    } finally {
      setBusy(false);
    }
  }

  const shell = (
    <AuthShell
      role={info.code}
      eyebrow={t('Role registration')}
      title={<>Create your<br /><em>{t(info.titleKey)}</em> account.</>}
      description={t(info.introKey)}
      points={[
        { icon: <Mail size={17} />, label: t('Email verification required') },
        { icon: <LockKeyhole size={17} />, label: t('Password protected account') },
        { icon: <MapPin size={17} />, label: info.approvalRequired ? t('This role requires DE RIDE approval') : t('Location sharing stays off until you opt in') },
      ]}
      backLabel={t('Back to DE RIDE')}
      cardEyebrow={`${t(info.titleKey)} · ${t('Profile')}`}
      cardTitle={verified ? t('Email verified') : stepTitle}
      cardDescription={verified ? t('Your account is ready.') : step === 1
        ? t('Start with the contact details for this profile.')
        : step === 2
          ? t('Choose a strong password and your account preferences.')
          : t('Enter the six-digit code sent to {email}.', { email: email.trim().toLowerCase() })}
      footer={<><span><Check size={14} />{t('Your information is encrypted in transit')}</span><Link href="/login">{t('Sign in instead')}</Link></>}
    >
      {verified ? (
        <div className="auth-complete">
          <span><CheckCircle2 size={30} /></span>
          <h3>{t('Email verified')}</h3>
          <p>
            {info.approvalRequired
              ? t('Your email is verified. Your {role} request is pending review; you can use passenger features while we review it.', { role: t(info.titleKey) })
              : t('Your account is ready. Passenger features are available now.')}
          </p>
          <Link className="auth-button auth-button--primary" href={destinationForRole(grantedRole ?? info.code)}>
            {info.approvalRequired ? t('Continue as passenger') : t('Continue to DE RIDE')} <ArrowRight size={16} />
          </Link>
        </div>
      ) : (
        <>
          <div className="auth-progress" aria-label={t('Step {n} of 3', { n: step })}>
            <div className="auth-progress__meta"><span>{t('Step {n} of 3', { n: step })}</span><b>{stepTitle}</b></div>
            <div className="auth-progress__track"><i style={{ width: `${step * 33.333}%` }} /></div>
            <div className="auth-progress__labels">
              <span className={step >= 1 ? 'is-current' : ''}>{t('Details')}</span>
              <span className={step >= 2 ? 'is-current' : ''}>{t('Security')}</span>
              <span className={step >= 3 ? 'is-current' : ''}>{t('Verify')}</span>
            </div>
          </div>

          <form onSubmit={submit} className="auth-form" noValidate>
            {step === 1 && (
              <>
                <label className="auth-field">
                  <span className="auth-field__label"><UserRound size={15} />{t('Full name')}</span>
                  <input required autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder={t('Name as it appears on your ID')} />
                </label>
                <label className="auth-field">
                  <span className="auth-field__label"><Mail size={15} />{t('Email address')}</span>
                  <input required type="email" inputMode="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
                </label>
                <label className="auth-field">
                  <span className="auth-field__label"><Phone size={15} />{t('Mobile number')}</span>
                  <input required type="tel" inputMode="tel" autoComplete="tel" minLength={10} maxLength={18} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder={t('+234 801 234 5678')} />
                  <small>{t('Nigerian numbers are stored in +234 format.')}</small>
                </label>
              </>
            )}

            {step === 2 && (
              <>
                <label className="auth-field">
                  <span className="auth-field__label"><LockKeyhole size={15} />{t('Password')}</span>
                  <span className="auth-password-wrap">
                    <input required type={showPassword ? 'text' : 'password'} minLength={10} maxLength={128} autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={t('At least 10 characters')} />
                    <button type="button" aria-label={showPassword ? t('Hide password') : t('Show password')} onClick={() => setShowPassword((value) => !value)}>
                      {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </span>
                  <small>{t('Use 10–128 characters.')}</small>
                </label>
                <label className="auth-field">
                  <span className="auth-field__label"><LockKeyhole size={15} />{t('Confirm password')}</span>
                  <input required type="password" minLength={10} maxLength={128} autoComplete="new-password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder={t('Enter the same password again')} />
                </label>
                <label className="auth-field">
                  <span className="auth-field__label">{t('Preferred language')}</span>
                  <select className="auth-field__control" value={language} onChange={(event) => {
                    const next = event.target.value as Language;
                    setSelectedLanguage(next);
                    setLanguage(next);
                  }}>
                    {languages.map((code) => <option key={code} value={code}>{languageNames[code]}</option>)}
                  </select>
                </label>
                <label className="auth-check">
                  <input type="checkbox" checked={gpsOptIn} onChange={(event) => setGpsOptIn(event.target.checked)} />
                  <span><b>{t('Allow trip location sharing (optional)')}</b><small>{t('GPS hint')}</small></span>
                </label>
                <label className="auth-check">
                  <input required type="checkbox" checked={terms} onChange={(event) => setTerms(event.target.checked)} />
                  <span><Link href="/terms" target="_blank" rel="noreferrer">{t('I agree to the Terms of service.')}</Link></span>
                </label>
                <label className="auth-check">
                  <input required type="checkbox" checked={privacy} onChange={(event) => setPrivacy(event.target.checked)} />
                  <span><Link href="/privacy" target="_blank" rel="noreferrer">{t('I have read the Privacy notice.')}</Link></span>
                </label>
                <label className="auth-check">
                  <input required type="checkbox" checked={feePolicy} onChange={(event) => setFeePolicy(event.target.checked)} />
                  <span>{t('I understand the ₦20 DE RIDE fee and payment processing fees are non-refundable.')} <Link href="/refund-policy" target="_blank" rel="noreferrer">{t('Refund policy')}</Link></span>
                </label>
              </>
            )}

            {step === 3 && (
              <label className="auth-field">
                <span className="auth-field__label"><ShieldCheck size={15} />{t('Six-digit email code')}</span>
                <input className="auth-otp" required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" autoComplete="one-time-code" />
              </label>
            )}

            {notice && step === 3 && <div className="auth-feedback is-success" role="status"><Mail size={18} /><span><small>{notice}</small></span></div>}
            {error && <div className="auth-feedback is-error" role="alert" aria-live="polite"><TriangleAlert size={19} /><span><b>{t('We couldn’t continue')}</b><small>{error}</small></span></div>}
            {showVerificationRecovery && <p className="auth-switch">{t('Try resending your verification code.')} <Link href={`/auth/verify-otp?email=${encodeURIComponent(email.trim().toLowerCase())}`}>{t('Open verification screen')}</Link></p>}
            {rateLimitSeconds > 0 && <div className="auth-retry-hint" role="status">
              <span>{t('You can request another code in')} <strong>{formatWait(rateLimitSeconds)}</strong>.</span>
              <Link href={`/auth/verify-otp?email=${encodeURIComponent(email.trim().toLowerCase())}`}>{t('Already have a code? Verify email')}</Link>
            </div>}

            <div className="auth-actions">
              {step > 1 && <button type="button" className="auth-button auth-button--ghost" onClick={() => { setError(''); setStep(step - 1); }}><ArrowLeft size={16} />{t('Back')}</button>}
              <button className="auth-button auth-button--primary" disabled={busy || (step === 2 && rateLimitSeconds > 0)} type="submit">
                {busy ? <LoaderCircle size={16} className="auth-spin" /> : <ArrowRight size={16} />}
                {busy
                  ? step === 3 ? t('Verifying…') : t('Creating account…')
                  : step === 3 ? t('Verify email') : step === 2 && rateLimitSeconds > 0
                    ? t('Wait {time}', { time: formatWait(rateLimitSeconds) })
                    : step === 2 ? t('Create account') : t('Continue')}
              </button>
            </div>
          </form>
        </>
      )}

    </AuthShell>
  );

  return shell;
}
