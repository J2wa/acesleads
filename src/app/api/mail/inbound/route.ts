import crypto from 'node:crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk } from '@/lib/api-helpers';
import { db } from '@/lib/db';

function safeSecretEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractProvidedSecret(req: NextRequest): string {
  const headerSecret = req.headers.get('x-aces-mail-secret')?.trim();
  if (headerSecret) return headerSecret;

  const auth = req.headers.get('authorization')?.trim() || '';
  if (/^bearer\s+/i.test(auth)) {
    return auth.replace(/^bearer\s+/i, '').trim();
  }

  const querySecret = req.nextUrl.searchParams.get('secret')?.trim();
  return querySecret || '';
}

const MAIL_ENDPOINT = 'https://mail.acesintelligence.xyz/api/mail/legacy-inbound';

export async function GET() {
  return jsonOk({ ok: true, service: 'aces-mail-forwarding', destination: MAIL_ENDPOINT });
}

// Compatibility endpoint for the deployed Cloudflare worker. The destination
// performs parsing, mailbox routing, deduplication and storage.
export async function POST(req: NextRequest) {
  const secret = process.env.ACES_LEGACY_INBOUND_SECRET;
  if (!secret || secret.length < 32) return jsonError('ACES Mail forwarding is unavailable.', 503);
  try {
    const inboundSecret = await db.getEffectiveInboundMailSecret();
    const provided = extractProvidedSecret(req);
    if (!inboundSecret || !provided || !safeSecretEqual(provided, inboundSecret)) {
      return jsonError('Unauthorized: invalid inbound secret.', 401);
    }
    const raw = await req.text();
    if (Buffer.byteLength(raw) > 4 * 1024 * 1024) return jsonError('Message is too large.', 413);
    const mime = /^(message\/rfc822|text\/plain)/i.test(req.headers.get('content-type') || '');
    const body = mime ? JSON.stringify({
      raw_mime: raw,
      from: req.headers.get('x-mail-from'),
      to: req.headers.get('x-mail-to'),
    }) : raw;
    const response = await fetch(MAIL_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-aces-mail-secret': secret },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(25000),
    });
    return new Response(response.body, {
      status: response.status,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    });
  } catch {
    return jsonError('Could not forward the message to ACES Mail.', 503);
  }
}
