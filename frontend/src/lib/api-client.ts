import { friendlyError } from '@/lib/error-messages';
import { clientContextHeaders } from '@/lib/client-context';
import { AI_BASE, API_BASE, WS_BASE, aiHealthURL } from '@/lib/service-urls';

export { AI_BASE, API_BASE, WS_BASE };
const DEFAULT_TIMEOUT_MS = 15_000;
const FORM_REQUEST_TIMEOUT_MS = 28_000;
export const OTP_REQUEST_TIMEOUT_MS = 25_000;
export const AI_REQUEST_TIMEOUT_MS = 75_000;
let refreshInFlight: Promise<string | null> | null = null;

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;
  readonly data?: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export function retryAfterSeconds(error: unknown): number {
  if (!(error instanceof ApiError)) return 0;
  const seconds = Number(error.data?.retry_after_seconds);
  return Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 0;
}

function storage(): Storage | null {
  return typeof window === 'undefined' ? null : window.sessionStorage;
}

export function getAccessToken(): string | null {
  return storage()?.getItem('deride_access_token') ?? null;
}

export function getRefreshToken(): string | null {
  return storage()?.getItem('deride_refresh_token') ?? null;
}

/** True when the tab still holds a usable access or refresh token. */
export function hasSession(): boolean {
  return Boolean(getAccessToken() || getRefreshToken());
}

export function saveSession(tokens: { access_token: string; refresh_token: string }): void {
  const store = storage();
  if (!store) return;
  store.setItem('deride_access_token', tokens.access_token);
  store.setItem('deride_refresh_token', tokens.refresh_token);
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal;
    return await fetch(url, { ...init, signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new DOMException('Request timed out', 'TimeoutError');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function networkError(error: unknown, context: 'request' | 'refresh' = 'request'): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof DOMException && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return new ApiError('DE RIDE did not respond in time. Check your connection and try again.', 408);
  }
  return new ApiError(
    context === 'refresh'
      ? 'We could not renew your session. Check your connection and try again.'
      : 'We could not reach DE RIDE. Check your connection and try again.',
    0,
  );
}

async function rotateAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  const refresh = storage()?.getItem('deride_refresh_token');
  if (!refresh) return null;
  refreshInFlight = (async () => {
    try {
      const response = await fetchWithTimeout(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      });
      if (!response.ok) { clearSession(); return null; }
      const tokens = await response.json() as { access_token: string; refresh_token: string };
      saveSession(tokens);
      return tokens.access_token;
    } catch (error) {
      // A network failure is not proof that the refresh token is invalid.
      // Throw so the caller keeps the session instead of logging the user out.
      throw networkError(error, 'refresh');
    }
  })();
  try { return await refreshInFlight; } finally { refreshInFlight = null; }
}

export function clearSession() {
  storage()?.removeItem('deride_access_token');
  storage()?.removeItem('deride_refresh_token');
}

export async function signOut(): Promise<void> {
  const refresh = storage()?.getItem('deride_refresh_token');
  try {
    if (refresh) {
      await fetchWithTimeout(`${API_BASE}/auth/logout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refresh }),
      }).catch(() => undefined);
    }
  } finally { clearSession(); }
}

export type AccountProfile = {
  id: string; email: string; display_name: string; active_role: string; roles: string[];
  email_verified: boolean; biker_approved: boolean; dispatch_approved: boolean; gps_opt_in: boolean;
  language_pref: string;
  wallet_pin_set?: boolean; is_wallet_locked?: boolean;
  wallet_pin_locked_until?: string | null; email_alerts?: boolean;
  created_at: string; wallet_balance_ngn: number; amebo_free_tokens: number;
  amebo_purchased_tokens: number; amebo_free_expires_at: string | null;
};

/**
 * The single entry point for authenticated and public API calls.
 * It attaches the bearer token, rotates it once on 401, and normalizes errors.
 */
export async function apiRequest(path: string, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<Response> {
  const headers = new Headers(init.headers);
  for (const [name, value] of Object.entries(clientContextHeaders())) headers.set(name, value);
  const token = getAccessToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response: Response;
  try {
    response = await fetchWithTimeout(`${API_BASE}${path}`, { ...init, cache: init.cache ?? 'no-store', headers }, timeoutMs);
  } catch (error) {
    throw networkError(error);
  }

  if (response.status === 401 && path !== '/auth/refresh') {
    let rotated: string | null;
    try {
      rotated = await rotateAccessToken();
    } catch (error) {
      throw networkError(error, 'refresh');
    }
    if (rotated) {
      headers.set('Authorization', `Bearer ${rotated}`);
      try {
        response = await fetchWithTimeout(`${API_BASE}${path}`, { ...init, cache: init.cache ?? 'no-store', headers }, timeoutMs);
      } catch (error) {
        throw networkError(error);
      }
    } else {
      clearSession();
    }
  }

  if (!response.ok && response.headers.get('content-type')?.includes('application/json')) {
    const payload = await response.clone().json().catch(() => null) as { error?: unknown; message?: unknown } | null;
    if (payload && typeof payload === 'object') {
      const raw = typeof payload.error === 'string' ? payload.error : payload.message;
      payload.message = friendlyError(raw, response.status >= 500 ? 'DE RIDE is having a moment. Please try again shortly.' : 'We couldn’t complete that request. Check the details and try again.');
      const responseHeaders = new Headers(response.headers);
      responseHeaders.delete('content-length');
      responseHeaders.delete('content-encoding');
      return new Response(JSON.stringify(payload), { status: response.status, statusText: response.statusText, headers: responseHeaders });
    }
  }
  return response;
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const payload = await response.clone().json().catch(() => null) as { error?: unknown; message?: unknown } | null;
    const code = typeof payload?.error === 'string' ? payload.error : undefined;
    const fallback = response.status === 0
      ? 'We could not reach DE RIDE. Check your connection and try again.'
      : 'We couldn’t complete that request. Check the details and try again.';
    const message = typeof payload?.message === 'string' && payload.message.trim()
      ? payload.message
      : friendlyError(code ?? payload?.message, fallback);
    throw new ApiError(message, response.status, code, payload ?? undefined);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

function jsonHeaders(existing?: HeadersInit): Headers {
  const headers = new Headers(existing);
  if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return headers;
}

export async function apiGet<T>(path: string, init: RequestInit = {}): Promise<T> {
  return parseResponse<T>(await apiRequest(path, { ...init, method: 'GET' }));
}

export async function apiPost<T>(path: string, body?: unknown, init: RequestInit = {}, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
  return parseResponse<T>(await apiRequest(path, {
    ...init,
    method: 'POST',
    headers: jsonHeaders(init.headers),
    body: body === undefined ? init.body : JSON.stringify(body),
  }, timeoutMs));
}

export async function apiPostForm<T>(path: string, body: FormData, init: RequestInit = {}, timeoutMs = FORM_REQUEST_TIMEOUT_MS): Promise<T> {
  const headers = new Headers(init.headers);
  headers.delete('Content-Type');
  return parseResponse<T>(await apiRequest(path, { ...init, method: 'POST', headers, body }, timeoutMs));
}

export async function apiPatch<T>(path: string, body: unknown, init: RequestInit = {}): Promise<T> {
  return parseResponse<T>(await apiRequest(path, {
    ...init,
    method: 'PATCH',
    headers: jsonHeaders(init.headers),
    body: JSON.stringify(body),
  }));
}

export async function apiPut<T>(path: string, body: unknown, init: RequestInit = {}): Promise<T> {
  return parseResponse<T>(await apiRequest(path, {
    ...init,
    method: 'PUT',
    headers: jsonHeaders(init.headers),
    body: JSON.stringify(body),
  }));
}

export async function apiDelete<T>(path: string, init: RequestInit = {}): Promise<T> {
  return parseResponse<T>(await apiRequest(path, { ...init, method: 'DELETE' }));
}

export async function fetchProfile(): Promise<AccountProfile | null> {
  if (!getAccessToken()) return null;
  try {
    const result = await apiGet<unknown>('/me');
    if (!result || typeof result !== 'object') return null;
    if ('profile' in result) return (result as { profile?: AccountProfile }).profile ?? null;
    return result as AccountProfile;
  } catch {
    return null;
  }
}

/** Check the public health endpoint so auth screens can show real connection state. */
export async function checkConnection(): Promise<boolean> {
  try {
    const response = await fetchWithTimeout(`${API_BASE}/health`, { cache: 'no-store' });
    return response.ok;
  } catch {
    return false;
  }
}

export type AIConnection = { online: boolean; providerConfigured: boolean | null };

/**
 * Probe the configured AI service. The browser tries the public `/healthz`
 * endpoint first; if the deployment blocks cross-origin health checks we fall
 * back to the same-origin Next.js proxy so the UI still reports real state.
 */
export async function checkAIConnection(): Promise<AIConnection> {
  const direct = aiHealthURL();
  if (direct) {
    try {
      const response = await fetchWithTimeout(direct, { cache: 'no-store' }, 20_000);
      if (response.ok) {
        const payload = await response.json().catch(() => null) as { status?: unknown; provider_configured?: unknown } | null;
        if (payload && typeof payload === 'object' && 'status' in payload) {
          return {
            online: payload.status === 'ok',
            providerConfigured: typeof payload.provider_configured === 'boolean' ? payload.provider_configured : null,
          };
        }
      }
    } catch {
      // Cross-origin AI services may not expose CORS; the proxy below still
      // verifies the same upstream from the Next.js server.
    }
  }
  try {
    const response = await fetchWithTimeout('/api/ai/health', { cache: 'no-store' }, 20_000);
    if (!response.ok) return { online: false, providerConfigured: null };
    const payload = await response.json() as { online?: unknown; provider_configured?: unknown };
    return {
      online: payload.online === true,
      providerConfigured: typeof payload.provider_configured === 'boolean' ? payload.provider_configured : null,
    };
  } catch {
    return { online: false, providerConfigured: null };
  }
}

// Browsers cannot attach an Authorization header to a WebSocket handshake. Get
// a short-lived ticket over the authenticated API, then use it for the upgrade.
export async function openAuthenticatedWebSocket(): Promise<WebSocket> {
  if (typeof window === 'undefined') throw new Error('WebSockets are only available in the browser');
  const { ticket } = await apiPost<{ ticket: string }>('/ws-ticket');
  const url = new URL(WS_BASE);
  url.searchParams.set('ticket', ticket);
  return new WebSocket(url);
}
