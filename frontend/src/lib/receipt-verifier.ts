import { apiGet } from '@/lib/api-client';

export type SignedEnvelope = { claims: string; signature: string; key_id?: string };
export type ReceiptResponse = { id: string; type: string; key_id: string; claims: unknown; signed_payload: string; issued_at: string };

const keyCache = new Map<string, CryptoKey>();

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function decodeBase64URL(value: string): Uint8Array {
  const raw = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

function toBuffer(value: Uint8Array): ArrayBuffer {
  const result = new ArrayBuffer(value.byteLength);
  new Uint8Array(result).set(value);
  return result;
}

async function publicKey(keyID: string): Promise<CryptoKey> {
  const cached = keyCache.get(keyID);
  if (cached) return cached;
  const data = await apiGet<{ algorithm: string; key_id: string; public_key_pem: string }>('/keys/public');
  // Fail closed: never verify a receipt against a key with a different ID.
  if (data.key_id !== keyID || data.algorithm !== 'RS256') throw new Error('The signing key for this receipt is no longer available.');
  const pem = data.public_key_pem.replace(/\\n/g, '\n');
  const body = pem.replace(/-----BEGIN PUBLIC KEY-----|-----END PUBLIC KEY-----|\s/g, '');
  if (!body) throw new Error('Receipt verification key is not configured.');
  const der = Uint8Array.from(atob(body), (char) => char.charCodeAt(0));
  const key = await crypto.subtle.importKey('spki', toBuffer(der), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  keyCache.set(keyID, key);
  return key;
}

/** Verify a signed receipt against the key ID embedded in the envelope and response. */
export async function verifySignedReceipt(response: ReceiptResponse, envelope: SignedEnvelope): Promise<boolean> {
  const keyID = envelope.key_id;
  if (!keyID || keyID !== response.key_id) return false;
  const key = await publicKey(keyID);
  const envelopeClaims = JSON.parse(new TextDecoder().decode(decodeBase64URL(envelope.claims))) as unknown;
  if (canonical(envelopeClaims) !== canonical(response.claims)) return false;
  return await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, toBuffer(decodeBase64URL(envelope.signature)), toBuffer(decodeBase64URL(envelope.claims)));
}
