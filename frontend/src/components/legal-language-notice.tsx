'use client';

import { Languages, ShieldCheck } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';

/** Plain-language, localized summary above the authoritative English legal text. */
export function LegalLanguageNotice({ summaryKey }: { summaryKey: string }) {
  const { t } = useLanguage();
  return (
    <aside className="legal-language-notice">
      <div className="legal-language-head"><Languages size={16} /><b>{t('In short')}</b></div>
      <p>{t(summaryKey)}</p>
      <small><ShieldCheck size={13} /> {t('legalEnglishNote')}</small>
    </aside>
  );
}
