import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { canRead, verifyActor } from './access';
import {
  type Actor,
  dealId,
  enabled,
  Failure,
  mailboxId,
  owner,
  requireThat,
  threadId,
  transaction,
} from './store';

const base = '/api/internal/v1/client-mail/';
export const uuid = z.uuid();
export const seq = z.int().nonnegative();
const headers = { 'Cache-Control': 'private, no-store', Vary: 'Cookie' };
export async function respond(action: () => Promise<unknown>) {
  try {
    return Response.json(await action(), { headers });
  } catch (e) {
    const status =
      e instanceof Failure ? e.status : e instanceof z.ZodError || e instanceof SyntaxError ? 400 : 503;
    return Response.json(
      { error: status === 409 ? 'Review required' : 'Action unavailable' },
      { status, headers },
    );
  }
}

// P1 specifies the binding, but no header or byte encoding for P6. Local transport only.
function sign(path: string, body: string, direction: 'mail' | 'leads' | 'repair') {
  const key = process.env.P4_MAIL_KEY;
  requireThat(
    key &&
      key.length >= 32 &&
      key !== process.env.SESSION_SECRET &&
      key !== process.env.PARTNERSHIPS_READ_KEY,
    503,
  );
  const scoped = createHmac('sha256', key)
    .update(direction + '/' + path)
    .digest();
  return createHmac('sha256', scoped)
    .update(['POST', base + path, body].join('\n'))
    .digest('hex');
}
export async function incoming(req: Request, path: 'authorize' | 'events') {
  requireThat(enabled().read && canRead(), 404);
  const raw = await req.text(),
    signature = req.headers.get('x-pilot-signature') || '';
  requireThat(
    raw.length < 8192 &&
      /^[a-f0-9]{64}$/.test(signature) &&
      timingSafeEqual(Buffer.from(signature), Buffer.from(sign(path, raw, 'leads'))),
  );
  return JSON.parse(raw);
}

function permission(actor: Actor, action: string, active: boolean) {
  requireThat(enabled().read && canRead() && actor.member === owner && actor.sessionId);
  if (action === 'picker' || action === 'links.validate') requireThat(!active, 409);
  else {
    requireThat(active, 409);
    requireThat(action === 'threads.state' || enabled().send);
  }
}

const callback = z.strictObject({
  v: z.literal(1),
  requestId: uuid,
  issuedAt: seq,
  scope: z.literal('client-mail:authorize'),
  leadsId: uuid,
  mailId: uuid,
  dealId: z.literal(dealId),
  mailboxId: z.literal(mailboxId),
  linkId: uuid.nullable(),
  threadId: uuid.nullable(),
  linkVersion: seq,
  action: z.string(),
  forRequestId: uuid,
});

export async function authorize(req: Request) {
  const input = callback.parse(await incoming(req, 'authorize'));
  requireThat(Math.abs(Date.now() - input.issuedAt) < 15000);
  const intent = transaction((s) => s.intents[input.forRequestId]);
  requireThat(
    intent &&
      intent.action === input.action &&
      intent.actor.member === input.leadsId &&
      intent.actor.mail === input.mailId &&
      intent.linkVersion === input.linkVersion,
  );
  await verifyActor(intent.actor);
  return transaction((s) => {
    const l = s.link;
    permission(intent.actor, intent.action, l.active);
    requireThat(
      s.intents[input.forRequestId]?.until > Date.now() &&
        l.version === input.linkVersion &&
        input.linkId === (l.active ? l.id : null) &&
        input.threadId === (l.active ? threadId : null) &&
        !s.exited.includes(input.leadsId) &&
        !s.loggedOut[intent.actor.sessionId],
    );
    delete s.intents[input.forRequestId];
    return { allowed: true, dealId, linkId: input.linkId, threadId: input.threadId, linkVersion: l.version };
  });
}

export class Refused extends Failure {}

type Path =
  | 'picker'
  | 'links/validate'
  | 'threads/state'
  | 'drafts/save'
  | 'drafts/review'
  | 'send'
  | 'delivery/lookup'
  | 'delivery/reconcile';
export async function mail(actor: Actor | null, path: Path, linkVersion: number, fields: object) {
  const action = path.replaceAll('/', '.'),
    requestId = randomUUID(),
    issuedAt = Date.now();
  requireThat(enabled().read && canRead(), 404);
  if (actor) await verifyActor(actor);
  else requireThat(path === 'threads/state' || path === 'delivery/lookup');
  const link = transaction((s) => {
    requireThat(s.link.version === linkVersion && !s.exited.includes(owner), 409);
    if (actor) {
      permission(actor, action, s.link.active);
      s.intents[requestId] = { actor, action, linkVersion, until: issuedAt + 15000 };
    } else requireThat(s.link.active);
    return s.link;
  });
  try {
    const raw = JSON.stringify({
      v: 1,
      requestId,
      issuedAt,
      scope: 'client-mail:' + action,
      leadsId: actor?.member ?? owner,
      mailId: actor?.mail ?? '00000000-0000-4000-8000-000000000201',
      dealId,
      mailboxId,
      linkId: link.active ? link.id : null,
      threadId: link.active ? threadId : null,
      linkVersion,
      ...fields,
    });
    const res = await fetch(process.env.PARTNERSHIPS_MAIL_ORIGIN! + base + path, {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
      body: raw,
      headers: {
        'Content-Type': 'application/json',
        'X-Pilot-Signature': sign(path, raw, actor ? 'mail' : 'repair'),
      },
    });
    if (!res.ok) {
      if (path === 'send' && [403, 409].includes(res.status)) {
        const code = (await res.json()).code;
        if (
          (code === 'action_denied' && res.status === 403) ||
          (code === 'review_required' && res.status === 409)
        )
          throw new Refused(res.status);
      }
      throw new Failure([403, 404, 409].includes(res.status) ? res.status : 503);
    }
    const data: unknown = await res.json();
    if (actor) await verifyActor(actor);
    transaction((s) => {
      requireThat(s.link.version === linkVersion && !s.exited.includes(owner), 409);
      if (actor) requireThat(!s.intents[requestId], 503); // callback is mandatory
    });
    return data;
  } finally {
    transaction((s) => {
      delete s.intents[requestId];
    });
  }
}
