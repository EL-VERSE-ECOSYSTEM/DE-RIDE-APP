'use client';

import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft } from 'lucide-react';
import { LanguageControls } from '@/components/language-controls';
import { useLanguage } from '@/components/language-provider';

type AuthPoint = { icon: React.ReactNode; label: string };

/**
 * Shared two-column shell for login and registration. Keeps the brand story,
 * language/voice controls, and card structure identical across auth screens.
 */
export function AuthShell({ eyebrow, title, description, points, backLabel, cardEyebrow, cardTitle, cardDescription, children, footer, role }: {
  eyebrow: string;
  title: React.ReactNode;
  description: string;
  points: AuthPoint[];
  backLabel?: string;
  cardEyebrow: string;
  cardTitle: string;
  cardDescription: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  role?: string;
}) {
  const { t } = useLanguage();
  return (
    <main className="auth-shell" data-role={role}>
      <section className="auth-shell__visual">
        <div className="auth-shell__toolbar">
          <LanguageControls showConnection />
        </div>
        <Link href="/" className="auth-shell__brand" aria-label={t('DE RIDE home')}>
          <Image src="/icons/deride.svg" alt="" width={44} height={44} priority />
          <span><b>DE <i>RIDE</i></b><small>{t('MOVE WITH CONFIDENCE')}</small></span>
        </Link>
        <div className="auth-shell__copy" data-read-aloud>
          <span className="auth-shell__eyebrow">{eyebrow}</span>
          <h1>{title}</h1>
          <p>{description}</p>
          <div className="auth-shell__points">
            {points.map((point, index) => <span key={`${point.label}-${index}`}>{point.icon}{point.label}</span>)}
          </div>
        </div>
        <div className="auth-shell__foot">LAGOS <i /> OGUN <i /> NIGERIA</div>
      </section>

      <section className="auth-shell__panel">
        <div className="auth-shell__card">
          {backLabel && <Link href="/" className="auth-shell__back"><ArrowLeft size={16} />{backLabel}</Link>}
          <header className="auth-shell__heading">
            <span className="auth-shell__eyebrow">{cardEyebrow}</span>
            <h2>{cardTitle}</h2>
            <p>{cardDescription}</p>
          </header>
          <div className="auth-shell__mobile-controls">
            <Link href="/" className="auth-shell__mobile-brand" aria-label={t('DE RIDE home')}>
              <Image src="/icons/deride.svg" alt="" width={36} height={36} priority />
              <span><b>DE <i>RIDE</i></b><small>{t('MOVE WITH CONFIDENCE')}</small></span>
            </Link>
            <LanguageControls showConnection />
          </div>
          {children}
          {footer && <footer className="auth-shell__footer">{footer}</footer>}
        </div>
      </section>
    </main>
  );
}
