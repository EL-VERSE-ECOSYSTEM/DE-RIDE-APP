'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowDown, ArrowRight, ArrowUpRight, Bike, Check, ChevronDown, Clock3, Headphones, MapPin, MapPinned, Menu, Mic2, Package, Play, Radio, ShieldCheck, Smartphone, Speaker, Users, Wallet, X } from 'lucide-react';
import { RoleShowcaseTabs } from '@/components/landing/RoleShowcaseTabs';
import { FareRefundSimulator } from '@/components/landing/FareRefundSimulator';
import { GeoSearchInput } from '@/components/landing/GeoSearchInput';
import { ParkMap } from '@/components/landing/ParkMap';
import { GeocodedPlace, searchNominatimStructured } from '@/components/landing/geocoding';
import { useLanguage } from '@/components/language-provider';
import { LanguageControls, speakText } from '@/components/language-controls';
import { apiGet } from '@/lib/api-client';
import type { Language } from '@/lib/translations';

type Park = { id: string; name: string; park_name?: string; state_code?: string; latitude?: number | null; longitude?: number | null };
const landingWelcome: Record<Language, string> = {
  EN: 'Welcome to DE RIDE. See live parks, book a seat, and move smarter across Nigeria.',
  YO: 'Ẹ káàbọ̀ sí DE RIDE. Wo àwọn pákì, ṣe ìwé àṣẹ àga, kí o sì rìn dáadáa káàkiri Nàìjíríà.',
  HA: 'Barka da zuwa DE RIDE. Duba tashoshin mota, yi ajiyar kujera, kuma ka yi tafiya cikin sauƙi a Najeriya.',
  IG: 'Nnọọ na DE RIDE. Lee ebe ụgbọala, debe oche, ma mee njem nke ọma na Naịjirịa.',
  PCM: 'Welcome to DE RIDE. See motor parks, book your seat, and move sharp for Nigeria.',
};
const states = ['Lagos State', 'Ogun State', 'Abuja FCT', 'Abia', 'Adamawa', 'Akwa Ibom', 'Anambra', 'Bauchi', 'Bayelsa', 'Benue', 'Borno', 'Cross River', 'Delta', 'Ebonyi', 'Edo', 'Ekiti', 'Enugu', 'Gombe', 'Imo', 'Jigawa', 'Kaduna', 'Kano', 'Katsina', 'Kebbi', 'Kogi', 'Kwara', 'Nasarawa', 'Niger', 'Ondo', 'Osun', 'Oyo', 'Plateau', 'Rivers', 'Sokoto', 'Taraba', 'Yobe', 'Zamfara'];

export default function Home() {
  const { t, language } = useLanguage();
  const [parks, setParks] = useState<Park[]>([]);
  const [state, setState] = useState('All 36 States + FCT');
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [originPlace, setOriginPlace] = useState<GeocodedPlace | null>(null);
  const [destinationPlace, setDestinationPlace] = useState<GeocodedPlace | null>(null);
  const [routeStatus, setRouteStatus] = useState('');
  const [summary, setSummary] = useState<Record<string, number | string>>({});
  const [parksLoading, setParksLoading] = useState(true);
  const [parksError, setParksError] = useState('');
  const [summaryError, setSummaryError] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [installEvent, setInstallEvent] = useState<Event | null>(null);

  const loadLandingData = useCallback(async () => {
    setParksLoading(true);
    setParksError('');
    setSummaryError('');
    const [parkResult, summaryResult] = await Promise.allSettled([
      apiGet<{ parks?: Park[] }>('/parks'),
      apiGet<Record<string, number | string>>('/parks/summary'),
    ]);
    if (parkResult.status === 'fulfilled') {
      setParks(parkResult.value.parks ?? []);
    } else {
      setParks([]);
      setParksError(parkResult.reason instanceof Error ? parkResult.reason.message : 'Park information is temporarily unavailable.');
    }
    if (summaryResult.status === 'fulfilled') {
      setSummary(summaryResult.value);
    } else {
      setSummary({});
      setSummaryError(summaryResult.reason instanceof Error ? summaryResult.reason.message : 'Live service data is temporarily unavailable.');
    }
    setParksLoading(false);
  }, []);

  useEffect(() => {
    void loadLandingData();
    const onInstall = (event: Event) => { event.preventDefault(); setInstallEvent(event); };
    window.addEventListener('beforeinstallprompt', onInstall);
    return () => window.removeEventListener('beforeinstallprompt', onInstall);
  }, [loadLandingData]);

  useEffect(() => {
    const sections = document.querySelectorAll<HTMLElement>('.landing > section, .landing > footer');
    const landing = document.querySelector<HTMLElement>('.landing');
    if (landing) landing.dataset.motion = 'ready';
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
      sections.forEach((section) => section.dataset.entered = 'true');
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        (entry.target as HTMLElement).dataset.entered = 'true';
        observer.unobserve(entry.target);
      });
    }, { threshold: 0.12 });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  const parkNames = useMemo(() => [...new Set(parks.map(p => p.name ?? p.park_name ?? '').filter(Boolean))], [parks]);
  async function install() {
    const prompt = installEvent as (Event & { prompt?: () => Promise<void> }) | null;
    if (prompt?.prompt) { await prompt.prompt(); setInstallEvent(null); }
  }

  return <main className="landing">
    <header className="landing-nav"><Link href="/" className="landing-brand" aria-label={t('DE RIDE home')}><span className="brand-emblem"><Image src="/icons/1794927085562.jpg" alt="" width={38} height={38} priority/></span><span className="wordmark"><b>DE</b> <i>RIDE</i><small>{t('MOVE WITH CONFIDENCE')}</small></span></Link>
      <nav className={`nav-links ${mobileOpen ? 'nav-open' : ''}`}><a href="#live-parks">{t('liveParks')}</a><a href="#how-it-works">{t('how')}</a><a href="#portals">{t('portals')}</a><a href="#pricing">{t('pricing')}</a><a href="#amebo">{t('amebo')}</a><a href="#data">{t('buyData')}</a></nav>
      <div className="nav-actions"><LanguageControls variant="landing" readText={landingWelcome} /><Link className="nav-login" href="/auth/login">{t('login')}</Link><Link className="cta small-cta" href="/auth/register">{t('getStarted')} <ArrowRight size={16}/></Link><button className="mobile-toggle" aria-label="Toggle navigation" onClick={() => setMobileOpen(!mobileOpen)}>{mobileOpen ? <X/> : <Menu/>}</button></div>
    </header>

    <section className="hero-section" id="how-it-works"><div className="hero-grid"><div className="hero-copy"><div className="eyebrow"><span className="pulse-dot"/> {t('eyebrow')}</div><h1>{t('headline')}<br/><em>{t('headlineAccent')}</em></h1><p className="hero-sub">{t('description')}</p>
        <form className="route-search" onSubmit={async e => { e.preventDefault(); setRouteStatus(''); if (!destination.trim()) { setRouteStatus('Enter a destination to locate it on the map.'); return; } try { const place = await searchNominatimStructured(destinationPlace?.city ?? destination, state); if (place) setDestinationPlace(place); else if (!destinationPlace) { setRouteStatus('No structured address match found. Choose a suggestion from Photon.'); return; } } catch { if (!destinationPlace) { setRouteStatus('Address lookup is temporarily unavailable.'); return; } } document.querySelector('#live-parks')?.scrollIntoView({ behavior: 'smooth' }); }}><div className="route-search-title"><MapPin size={17}/> {t('findRide')} <span>LIVE PARKS</span></div><div className="route-fields"><label><span>{t('state')}</span><select aria-label={t('state')} value={state} onChange={e => {setState(e.target.value);setDestinationPlace(null);}}><option>All 36 States + FCT</option>{states.map(s => <option key={s}>{s}</option>)}</select><ChevronDown size={15}/></label><GeoSearchInput label={t('origin')} placeholder={t('search')} value={origin} onChange={value => {setOrigin(value);setOriginPlace(null);}} onSelect={place => {setOrigin(place.label.split(',')[0]);setOriginPlace(place);}}/><GeoSearchInput label={t('destination')} placeholder={t('search')} value={destination} onChange={value => {setDestination(value);setDestinationPlace(null);}} onSelect={place => {setDestination(place.label.split(',')[0]);setDestinationPlace(place);}}/><button className="cta search-cta" type="submit">{t('findBuses')} <ArrowRight size={17}/></button></div><div className="quick-routes"><span>{t('parkDirectory')}</span><span>{parksLoading ? 'Connecting to park services…' : parksError ? 'Park service unavailable' : `${parkNames.length} parks loaded`}</span>{parksError && <button type="button" onClick={() => void loadLandingData()} disabled={parksLoading}>Retry</button>}<span className="route-location-hint">Photon search · click map to reverse locate</span></div>{parksError && <p className="route-status" role="alert">{parksError}</p>}{routeStatus && <p className="route-status" role="status">{routeStatus}</p>}</form>
        <div className="hero-trust"><span><ShieldCheck size={17}/> {t('verified')}</span><span><Smartphone size={17}/> {t('offline')}</span><span><Radio size={17}/> {t('updates')}</span></div>
      </div><div className="live-preview"><div className="preview-head"><div><span className="live-pill"><i/> LIVE PARK MAP</span><h3>Registered DE RIDE parks</h3><p>{parks.length} park records · select any map point to reverse locate</p></div><button aria-label="Listen to map instructions" onClick={() => speakText(t('Map audio'), language)}><Headphones size={18}/></button></div><div className="map-panel"><ParkMap parks={parks.map(p => ({ id: p.id, name: p.name ?? p.park_name ?? 'Bus park', state_code: p.state_code, latitude: p.latitude, longitude: p.longitude }))} origin={originPlace} destination={destinationPlace} onReverse={(place,error) => { if (error) setRouteStatus(error); else if (place) { setDestinationPlace(place); setDestination(place.city ? `${place.city}${place.state ? `, ${place.state}` : ''}` : place.label); setRouteStatus(`Map location: ${place.label}`); } }}/></div><div className="boarding-card"><div className="bus-avatar"><MapPinned size={20}/></div><div className="boarding-main"><b>{destinationPlace?.city ?? 'Choose a route'} <span><Check size={12}/> OpenStreetMap</span></b><small>{originPlace?.label ?? `${parkNames.length} registered parks available`}</small><div className="seat-progress"><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span className="empty"/><span className="empty"/><span className="empty"/></div><small>Park locations from DE RIDE API · Photon autocomplete</small></div><div className="boarding-lock"><Clock3 size={13}/> Nominatim<br/><small>on demand</small></div></div><div className="telemetry-legend"><span><MapPin size={13}/> DE RIDE parks</span><span><MapPinned size={13}/> Photon locations</span><span><span className="legend-dot"/> Nominatim address</span></div></div></div></section>

    <section className="ticker" id="live-parks"><div className="ticker-label"><span className="pulse-dot"/> NATIONWIDE NETWORK</div><div><b>{summary.active_parks ?? summary.activeParks ?? '—'}</b><span>Active parks<br/>Lagos &amp; Ogun</span></div><div><b>{summary.nationwide_parks ?? summary.nationwideParks ?? '—'}</b><span>Nationwide<br/>36 states + FCT</span></div><div><b>{summary.verified_buses ?? summary.verifiedBuses ?? '—'}</b><span>Verified buses<br/>boarding now</span></div><div><b>{summary.online_riders ?? summary.onlineRiders ?? '—'}</b><span>Bikers &amp; dispatch<br/>riders online</span></div><div><b>{summary.average_wait_saved ?? '—'}<small>{summary.average_wait_saved ? ' min' : ''}</small></b><span>Average wait<br/>time saved</span></div><span className="ticker-source">{summaryError ? 'Live data unavailable' : 'Live service data'}</span></section>

    <section className="content-section" id="portals"><div className="section-intro"><div className="eyebrow">ONE ECOSYSTEM · SIX PORTALS</div><h2>Every journey has a better way.</h2><p>One connected network for passengers, transport teams and the people who keep Nigeria moving.</p></div><RoleShowcaseTabs/></section>

    <section className="content-section fare-section" id="pricing"><div className="section-intro"><div className="eyebrow">CLEAR FARES. FAIR REFUNDS.</div><h2>Know what you pay before you book.</h2><p>See every fee and your refund amount up front. No fare surprises at the park.</p></div><FareRefundSimulator/></section>

    <section className="ticket-section"><div className="ticket-copy"><div className="eyebrow">SIGNED BOARDING PASSES</div><h2>Your ticket carries a<br/>verifiable QR and backup code.</h2><p>Every confirmed booking comes with a cryptographically signed QR pass and a manual backup code. Drivers verify online instantly and can verify cached QR passes offline while the scanner stays open.</p><ul><li><Check/> RSA-2048 signed QR code · SHA-256</li><li><Check/> Manual backup code format: <code>DR-XX-XXXX-XX</code></li><li><Check/> Public keys are fetched by key ID and cached</li></ul><button className="text-audio" onClick={() => speakText(t('Ticket audio'), language)}><Speaker size={16}/> Hear how it works</button></div><div className="ticket-pass"><div className="pass-brand"><span>DE <i>RIDE</i></span><small>BOARDING PASS · ILLUSTRATION</small></div><div className="pass-route"><div><small>FROM</small><b>Example park</b><span>Lagos State</span></div><ArrowRight/><div><small>TO</small><b>Example park</b><span>Ogun State</span></div></div><div className="qr-demo"><div className="qr-grid" aria-label="Decorative QR code"><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/><span/></div><div><small>CODE FORMAT EXAMPLE</small><strong>DR-XX-XXXX-XX</strong><span><ShieldCheck size={13}/> Illustration only — not a live ticket</span></div></div><div className="pass-footer"><span>EXAMPLE TRIP</span><span>TIME · SEAT</span></div></div></section>

    <section className="content-section plans-section"><div className="section-intro"><div className="eyebrow">MEMBERSHIPS THAT MOVE WITH YOU</div><h2>Pick the plan for your road.</h2><p>Simple tiers for frequent travellers and transport professionals.</p></div><Plans/></section>

    <section className="ranks-section"><div className="section-intro"><div className="eyebrow">RIDER PROGRESS</div><h2>Every completed delivery counts.</h2><p>Verified bike riders and dispatch riders advance through ranks as orders are completed. Passenger bus-trip reward prizes are not available in this release.</p></div><div className="rank-columns"><RankColumn title="Rider ranks" icon={<Bike/>} names={['Verified Pilot','Route Captain','Highway Commander','Transit Titan','Grand Master of the Road']} rewards={['Get started','₦1,500','₦5,000','₦15,000','₦50,000']} thresholds={['0 trips','25 trips','80 trips','200 trips','500 trips']}/><RankColumn title="Passenger travel" icon={<Users/>} names={['Book a trip','Board with QR','Travel again','Explore parks','Travel nationwide']} rewards={['Ready','Ready','Ready','Ready','Ready']} thresholds={['Any trip','Signed pass','Signed pass','36 states + FCT','All parks']}/></div></section>

    <section className="dual-section" id="amebo"><div className="dual-card amebo-card"><span className="feature-icon"><Mic2/></span><div className="eyebrow">YOUR ROAD COMPANION · POWERED BY GROQ</div><h2>Amebo AI keeps the ride lively.</h2><p>Traffic gist, Naija trivia and travel answers by text or voice in Pidgin, Yoruba, Hausa, Igbo or English. Voice requests use two tokens.</p><div className="amebo-chat"><span className="chat-avatar">A</span><div><small>AMEBO · PCM</small><p>“Omo, Lagos-Ibadan dey move small-small. Make we yarn some football gist?”</p></div><button aria-label="Play Amebo preview" onClick={() => speakText(t('Amebo audio'), language)}><Play size={15}/></button></div><div className="token-row"><span><b>10</b> free tokens daily</span><span>Expires 11:59 PM WAT</span></div><div className="token-packs">23 · ₦4,200 <i/> 50 · ₦6,700 <i/> 75 · ₦8,000 <i/> 100 · ₦10,200</div></div><div className="dual-card data-card" id="data"><span className="feature-icon"><Smartphone/></span><div className="eyebrow">STAY CONNECTED FOR LESS</div><h2>Top up data on the go.</h2><p>Quick bundles for GPS tracking, messages and trip updates. Data purchases are paid from your DE RIDE Wallet.</p><div className="networks">{[['MTN','#f5c518'],['Airtel','#f24b57'],['Glo','#80c342'],['9mobile','#00a886']].map(([name,color])=><button key={name} style={{'--network':color} as React.CSSProperties} onClick={() => document.querySelector('#plans-anchor')?.scrollIntoView({behavior:'smooth'})}><span>{name[0]}</span><b>{name}</b><ArrowUpRight size={15}/></button>)}</div><div className="data-note"><Wallet size={16}/> Browse available data plans and purchase securely in your wallet.</div></div></section>

    <section className="safety-banner"><div className="safety-symbol"><ShieldCheck size={27}/></div><div className="safety-copy"><div className="eyebrow">SAFETY IS BUILT INTO EVERY TRIP</div><h2>Travel with confidence. Stay in control.</h2><p>Verified drivers and vehicles · Private co-passenger details · Trip chat deletes 6 minutes after arrival · Real-time SOS support from DE RIDE Admin.</p></div><div className="safety-points"><span><Check/> Cloudinary-verified credentials</span><span><Check/> Ephemeral 6-minute chat</span><span><Check/> Live admin SOS mediation</span></div></section>

    <footer className="landing-footer"><div className="footer-main"><div className="footer-about"><Link href="/" className="landing-brand"><span className="brand-emblem"><Image src="/icons/1794927085562.jpg" alt="" width={38} height={38}/></span><span className="wordmark"><b>DE</b> <i>RIDE</i><small>MOVE WITH CONFIDENCE</small></span></Link><p>Better journeys for the people and businesses moving Nigeria forward.</p><a href="mailto:elversetechnologies@gmail.com">elversetechnologies@gmail.com</a></div><div><b>Explore</b><a href="#live-parks">Live parks</a><a href="#how-it-works">How it works</a><a href="#pricing">Plans &amp; rewards</a><a href="#amebo">Amebo AI</a></div><div><b>Popular states</b><div className="state-links">{['Ogun','Lagos','Abuja FCT','Rivers','Kano','Oyo','Enugu','Kaduna','Delta','Edo','Anambra','Kwara'].map(s=><a key={s} href="#live-parks">{s}</a>)}</div></div><div><b>Support &amp; policies</b><a href="mailto:elversetechnologies@gmail.com">Contact support</a><Link href="/terms">Terms of service</Link><Link href="/privacy">Privacy policy</Link><Link href="/cookies">Cookie choices</Link><Link href="/refund-policy">Refund policy</Link><button className="install-button" onClick={install} disabled={!installEvent}><Smartphone size={17}/> Install DE RIDE App (PWA)</button></div><div><b>Register for a role</b><Link href="/auth/register/passenger">Passenger</Link><Link href="/auth/register/driver">Driver</Link><Link href="/auth/register/dispatch-rider">Dispatch rider</Link><Link href="/auth/register/biker">Biker</Link><Link href="/auth/register/dispatcher">Dispatcher</Link><Link href="/auth/register/park-operator">Park operator</Link></div></div><div className="footer-bottom"><span>© {new Date().getFullYear()} DE RIDE · Made for Nigeria</span><span>36 states + FCT <i/> Lagos &amp; Ogun launch hubs</span></div></footer>
  </main>;
}

function Plans() {
  const [audience, setAudience] = useState<'passenger'|'pro'>('passenger');
  type Plan = {name:string;price:string;desc:string;features:string[];featured?:boolean};
  const passenger: Plan[] = [{name:'Commuter Lite',price:'₦0',desc:'Book as you go',features:['Live bus search','Offline QR tickets','Transparent fares']},{name:'Swift Commuter Pass',price:'₦2,500',desc:'per month',features:['Platform fee waiver','Priority seat alerts','Trip history']},{name:'Executive Transit Club',price:'₦5,000',desc:'per month',features:['All Swift benefits','Premium support','Exclusive offers']},{name:'Founding Sovereign',price:'₦60,000',desc:'one-time · lifetime',features:['Lifetime passenger access','Fee waiver benefits','Founding member status'],featured:true}];
  const pro: Plan[] = [{name:'Pay-As-You-Load',price:'₦250',desc:'per bus / trip',features:['No monthly commitment','Pay when a trip departs','For drivers and riders']},{name:'Fleet & Rider Pro',price:'₦5,000',desc:'per month',features:['Fleet trip tools','Rider work feed','Priority support']},{name:'Terminal Command Suite',price:'₦15,000',desc:'per month',features:['Multi-bay controls','Fleet onboarding','Revenue tools']}];
  return <><div className="plan-toggle"><button className={audience==='passenger'?'selected':''} onClick={()=>setAudience('passenger')}>Passenger plans</button><button className={audience==='pro'?'selected':''} onClick={()=>setAudience('pro')}>Driver / operator plans</button></div><div className="plan-grid">{(audience==='passenger'?passenger:pro).map(p=><article className={`plan-card ${p.featured?'featured':''}`} key={p.name}>{p.featured&&<span className="plan-badge">PASSENGER ONLY</span>}<h3>{p.name}</h3><p>{p.desc}</p><div className="plan-price">{p.price}<small>{p.desc.includes('month')?'/mo':''}</small></div><ul>{p.features.map(f=><li key={f}><Check size={15}/>{f}</li>)}</ul><Link className={p.featured?'cta':'plan-link'} href="/login">Choose plan <ArrowRight size={15}/></Link></article>)}</div><p className="plan-footnote"><ShieldCheck size={15}/> The ₦60,000 one-time lifetime plan is exclusively for passengers.</p><div id="plans-anchor"/></>;
}
function RankColumn({title,icon,names,rewards,thresholds}:{title:string;icon:React.ReactNode;names:string[];rewards:string[];thresholds:string[]}) { return <div className="rank-column"><h3>{icon}{title}</h3>{names.map((name,i)=><div className="rank-row" key={name}><span className={`rank-medal medal-${i+1}`}>{i+1}</span><span className="rank-name"><b>{name}</b><small>{thresholds[i]}</small></span><span className="rank-reward">{rewards[i]}</span></div>)}</div>; }
