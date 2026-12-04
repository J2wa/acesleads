import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { ingestInboundEmail, type InboundEmailInput } from '@/lib/inbound-mail';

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

export async function GET() {
  try {
    const secret = await db.getEffectiveInboundMailSecret();
    return jsonOk({
      ok: true,
      service: 'acesleads-inbound-mail',
      configured: Boolean(secret),
      endpoint: '/api/mail/inbound',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Health check failed.';
    return jsonError(message, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    const expectedSecret = await db.getEffectiveInboundMailSecret();
    if (!expectedSecret) {
      return jsonError(
        'Inbound mail webhook secret is not configured yet. Open ACES Leads -> Shared Inbox -> Cloudflare Setup and generate a secret first.',
        503
      );
    }

    const providedSecret = extractProvidedSecret(req);
    if (!providedSecret || !safeSecretEqual(providedSecret, expectedSecret)) {
      return jsonError('Unauthorized: invalid or missing x-aces-mail-secret.', 401);
    }

    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    let payload: InboundEmailInput;

    if (
      contentType.includes('message/rfc822') ||
      contentType.includes('text/plain')
    ) {
      const rawMime = await req.text();
      payload = {
        raw_mime: rawMime,
        from: req.headers.get('x-mail-from') || undefined,
        to: req.headers.get('x-mail-to') || undefined,
        source: 'cloudflare_worker',
      };
    } else {
      const body = (await req.json()) as InboundEmailInput;
      payload = {
        ...body,
        source: body.source || 'cloudflare_worker',
      };
    }

    const result = await ingestInboundEmail(payload);

    return jsonOk({
      ok: true,
      id: result.email.id,
      deduplicated: result.deduplicated,
      to_email: result.email.to_email,
      from_email: result.email.from_email,
      subject: result.email.subject,
      matched_company_id: result.email.company_id,
      matched_contact_id: result.email.contact_id,
      matched_outreach_id: result.email.outreach_log_id,
      updated_outreach_id: result.updatedOutreachId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to process inbound email.';
    return jsonError(message, 400);
  }
}
