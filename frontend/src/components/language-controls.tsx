'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Languages, Volume2, VolumeX, Wifi, WifiOff } from 'lucide-react';
import { useLanguage } from '@/components/language-provider';
import { checkConnection, getAccessToken, apiPatch } from '@/lib/api-client';
import { languages, type Language } from '@/lib/translations';

/** Small imperative helper for the marketing page's inline audio buttons. */
export function speakText(text: string, language: Language): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = speechLanguage[language];
  window.speechSynthesis.speak(utterance);
}

export const languageNames: Record<Language, string> = {
  EN: 'English',
  YO: 'Yorùbá',
  HA: 'Hausa',
  IG: 'Igbo',
  PCM: 'Nigerian Pidgin',
};

const speechLanguage: Record<Language, string> = {
  EN: 'en-NG',
  YO: 'yo-NG',
  HA: 'ha-NG',
  IG: 'ig-NG',
  PCM: 'en-NG',
};

/** Single language picker used by the landing page and both auth screens. */
export function LanguageSelect({ variant = 'auth' }: { variant?: 'auth' | 'landing' | 'shell' }) {
  const { language, setLanguage, t } = useLanguage();

  function change(next: Language) {
    setLanguage(next);
    // Signed-in users keep their preference on the server as well as locally.
    if (getAccessToken()) void apiPatch('/me/preferences', { language_pref: next }).catch(() => undefined);
  }

  return (
    <label className={`language-control language-control--${variant}`}>
      <Languages size={16} aria-hidden="true" />
      <span className="sr-only">{t('Language')}</span>
      <select
        aria-label={t('Language')}
        value={language}
        onChange={(event) => change(event.target.value as Language)}
      >
        {languages.map((code) => <option key={code} value={code}>{languageNames[code]}</option>)}
      </select>
    </label>
  );
}

/** Reads the visible page content aloud in the selected language via Web Speech API. */
export function VoiceToggle({ variant = 'auth', readTarget, readText }: {
  variant?: 'auth' | 'landing' | 'shell';
  readTarget?: string;
  readText?: Record<Language, string>;
}) {
  const { language, t } = useLanguage();
  const [speaking, setSpeaking] = useState(false);
  const [supported, setSupported] = useState(false);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    setSupported(typeof window !== 'undefined' && 'speechSynthesis' in window);
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    };
  }, []);

  const stop = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    utteranceRef.current = null;
    setSpeaking(false);
  }, []);

  function speak() {
    if (!supported) return;
    if (speaking) { stop(); return; }
    const text = readText?.[language]
      ?? document.querySelector(readTarget ?? '[data-read-aloud]')?.textContent
      ?? document.querySelector('main')?.textContent
      ?? '';
    const clean = text.replace(/\s+/g, ' ').trim().slice(0, 4000);
    if (!clean) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = speechLanguage[language];
    const voice = window.speechSynthesis.getVoices().find((item) => item.lang.toLowerCase().startsWith(speechLanguage[language].split('-')[0]));
    if (voice) utterance.voice = voice;
    utterance.onend = () => { utteranceRef.current = null; setSpeaking(false); };
    utterance.onerror = () => { utteranceRef.current = null; setSpeaking(false); };
    utteranceRef.current = utterance;
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }

  if (!supported) return null;
  const label = speaking ? t('Stop reading') : t('Read page aloud');
  return (
    <button
      type="button"
      className={`voice-control language-control--${variant}${speaking ? ' is-active' : ''}`}
      onClick={speak}
      aria-label={label}
      title={label}
      aria-pressed={speaking}
    >
      {speaking ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
      <span>{speaking ? t('Stop reading') : t('Read aloud')}</span>
    </button>
  );
}

/** Shows the real API health state instead of assuming every request will work. */
export function ConnectionPill() {
  const { t } = useLanguage();
  const [state, setState] = useState<'checking' | 'online' | 'offline'>('checking');

  const refresh = useCallback(async () => {
    setState('checking');
    setState(await checkConnection() ? 'online' : 'offline');
  }, []);

  useEffect(() => {
    void refresh();
    const onOnline = () => { void refresh(); };
    const onOffline = () => setState('offline');
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refresh]);

  const text = state === 'online' ? t('Online') : state === 'offline' ? t('Offline') : t('Checking connection');
  return (
    <button
      type="button"
      className={`connection-pill is-${state}`}
      onClick={() => { if (state !== 'checking') void refresh(); }}
      title={state === 'offline' ? t('Retry connection') : `${t('Connection')}: ${text}`}
      aria-label={state === 'offline' ? t('Retry connection') : `${t('Connection')}: ${text}`}
    >
      {state === 'offline' ? <WifiOff size={14} aria-hidden="true" /> : <Wifi size={14} aria-hidden="true" />}
      <span>{text}</span>
    </button>
  );
}

export function LanguageControls({ variant = 'auth', readTarget, readText, showConnection = false, compact = false }: {
  variant?: 'auth' | 'landing' | 'shell';
  readTarget?: string;
  readText?: Record<Language, string>;
  showConnection?: boolean;
  compact?: boolean;
}) {
  return (
    <div className={`language-controls language-controls--${variant}${compact ? ' is-compact' : ''}`}>
      {showConnection && <ConnectionPill />}
      <LanguageSelect variant={variant} />
      <VoiceToggle variant={variant} readTarget={readTarget} readText={readText} />
    </div>
  );
}
