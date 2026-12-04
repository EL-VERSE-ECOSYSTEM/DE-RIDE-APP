'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Bell, BellRing, CheckCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { ApiError, apiGet, apiPatch, apiPost, apiDelete } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type Notice = { id: string; category: string; title: string; body: string; action_url?: string | null; read_at?: string | null; created_at: string };
const FILTERS = ['ALL', 'TRIP', 'WALLET', 'KYC', 'SAFETY', 'SUPPORT'];
const SUBSCRIPTION_ID_KEY = 'deride_push_subscription_id';

function decodeKey(key: string): ArrayBuffer {
  const value = key.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(value + '='.repeat((4 - value.length % 4) % 4));
  const bytes = Uint8Array.from(raw, (char) => char.charCodeAt(0));
  const buffer = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buffer).set(bytes);
  return buffer;
}

export default function NotificationsPage() {
  const { t } = useLanguage();
  const [items, setItems] = useState<Notice[]>([]);
  const [filter, setFilter] = useState('ALL');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [pushEnabled, setPushEnabled] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await apiGet<{ notifications: Notice[] }>('/notifications');
      setItems(data.notifications ?? []);
      setError('');
    } catch (error) {
      setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : t('Notifications') + ' unavailable.');
    }
  }, [t]);

  useEffect(() => {
    void load();
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      navigator.serviceWorker.ready
        .then((registration) => registration.pushManager.getSubscription())
        .then((subscription) => setPushEnabled(Boolean(subscription)))
        .catch(() => undefined);
    }
  }, [load]);

  const filtered = useMemo(() => items.filter((item) => filter === 'ALL' || item.category === filter), [items, filter]);
  const unread = items.filter((item) => !item.read_at).length;

  async function markOne(item: Notice) {
    if (item.read_at) return;
    try {
      await apiPatch(`/notifications/${encodeURIComponent(item.id)}/read`, {});
      setItems((current) => current.map((row) => row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row));
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Notification could not be updated.');
    }
  }

  async function markAll() {
    setBusy(true);
    try {
      await apiPost('/notifications/read-all');
      const now = new Date().toISOString();
      setItems((current) => current.map((row) => ({ ...row, read_at: row.read_at ?? now })));
      setMessage('All notifications marked as read.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Notifications could not be updated.');
    } finally { setBusy(false); }
  }

  async function togglePush() {
    setBusy(true); setError(''); setMessage('');
    try {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Push notifications are not supported in this browser.');
      const registration = await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        const storedID = window.localStorage.getItem(SUBSCRIPTION_ID_KEY);
        await existing.unsubscribe().catch(() => undefined);
        if (storedID) await apiDelete(`/push-subscriptions/${encodeURIComponent(storedID)}`).catch(() => undefined);
        window.localStorage.removeItem(SUBSCRIPTION_ID_KEY);
        setPushEnabled(false);
        setMessage('Push notifications turned off for this device.');
        return;
      }
      const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!key) throw new Error('Push notifications are not configured for this deployment.');
      if (Notification.permission !== 'granted') {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') throw new Error('Allow notifications in browser settings to continue.');
      }
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: decodeKey(key) });
      const json = subscription.toJSON();
      const result = await apiPost<{ id: string }>('/push-subscriptions', {
        endpoint: json.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth, user_agent: navigator.userAgent,
      });
      if (result.id) window.localStorage.setItem(SUBSCRIPTION_ID_KEY, result.id);
      setPushEnabled(true);
      setMessage('Push notifications are enabled for this device.');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Push notification setting could not be saved.');
    } finally { setBusy(false); }
  }

  return (
    <WorkspaceShell title={t('Notifications')} subtitle={`${unread} unread · trip, wallet, verification and safety updates`} role={undefined}
      actions={<>
        <button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={14} /> {t('Refresh')}</button>
        <button type="button" className="button-primary" disabled={busy || !unread} onClick={() => void markAll()}><CheckCheck size={15} /> Mark all read</button>
      </>}>
      {error && <p className="inline-error" role="alert">{error}</p>}
      {message && <p className="inline-success" role="status"><ShieldCheck size={14} /> {message}</p>}
      <section className="surface-card notification-push-bar">
        <span className="notification-push-icon"><BellRing size={18} /></span>
        <div><b>{pushEnabled ? 'Push notifications are on' : 'Get alerts even when the app is closed'}</b><small>Wallet credits, KYC decisions and trip safety alerts are delivered to this device when supported.</small></div>
        <button type="button" className={pushEnabled ? 'button-secondary' : 'button-primary'} disabled={busy} onClick={() => void togglePush()}>{busy ? 'Updating…' : pushEnabled ? 'Turn off' : 'Enable push'}</button>
      </section>
      <div className="support-actions-bar" style={{ marginTop: 14 }}>
        <div className="ticket-filters">{FILTERS.map((key) => <button type="button" key={key} className={filter === key ? 'is-active' : ''} onClick={() => setFilter(key)}>{key.toLowerCase()}</button>)}</div>
        <span>{filtered.length} notice{filtered.length === 1 ? '' : 's'}</span>
      </div>
      <div className="notification-list">
        {filtered.length === 0 ? <div className="empty-state">No notifications in this category yet.</div> : filtered.map((item) => (
          <article className={`notification-card${item.read_at ? '' : ' is-unread'}`} key={item.id}>
            <span className="notification-card-icon"><Bell size={17} /></span>
            <div className="notification-card-body">
              <div><b>{item.title}</b><span className="badge">{item.category.toLowerCase()}</span></div>
              <p>{item.body}</p>
              <small>{new Date(item.created_at).toLocaleString('en-NG')}</small>
              <div className="console-actions" style={{ marginTop: 8 }}>
                {item.action_url && <Link className="button-secondary" href={item.action_url}>Open</Link>}
                {!item.read_at && <button type="button" className="button-secondary" onClick={() => void markOne(item)}>Mark as read</button>}
              </div>
            </div>
          </article>
        ))}
      </div>
    </WorkspaceShell>
  );
}
