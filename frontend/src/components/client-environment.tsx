'use client';

import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { readClientEnvironment } from '@/lib/client-context';
import { useLanguage } from '@/components/language-provider';

export function ClientEnvironment() {
  const { t } = useLanguage();
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const update = () => {
      const environment = readClientEnvironment();
      if (!environment) return;
      root.dataset.browser = environment.browser;
      root.dataset.device = environment.device;
      root.dataset.viewport = environment.viewport;
      root.dataset.windowState = environment.windowState;
      root.dataset.connection = environment.online ? 'online' : 'offline';
      root.dataset.motion = environment.reducedMotion ? 'reduced' : 'normal';
      root.dataset.colorScheme = environment.colorScheme;
      setOffline(!environment.online);
    };

    const mediaQueries = [
      window.matchMedia('(pointer: coarse)'),
      window.matchMedia('(prefers-reduced-motion: reduce)'),
      window.matchMedia('(prefers-color-scheme: light)'),
    ];
    const onPageShow = () => update();
    update();
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', update);
    mediaQueries.forEach((query) => query.addEventListener('change', update));

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', update);
      mediaQueries.forEach((query) => query.removeEventListener('change', update));
    };
  }, []);

  return offline ? (
    <div className="offline-banner" role="status" aria-live="polite">
      <WifiOff size={16} aria-hidden="true" />
      <span>{t('Offline')}</span>
    </div>
  ) : null;
}
