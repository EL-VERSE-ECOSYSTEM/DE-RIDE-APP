import { aiHealthURL } from '@/lib/service-urls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Same-origin health probe for the Amebo/FastAPI service. The browser uses the
 * public AI origin directly when CORS allows it and falls back to this route on
 * networks or deployments that do not expose cross-origin health checks.
 */
export async function GET() {
  const target = aiHealthURL(process.env.NEXT_PUBLIC_AI_BASE_URL || '');
  if (!target) {
    return Response.json({ online: false, error: 'AI service is not configured' }, { status: 503 });
  }
  try {
    const response = await fetch(target, {
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null) as { status?: unknown; provider_configured?: unknown } | null;
    if (!response.ok) {
      return Response.json({ online: false, upstream_status: response.status }, { status: 502 });
    }
    return Response.json({
      online: payload?.status === 'ok',
      provider_configured: typeof payload?.provider_configured === 'boolean' ? payload.provider_configured : null,
    });
  } catch {
    return Response.json({ online: false }, { status: 502 });
  }
}
