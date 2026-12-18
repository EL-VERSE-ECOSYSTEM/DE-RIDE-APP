import { timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 25;

const MAX_EMAIL_BYTES = 200_000;

function authorized(request: Request, expectedSecret: string): boolean {
  const authorization = request.headers.get('authorization') ?? '';
  const suppliedSecret = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length)
    : '';
  const supplied = Buffer.from(suppliedSecret);
  const expected = Buffer.from(expectedSecret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function POST(request: Request) {
  const internalSecret = process.env.INTERNAL_EMAIL_SHARED_SECRET ?? '';
  if (internalSecret.length < 32) {
    return Response.json({ error: 'Email delivery is not configured.' }, { status: 503 });
  }
  if (!authorized(request, internalSecret)) {
    return Response.json({ error: 'Unauthorized.' }, { status: 401 });
  }

  const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
  const smtpPort = Number(process.env.SMTP_PORT || '465');
  const smtpUser = process.env.SMTP_USER ?? '';
  const smtpPass = process.env.SMTP_PASS ?? '';
  const fromEmail = process.env.SMTP_FROM_EMAIL || smtpUser;
  const fromName = process.env.SMTP_FROM_NAME || 'DE RIDE';
  if (!smtpUser || !smtpPass || !fromEmail || !Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    return Response.json({ error: 'Email delivery is not configured.' }, { status: 503 });
  }

  const contentLength = Number(request.headers.get('content-length') ?? '0');
  if (contentLength > MAX_EMAIL_BYTES) {
    return Response.json({ error: 'Email payload is too large.' }, { status: 413 });
  }

  let body: { to?: unknown; subject?: unknown; text?: unknown; html?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: 'Invalid email request.' }, { status: 400 });
  }

  if (
    typeof body.to !== 'string' || body.to.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.to) ||
    typeof body.subject !== 'string' || !body.subject.trim() || body.subject.length > 200 || /[\r\n]/.test(body.subject) ||
    typeof body.text !== 'string' || typeof body.html !== 'string' ||
    body.text.length + body.html.length > MAX_EMAIL_BYTES
  ) {
    return Response.json({ error: 'Invalid email request.' }, { status: 400 });
  }

  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpPort === 465,
    auth: { user: smtpUser, pass: smtpPass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  try {
    await transporter.sendMail({
      from: { name: fromName, address: fromEmail },
      to: body.to,
      subject: body.subject,
      text: body.text,
      html: body.html,
    });
    return Response.json({ ok: true });
  } catch (error) {
    console.error('Nodemailer delivery failed:', error instanceof Error ? error.message : 'unknown SMTP error');
    return Response.json({ error: 'Email delivery failed.' }, { status: 502 });
  } finally {
    transporter.close();
  }
}
