'use client';

import Image from 'next/image';
import {useLanguage} from '@/components/language-provider';
export default function Loading(){const{t}=useLanguage();return <main className="brand-loading" role="status" aria-live="polite"><span className="brand-loader-ring"><Image src="/icons/deride.svg" alt="" width={58} height={58} unoptimized/></span><b>DE RIDE</b><small>{t('Preparing your workspace…')}</small></main>}
