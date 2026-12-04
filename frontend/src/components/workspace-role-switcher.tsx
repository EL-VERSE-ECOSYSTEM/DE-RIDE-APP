'use client';

import { useState } from 'react';
import { ArrowLeftRight, LoaderCircle, TriangleAlert } from 'lucide-react';
import { apiRequest, saveSession } from '@/lib/api-client';
import { friendlyError } from '@/lib/error-messages';
import { useLanguage } from '@/components/language-provider';

const roleLabels: Record<string, string> = {
  PASSENGER: 'Passenger', DRIVER: 'Bus driver', BIKER: 'Biker', DISPATCH_RIDER: 'Dispatch rider',
  DISPATCHER: 'Dispatcher', PARK_OPERATOR: 'Park operator', ADMIN: 'DE RIDE Admin',
};
const roleRoutes: Record<string, string> = {
  PASSENGER: '/passenger/explore', DRIVER: '/driver/dashboard', BIKER: '/biker/radar',
  DISPATCH_RIDER: '/dispatch-rider/deliveries', DISPATCHER: '/park-operator/terminal',
  PARK_OPERATOR: '/park-operator/terminal', ADMIN: '/admin/command-map',
};

export function WorkspaceRoleSwitcher({ roles, activeRole, compact = false }: {
  roles: string[];
  activeRole: string;
  compact?: boolean;
}) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const available = roles.filter((role) => roleRoutes[role]);
  if (available.length < 2) return null;

  async function change(role: string) {
    if (role === activeRole) return;
    setBusy(true); setError('');
    try {
      const response = await apiRequest('/users/active-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(friendlyError(data.error ?? data.message, 'Workspace switch was not accepted.'));
      saveSession(data);
      location.assign(roleRoutes[role]);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Workspace switch failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`workspace-role-switcher${compact ? ' is-compact' : ''}`}>
      <label>
        <ArrowLeftRight size={15} aria-hidden="true" />
        {!compact && <span>{t('Switch workspace')}</span>}
        <select aria-label={t('Switch workspace')} value={activeRole} disabled={busy} onChange={(event) => void change(event.target.value)}>
          {available.map((role) => <option key={role} value={role}>{t(roleLabels[role])}</option>)}
        </select>
        {busy && <LoaderCircle className="spin" size={15} />}
      </label>
      {error && <small role="alert"><TriangleAlert size={13} />{error}</small>}
    </div>
  );
}
