'use client';

import Link from 'next/link';
import { ArrowLeft, Map } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';

export default function NotFound() {
  const { t } = useLanguage();
  return (
    <main className="app-error-page">
      <section className="app-error-card">
        <span className="app-error-icon"><Map size={24} /></span>
        <small>{t('DE RIDE · PAGE NOT FOUND')}</small>
        <h1>{t('This route isn’t on the map.')}</h1>
        <p>{t('The link may have moved. Return to the home page or open your travel workspace.')}</p>
        <div>
          <Link href="/"><ArrowLeft size={16} /> {t('Back to DE RIDE')}</Link>
          <Link href="/passenger/explore">{t('Explore trips')}</Link>
        </div>
      </section>
    </main>
  );
}
