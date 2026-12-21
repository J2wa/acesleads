import { createHmac, randomUUID } from 'node:crypto';
import { currentGrant } from './partnerships/access';
import {
  dealId,
  dealLinkInfo,
  Failure,
  isProductionMode,
  local,
  localReadPilot,
  threadId,
  withDealState,
} from './partnerships/store';
import { parsePeerOrigin } from './service-origins';

const UUID_RE = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
const unavailable = (status = 404) => Response.json({ error: 'Email unavailable' }, { status, headers });

export async function pilotDealFor(memberId: string) {
  if (isProductionMode()) return undefined;
  try {
    return (await currentGrant())?.member === memberId ? dealId : undefined;
  } catch {
    return undefined;
  }
}

export async function readDealMail(id: string, attachmentId: string | null) {
  const validDeal = localReadPilot() ? id === dealId : UUID_RE.test(id);
  if (!validDeal || (attachmentId !== null && !UUID_RE.test(attachmentId))) {
    return unavailable();
  }
  try {
    const grant = await currentGrant(false, id);
    const hasDealState = local() || isProductionMode();
    const snapshot = hasDealState
      ? await withDealState(id, (s) => ({ link: s.link, ...dealLinkInfo(s, id) }))
      : null;
    if (snapshot && (!snapshot.link.active || snapshot.link.initializing)) return unavailable();
    const resolvedThreadId = snapshot ? snapshot.threadId : threadId;
    if (!resolvedThreadId || !UUID_RE.test(resolvedThreadId)) return unavailable();

    const origin = parsePeerOrigin(process.env.PARTNERSHIPS_MAIL_ORIGIN);
    if (!origin) return unavailable(503);

    const payload: Record<string, unknown> = {
      v: 1,
      scope: 'leads:partnerships:read',
      requestId: randomUUID(),
      issuedAt: Date.now(),
      leadsId: grant.member,
      mailId: grant.mail,
      threadId: resolvedThreadId,
      attachmentId,
    };
    // Preserve exact 8-key payload in local P1 mode; include mailboxId in production.
    if (isProductionMode() && snapshot?.mailboxId && UUID_RE.test(snapshot.mailboxId)) {
      payload.mailboxId = snapshot.mailboxId;
    }

    const body = JSON.stringify(payload);
    const signature = createHmac('sha256', process.env.PARTNERSHIPS_READ_KEY!).update(body).digest('hex');
    const result = await fetch(origin + '/api/internal/v1/partnerships/read', {
      method: 'POST',
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { 'Content-Type': 'application/json', 'X-Read-Signature': signature },
    });
    if (snapshot) {
      const stillSame = await withDealState(id, (s) => s.link.version === snapshot.link.version);
      if (!stillSame) return unavailable();
    }
    await currentGrant(false, id);
    if (result.status !== 200) return unavailable(result.status >= 500 ? 503 : 404);
    if (attachmentId) {
      if (result.headers.get('content-type') !== 'application/octet-stream') return unavailable();
      return new Response(result.body, {
        headers: {
          ...headers,
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
        },
      });
    }
    const data = await result.json();
    if (data.v !== 1 || data.threadId !== resolvedThreadId || !Array.isArray(data.messages) || !data.messages.length) {
      return unavailable(503);
    }
    // Keep any later additions to the Mail contract out of browser responses.
    const messages = data.messages.map(
      (m: {
        id: string;
        subject: string;
        text: string;
        receivedAt: string;
        attachments: { id: string; name: string }[];
      }) => ({
        id: m.id,
        subject: m.subject,
        text: m.text,
        receivedAt: m.receivedAt,
        attachments: m.attachments.map((f) => ({ id: f.id, name: f.name })),
      }),
    );
    return Response.json({ v: 1, threadId: resolvedThreadId, messages, openInMail: origin + '/' }, { headers });
  } catch (error) {
    return unavailable(error instanceof Failure ? error.status : 503);
  }
}
