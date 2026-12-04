'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle, Home, RefreshCw } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useLanguage();
  useEffect(() => { console.error('DE RIDE page error', error); }, [error]);
  return (
    <main className="app-error-page">
      <section className="app-error-card" role="alert">
        <span className="app-error-icon"><AlertTriangle size={24} /></span>
        <small>{t('DE RIDE · TEMPORARY ISSUE')}</small>
        <h1>{t('That didn’t go as planned.')}</h1>
        <p>{t('Your information is safe. Try loading this page again, or head back to the home page.')}</p>
        <div>
          <button type="button" onClick={() => reset()}><RefreshCw size={16} /> {t('Try again')}</button>
          <Link href="/"><Home size={16} /> {t('Go home')}</Link>
        </div>
        <Link className="app-error-support" href="/support">{t('Still stuck? Contact support')}</Link>
      </section>
    </main>
  );
}
