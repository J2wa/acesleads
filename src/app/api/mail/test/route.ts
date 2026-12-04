import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { ingestInboundEmail } from '@/lib/inbound-mail';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      from_email?: string;
      from_name?: string;
      to_email?: string;
      subject?: string;
      text?: string;
      use_raw_mime?: boolean;
    };

    const [companies, contacts] = await Promise.all([
      db.listCompanies(),
      db.listContacts(),
    ]);

    const sampleContact = contacts.find((c) => c.email) || null;
    const sampleCompany = sampleContact
      ? companies.find((c) => c.id === sampleContact.company_id) || companies[0] || null
      : companies[0] || null;

    const fromEmail =
      (body.from_email || '').trim() ||
      sampleContact?.email ||
      `vincent@${sampleCompany?.domain || 'primeintellect.ai'}`;
    const fromName =
      (body.from_name || '').trim() ||
      sampleContact?.full_name ||
      'Vincent Tan';
    const toEmail =
      (body.to_email || '').trim() ||
      (user.email.endsWith('@acesintelligence.xyz')
        ? user.email
        : 'joshua@acesintelligence.xyz');
    const subject =
      (body.subject || '').trim() ||
      `Re: Human review team for ${sampleCompany?.name || 'our upcoming eval batch'}`;
    const text =
      (body.text || '').trim() ||
      `Hi Joshua,\n\nThanks for reaching out. We actually have an upcoming batch of agent traces and multilingual audio clips we need an external team to review next week.\n\nCould you send over a quick sample of your scored trace output and let us know your team's availability?\n\nBest,\n${fromName}`;

    const messageId = `<test-${crypto.randomUUID()}@acesleads.local>`;

    if (body.use_raw_mime !== false) {
      // Build a real RFC 5322 multipart/alternative MIME message so we exercise the exact Cloudflare Worker parser path!
      const boundary = `----=_ACES_TEST_${crypto.randomBytes(6).toString('hex')}`;
      const htmlSafe = text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\n/g, '<br/>');

      const rawMime = [
        `From: "${fromName}" <${fromEmail}>`,
        `To: <${toEmail}>`,
        `Subject: ${subject}`,
        `Date: ${new Date().toUTCString()}`,
        `Message-ID: ${messageId}`,
        `MIME-Version: 1.0`,
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        ``,
        `--${boundary}`,
        `Content-Type: text/plain; charset="utf-8"`,
        `Content-Transfer-Encoding: 8bit`,
        ``,
        text,
        `--${boundary}`,
        `Content-Type: text/html; charset="utf-8"`,
        `Content-Transfer-Encoding: 8bit`,
        ``,
        `<div style="font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; line-height: 1.6; color: #111827;">${htmlSafe}</div>`,
        `--${boundary}--`,
      ].join('\r\n');

      const result = await ingestInboundEmail({
        from: fromEmail,
        to: toEmail,
        subject,
        message_id: messageId,
        raw_mime: rawMime,
        source: 'test_simulator',
      });

      return jsonOk({
        ok: true,
        email: result.email,
        matchedCompanyName: result.matchedCompanyName,
        matchedContactName: result.matchedContactName,
        updatedOutreachId: result.updatedOutreachId,
      });
    }

    const result = await ingestInboundEmail({
      from_email: fromEmail,
      from_name: fromName,
      to_email: toEmail,
      subject,
      text,
      message_id: messageId,
      source: 'test_simulator',
    });

    return jsonOk({
      ok: true,
      email: result.email,
      matchedCompanyName: result.matchedCompanyName,
      matchedContactName: result.matchedContactName,
      updatedOutreachId: result.updatedOutreachId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to simulate inbound email.';
    return jsonError(message, 500);
  }
}
