'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity, ArrowUpRight, Bell, Bike, BusFront, CircleHelp, Clock3, Compass, Home,
  MapPin, MessageCircle, Package, RefreshCw, ScanLine, Settings, ShieldCheck,
  Smartphone, Sparkles, Ticket, Users, Wallet,
} from 'lucide-react';
import { AccountProfile, ApiError, apiGet } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';
import { RiderModeSwitcher } from '@/components/rider-mode-switcher';
import { destinationForRole } from '@/lib/workspace-nav';

type LinkItem = { label: string; href: string; note: string; icon: typeof Home };
type RoleConfig = { title: string; subtitle: string; icon: typeof Home; links: LinkItem[] };

export const roleConfig: Record<string, RoleConfig> = {
  PASSENGER: {
    title: 'Passenger workspace', subtitle: 'Your journeys, tickets and travel tools in one place.', icon: Compass,
    links: [
      { label: 'Explore Parks', href: '/passenger/explore', note: 'Live parks and available seats', icon: MapPin },
      { label: 'My Tickets', href: '/tickets', note: 'Boarding passes and manual backup codes', icon: Ticket },
      { label: 'Bike & Dispatch', href: '/mobility', note: 'Request a ride or send a parcel', icon: Bike },
      { label: 'Buy Data', href: '/data', note: 'MTN, Airtel, Glo and 9mobile bundles', icon: Smartphone },
      { label: 'Amebo AI', href: '/amebo', note: 'Travel answers in five languages', icon: Sparkles },
      { label: 'Support', href: '/support', note: 'Get help with a booking or account', icon: CircleHelp },
    ],
  },
  DRIVER: {
    title: 'Driver workspace', subtitle: 'Create trips, scan boarding passes and stay on schedule.', icon: BusFront,
    links: [
      { label: 'My Trips', href: '/driver/trips', note: 'Publish and manage your trips', icon: BusFront },
      { label: 'QR Scanner', href: '/driver/scan', note: 'Verify signed QR and manual codes', icon: ScanLine },
      { label: 'Trip Chat', href: '/messages', note: 'Coordinate with passengers and operators', icon: MessageCircle },
      { label: 'Buy Data', href: '/data', note: 'Purchase a bundle with your wallet', icon: Smartphone },
      { label: 'Amebo AI', href: '/amebo', note: 'Travel chat and token packs', icon: Sparkles },
      { label: 'Support', href: '/support', note: 'Contact the DE RIDE team', icon: CircleHelp },
    ],
  },
  BIKER: {
    title: 'Biker radar', subtitle: 'Accept nearby ride requests and keep your profile ready.', icon: Bike,
    links: [
      { label: 'Live Radar', href: '/biker/radar', note: 'Open ride requests assigned to bikers', icon: Bike },
      { label: 'Active Job', href: '/mobility', note: 'Track an accepted ride', icon: Activity },
      { label: 'Buy Data', href: '/data', note: 'Purchase a bundle with your wallet', icon: Smartphone },
      { label: 'Amebo AI', href: '/amebo', note: 'Travel chat and token packs', icon: Sparkles },
      { label: 'Support', href: '/support', note: 'Contact the DE RIDE team', icon: CircleHelp },
    ],
  },
  DISPATCH_RIDER: {
    title: 'Dispatch rider desk', subtitle: 'Manage parcel pickups and receiver-confirmed deliveries.', icon: Package,
    links: [
      { label: 'Deliveries', href: '/dispatch-rider/deliveries', note: 'Available parcel jobs', icon: Package },
      { label: 'Active Job', href: '/mobility', note: 'Track an accepted delivery', icon: Activity },
      { label: 'Buy Data', href: '/data', note: 'Purchase a bundle with your wallet', icon: Smartphone },
      { label: 'Amebo AI', href: '/amebo', note: 'Travel chat and token packs', icon: Sparkles },
      { label: 'Support', href: '/support', note: 'Contact the DE RIDE team', icon: CircleHelp },
    ],
  },
  DISPATCHER: {
    title: 'Dispatcher desk', subtitle: 'Coordinate terminal trips and assignments.', icon: BusFront,
    links: [
      { label: 'Terminal', href: '/park-operator/terminal', note: 'Open your assigned terminal', icon: MapPin },
      { label: 'Trip Operations', href: '/driver/trips', note: 'Manage trip lifecycle', icon: BusFront },
      { label: 'QR Scanner', href: '/driver/scan', note: 'Verify boarding passes', icon: ScanLine },
      { label: 'Support', href: '/support', note: 'Operations help desk', icon: CircleHelp },
    ],
  },
  PARK_OPERATOR: {
    title: 'Park operator desk', subtitle: 'Keep your terminal running and trips on time.', icon: MapPin,
    links: [
      { label: 'Terminal', href: '/park-operator/terminal', note: 'Open your terminal board', icon: MapPin },
      { label: 'Trip Operations', href: '/driver/trips', note: 'Manage trip lifecycle', icon: BusFront },
      { label: 'QR Scanner', href: '/driver/scan', note: 'Verify boarding passes', icon: ScanLine },
      { label: 'Support', href: '/support', note: 'Operations help desk', icon: CircleHelp },
    ],
  },
  ADMIN: {
    title: 'Admin command centre', subtitle: 'Live operations, verification queues and critical reports.', icon: ShieldCheck,
    links: [
      { label: 'Command Map', href: '/admin/command-map', note: 'Nationwide live trip map', icon: MapPin },
      { label: 'Role Requests', href: '/admin/roles', note: 'Approve operational access and KYC', icon: Users },
      { label: 'Support', href: '/admin/support', note: 'Customer case queue', icon: CircleHelp },
      { label: 'Disputes', href: '/admin/disputes', note: 'Review filed disputes', icon: Activity },
      { label: 'Escalations', href: '/admin/escalations', note: 'Urgent safety reports', icon: ShieldCheck },
      { label: 'Audit Activity', href: '/transactions', note: 'Signed ledger and receipts', icon: Clock3 },
    ],
  },
};

const money = (value: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);

type Counts = Record<string, number>;

/** A production role console backed by real account and operational endpoints. */
export function RoleConsole({ requiredRole, variant }: { requiredRole?: string; variant?: 'admin' | 'driver' | 'rider' }) {
  const { t } = useLanguage();
  const router = useRouter();
  const pathname = usePathname();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [counts, setCounts] = useState<Counts>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    void reloadKey; // Re-run when the user requests a refresh.
    setLoading(true);
    try {
      const me = await apiGet<AccountProfile>('/me');
      setProfile(me);
      const role = me.active_role;
      if (requiredRole && role !== requiredRole && !me.roles.includes(requiredRole)) {
        router.replace(destinationForRole(role));
        return;
      }
      const probes: Record<string, Promise<{ length: number }>> = {};
      if (role === 'ADMIN') {
        probes.live = apiGet<{ trips: unknown[] }>('/admin/live-trips').then((d) => ({ length: d.trips?.length ?? 0 }));
        probes.kyc = apiGet<{ items?: unknown[]; registrations?: unknown[] }>('/admin/kyc/queue').then((d) => ({ length: d.items?.length ?? d.registrations?.length ?? 0 }));
        probes.requests = apiGet<{ requests: unknown[] }>('/admin/role-requests').then((d) => ({ length: d.requests?.length ?? 0 }));
        probes.cases = apiGet<{ cases: unknown[] }>('/admin/support/cases').then((d) => ({ length: d.cases?.length ?? 0 }));
        probes.escalations = apiGet<{ escalations: unknown[] }>('/admin/escalations').then((d) => ({ length: d.escalations?.length ?? 0 }));
        probes.disputes = apiGet<{ disputes: unknown[] }>('/admin/disputes').then((d) => ({ length: d.disputes?.length ?? 0 }));
      } else if (role === 'DRIVER' || role === 'DISPATCHER' || role === 'PARK_OPERATOR') {
        probes.trips = apiGet<{ trips: unknown[] }>('/my-trips').then((d) => ({ length: d.trips?.length ?? 0 }));
      } else if (role === 'PASSENGER') {
        probes.tickets = apiGet<{ tickets: unknown[] }>('/my-tickets').then((d) => ({ length: d.tickets?.length ?? 0 }));
      } else {
        probes.jobs = apiGet<{ jobs: unknown[] }>('/rider/jobs').then((d) => ({ length: d.jobs?.length ?? 0 }));
      }
      const entries = await Promise.allSettled(Object.entries(probes).map(([key, promise]) => promise.then((value) => [key, value.length] as const)));
      const next: Counts = {};
      for (const entry of entries) if (entry.status === 'fulfilled') next[entry.value[0]] = entry.value[1];
      setCounts(next);
      setError('');
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        router.replace(`/auth/login?next=${encodeURIComponent(pathname)}`);
        return;
      }
      setError(error instanceof Error ? error.message : 'We could not load your workspace.');
    } finally {
      setLoading(false);
    }
  }, [pathname, requiredRole, router, reloadKey]);

  useEffect(() => { void load(); }, [load]);

  const role = profile?.active_role ?? requiredRole ?? 'PASSENGER';
  const config = variant === 'admin' ? roleConfig.ADMIN : roleConfig[role] ?? roleConfig.PASSENGER;
  const Icon = config.icon;
  const stats: Array<[string, string | number, string]> = useMemo(() => {
    if (role === 'ADMIN') return [
      ['Live trips', counts.live ?? '—', 'Nationwide'],
      ['KYC queue', counts.kyc ?? '—', 'Pending review'],
      ['Role requests', counts.requests ?? '—', 'Awaiting decision'],
      ['Open cases', counts.cases ?? '—', 'Support desk'],
      ['Escalations', counts.escalations ?? '—', 'Safety reports'],
      ['Disputes', counts.disputes ?? '—', 'Under review'],
    ];
    if (role === 'DRIVER' || role === 'DISPATCHER' || role === 'PARK_OPERATOR') return [
      ['Wallet balance', profile ? money(profile.wallet_balance_ngn) : '—', 'Available funds'],
      ['My trips', counts.trips ?? '—', 'Assigned trips'],
      ['Account role', role.replaceAll('_', ' '), profile?.email_verified ? 'Email verified' : 'Verify email'],
    ];
    if (role === 'BIKER' || role === 'DISPATCH_RIDER') return [
      ['Wallet balance', profile ? money(profile.wallet_balance_ngn) : '—', 'Available funds'],
      ['Jobs in view', counts.jobs ?? '—', 'Open and assigned'],
      ['Account role', role.replaceAll('_', ' '), profile?.email_verified ? 'Email verified' : 'Verify email'],
    ];
    return [
      ['Wallet balance', profile ? money(profile.wallet_balance_ngn) : '—', 'Available funds'],
      ['My tickets', counts.tickets ?? '—', 'Boarding passes'],
      ['Amebo tokens', profile ? (profile.amebo_free_tokens + profile.amebo_purchased_tokens) : '—', `${profile?.amebo_free_tokens ?? 0} daily · ${profile?.amebo_purchased_tokens ?? 0} purchased`],
    ];
  }, [counts, profile, role]);

  return (
    <WorkspaceShell
      title={t(config.title)}
      subtitle={t(config.subtitle)}
      role={role}
      actions={<button type="button" className="button-secondary" onClick={() => setReloadKey((value) => value + 1)}><RefreshCw size={14} /> {t('Refresh')}</button>}
    >
      {loading && <div className="empty-state">Preparing your workspace…</div>}
      {error && <p className="inline-error" role="alert">{error}</p>}
      {profile && <>
        <section className="surface-card console-welcome">
          <div>
            <span className="eyebrow"><Icon size={14} /> {t('Welcome back')}</span>
            <h2>{profile.display_name || profile.email.split('@')[0]}</h2>
            <p>{t(config.subtitle)}</p>
          </div>
          <span className="badge badge--ok">{profile.email_verified ? 'Verified account' : 'Email verification pending'}</span>
        </section>
        <div className="stat-grid" style={{ marginTop: 14 }}>
          {stats.map(([label, value, note]) => (
            <article className="stat-card" key={label}><span>{t(label)}</span><strong>{value}</strong><small>{note}</small></article>
          ))}
        </div>
        <div className="console-grid">
          <section className="surface-card">
            <div className="workspace-pagehead"><div><span className="eyebrow">QUICK ACCESS</span><h2>{t('Operational desks')}</h2></div><ArrowUpRight size={18} /></div>
            <div className="console-shortcuts">
              {config.links.map(({ label, href, note, icon: LinkIcon }) => (
                <Link key={href} href={href} className="console-shortcut">
                  <span className="console-shortcut-icon"><LinkIcon size={18} /></span>
                  <span><b>{t(label)}</b><small>{note}</small></span>
                  <ArrowUpRight size={15} />
                </Link>
              ))}
            </div>
          </section>
          <section className="surface-card">
            <div className="workspace-pagehead"><div><span className="eyebrow">ACCOUNT HEALTH</span><h2>Security &amp; verification</h2></div><ShieldCheck size={18} /></div>
            <div className="console-check"><span className="badge badge--ok"><ShieldCheck size={13} /></span><div><b>Session management</b><small>Access tokens rotate automatically</small></div><strong>ACTIVE</strong></div>
            <div className="console-check"><span className={`badge ${profile.email_verified ? 'badge--ok' : 'badge--warn'}`}><Bell size={13} /></span><div><b>Email verification</b><small>{profile.email_verified ? 'Your email is confirmed' : 'Confirm your email for account services'}</small></div><strong>{profile.email_verified ? 'DONE' : 'PENDING'}</strong></div>
            <div className="console-check"><span className={`badge ${profile.gps_opt_in ? 'badge--ok' : ''}`}><MapPin size={13} /></span><div><b>Location sharing</b><small>Optional during supported trips</small></div><strong>{profile.gps_opt_in ? 'ON' : 'OFF'}</strong></div>
            <div className="console-actions" style={{ marginTop: 14 }}>
              <Link className="button-secondary" href="/notifications"><Bell size={14} /> {t('Notifications')}</Link>
              <Link className="button-secondary" href="/wallet"><Wallet size={14} /> {t('Wallet')}</Link>
              <Link className="button-secondary" href="/settings"><Settings size={14} /> {t('Settings')}</Link>
            </div>
            {(role === 'BIKER' || role === 'DISPATCH_RIDER') && profile.biker_approved && profile.dispatch_approved && (
              <div className="console-mode"><span className="eyebrow">DUAL RIDER PROFILE</span><RiderModeSwitcher target={role === 'BIKER' ? 'DISPATCH_RIDER' : 'BIKER'} /></div>
            )}
          </section>
        </div>
      </>}
    </WorkspaceShell>
  );
}
