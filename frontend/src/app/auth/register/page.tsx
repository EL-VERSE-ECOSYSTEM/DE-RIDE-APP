'use client';

import Link from 'next/link';
import { ArrowRight, Bike, Building2, BusFront, ClipboardList, LockKeyhole, Mail, Package, ShieldCheck, UserRound } from 'lucide-react';
import { AuthShell } from '@/components/auth-shell';
import { useLanguage } from '@/components/language-provider';

const roles = [
  { path: 'passenger', title: 'Passenger', intro: 'Passenger intro', icon: UserRound },
  { path: 'driver', title: 'Bus driver', intro: 'Bus driver intro', icon: BusFront },
  { path: 'biker', title: 'Biker', intro: 'Biker intro', icon: Bike },
  { path: 'dispatch-rider', title: 'Dispatch rider', intro: 'Dispatch rider intro', icon: Package },
  { path: 'dispatcher', title: 'Dispatcher', intro: 'Dispatcher intro', icon: ClipboardList },
  { path: 'park-operator', title: 'Park operator', intro: 'Park operator intro', icon: Building2 },
] as const;

export default function AuthRegisterPage() {
  const { t } = useLanguage();
  return (
    <AuthShell
      eyebrow={t('Role registration')}
      title={<>{t('One platform.')}<br /><em>{t('Six ways to move.')}</em></>}
      description={t('Choose the registration that matches how you travel or work.')}
      points={[
        { icon: <Mail size={17} />, label: t('Email verification required') },
        { icon: <LockKeyhole size={17} />, label: t('Password protected account') },
        { icon: <ShieldCheck size={17} />, label: t('Location sharing stays off until you opt in') },
      ]}
      backLabel={t('Back to DE RIDE')}
      cardEyebrow={t('Role registration')}
      cardTitle={t('Choose a registration')}
      cardDescription={t('Choose the registration that matches how you travel or work.')}
      footer={<Link href="/auth/login">{t('Sign in instead')}</Link>}
    >
      <div className="auth-role-grid auth-role-grid--register">
        {roles.map(({ path, title, intro, icon: Icon }) => (
          <Link key={path} href={`/auth/register/${path}`}>
            <Icon size={18} aria-hidden="true" />
            <span><b>{t(title)}</b><small>{t(intro)}</small></span>
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
        ))}
      </div>
      <p className="auth-switch">{t('Already registered?')} <Link href="/auth/login">{t('Sign in instead')}</Link></p>
    </AuthShell>
  );
}
