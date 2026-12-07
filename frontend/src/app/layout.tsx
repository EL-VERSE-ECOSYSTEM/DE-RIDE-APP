import 'maplibre-gl/dist/maplibre-gl.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { ServiceWorker } from './service-worker';
import { ClientEnvironment } from '@/components/client-environment';
import { ThemeMode } from '@/components/theme-mode';
import { LanguageProvider } from '@/components/language-provider';
import { ConfirmProvider } from '@/components/confirm-provider';
import { CookieConsent } from '@/components/cookie-consent';
import { AmeboSupportWidget } from '@/components/amebo-support-widget';
import { RouteGuard } from '@/components/route-guard';
import { appURL } from '@/lib/app-url';
export const metadata: Metadata = {
  metadataBase: appURL(),
  title: 'DE RIDE — Move with confidence',
  description: 'Bus travel, bike rides and parcel dispatch across Nigeria. Find live parks and book your next ride.',
  manifest: '/manifest.json',
  icons: { icon: '/icons/deride.svg', shortcut: '/icons/deride.svg', apple: '/icons/deride.svg' },
  openGraph: { title: 'DE RIDE', description: 'Move with confidence across Nigeria.', images: [{ url: '/icons/1794927085562.jpg', width: 1408, height: 768, alt: 'DE RIDE app and logo' }] },
  twitter: { card: 'summary_large_image', title: 'DE RIDE', description: 'Move with confidence across Nigeria.', images: ['/icons/1794927085562.jpg'] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#1B2428' };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en"><body><LanguageProvider><ConfirmProvider><ClientEnvironment /><ServiceWorker /><ThemeMode /><RouteGuard>{children}<AmeboSupportWidget /></RouteGuard><CookieConsent /></ConfirmProvider><Analytics /></LanguageProvider></body></html>; }
