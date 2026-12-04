'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Globe2, MapPin, Monitor, ShieldCheck, Speaker, TriangleAlert, Volume2 } from 'lucide-react';
import { AccountProfile, ApiError, apiGet, apiPatch } from '@/lib/api-client';
import { ThemeMode } from '@/components/theme-mode';
import { Language, languages } from '@/lib/translations';
import { useConfirm } from '@/components/confirm-provider';
import { useLanguage } from '@/components/language-provider';
import { WorkspaceShell } from '@/components/workspace-shell';

const voiceLocale: Record<Language, string> = { EN: 'en-NG', YO: 'yo-NG', HA: 'ha-NG', IG: 'ig-NG', PCM: 'en-NG' };
const samples: Record<Language, string> = {
  EN: 'Welcome to DE RIDE. Your trips, tickets and account tools are ready.',
  YO: 'Ẹ káàbọ̀ sí DE RIDE. Àwọn ìrìn àjò àti àkọọ́lẹ̀ rẹ ti ṣetán.',
  HA: 'Barka da zuwa DE RIDE. Tafiyoyinku da asusunku sun shirya.',
  IG: 'Nnọọ na DE RIDE. Njem gị na akaụntụ gị adịla njikere.',
  PCM: 'Welcome to DE RIDE. Your trips and account tools don ready.',
};

export default function SettingsPage() {
  const { language, setLanguage: applyLanguage, t } = useLanguage();
  const { confirmAction } = useConfirm();
  const [profile, setProfile] = useState<AccountProfile | null>(null);
  const [device, setDevice] = useState('Checking device…');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const me = await apiGet<AccountProfile>('/me');
        if (!alive) return;
        setProfile(me);
        const pref = (languages as readonly string[]).includes(me.language_pref) ? me.language_pref as Language : 'EN';
        applyLanguage(pref);
      } catch (error) {
        if (alive) setError(error instanceof ApiError && error.status === 401 ? t('Sign in to continue.') : error instanceof Error ? error.message : 'Settings could not load.');
      }
    })();
    const updateDevice = () => {
      const width = window.innerWidth;
      const type = width < 700 ? 'Phone display' : width < 1100 ? 'Tablet / compact display' : 'Desktop display';
      const agent = navigator.userAgent;
      const family = /iPhone/i.test(agent) ? 'iPhone' : /iPad/i.test(agent) ? 'iPad' : /Android/i.test(agent) ? 'Android device' : /Macintosh/i.test(agent) ? 'Mac' : /Windows/i.test(agent) ? 'Windows PC' : 'Device';
      setDevice(`${family} · ${type} · ${window.screen.width} × ${window.screen.height} · ${navigator.maxTouchPoints ? 'Touch enabled' : 'Pointer input'}`);
    };
    updateDevice();
    window.addEventListener('resize', updateDevice);
    return () => { alive = false; window.removeEventListener('resize', updateDevice); window.speechSynthesis?.cancel(); };
  }, [applyLanguage, t]);

  async function save(patch: Record<string, unknown>, success: string) {
    setBusy(true); setError(''); setNotice('');
    try {
      await apiPatch('/me/preferences', patch);
      if (patch.gps_opt_in !== undefined) setProfile((current) => current ? { ...current, gps_opt_in: Boolean(patch.gps_opt_in) } : current);
      if (patch.language_pref) applyLanguage(patch.language_pref as Language);
      setNotice(success);
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Preference could not be saved.');
    } finally { setBusy(false); }
  }

  function speakSample() {
    if (!('speechSynthesis' in window)) { setError('Voice playback is not available in this browser.'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(samples[language]);
    utterance.lang = voiceLocale[language];
    window.speechSynthesis.speak(utterance);
  }

  return (
    <WorkspaceShell title={t('Settings')} subtitle="Choose how DE RIDE speaks, looks and uses your device location." role={profile?.active_role}>
      {error && <p className="inline-error" role="alert"><TriangleAlert size={14} /> {error}</p>}
      {notice && <p className="inline-success" role="status"><CheckCircle2 size={14} /> {notice}</p>}
      <div className="settings-workspace-grid">
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">LANGUAGE &amp; VOICE</span><h2>Use DE RIDE your way</h2></div><Globe2 size={20} /></div>
          <p>Text labels follow your language choice. Voice uses your browser’s available speech voices.</p>
          <label className="field" style={{ marginTop: 14 }}><span>Preferred language</span>
            <select value={language} disabled={!profile || busy} onChange={(event) => void save({ language_pref: event.target.value }, 'Language preference saved.')}>
              <option value="EN">English</option><option value="YO">Yorùbá</option><option value="HA">Hausa</option><option value="IG">Igbo</option><option value="PCM">Nigerian Pidgin</option>
            </select>
          </label>
          <div className="console-actions" style={{ marginTop: 12 }}>
            <button type="button" className="button-secondary" disabled={busy} onClick={speakSample}><Volume2 size={15} /> Hear a voice sample</button>
          </div>
          <p className="inline-hint"><Speaker size={14} /> Voice availability and pronunciation depend on the browser and installed voices.</p>
        </section>
        <section className="surface-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">DISPLAY &amp; DEVICE</span><h2>Screen-aware layout</h2></div><Monitor size={20} /></div>
          <p>DE RIDE adapts its workspace to your viewport and touch support. Device details stay on this screen.</p>
          <div className="device-readout" style={{ marginTop: 14 }}><Monitor size={19} /><span>{device}<small>Layout updates as the window or orientation changes.</small></span></div>
          <div className="settings-theme" style={{ marginTop: 14 }}><span>Theme</span><ThemeMode inline /></div>
        </section>
        <section className="surface-card settings-location-card">
          <div className="workspace-pagehead"><div><span className="eyebrow">TRIP LOCATION</span><h2>Location sharing</h2></div><MapPin size={20} /></div>
          <p>When enabled, you can share location during supported active trips. GPS uses mobile data and battery.</p>
          <div className="console-check" style={{ marginTop: 14 }}>
            <span className={`badge ${profile?.gps_opt_in ? 'badge--ok' : 'badge--warn'}`}><MapPin size={13} /></span>
            <div><b>{profile?.gps_opt_in ? 'Location sharing is on' : 'Location sharing is off'}</b><small>Permission is optional and can be changed at any time.</small></div>
            <strong>{profile?.gps_opt_in ? 'ON' : 'OFF'}</strong>
          </div>
          <button type="button" className={profile?.gps_opt_in ? 'button-secondary' : 'button-primary'} disabled={!profile || busy} style={{ marginTop: 12 }}
            onClick={() => void (async () => {
              const next = !profile?.gps_opt_in;
              if (next && !await confirmAction({ title: 'Allow location sharing?', message: 'DE RIDE can use your location during supported trips. GPS uses your mobile data and battery.', confirmLabel: 'Allow location' })) return;
              await save({ gps_opt_in: next }, next ? 'Location sharing enabled.' : 'Location sharing disabled.');
            })()}>
            {profile?.gps_opt_in ? 'Turn off location sharing' : 'Enable location sharing'}
          </button>
          <div className="console-check" style={{ marginTop: 14 }}>
            <span className="badge badge--ok"><ShieldCheck size={13} /></span>
            <div><b>Current role: {profile?.active_role?.replaceAll('_', ' ') ?? 'Loading'}</b><small>Operational actions are checked against your approved role.</small></div>
          </div>
        </section>
      </div>
      <div className="console-actions" style={{ marginTop: 16 }}>
        <Link className="button-secondary" href="/support">Need help? Contact support</Link>
        <Link className="button-secondary" href="/transactions">View account activity</Link>
      </div>
    </WorkspaceShell>
  );
}
