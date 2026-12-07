'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bot, Mic, RefreshCw, Send, Square, Volume2, Wallet } from 'lucide-react';
import { AccountProfile, AIConnection, AI_REQUEST_TIMEOUT_MS, apiGet, apiPost, apiPostForm, checkAIConnection } from '@/lib/api-client';
import { useLanguage } from '@/components/language-provider';
import type { Language } from '@/lib/translations';
import { speakText } from '@/components/language-controls';
import { WorkspaceShell } from '@/components/workspace-shell';

type Subscription = { plan_id: string; name: string; status: string } | null;
type ChatResult = { reply: string; transcription?: string; tokens_remaining_free: number; tokens_remaining_purchased: number; free_expires_at: string | null; token_cost: number };
const maxVoiceBytes = 5 * 1024 * 1024;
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
  const [aiChecking, setAIChecking] = useState(true);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [recording, setRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void checkAIConnection().then((result) => {
      if (alive) {
        setAI(result);
        setAIChecking(false);
      }
    });
    return () => { alive = false; };
  }, []);

  async function recheckAI() {
    setAIChecking(true);
    setAI(null);
    const result = await checkAIConnection();
    setAI(result);
    setAIChecking(false);
  }

  useEffect(() => {
    setVoiceSupported(typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia) && typeof MediaRecorder !== 'undefined');
    return () => {
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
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
    if (!message.trim() || busy || recording) return;
    setBusy(true); setError(''); setNotice('');
    try {
      const result = await apiPost<ChatResult>('/amebo/chat', { message: message.trim(), mode: 'TEXT', language: replyLanguage }, {}, AI_REQUEST_TIMEOUT_MS);
      setReply(result);
      setAI({ online: true, providerConfigured: true });
      setMessage('');
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Amebo could not answer right now.');
    } finally {
      setBusy(false);
    }
  }

  async function sendVoice(audio: Blob) {
    if (busy) return;
    if (!audio.size || audio.size > maxVoiceBytes) {
      setError(audio.size > maxVoiceBytes ? 'That recording is too large. Keep it under 5 MB and try again.' : 'We couldn’t read that recording. Record a new message and try again.');
      return;
    }
    setBusy(true); setError(''); setNotice('');
    try {
      const form = new FormData();
      form.set('audio', audio, 'amebo-voice');
      form.set('language', replyLanguage);
      setReply(await apiPostForm<ChatResult>('/amebo/voice', form, {}, AI_REQUEST_TIMEOUT_MS));
      setAI({ online: true, providerConfigured: true });
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Amebo could not process that recording.');
    } finally {
      setBusy(false);
    }
  }

  async function startVoice() {
    if (busy || recording || !voiceSupported) return;
    setError(''); setNotice('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      audioChunksRef.current = [];
      discardRecordingRef.current = false;
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4']
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        audioChunksRef.current.push(event.data);
        const totalBytes = audioChunksRef.current.reduce((total, chunk) => total + chunk.size, 0);
        if (totalBytes > maxVoiceBytes) {
          discardRecordingRef.current = true;
          setError('That recording is too large. Keep it under 5 MB and try again.');
          if (recorder.state !== 'inactive') recorder.stop();
        }
      };
      recorder.onerror = () => {
        discardRecordingRef.current = true;
        setError('Microphone recording failed. Check permission and try again.');
        if (recorder.state !== 'inactive') recorder.stop();
      };
      recorder.onstop = () => {
        setRecording(false);
        recorderRef.current = null;
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        const discard = discardRecordingRef.current;
        discardRecordingRef.current = false;
        const audio = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        audioChunksRef.current = [];
        if (!discard && audio.size) void sendVoice(audio);
        else if (!discard) setError('We couldn’t read that recording. Record a new message and try again.');
      };
      recorder.start(1000);
      setRecording(true);
    } catch {
      recorderRef.current = null;
      audioChunksRef.current = [];
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError('Microphone access is unavailable. Allow microphone permission and try again.');
    }
  }

  function stopVoice() {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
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
        <article className="stat-card"><span>Voice requests</span><strong style={{ fontSize: 14, color: '#69d3a9' }}>2 tokens</strong><small>Browser microphone permission required</small></article>
        <article className="stat-card">
          <span>AI service</span>
          <strong style={{ fontSize: 14, color: ai === null ? undefined : ai.online ? '#69d3a9' : '#ff9f96' }}>
            {ai === null ? 'Checking…' : ai.online ? 'Online' : 'Unavailable'}
          </strong>
          <small>{ai === null ? 'Connecting to the Amebo service; startup may take a moment' : ai.online ? (ai.providerConfigured === false ? 'Service reachable · model key missing' : ai.providerConfigured ? 'Amebo provider is ready' : 'Service reachable · provider status unknown') : 'Replies may be temporarily unavailable'}</small>
          <button type="button" className="amebo-connection-retry" onClick={() => void recheckAI()} disabled={aiChecking}>
            <RefreshCw size={12} /> {aiChecking ? 'Checking…' : 'Check connection'}
          </button>
        </article>
      </div>

      <div className="split-view" style={{ marginTop: 16 }}>
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">CHAT WITH AMEBO</span><h2>Ask anything</h2><p>Text costs 1 token; voice costs 2. Free daily tokens are used before purchased rollover tokens.</p></div><button type="button" className="button-secondary" onClick={() => void load()}><RefreshCw size={15} /> Refresh balance</button></div>
          <label className="field" style={{ marginTop: 14 }}><span>Reply language</span><select value={replyLanguage} onChange={(event) => setReplyLanguage(event.target.value as Language)}><option value="PCM">Nigerian Pidgin</option><option value="EN">English</option><option value="YO">Yorùbá</option><option value="HA">Hausa</option><option value="IG">Igbo</option></select></label>
          <form style={{ display: 'grid', gap: 10, marginTop: 12 }} onSubmit={(event) => void send(event)}>
            <label className="field"><span>Your message</span><textarea required maxLength={4000} rows={5} value={message} placeholder="Ask Amebo for route advice, road gist or a quick story…" onChange={(event) => setMessage(event.target.value)} /></label>
            <button type="submit" className="button-primary" disabled={busy || recording || !message.trim()}>{busy ? 'Asking Amebo…' : <><Send size={15} /> Send · 1 token</>}</button>
          </form>
          <div style={{ display: 'grid', gap: 7, marginTop: 10 }}>
            <button type="button" className="button-secondary" style={{ minHeight: 48, justifyContent: 'center' }} disabled={busy || !voiceSupported} aria-pressed={recording} onClick={() => recording ? stopVoice() : void startVoice()}>
              {recording ? <><Square size={15} /> Stop and send · 2 tokens</> : <><Mic size={15} /> Record voice · 2 tokens</>}
            </button>
            <small id="amebo-voice-help" style={{ color: '#7f959c', lineHeight: 1.6 }}>
              {voiceSupported ? 'Your recording is sent for transcription and is not saved as chat history. If you’re driving, stop somewhere safe before speaking.' : 'Voice recording requires a supported browser and microphone permission.'}
            </small>
          </div>
          {reply && (
            <article className="amebo-reply" style={{ marginTop: 14 }}>
              <span><Bot size={13} /> Amebo replied</span>
              {reply.transcription && <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: 'rgba(255,255,255,.04)' }}><small style={{ color: '#7f959c' }}>You said</small><p style={{ margin: '5px 0 0' }}>{reply.transcription}</p></div>}
              <p>{reply.reply}</p>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                <button type="button" className="button-secondary" onClick={() => speakText(reply.reply, replyLanguage)}><Volume2 size={14} /> Read aloud</button>
                <small style={{ color: '#7f959c' }}>{reply.tokens_remaining_free} free · {reply.tokens_remaining_purchased} rollover remaining</small>
              </div>
            </article>
          )}
          <p style={{ marginTop: 12, color: '#7f959c', fontSize: 9, lineHeight: 1.6 }}>Amebo replies are generated live and are not kept as a server-side chat history. Copy anything you want to keep.</p>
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
                <button type="button" className="button-secondary" disabled={busy || recording} onClick={() => void buy(pack.id, pack.tokens)}>Buy with {paymentMethod} <ArrowRight size={14} /></button>
              </article>
            ))}
          </div>
          <Link className="button-secondary" style={{ marginTop: 14 }} href="/wallet">Check wallet balance <ArrowRight size={14} /></Link>
        </aside>
      </div>
    </WorkspaceShell>
  );
}
