'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Bike, BusFront, Check, CircleDot, LockKeyhole, MapPinned, Package, ShieldCheck, Smartphone, Users } from 'lucide-react';

const roles = [
  { title: 'Passengers', icon: Users, link: '/auth/register', description: 'Pick a seat, see a clear fare breakdown and travel with a signed QR pass and manual backup code.', points: ['Live parks and published trips', 'Signed QR pass with manual backup code', 'Wallet refunds after backend eligibility checks'], type: 'passenger' },
  { title: 'Bus Drivers', icon: BusFront, link: '/auth/register', description: 'Publish trips, manage boarding and update seat availability with built-in safety controls.', points: ['Opt-in foreground GPS with consent', 'Capacity and departure changes protected by a 120-second lock', 'Online QR scanner with offline QR verification'], type: 'driver' },
  { title: 'Bike Riders', icon: Bike, link: '/auth/register', description: 'See ride orders assigned to approved bikers and switch to dispatch mode when both profiles are approved.', points: ['Wallet-funded ride orders', 'One-tap switch between biker and dispatch modes', 'Order updates while the workspace is open'], type: 'biker' },
  { title: 'Dispatch Riders', icon: Package, link: '/auth/register', description: 'Pick up parcels and complete deliveries with receiver-code confirmation at handoff.', points: ['Parcel order feed', 'Six-digit receiver confirmation code', 'Switch back to biker mode when dual-verified'], type: 'dispatch' },
  { title: 'Park Operators', icon: MapPinned, link: '/auth/register', description: 'Coordinate assigned terminal trips and follow vehicle verification and trip activity.', points: ['Terminal trip board', 'Vehicle registration and document review', 'Trip lifecycle controls'], type: 'operator' },
  { title: 'DE RIDE Admin', icon: ShieldCheck, link: '/auth/login', description: 'Monitor network activity and coordinate urgent safety escalations nationwide.', points: ['Live trip and park map', 'Role, KYC and support queues', 'Safety escalation room'], type: 'admin' },
];

export function RoleShowcaseTabs() {
  const [active, setActive] = useState(0);
  const role = roles[active];
  const Icon = role.icon;
  return (
    <div className="role-showcase">
      <div className="role-tabs" role="tablist" aria-label="DE RIDE user portals">
        {roles.map((item, index) => {
          const TabIcon = item.icon;
          return <button role="tab" aria-selected={active === index} className={active === index ? 'active' : ''} key={item.title} onClick={() => setActive(index)}><TabIcon size={17} /><span>{item.title}</span></button>;
        })}
      </div>
      <article className="role-panel" role="tabpanel">
        <div className="role-detail">
          <span className="role-icon"><Icon size={24} /></span>
          <span className="eyebrow">PORTAL 0{active + 1} / 06</span>
          <h3>{role.title}</h3>
          <p>{role.description}</p>
          <ul>{role.points.map((point) => <li key={point}><Check size={16} />{point}</li>)}</ul>
          <Link className="cta" href={role.link}>{active === 0 ? 'Start your journey' : `Explore ${role.title}`} <ArrowRight size={16} /></Link>
        </div>
        <IllustrativePreview type={role.type} />
      </article>
    </div>
  );
}

/** Clearly labelled interface illustration — these numbers are not live data. */
function IllustrativePreview({ type }: { type: string }) {
  return (
    <div className={`portal-preview preview-${type}`}>
      <div className="preview-toolbar">
        <span className="window-dots"><i /><i /><i /></span>
        <span>DE RIDE · {type.toUpperCase()} · INTERFACE PREVIEW</span>
        <span className="preview-online"><CircleDot size={10} /> EXAMPLE</span>
      </div>
      {type === 'passenger' ? (
        <div className="mock-booking">
          <div>
            <div className="mock-route"><span>BERGER · LAGOS</span><ArrowRight size={14} /><span>KUTO · OGUN</span></div>
            <h4>Choose your seat</h4>
            <div className="seat-grid">{Array.from({ length: 14 }, (_, index) => <span className={index === 6 ? 'chosen' : index === 3 || index === 9 ? 'taken' : ''} key={index}>{index === 6 ? '✓' : String(index + 1).padStart(2, '0')}</span>)}</div>
          </div>
          <div className="mock-summary">
            <small>FARE SUMMARY</small><b>₦3,500</b>
            <span>Platform fee <i>₦20</i></span>
            <span>Paystack fee <i>₦154</i></span>
            <button><LockKeyhole size={12} /> Secure checkout</button>
            <div className="mock-refunds"><Check size={13} /> Wallet refund preview</div>
          </div>
        </div>
      ) : type === 'driver' ? (
        <div className="mock-driver">
          <div className="driver-status"><span className="online-dot" /> Trip boarding <b>EXAMPLE</b></div>
          <div className="driver-route"><span>Berger Terminal</span><i /><span>Kuto Park Abeokuta</span></div>
          <div className="capacity-box">
            <div><small>SEATS AVAILABLE</small><b>3 <i>/ 14</i></b></div>
            <div><small>DEPARTURE</small><b>11:45 <i>AM</i></b></div>
            <span className="cooldown"><LockKeyhole size={14} /> 120s update lock</span>
          </div>
          <div className="gps-consent"><Smartphone size={16} /><span><b>Foreground GPS sharing</b><small>Only during an active trip, with consent</small></span><Check size={16} /></div>
        </div>
      ) : type === 'biker' ? (
        <div className="mock-radar">
          <div className="radar-circle radar-a" /><div className="radar-circle radar-b" /><div className="radar-circle radar-c" />
          <span className="radar-center"><Bike size={18} /></span>
          <span className="radar-user user-a"><Users size={14} /></span>
          <span className="radar-user user-b"><Users size={14} /></span>
          <span className="radar-ride"><b>Ride order</b><small>Pickup and drop-off shown in workspace</small><button>View order <ArrowRight size={12} /></button></span>
          <span className="mode-switch">BIKER MODE <i /> DISPATCH</span>
        </div>
      ) : type === 'dispatch' ? (
        <div className="mock-delivery">
          {[['AVAILABLE PICKUP', 'Parcel details shown in workspace', 'Wallet funded'], ['ACTIVE DELIVERY', 'Parcel details shown in workspace', 'Receiver code required']].map(([status, detail, extra]) => (
            <div className="delivery-row" key={status}>
              <span className="package-icon"><Package size={17} /></span>
              <div><small>{status}</small><b>{detail}</b><span>{extra}</span></div>
              <ArrowRight size={16} />
            </div>
          ))}
          <div className="proof-card"><ShieldCheck size={16} /><span><b>Receiver confirmation</b><small>Six-digit code at handoff</small></span><Check size={18} /></div>
        </div>
      ) : type === 'operator' ? (
        <div className="mock-terminal">
          <div className="terminal-stats"><span><small>TRIP BOARD</small><b>EXAMPLE</b></span><span><small>ASSIGNED PARK</small><b>YOUR PARK</b></span><span><small>VEHICLE DOCS</small><b>REVIEW</b></span></div>
          <div className="bay-list">{[['TRIP 01', 'Lagos → Abeokuta', 'Boarding'], ['TRIP 04', 'Lagos → Ibadan', 'On time'], ['TRIP 07', 'Lagos → Sagamu', 'Boarding']].map(([trip, route, status]) => <div key={trip}><b>{trip}</b><span>{route}</span><i>{status}</i></div>)}</div>
          <button className="fleet-button"><BusFront size={14} /> Vehicle verification</button>
        </div>
      ) : (
        <div className="mock-command">
          <div className="command-map"><span className="command-point point-a" /><span className="command-point point-b" /><span className="command-point point-c" /><span className="command-route" /><span className="command-map-label">NIGERIA NETWORK · 36 STATES + FCT</span></div>
          <div className="sos-card"><span><ShieldCheck size={17} /></span><div><small>SAFETY ESCALATION</small><b>Trip safety request</b><p>Passenger ↔ DE RIDE Admin ↔ Driver</p></div><button>Open case</button></div>
          <div className="admin-metrics"><span><i /> Live trips <b>from API</b></span><span><i /> Parks <b>from API</b></span><span><i /> Queue <b>from API</b></span></div>
        </div>
      )}
    </div>
  );
}
