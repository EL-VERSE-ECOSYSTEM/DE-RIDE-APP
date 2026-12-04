'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Paperclip, RefreshCw, Send } from 'lucide-react';
import { AccountProfile, apiGet, apiPost } from '@/lib/api-client';
import { connectNeonLiveQuery } from '@/lib/neon-realtime';
import { uploadMedia } from '@/lib/media-client';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

type Message = { id: string; sender_id: string; body: string; attachment_media_id: string | null; created_at: string };

export default function SupportCasePage() {
  const { t } = useLanguage();
  const params = useParams<{ caseID: string }>();
  const caseID = params.caseID;
  const [messages, setMessages] = useState<Message[]>([]);
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!caseID) return;
    const [conversation, me] = await Promise.all([
      apiGet<{ messages: Message[] }>(`/support/cases/${caseID}/messages`),
      apiGet<AccountProfile>('/me'),
    ]);
    setMessages(conversation.messages ?? []);
    setProfile(me);
    setError('');
  }, [caseID]);

  useEffect(() => {
    void load().catch((error: unknown) => setError(error instanceof Error ? error.message : t('Case conversation') + ' unavailable.'));
    const disconnect = connectNeonLiveQuery<Message & { case_id?: string }>('support-messages', (rows) => {
      setMessages((current) => rows.length >= current.length ? rows : current);
    }, caseID);
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load().catch(() => undefined); }, 5_000);
    return () => { window.clearInterval(timer); disconnect(); };
  }, [caseID, load, t]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      let attachmentMediaId = '';
      if (file) attachmentMediaId = (await uploadMedia(file, 'SUPPORT_ATTACHMENT')).id;
      await apiPost(`/support/cases/${caseID}/messages`, { body: body.trim(), attachment_media_id: attachmentMediaId });
      setBody(''); setFile(null);
      await load();
    } catch (error) {
      setError(error instanceof Error ? error.message : t('Send message') + ' failed.');
    } finally {
      setBusy(false);
    }
  }

  async function openAttachment(mediaID: string) {
    try {
      const result = await apiGet<{ url: string }>(`/media/${mediaID}/access`);
      window.open(result.url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      setError(error instanceof Error ? error.message : t('Open attachment') + ' failed.');
    }
  }

  return (
    <WorkspaceShell title={t('Case conversation')} subtitle={t('Messages with the DE RIDE support team stay attached to this case.')} backHref="/support">
      <div className="support-actions-bar">
        <span>{t('Refreshing case updates automatically')}</span>
        <button type="button" className="button-secondary" onClick={() => void load().catch(() => undefined)}><RefreshCw size={14} /> {t('Refresh')}</button>
      </div>
      {error && <p className="inline-error" role="alert">{error}</p>}
      <section className="surface-card" style={{ marginTop: 14 }}>
        <div className="support-messages">
          {messages.length === 0 ? <div className="empty-state">{t('No support requests yet.')}</div> : messages.map((item) => (
            <article key={item.id} className={profile && item.sender_id === profile.id ? 'support-message--own' : undefined}>
              <small>{item.sender_id === profile?.id ? t('Customer') : t('Support team')} · {new Date(item.created_at).toLocaleString('en-NG')}</small>
              <p>{item.body}</p>
              {item.attachment_media_id && (
                <button type="button" className="media-link" onClick={() => void openAttachment(item.attachment_media_id as string)}><Paperclip size={13} /> {t('Open attachment')}</button>
              )}
            </article>
          ))}
        </div>
        <form className="support-form" onSubmit={(event) => void send(event)}>
          <label className="field"><span>{t('Write a message')}</span><textarea required maxLength={5000} rows={4} value={body} onChange={(event) => setBody(event.target.value)} /></label>
          <label className="support-file"><Paperclip size={15} /> {t('Attach image or PDF')}
            <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            {file && <small>{file.name}</small>}
          </label>
          <button type="submit" className="button-primary" disabled={busy}><Send size={15} /> {busy ? t('Sending…') : t('Send message')}</button>
        </form>
      </section>
      <Link className="inline-link" href="/support" style={{ marginTop: 12 }}><ArrowLeft size={14} /> {t('Your requests')}</Link>
    </WorkspaceShell>
  );
}
