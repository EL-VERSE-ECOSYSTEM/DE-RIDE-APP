import { apiGet } from '@/lib/api-client';
import { ReceiptResponse, verifySignedReceipt } from '@/lib/receipt-verifier';

export type Bank = {
  code: string;
  name: string;
  slug?: string;
  type?: string;
  active?: boolean;
  supports_transfer?: boolean;
};

export type BankAccount = {
  id: string;
  bank_code: string;
  bank_name: string;
  last4: string;
  account_name: string;
  status: string;
  is_default: boolean;
  created_at: string;
};

export const MIN_WITHDRAWAL_NGN = 1_000;
export const MAX_WITHDRAWAL_NGN = 5_000_000;
export const WITHDRAWAL_FEE_NGN = 30;

export type WalletSecurityState = {
  pin_set: boolean;
  is_wallet_locked: boolean;
  wallet_pin_locked_until?: string | null;
  email_alerts: boolean;
  withdrawal_fee_ngn: number;
  min_withdrawal_ngn: number;
  max_withdrawal_ngn: number;
};

export function withdrawalBreakdown(amount: number) {
  const payout = Number.isFinite(amount) ? Math.max(0, Math.trunc(amount)) : 0;
  return {
    payout,
    fee: WITHDRAWAL_FEE_NGN,
    debit: payout + WITHDRAWAL_FEE_NGN,
  };
}

export function withdrawalAmountValid(amount: number): boolean {
  return Number.isSafeInteger(amount) && amount >= MIN_WITHDRAWAL_NGN && amount <= MAX_WITHDRAWAL_NGN;
}

/** Epoch-ms deadline for a lockout of `seconds`, kept out of component render. */
export function lockoutDeadline(seconds: number): number {
  return Date.now() + Math.max(0, seconds) * 1000;
}

export function secondsUntil(iso: string | null | undefined): number {
  if (!iso) return 0;
  const remaining = new Date(iso).getTime() - Date.now();
  return remaining > 0 ? Math.ceil(remaining / 1000) : 0;
}

export function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(safe / 60);
  const seconds = safe % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export type Withdrawal = {
  id: string;
  amount_ngn: number;
  fee_ngn: number;
  net_amount_ngn: number;
  debit_amount_ngn?: number;
  status: string;
  reference: string;
  transfer_code?: string | null;
  failure_reason?: string | null;
  created_at: string;
  settled_at?: string | null;
  bank_name: string;
  last4: string;
  account_name: string;
  receipt_id?: string | null;
  signed_receipt?: string | null;
  email?: string;
  display_name?: string;
};

/** Useful while Paystack's bank list is briefly unavailable. */
export const FALLBACK_BANKS: Bank[] = [
  { code: '044', name: 'Access Bank' },
  { code: '063', name: 'Access Bank Plc' },
  { code: '014', name: 'Citibank Nigeria' },
  { code: '050', name: 'Ecobank Nigeria' },
  { code: '070', name: 'Fidelity Bank' },
  { code: '011', name: 'First Bank of Nigeria' },
  { code: '058', name: 'Guaranty Trust Bank' },
  { code: '069', name: 'Heritage Bank' },
  { code: '301', name: 'Jaiz Bank' },
  { code: '082', name: 'Keystone Bank' },
  { code: '526', name: 'Parallex Bank' },
  { code: '076', name: 'Polaris Bank' },
  { code: '221', name: 'Stanbic IBTC Bank' },
  { code: '068', name: 'Standard Chartered Bank' },
  { code: '232', name: 'Sterling Bank' },
  { code: '090', name: 'Unity Bank' },
  { code: '033', name: 'United Bank for Africa' },
  { code: '032', name: 'Union Bank of Nigeria' },
  { code: '215', name: 'VFD Microfinance Bank' },
  { code: '083', name: 'Wema Bank' },
  { code: '057', name: 'Zenith Bank' },
];

export const money = (value: number) =>
  new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 }).format(value);

export function statusBadgeClass(status: string): string {
  if (status === 'SUCCEEDED') return 'badge badge--ok';
  if (['FAILED', 'REJECTED', 'REVERSED'].includes(status)) return 'badge badge--bad';
  if (['PENDING_REVIEW', 'APPROVED', 'PROCESSING'].includes(status)) return 'badge badge--warn';
  return 'badge';
}

export function statusCopy(status: string): string {
  return status.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
}

export function bankAccountLabel(account: Pick<BankAccount | Withdrawal, 'bank_name' | 'last4'>): string {
  return `${account.bank_name} •••• ${account.last4}`;
}

export function withdrawalNeedsAttention(item: Withdrawal): boolean {
  return ['FAILED', 'REJECTED', 'REVERSED'].includes(item.status);
}

export function canReview(item: Withdrawal): boolean {
  return item.status === 'PENDING_REVIEW';
}

type Envelope = { claims: string; signature: string; key_id?: string };

export async function downloadWithdrawalReceipt(receiptId: string, fallbackId: string): Promise<string> {
  const response = await apiGet<ReceiptResponse>(`/transactions/${encodeURIComponent(receiptId)}/receipt`);
  const envelope = JSON.parse(response.signed_payload) as Envelope;
  if (!await verifySignedReceipt(response, envelope)) throw new Error('This receipt could not be verified.');
  const blob = new Blob([JSON.stringify({
    type: response.type,
    key_id: response.key_id,
    claims: response.claims,
    signed_payload: envelope,
    issued_at: response.issued_at,
  }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `deride-withdrawal-receipt-${fallbackId}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  return 'Signature verified. Receipt downloaded.';
}
