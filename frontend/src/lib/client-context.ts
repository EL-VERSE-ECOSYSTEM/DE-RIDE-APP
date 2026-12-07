export type ClientEnvironment = {
  browser: 'edge' | 'opera' | 'samsung' | 'firefox' | 'chrome' | 'safari' | 'other';
  device: 'mobile' | 'tablet' | 'desktop';
  viewport: 'compact' | 'regular' | 'wide';
  windowState: 'visible' | 'hidden';
  online: boolean;
  reducedMotion: boolean;
  colorScheme: 'dark' | 'light';
};

export function readClientEnvironment(): ClientEnvironment | null {
  if (typeof window === 'undefined') return null;

  const width = window.visualViewport?.width ?? window.innerWidth;
  const userAgent = navigator.userAgent;
  const normalizedAgent = userAgent.toLowerCase();
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const tabletAgent = /ipad|tablet|kindle|silk/.test(normalizedAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
    || (/android/.test(normalizedAgent) && !/mobile/.test(normalizedAgent));
  const mobileAgent = /iphone|ipod|android.*mobile|windows phone|mobile/.test(normalizedAgent);
  const device = tabletAgent || (coarsePointer && width > 640 && width <= 1024)
    ? 'tablet'
    : mobileAgent || (coarsePointer && width <= 640)
      ? 'mobile'
      : 'desktop';
  const browser = normalizedAgent.includes('edg/')
    ? 'edge'
    : normalizedAgent.includes('opr/') || normalizedAgent.includes('opera')
      ? 'opera'
      : normalizedAgent.includes('samsungbrowser')
        ? 'samsung'
        : normalizedAgent.includes('firefox') || normalizedAgent.includes('fxios')
          ? 'firefox'
          : normalizedAgent.includes('chrome') || normalizedAgent.includes('crios')
            ? 'chrome'
            : normalizedAgent.includes('safari')
              ? 'safari'
              : 'other';

  return {
    browser,
    device,
    viewport: width <= 680 ? 'compact' : width <= 1024 ? 'regular' : 'wide',
    windowState: document.visibilityState === 'hidden' ? 'hidden' : 'visible',
    online: navigator.onLine,
    reducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    colorScheme: window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
  };
}

export function clientContextHeaders(): Record<string, string> {
  const context = readClientEnvironment();
  if (!context) return {};
  return {
    'X-Client-Device': context.device,
    'X-Client-Viewport': context.viewport,
    'X-Client-Window': context.windowState,
  };
}
