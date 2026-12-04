'use client';

import { useMemo, useState } from 'react';
import { Check, Wallet } from 'lucide-react';

type RefundKind = 'cancel' | 'late' | 'no-show';

/** Illustrative fee preview only; the backend remains authoritative. No live booking occurs here. */
export function FareRefundSimulator() {
  const [fare, setFare] = useState(3500);
  const [refund, setRefund] = useState<RefundKind>('cancel');
  // Mirrors backend/internal/finance/rules.go in naira (kobo math rounded up to whole naira).
  const fee = useMemo(() => {
    const subtotal = fare + 20;
    const calculated = Math.floor((subtotal * 15) / 1000) + (subtotal >= 2500 ? 100 : 0);
    return Math.min(2000, calculated);
  }, [fare]);
  const amount = Math.floor(fare * (refund === 'cancel' ? 1 : refund === 'late' ? 0.8 : 0.4));
  const labels: Record<RefundKind, string> = { cancel: 'Cancel before departure · 100%', late: 'Late arrival · 80%', 'no-show': 'No-show · 40%' };

  return (
    <div className="simulator">
      <div className="simulator-input">
        <div className="sim-label">TICKET BASE FARE</div>
        <div className="fare-input"><span>₦</span><input aria-label="Ticket fare" type="number" min={0} max={500000} step={100} value={fare} onChange={(event) => setFare(Math.max(0, Math.min(500000, Number(event.target.value) || 0)))} /></div>
        <input aria-label="Adjust ticket fare" className="fare-slider" type="range" min={500} max={20000} step={100} value={Math.max(500, Math.min(20000, fare))} onChange={(event) => setFare(Number(event.target.value))} />
        <div className="range-labels"><span>₦500</span><span>₦20,000</span></div>
        <p>Move the slider or enter any fare amount. This is a calculator, not a live booking.</p>
      </div>
      <div className="simulator-breakdown">
        <h3>Your checkout</h3>
        <div className="break-row"><span>Base fare</span><b>₦{fare.toLocaleString()}</b></div>
        <div className="break-row"><span>DE RIDE platform fee</span><b>₦20</b></div>
        <div className="break-row"><span>Paystack processing <small>(1.5% + ₦100*)</small></span><b>₦{fee.toLocaleString()}</b></div>
        <div className="break-total"><span>Total at checkout</span><b>₦{(fare + 20 + fee).toLocaleString()}</b></div>
        <small className="fee-note">*₦100 waived when the subtotal is under ₦2,500. Fee capped at ₦2,000.</small>
      </div>
      <div className="simulator-refund">
        <div className="sim-label">REFUND PREVIEW</div>
        <div className="refund-options">{(Object.keys(labels) as RefundKind[]).map((key) => <button className={refund === key ? 'active' : ''} onClick={() => setRefund(key)} key={key}>{labels[key]}</button>)}</div>
        <div className="refund-result"><span>Refund to DE RIDE Wallet</span><b>₦{amount.toLocaleString()}</b></div>
        <div className="destination-toggle"><button className="active" type="button"><Wallet size={15} /> DE RIDE Wallet only</button></div>
        <p><Check size={14} /> Refund applies to the base fare only. The backend verifies scan and arrival timing before any refund is approved; original-funding and bank refunds are not available.</p>
      </div>
    </div>
  );
}
