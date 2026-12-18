'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { AccountProfile, ApiError, apiGet, getAccessToken, hasSession } from '@/lib/api-client';
import { destinationForRole } from '@/lib/workspace-nav';
import { useLanguage } from '@/components/language-provider';

/**
 * Paths that render without a DE RIDE session. Everything else is an app
 * surface and requires a valid access token (or a refresh token the API client
 * can exchange). The token lives in sessionStorage, so this guard validates it
 * against `/me` on the client; the Go API independently enforces every route.
 */
const PUBLIC_PATHS = new Set(['/']);

const PUBLIC_PREFIXES = ['/auth', '/login', '/register', '/terms', '/privacy', '/cookies', '/refund-policy'];

const PROTECTED_PREFIXES = [
  '/dashboard',
  '/wallet',
  '/withdraw',
  '/withdrawals',
  '/transactions',
  '/tickets',
  '/trips',
  '/messages',
  '/notifications',
  '/settings',
  '/subscriptions',
  '/data',
  '/amebo',
  '/support',
  '/mobility',
  '/neon',
  '/kyc',
  '/payment',
  '/passenger',
  '/driver',
  '/biker',
  '/dispatch-rider',
  '/park-operator',
  '/admin',
  '/shared',
];

const ROLE_RULES: Array<{ prefix: string; roles: string[] }> = [
  { prefix: '/admin', roles: ['ADMIN'] },
  { prefix: '/neon', roles: ['ADMIN'] },
  { prefix: '/driver', roles: ['DRIVER', 'DISPATCHER', 'PARK_OPERATOR', 'ADMIN'] },
  { prefix: '/biker', roles: ['BIKER', 'ADMIN'] },
  { prefix: '/dispatch-rider', roles: ['DISPATCH_RIDER', 'ADMIN'] },
  { prefix: '/park-operator', roles: ['DISPATCHER', 'PARK_OPERATOR', 'ADMIN'] },
  { prefix: '/mobility', roles: ['PASSENGER', 'BIKER', 'DISPATCH_RIDER', 'ADMIN'] },
];

/** Reuse a recent `/me` result so ordinary in-app navigation stays instant. */
const VERIFICATION_TTL_MS = 60_000;
type VerifiedSession = { token: string; profile: AccountProfile; at: number };
let verifiedSession: VerifiedSession | null = null;

function matches(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

export function isProtectedPath(pathname: string): boolean {
  if (PUBLIC_PATHS.has(pathname)) return false;
  if (PUBLIC_PREFIXES.some((prefix) => matches(pathname, prefix))) return false;
  return PROTECTED_PREFIXES.some((prefix) => matches(pathname, prefix));
}

/** The canonical login URL, preserving the exact protected destination. */
export function loginURLFor(pathname: string, search = ''): string {
  const next = `${pathname}${search}`;
  return `/auth/login?next=${encodeURIComponent(next)}`;
}

function requiredRolesFor(pathname: string): string[] | null {
  const rule = ROLE_RULES.find((entry) => matches(pathname, entry.prefix));
  return rule?.roles ?? null;
}

function profileAllows(pathname: string, profile: AccountProfile): boolean {
  const permittedRoles = requiredRolesFor(pathname);
  if (!permittedRoles) return true;
  const assignedRoles = [profile.active_role, ...(profile.roles ?? [])].filter(Boolean);
  return assignedRoles.some((role) => permittedRoles.includes(role));
}

function cachedProfile(token: string | null): AccountProfile | null {
  if (!token || !verifiedSession) return null;
  if (verifiedSession.token !== token || Date.now() - verifiedSession.at > VERIFICATION_TTL_MS) return null;
  return verifiedSession.profile;
}

export function RouteGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useLanguage();
  const protectedPath = isProtectedPath(pathname);
  const cached = protectedPath ? cachedProfile(getAccessToken()) : null;
  const [verifiedPath, setVerifiedPath] = useState<string | null>(() => (protectedPath ? null : pathname));

  useEffect(() => {
    if (!isProtectedPath(pathname)) {
      setVerifiedPath(pathname);
      return;
    }

    if (!hasSession()) {
      const next = `${pathname}${window.location.search}`;
      router.replace(`/auth/login?next=${encodeURIComponent(next)}`);
      return;
    }

    const token = getAccessToken();
    const knownProfile = cachedProfile(token);
    if (knownProfile) {
      if (!profileAllows(pathname, knownProfile)) {
        router.replace(destinationForRole(knownProfile.active_role));
        return;
      }
      setVerifiedPath(pathname);
      return;
    }

    let alive = true;
    setVerifiedPath(null);

    void (async () => {
      try {
        const profile = await apiGet<AccountProfile>('/me');
        if (!alive) return;

        const freshToken = getAccessToken();
        if (freshToken) verifiedSession = { token: freshToken, profile, at: Date.now() };

        if (!profileAllows(pathname, profile)) {
          router.replace(destinationForRole(profile.active_role));
          return;
        }

        setVerifiedPath(pathname);
      } catch (error) {
        if (!alive) return;
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          verifiedSession = null;
          const next = `${pathname}${window.location.search}`;
          router.replace(`/auth/login?next=${encodeURIComponent(next)}`);
          return;
        }
        // A network or server outage is not proof that the session is invalid.
        // Let the page render and show its own retry state.
        setVerifiedPath(pathname);
      }
    })();

    return () => { alive = false; };
  }, [pathname, router]);

  const ready = !protectedPath || verifiedPath === pathname || (cached !== null && profileAllows(pathname, cached));

  if (!ready) {
    return (
      <main className="route-guard" role="status" aria-live="polite">
        <span className="route-guard__brand" aria-hidden="true"><Image src="/icons/deride.svg" alt="" width={42} height={42} unoptimized /></span>
        <span className="route-guard__spinner" aria-hidden="true" />
        <b>{t('Checking connection')}</b>
        <small>{t('Protected, rotating sessions')}</small>
      </main>
    );
  }

  return <>{children}</>;
}
