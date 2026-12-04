import {
  Activity, Banknote, Bell, Bike, BusFront, ChartNoAxesColumn, CircleHelp, Compass, Home,
  MapPin, MessageCircle, Package, ScanLine, Settings, ShieldCheck, Smartphone,
  Sparkles, Ticket, Users, Wallet,
} from 'lucide-react';

export type WorkspaceNavItem = { label: string; href: string; icon: typeof Home };

/**
 * One canonical navigation map for every workspace surface. The global rail,
 * the per-page drawer and the mobile dock all read from this file so a user
 * never sees different menus for the same role.
 */
export const workspaceNav: Record<string, WorkspaceNavItem[]> = {
  PASSENGER: [
    { label: 'Explore Parks', href: '/passenger/explore', icon: Compass },
    { label: 'My Tickets', href: '/tickets', icon: Ticket },
    { label: 'Offline Passes', href: '/tickets/offline', icon: Ticket },
    { label: 'Bike & Dispatch', href: '/mobility', icon: Bike },
    { label: 'Amebo AI', href: '/amebo', icon: Sparkles },
    { label: 'Wallet', href: '/wallet', icon: Wallet },
    { label: 'Withdraw', href: '/withdraw', icon: Banknote },
    { label: 'Buy Data', href: '/data', icon: Smartphone },
    { label: 'Messages', href: '/messages', icon: MessageCircle },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Settings', href: '/settings', icon: Settings },
    { label: 'Support', href: '/support', icon: CircleHelp },
  ],
  DRIVER: [
    { label: 'Dashboard', href: '/driver/dashboard', icon: Home },
    { label: 'My Trips', href: '/driver/trips', icon: BusFront },
    { label: 'QR Scanner', href: '/driver/scan', icon: ScanLine },
    { label: 'Trip Chat', href: '/messages', icon: MessageCircle },
    { label: 'Wallet', href: '/wallet', icon: Wallet },
    { label: 'Withdraw', href: '/withdraw', icon: Banknote },
    { label: 'Buy Data', href: '/data', icon: Smartphone },
    { label: 'Amebo AI', href: '/amebo', icon: Sparkles },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Settings', href: '/settings', icon: Settings },
    { label: 'Support', href: '/support', icon: CircleHelp },
  ],
  BIKER: [
    { label: 'Live Radar', href: '/biker/radar', icon: MapPin },
    { label: 'Active Job', href: '/mobility', icon: Bike },
    { label: 'Buy Data', href: '/data', icon: Smartphone },
    { label: 'Amebo AI', href: '/amebo', icon: Sparkles },
    { label: 'Wallet', href: '/wallet', icon: Wallet },
    { label: 'Withdraw', href: '/withdraw', icon: Banknote },
    { label: 'Messages', href: '/messages', icon: MessageCircle },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Settings', href: '/settings', icon: Settings },
    { label: 'Support', href: '/support', icon: CircleHelp },
  ],
  DISPATCH_RIDER: [
    { label: 'Deliveries', href: '/dispatch-rider/deliveries', icon: Package },
    { label: 'Active Job', href: '/mobility', icon: Activity },
    { label: 'Buy Data', href: '/data', icon: Smartphone },
    { label: 'Amebo AI', href: '/amebo', icon: Sparkles },
    { label: 'Wallet', href: '/wallet', icon: Wallet },
    { label: 'Withdraw', href: '/withdraw', icon: Banknote },
    { label: 'Messages', href: '/messages', icon: MessageCircle },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Settings', href: '/settings', icon: Settings },
    { label: 'Support', href: '/support', icon: CircleHelp },
  ],
  DISPATCHER: [
    { label: 'Terminal', href: '/park-operator/terminal', icon: MapPin },
    { label: 'Trip Operations', href: '/driver/trips', icon: BusFront },
    { label: 'QR Scanner', href: '/driver/scan', icon: ScanLine },
    { label: 'Messages', href: '/messages', icon: MessageCircle },
    { label: 'Wallet', href: '/wallet', icon: Wallet },
    { label: 'Withdraw', href: '/withdraw', icon: Banknote },
    { label: 'Buy Data', href: '/data', icon: Smartphone },
    { label: 'Amebo AI', href: '/amebo', icon: Sparkles },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Settings', href: '/settings', icon: Settings },
    { label: 'Support', href: '/support', icon: CircleHelp },
  ],
  PARK_OPERATOR: [
    { label: 'Terminal', href: '/park-operator/terminal', icon: MapPin },
    { label: 'Trip Operations', href: '/driver/trips', icon: BusFront },
    { label: 'QR Scanner', href: '/driver/scan', icon: ScanLine },
    { label: 'Messages', href: '/messages', icon: MessageCircle },
    { label: 'Wallet', href: '/wallet', icon: Wallet },
    { label: 'Withdraw', href: '/withdraw', icon: Banknote },
    { label: 'Buy Data', href: '/data', icon: Smartphone },
    { label: 'Amebo AI', href: '/amebo', icon: Sparkles },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Settings', href: '/settings', icon: Settings },
    { label: 'Support', href: '/support', icon: CircleHelp },
  ],
  ADMIN: [
    { label: 'Overview', href: '/admin', icon: ChartNoAxesColumn },
    { label: 'Command Map', href: '/admin/command-map', icon: MapPin },
    { label: 'Escalations', href: '/admin/escalations', icon: ShieldCheck },
    { label: 'Role Requests', href: '/admin/roles', icon: Users },
    { label: 'Support', href: '/admin/support', icon: CircleHelp },
    { label: 'Disputes', href: '/admin/disputes', icon: Activity },
    { label: 'Withdrawal Approvals', href: '/admin/withdrawals', icon: Banknote },
    { label: 'Audit Activity', href: '/transactions', icon: ChartNoAxesColumn },
    { label: 'Wallet', href: '/wallet', icon: Wallet },
    { label: 'Withdraw', href: '/withdraw', icon: Banknote },
    { label: 'Notifications', href: '/notifications', icon: Bell },
    { label: 'Settings', href: '/settings', icon: Settings },
  ],
};

/** Canonical post-login destination for each role. */
export const roleDestinations: Record<string, string> = {
  PASSENGER: '/passenger/explore',
  DRIVER: '/driver/dashboard',
  DISPATCHER: '/park-operator/terminal',
  PARK_OPERATOR: '/park-operator/terminal',
  BIKER: '/biker/radar',
  DISPATCH_RIDER: '/dispatch-rider/deliveries',
  ADMIN: '/admin/command-map',
};

export function destinationForRole(role?: string | null): string {
  return (role && roleDestinations[role]) || '/passenger/explore';
}

export const fallbackNav: WorkspaceNavItem[] = [
  { label: 'Home', href: '/', icon: Home },
  { label: 'Tickets', href: '/tickets', icon: Ticket },
  { label: 'Amebo', href: '/amebo', icon: Sparkles },
  { label: 'Settings', href: '/settings', icon: Settings },
];

export function navForRole(role?: string | null): WorkspaceNavItem[] {
  if (!role) return fallbackNav;
  return workspaceNav[role] ?? fallbackNav;
}
