'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { AccountProfile, apiRequest } from '@/lib/api-client';
import { RiderModeSwitcher } from '@/components/rider-mode-switcher';
import { WorkspaceRoleSwitcher } from '@/components/workspace-role-switcher';
import { useLanguage } from '@/components/language-provider';
import { navForRole } from '@/lib/workspace-nav';

const colors: Record<string, string> = { PASSENGER: '#10B981', DRIVER: '#3B82F6', BIKER: '#A855F7', DISPATCH_RIDER: '#A855F7', DISPATCHER: '#9A6B42', PARK_OPERATOR: '#9A6B42', ADMIN: '#F5B942' };
const roleNames: Record<string, string> = { PASSENGER: 'Passenger', DRIVER: 'Driver', BIKER: 'Biker', DISPATCH_RIDER: 'Dispatch rider', DISPATCHER: 'Dispatcher', PARK_OPERATOR: 'Park operator', ADMIN: 'DE RIDE Admin' };
// WorkspaceShell owns navigation on its pages. The global rail is only a
// temporary bridge for legacy layouts that have not migrated yet.
const dashboardShellPaths: string[] = [];
const navPaths = ['/tickets', '/tickets/offline', '/mobility', '/wallet', '/withdraw', '/withdrawals', '/transactions', '/notifications', '/subscriptions', '/settings', '/driver/scan', '/payment/callback'];

export function WorkspaceNavigation() {
  const pathname = usePathname();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const { t } = useLanguage();

  const dashboardShell = dashboardShellPaths.includes(pathname);
  const enabled = useMemo(() => navPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`)), [pathname]);

  useEffect(() => {
    if (!enabled && !dashboardShell) return;
    let alive = true;
    void apiRequest('/me').then(async (response) => {
      if (response.ok) {
        const data = await response.json();
        if (alive) setProfile(data as AccountProfile);
      }
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [enabled, dashboardShell]);

  if ((!enabled && !dashboardShell) || !profile) return null;

  const role = profile.active_role || 'PASSENGER';
  const links = navForRole(role);
  const primary = links.slice(0, 5);
  const color = colors[role] || colors.PASSENGER;
  const style = { '--role-accent': color } as React.CSSProperties;

  return (
    <div className={`workspace-navigation${dashboardShell ? ' nav-dashboard' : ''}`} data-role={role} style={style}>
      <WorkspaceRoleSwitcher roles={profile.roles || []} activeRole={role} />
      <aside className="workspace-sidebar">
        <Link href="/dashboard" className="workspace-brand">
          <span><Image src="/icons/deride.svg" alt="" width={38} height={38} /></span>
          <b>DE RIDE<small>{t(roleNames[role] || 'Workspace')}</small></b>
        </Link>
        <nav aria-label={t('Workspace')}>
          {links.map(({ label, href, icon: Icon }) => (
            <Link key={`${href}-${label}`} href={href} aria-current={pathname === href ? 'page' : undefined} style={{ '--link-accent': color } as React.CSSProperties}>
              <Icon size={18} />{t(label)}
            </Link>
          ))}
        </nav>
        {profile.biker_approved && profile.dispatch_approved && (
          <div className="workspace-mode">
            <span>RIDER MODE SWITCH</span>
            <RiderModeSwitcher target={role === 'BIKER' ? 'DISPATCH_RIDER' : 'BIKER'} />
          </div>
        )}
      </aside>
      <nav className="workspace-mobile-nav" aria-label={t('Workspace')}>
        {primary.map(({ label, href, icon: Icon }) => (
          <Link key={`${href}-${label}`} href={href} aria-current={pathname === href ? 'page' : undefined} style={{ '--link-accent': color } as React.CSSProperties}>
            <Icon size={20} /><span>{t(label)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
