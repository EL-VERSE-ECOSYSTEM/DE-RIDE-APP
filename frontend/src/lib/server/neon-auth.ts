import { neon } from '@neondatabase/serverless';
import { jwtVerify } from 'jose';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Error returned by the Next.js server helpers that protect Neon-backed
 * endpoints. `status` maps to an HTTP status, `code` is a stable client code.
 */
export class NeonAuthError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
    this.name = 'NeonAuthError';
  }
}

export type NeonUser = { userID: string; role: string };

/**
 * Verify a DE RIDE access token and confirm the matching refresh session.
 *
 * The Go API already performs these checks for business routes. The Neon
 * server routes are a separate trust boundary (they talk directly to Postgres),
 * so they repeat the important parts: signature, access-token shape, live
 * session, active user and suspension state.
 */
export async function requireNeonUser(request: Request): Promise<NeonUser> {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
  const secret = process.env.JWT_ACCESS_SECRET;
  const databaseURL = process.env.DATABASE_URL;
  if (!token || !secret || secret.length < 32) {
    throw new NeonAuthError(401, 'ERR_AUTH_REQUIRED');
  }
  if (!databaseURL) {
    throw new NeonAuthError(503, 'ERR_AUTH_UNAVAILABLE');
  }

  let payload: Awaited<ReturnType<typeof jwtVerify>>['payload'];
  try {
    ({ payload } = await jwtVerify(token, new TextEncoder().encode(secret), { algorithms: ['HS256'] }));
  } catch {
    throw new NeonAuthError(401, 'ERR_INVALID_TOKEN');
  }

  // Refresh tokens are signed with a different secret, but reject the shape
  // explicitly so a future key reuse mistake cannot widen this endpoint.
  if (payload.token_type !== undefined && payload.token_type !== 'access') {
    throw new NeonAuthError(401, 'ERR_INVALID_TOKEN');
  }

  const userID = typeof payload.sub === 'string' ? payload.sub : '';
  const sessionID = typeof payload.sid === 'string' ? payload.sid : '';
  const tokenRole = typeof payload.role === 'string' ? payload.role : '';
  if (!UUID.test(userID) || !UUID.test(sessionID) || !tokenRole) {
    throw new NeonAuthError(401, 'ERR_INVALID_TOKEN');
  }

  const sql = neon(databaseURL);
  const rows = await sql`
    SELECT u.active_role AS role, u.suspended_at,
           EXISTS(
             SELECT 1 FROM auth_refresh_tokens r
             WHERE r.id = ${sessionID}::uuid
               AND r.user_id = ${userID}::uuid
               AND r.revoked_at IS NULL
               AND r.expires_at > now()
           ) AS session_active
    FROM users u
    WHERE u.id = ${userID}::uuid
  ` as Array<{ role: string; suspended_at: string | null; session_active: boolean }>;

  const row = rows[0];
  if (!row) throw new NeonAuthError(401, 'ERR_USER_NOT_FOUND');
  if (!row.session_active) throw new NeonAuthError(401, 'ERR_SESSION_REVOKED');
  if (row.suspended_at) throw new NeonAuthError(403, 'ERR_ACCOUNT_SUSPENDED');
  // A token issued before a role switch must not inherit the new role here.
  if (tokenRole !== row.role) throw new NeonAuthError(401, 'ERR_STALE_ROLE_TOKEN');

  return { userID, role: row.role };
}
