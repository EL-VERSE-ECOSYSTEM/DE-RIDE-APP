import type { NextConfig } from 'next';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadDotenv } from 'dotenv';

const repoRoot = resolve(process.cwd(), '..');
const envFile = ['.env', '.env.local']
  .map((name) => resolve(repoRoot, name))
  .find((path) => existsSync(path));
if (envFile) loadDotenv({ path: envFile, override: false });

const isDevelopment = process.env.NODE_ENV !== 'production';

/** Normalise a configured service URL to the origin a browser connects to. */
function originOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value).origin;
  } catch {
    return null;
  }
}

/**
 * Build a Content-Security-Policy that matches the services the app actually
 * uses. The API, AI, realtime, map tile, Cloudinary and Neon endpoints are
 * enumerated from the same public environment contract as the client code.
 */
function contentSecurityPolicy(): string {
  const connect = new Set<string>(["'self'", 'https://api.cloudinary.com', 'https://res.cloudinary.com', 'https://tiles.openfreemap.org']);
  // Next.js hot reload and a local API/WS server use ws:// in development.
  if (isDevelopment) connect.add('ws:').add('wss:');
  for (const value of [
    process.env.NEXT_PUBLIC_API_BASE_URL,
    process.env.NEXT_PUBLIC_AI_BASE_URL,
    process.env.NEXT_PUBLIC_WS_URL,
    process.env.NEXT_PUBLIC_NEON_REALTIME_URL,
  ]) {
    const origin = originOf(value);
    if (origin) connect.add(origin);
  }

  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src ${[...connect].join(' ')}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDevelopment ? [] : ['upgrade-insecure-requests']),
  ].join('; ');
}

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy() },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'on' },
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), geolocation=(self), microphone=(self), payment=(self), usb=(), browsing-topics=()',
  },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  turbopack: { root: repoRoot },
  experimental: { cpus: 2 },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  // Keep old links working while making /auth/* the canonical auth routes.
  async redirects() {
    return [
      { source: '/login', destination: '/auth/login', permanent: false },
      { source: '/register', destination: '/auth/register', permanent: false },
      { source: '/register/:role', destination: '/auth/register/:role', permanent: false },
    ];
  },
};
export default config;
