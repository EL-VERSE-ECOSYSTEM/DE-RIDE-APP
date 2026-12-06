import { neon } from '@neondatabase/serverless';
import { createRealtime, rawSql } from '@neon/realtime/server';
import { NeonAuthError, requireNeonUser } from '@/lib/server/neon-auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type LiveQueryRequest = { kind?: 'support-messages' | 'disputes'; case_id?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
  try {
    const realtimeSecret = process.env.NEON_REALTIME_SECRET;
    const databaseURL = process.env.DATABASE_URL;
    if (!realtimeSecret || !databaseURL) return Response.json({ error: 'ERR_REALTIME_UNAVAILABLE' }, { status: 503 });

    // requireNeonUser also confirms the refresh session is still live and the
    // account is not suspended, so a signed access token alone is not enough.
    const { userID, role } = await requireNeonUser(request);
    const input = await request.json() as LiveQueryRequest;
    const database = neon(databaseURL);
    const realtime = createRealtime({ secret: realtimeSecret, db: decodeURIComponent(new URL(databaseURL).pathname.slice(1)) });
    const isAdmin = role === 'ADMIN';

    if (input.kind === 'support-messages') {
      if (!input.case_id || !UUID.test(input.case_id)) return Response.json({ error: 'ERR_INVALID_REQUEST' }, { status: 400 });
      const cases = await database`SELECT requester_id FROM support_cases WHERE id=${input.case_id}::uuid` as Array<{ requester_id: string }>;
      if (!cases.length) return Response.json({ error: 'ERR_SUPPORT_CASE_NOT_FOUND' }, { status: 404 });
      // Administrators can watch any case. Customers can only watch their own.
      if (!isAdmin && cases[0].requester_id !== userID) {
        return Response.json({ error: 'ERR_SUPPORT_CASE_NOT_FOUND' }, { status: 404 });
      }
      const visibility = isAdmin ? '' : ' AND internal_note = false';
      const query = rawSql<{ id: string; sender_id: string; body: string; internal_note?: boolean; attachment_media_id: string | null; created_at: string }>(
        `SELECT id, sender_id, body, internal_note, attachment_media_id, created_at FROM support_messages WHERE case_id = $1::uuid${visibility} ORDER BY created_at ASC`,
        [input.case_id],
      );
      return Response.json({ sealedQuery: await realtime.seal({ query }) });
    }

    if (input.kind === 'disputes') {
      const scope = isAdmin ? '' : ' WHERE opened_by = $1::uuid';
      const query = rawSql<{ id: string; reason: string; status: string; resolution: string | null; created_at: string; resolved_at: string | null }>(
        `SELECT id, reason, status, resolution, created_at, resolved_at FROM disputes${scope} ORDER BY created_at DESC LIMIT 100`,
        isAdmin ? [] : [userID],
      );
      return Response.json({ sealedQuery: await realtime.seal({ query }) });
    }

    return Response.json({ error: 'ERR_INVALID_REQUEST' }, { status: 400 });
  } catch (error) {
    if (error instanceof NeonAuthError) {
      return Response.json({ error: error.code }, { status: error.status });
    }
    return Response.json({ error: 'ERR_REALTIME_UNAVAILABLE' }, { status: 503 });
  }
}
