'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bot, RefreshCw, Send, Sparkles, Volume2, Wallet } from 'lucide-react';
import { AccountProfile, AIConnection, apiGet, apiPost, checkAIConnection } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import type { Language } from '@/lib/translations';
import { speakText } from '@/components/language-controls';
import { WorkspaceShell } from '@/components/workspace-shell';

type Subscription = { plan_id: string; name: string; status: string } | null;
type ChatResult = { reply: string; tokens_remaining_free: number; tokens_remaining_purchased: number; free_expires_at: string | null; token_cost: number };
const packs = [
  { id: 'PACK_23', tokens: 23, price: 4200 },
  { id: 'PACK_50', tokens: 50, price: 6700 },
  { id: 'PACK_75', tokens: 75, price: 8000 },
  { id: 'PACK_100', tokens: 100, price: 10200 },
] as const;
const dailyGrants: Record<string, number> = { swift_pass: 25, executive_club: 40, pro_5k: 35, sovereign_60k: 50, passenger_lifetime: 50 };
const money = (n: number) => new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(n);

export default function AmeboPage() {
  const { language } = useLanguage();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [subscription, setSubscription] = useState<Subscription>(null);
  const [message, setMessage] = useState('');
  const [reply, setReply] = useState<ChatResult | null>(null);
  const [replyLanguage, setReplyLanguage] = useState<Language>(language === 'YO' || language === 'HA' || language === 'IG' || language === 'PCM' ? language : 'PCM');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'WALLET' | 'PAYSTACK'>('WALLET');
  const [ai, setAI] = useState<AIConnection | null>(null);

  useEffect(() => {
    let alive = true;
    void checkAIConnection().then((result) => { if (alive) setAI(result); });
    return () => { alive = false; };
  }, []);

  const load = useCallback(async () => {
    try {
      const [me, sub] = await Promise.all([apiGet<AccountProfile>('/me'), apiGet<{ subscription: Subscription }>('/subscriptions')]);
      setProfile(me);
      setSubscription(sub.subscription ?? null);
      setError('');
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Amebo balances could not be loaded.');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const dailyGrant = useMemo(() => (subscription?.plan_id ? dailyGrants[subscription.plan_id] ?? 10 : 10), [subscription]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (!message.trim() || busy) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiPost<ChatResult>('/amebo/chat', { message: message.trim(), mode: 'TEXT', language: replyLanguage });
      setReply(result);
      setMessage('');
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Amebo could not answer right now.');
    } finally {
      setBusy(false);
    }
  }

  async function buy(id: string, tokens: number) {
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiPost<{ authorization_url?: string; status: string }>('/amebo/tokens/buy', { pack_id: id, payment_method: paymentMethod }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      if (result.authorization_url) {
        setNotice('Paystack checkout opened in a secure window. Your tokens arrive after payment settles.');
        window.open(result.authorization_url, '_blank', 'noopener,noreferrer');
      } else {
        setNotice(`${tokens} rollover tokens were added to your balance.`);
        await load();
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Token purchase failed.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspaceShell title="Amebo AI companion" subtitle="Road gist, travel answers and Nigerian stories in five languages." backHref="/dashboard" role={profile?.active_role}>
      {error && <p className="inline-error" role="alert">{error}{/TOKENS|WALLET_BALANCE/.test(error) && <><br /><Link href="/wallet" style={{ color: '#9fe8e2' }}>Fund your wallet</Link></>}</p>}
      {notice && <p className="inline-success" role="status">{notice}</p>}

      <div className="stat-grid">
        <article className="stat-card"><span>Daily free tokens</span><strong>{profile?.amebo_free_tokens ?? '—'} / {dailyGrant}</strong><small>{profile?.amebo_free_expires_at ? `Resets ${new Date(profile.amebo_free_expires_at).toLocaleTimeString('en-NG', { hour: '2-digit', minute: '2-digit' })} WAT` : 'Resets at 11:59 PM WAT'}</small></article>
        <article className="stat-card"><span>Purchased rollover</span><strong>{profile?.amebo_purchased_tokens ?? 0}</strong><small>Used after daily free tokens</small></article>
        <article className="stat-card"><span>Active plan</span><strong style={{ fontSize: 14 }}>{subscription?.name ?? 'Free'}</strong><small>{subscription?.status ?? 'No paid plan'}</small></article>
        <article className="stat-card"><span>Voice mode</span><strong style={{ fontSize: 14, color: '#f5c46c' }}>Not enabled</strong><small>Amebo accepts text in this backend</small></article>
        <article className="stat-card">
          <span>AI service</span>
          <strong style={{ fontSize: 14, color: ai === null ? undefined : ai.online ? '#69d3a9' : '#ff9f96' }}>
            {ai === null ? 'Checking…' : ai.online ? 'Online' : 'Unavailable'}
          </strong>
          <small>{ai === null ? 'Connecting to the Amebo service' : ai.online ? (ai.providerConfigured === false ? 'Service reachable · model key missing' : 'Live Amebo provider connected') : 'Replies may be temporarily unavailable'}</small>
        </article>
      </div>

      <div className="split-view" style={{ marginTop: 16 }}>
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">CHAT WITH AMEBO</span><h2>Ask anything</h2><p>Each message costs one token. Free daily tokens are spent before purchased rollover tokens.</p></div><button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh balance</button></div>
          <label className="field" style={{ marginTop: 14 }}><span>Reply language</span><select value={replyLanguage} onChange={(event) => setReplyLanguage(event.target.value as Language)}><option value="PCM">Nigerian Pidgin</option><option value="EN">English</option><option value="YO">Yorùbá</option><option value="HA">Hausa</option><option value="IG">Igbo</option></select></label>
          <form style={{ display: 'grid', gap: 10, marginTop: 12 }} onSubmit={(event) => void send(event)}>
            <label className="field"><span>Your message</span><textarea required maxLength={4000} rows={5} value={message} placeholder="Ask Amebo for route advice, road gist or a quick story…" onChange={(event) => setMessage(event.target.value)} /></label>
            <button type="submit" className="button-primary" disabled={busy || !message.trim()}>{busy ? 'Asking Amebo…' : <><Send size={15} /> Send · 1 token</>}</button>
          </form>
          {reply && (
            <article className="amebo-reply" style={{ marginTop: 14 }}>
              <span><Bot size={13} /> Amebo replied</span>
              <p>{reply.reply}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <button type="button" className="button-secondary" onClick={() => speakText(reply.reply, replyLanguage)}><Volume2 size={14} /> Read aloud</button>
                <small style={{ color: '#7f959c' }}>{reply.tokens_remaining_free} free · {reply.tokens_remaining_purchased} rollover remaining</small>
              </div>
            </article>
          )}
          <p style={{ marginTop: 12, color: '#7f959c', fontSize: 9, lineHeight: 1.6 }}>Amebo replies are generated live and are not kept as a server-side chat history. Copy anything you want to keep. Voice input and audio billing are not exposed by the current API.</p>
        </section>

        <aside className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">ROLLOVER TOKENS</span><h2>Top up</h2><p>Purchased tokens never expire and are used after your daily grant.</p></div></div>
          <div className="network-pills" style={{ marginTop: 12 }}>
            <button type="button" className={paymentMethod === 'WALLET' ? 'is-active' : ''} onClick={() => setPaymentMethod('WALLET')}><Wallet size={14} /> Wallet</button>
            <button type="button" className={paymentMethod === 'PAYSTACK' ? 'is-active' : ''} onClick={() => setPaymentMethod('PAYSTACK')}>Paystack</button>
          </div>
          <div className="token-grid" style={{ marginTop: 14 }}>
            {packs.map((pack) => (
              <article className="token-card" key={pack.id}>
                <span className="eyebrow">{pack.id.replace('PACK_', '')} TOKENS</span>
                <strong>{pack.tokens}</strong>
                <small>{money(pack.price)} · one-time purchase</small>
                <button type="button" className="button-secondary" disabled={busy} onClick={() => void buy(pack.id, pack.tokens)}>Buy with {paymentMethod} <ArrowRight size={14} /></button>
              </article>
            ))}
          </div>
          <Link className="button-secondary" style={{ marginTop: 14 }} href="/wallet">Check wallet balance <ArrowRight size={14} /></Link>
        </aside>
      </div>
    </WorkspaceShell>
  );
}
