/**
 * Canonical service endpoints.
 *
 * Every network-facing helper imports its base URL from here so the public
 * environment contract stays in one place:
 *   NEXT_PUBLIC_API_BASE_URL  - Go API (all authenticated business routes)
 *   NEXT_PUBLIC_AI_BASE_URL   - Amebo/FastAPI service (health + direct probes)
 *   NEXT_PUBLIC_WS_URL        - realtime WebSocket upgrade endpoint
 */

const trimTrailing = (value: string) => value.replace(/\/+$/, '');
const defaultAPIBase = process.env.NODE_ENV === 'production'
  ? 'https://de-ride-app.onrender.com/api/v1'
  : 'http://localhost:8080/api/v1';

export const API_BASE = trimTrailing(process.env.NEXT_PUBLIC_API_BASE_URL || defaultAPIBase);

export const AI_BASE = trimTrailing(process.env.NEXT_PUBLIC_AI_BASE_URL || 'http://localhost:8000/ai/v1');

export const WS_BASE = trimTrailing(process.env.NEXT_PUBLIC_WS_URL || `${API_BASE.replace(/^http/, 'ws')}/ws`);

/**
 * The FastAPI app exposes `/healthz` at its origin, while the configured base
 * URL points at its `/ai/v1` API prefix. Normalise both shapes so deployments
 * can use either `https://ai.example.com` or `https://ai.example.com/ai/v1`.
 */
export function aiHealthURL(base = AI_BASE): string | null {
  try {
    const url = new URL(base);
    let path = trimTrailing(url.pathname);
    if (path.endsWith('/ai/v1')) path = path.slice(0, -'/ai/v1'.length);
    path = trimTrailing(path);
    url.pathname = `${path}/healthz`.replace(/\/{2,}/g, '/');
    url.search = '';
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}
