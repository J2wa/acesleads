import { createHmac, randomUUID } from 'node:crypto';
import { currentGrant } from './partnerships/access';
import { dealId, local, threadId, transaction, Failure } from './partnerships/store';

const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
const unavailable = (status = 404) => Response.json({ error: 'Email unavailable' }, { status, headers });

export async function pilotDealFor(memberId: string) {
  try {
    return (await currentGrant())?.member === memberId ? dealId : undefined;
  } catch {
    return undefined;
  }
}

export async function readDealMail(id: string, attachmentId: string | null) {
  if (id !== dealId || (attachmentId !== null && !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/.test(attachmentId))) {
    return unavailable();
  }
  try {
    const grant = await currentGrant();
    const link = local() ? transaction(s => s.link) : null;
    if (link && (!link.active || link.initializing)) return unavailable();
    const origin = process.env.PARTNERSHIPS_MAIL_ORIGIN!;
    const body = JSON.stringify({
      v: 1, scope: 'leads:partnerships:read', requestId: randomUUID(), issuedAt: Date.now(),
      leadsId: grant.member, mailId: grant.mail, threadId, attachmentId,
    });
    const signature = createHmac('sha256', process.env.PARTNERSHIPS_READ_KEY!).update(body).digest('hex');
    const result = await fetch(origin + '/api/internal/v1/partnerships/read', {
      method: 'POST', body, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', 'X-Read-Signature': signature },
    });
    if (link && transaction(s => s.link.version !== link.version)) return unavailable();
    await currentGrant();
    if (result.status !== 200) return unavailable(result.status >= 500 ? 503 : 404);
    if (attachmentId) {
      if (result.headers.get('content-type') !== 'application/octet-stream') return unavailable();
      return new Response(result.body, { headers: {
        ...headers, 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment',
        'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox",
      } });
    }
    const data = await result.json();
    if (data.v !== 1 || data.threadId !== threadId || !Array.isArray(data.messages) || !data.messages.length) {
      return unavailable(503);
    }
    // Keep any later additions to the Mail contract out of browser responses.
    const messages = data.messages.map((m: {
      id: string; subject: string; text: string; receivedAt: string;
      attachments: { id: string; name: string }[];
    }) => ({
      id: m.id, subject: m.subject, text: m.text, receivedAt: m.receivedAt,
      attachments: m.attachments.map(f => ({ id: f.id, name: f.name })),
    }));
    return Response.json({ v: 1, threadId, messages, openInMail: origin + '/' }, { headers });
  } catch (error) {
    return unavailable(error instanceof Failure ? error.status : 503);
  }
}
