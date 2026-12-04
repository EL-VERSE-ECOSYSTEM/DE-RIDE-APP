import 'maplibre-gl/dist/maplibre-gl.css';
import './globals.css';
import type { Metadata, Viewport } from 'next';
import { ServiceWorker } from './service-worker';
import { ThemeMode } from '@/components/theme-mode';
import { WorkspaceNavigation } from '@/components/workspace-navigation';
import { LanguageProvider } from '@/components/language-provider';
import { ConfirmProvider } from '@/components/confirm-provider';
import { CookieConsent } from '@/components/cookie-consent';
import { AmeboSupportWidget } from '@/components/amebo-support-widget';
import { RouteGuard } from '@/components/route-guard';
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'),
  title: 'DE RIDE — Move with confidence',
  description: 'Bus travel, bike rides and parcel dispatch across Nigeria. Find live parks and book your next ride.',
  manifest: '/manifest.json',
  icons: { icon: '/icons/deride.svg', shortcut: '/icons/deride.svg', apple: '/icons/deride.svg' },
  openGraph: { title: 'DE RIDE', description: 'Move with confidence across Nigeria.', images: [{ url: '/icons/1794927085562.jpg', width: 1408, height: 768, alt: 'DE RIDE app and logo' }] },
  twitter: { card: 'summary_large_image', title: 'DE RIDE', description: 'Move with confidence across Nigeria.', images: ['/icons/1794927085562.jpg'] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#1B2428' };
export default function RootLayout({children}:{children:React.ReactNode}) { return <html lang="en"><body><LanguageProvider><ConfirmProvider><ServiceWorker /><ThemeMode /><RouteGuard><WorkspaceNavigation />{children}<AmeboSupportWidget /></RouteGuard><CookieConsent /></ConfirmProvider></LanguageProvider></body></html>; }
