'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, Bell, CircleHelp, Menu, X } from 'lucide-react';
import { AccountProfile, apiRequest, signOut } from '@/lib/api-client';
import { RiderModeSwitcher } from '@/components/rider-mode-switcher';
import { WorkspaceRoleSwitcher } from '@/components/workspace-role-switcher';
import { LanguageControls } from '@/components/language-controls';
import { useLanguage } from '@/components/language-provider';
import { navForRole } from '@/lib/workspace-nav';

type WorkspaceShellProps = {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  role?: string | null;
  backHref?: string;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
};

/** Shared production shell: 56px header, 64px bottom navigation, safe-area aware. */
export function WorkspaceShell({ children, title, subtitle, role, backHref, actions, footer, wide = false }: WorkspaceShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { t } = useLanguage();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState(0);
  const activeRole = role ?? profile?.active_role ?? 'PASSENGER';
  const items = navForRole(activeRole);
  const isCurrent = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  useEffect(() => { setMenuOpen(false); }, [pathname]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [meRes, notifRes] = await Promise.all([apiRequest('/me'), apiRequest('/notifications')]);
        const [me, notificationsData] = await Promise.all([meRes.json(), notifRes.json()]);
        if (meRes.ok && alive) setProfile(me as AccountProfile);
        if (notifRes.ok && alive) {
          const rows = (notificationsData.notifications ?? notificationsData.items ?? []) as unknown[];
          setNotifications(rows.filter((row) => !(row as { read_at?: string | null }).read_at).length);
        }
      } catch {
        // The shell remains usable when optional metadata is unavailable.
      }
    })();
    return () => { alive = false; };
  }, []);

  const initials = useMemo(() => {
    const name = profile?.display_name ?? profile?.email ?? 'DE RIDE';
    return name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0).toUpperCase()).join('');
  }, [profile]);

  return (
    <div className="workspace-shell">
      <header className="workspace-header">
        <div className="workspace-header-inner">
          <div className="workspace-brandgroup">
            {backHref ? (
              <Link href={backHref} className="icon-button" aria-label={t('Back')}><ArrowLeft size={20} /></Link>
            ) : (
              <button type="button" className="icon-button menu-button" onClick={() => setMenuOpen(true)} aria-label={t('Open navigation')}><Menu size={20} /></button>
            )}
            <Link href="/dashboard" className="workspace-brand">
              <Image src="/icons/deride.svg" alt="DE RIDE" width={32} height={32} priority />
              <span>DE RIDE</span>
            </Link>
            <span className="workspace-rolechip">{activeRole.replace(/_/g, ' ')}</span>
          </div>
          <div className="workspace-header-actions">
            <LanguageControls variant="shell" compact />
            <Link href="/notifications" className="icon-button notification-button" aria-label={`${t('Notifications')}${notifications ? `, ${notifications} unread` : ''}`}>
              <Bell size={18} />{notifications > 0 && <span className="notification-dot">{notifications > 9 ? '9+' : notifications}</span>}
            </Link>
            {(activeRole === 'BIKER' || activeRole === 'DISPATCH_RIDER') && <RiderModeSwitcher target={activeRole === 'BIKER' ? 'DISPATCH_RIDER' : 'BIKER'} compact />}
            <WorkspaceRoleSwitcher roles={profile?.roles ?? []} activeRole={activeRole} compact />
            <button type="button" className="avatar-button" onClick={() => setMenuOpen(true)} aria-label={t('Account menu')}>{initials}</button>
          </div>
        </div>
      </header>

      <div className="workspace-frame" data-role={activeRole}>
        <aside className="workspace-sidebar">
          <div className="workspace-sidebar-label">{t('Workspace')}</div>
          <nav aria-label={t('Workspace')}>
            {items.map(({ label, href, icon: Icon }) => (
              <Link key={href} href={href} className={isCurrent(href) ? 'active' : ''} aria-current={isCurrent(href) ? 'page' : undefined}>
                <Icon size={18} /><span>{t(label)}</span>
              </Link>
            ))}
          </nav>
          {!items.some((item) => item.href === '/support') && (
            <Link className="workspace-sidebar-help" href="/support"><CircleHelp size={16} />{t('Support')}</Link>
          )}
        </aside>

        <div className="workspace-content">
      {menuOpen && (
        <div className="workspace-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setMenuOpen(false); }}>
          <aside className="workspace-drawer" aria-label={t('Workspace')}>
            <div className="drawer-head">
              <Image src="/icons/deride.svg" alt="" width={36} height={36} />
              <div><strong>{profile?.display_name ?? 'DE RIDE member'}</strong><span>{profile?.email ?? ''}</span></div>
              <button type="button" className="icon-button" onClick={() => setMenuOpen(false)} aria-label={t('Close navigation')}><X size={20} /></button>
            </div>
            <nav>
              {items.map(({ label, href, icon: Icon }) => (
                <Link key={href} href={href} className={isCurrent(href) ? 'active' : ''}><Icon size={18} />{t(label)}</Link>
              ))}
            </nav>
            <button type="button" className="drawer-signout" onClick={() => { void signOut().then(() => router.replace('/')); }}><ArrowLeft size={18} />{t('Sign out')}</button>
          </aside>
        </div>
      )}

      <main className={`workspace-main ${wide ? 'is-wide' : ''}`}>
        <div className="workspace-pagehead">
          <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
          {actions && <div className="workspace-pageactions">{actions}</div>}
        </div>
        {children}
      </main>

      {footer && <div className="workspace-footer">{footer}</div>}
      </div>
      </div>

      <nav className="workspace-bottomnav" aria-label="Primary navigation">
        {items.slice(0, 5).map(({ label, href, icon: Icon }) => (
          <Link key={href} href={href} className={isCurrent(href) ? 'active' : ''} aria-current={isCurrent(href) ? 'page' : undefined}>
            <Icon size={20} /><span>{t(label)}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
