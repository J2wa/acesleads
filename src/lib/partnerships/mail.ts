import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { parsePeerOrigin } from '../service-origins';
import { canRead, verifyActor } from './access';
import {
  type Actor,
  dealId,
  dealLinkInfo,
  defaultMailboxId,
  enabled,
  Failure,
  fixture,
  isRevokedAsync,
  local,
  mailboxId,
  owner,
  requireThat,
  threadId,
  withDealState,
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

// P1 specifies the binding, but no header or byte encoding for P6.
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
  requireThat(enabled().read && canRead() && actor.sessionId);
  if (local()) {
    requireThat(actor.member === owner);
  } else if (action !== 'picker' && action !== 'links.validate' && action !== 'threads.state') {
    requireThat(actor.canSend === true);
  }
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
  dealId: uuid,
  mailboxId: uuid,
  linkId: uuid.nullable(),
  threadId: uuid.nullable(),
  linkVersion: seq,
  action: z.string(),
  forRequestId: uuid,
});

export async function authorize(req: Request) {
  const input = callback.parse(await incoming(req, 'authorize'));
  requireThat(Math.abs(Date.now() - input.issuedAt) < 15000);
  if (local()) {
    requireThat(input.dealId === dealId && input.mailboxId === mailboxId);
  }
  const intent = await withDealState(input.dealId, (s) => s.intents[input.forRequestId]);
  requireThat(
    intent &&
      intent.action === input.action &&
      intent.actor.member === input.leadsId &&
      intent.actor.mail === input.mailId &&
      intent.linkVersion === input.linkVersion,
  );
  await verifyActor(intent.actor, input.dealId);
  const isRevoked = await isRevokedAsync(input.leadsId, intent.actor.sessionId, undefined, {
    failClosed: true,
  });
  requireThat(!isRevoked);
  return withDealState(input.dealId, (s) => {
    const l = s.link;
    permission(intent.actor, intent.action, l.active);
    const info = dealLinkInfo(s, input.dealId);
    const expectedMailbox = info.mailboxId || defaultMailboxId() || '';
    const expectedThread = info.threadId || (local() ? threadId : '');
    requireThat(
      s.intents[input.forRequestId]?.until > Date.now() &&
        l.version === input.linkVersion &&
        input.mailboxId === expectedMailbox &&
        input.linkId === (l.active ? l.id : null) &&
        input.threadId === (l.active ? expectedThread : null) &&
        !s.exited.includes(input.leadsId) &&
        !s.loggedOut[intent.actor.sessionId],
    );
    delete s.intents[input.forRequestId];
    return {
      allowed: true,
      dealId: input.dealId,
      linkId: input.linkId,
      threadId: input.threadId,
      linkVersion: l.version,
    };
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

export async function mail(
  actor: Actor | null,
  opportunityId: string,
  path: Path,
  linkVersion: number,
  fields: object,
) {
  const action = path.replaceAll('/', '.'),
    requestId = randomUUID(),
    issuedAt = Date.now();
  requireThat(enabled().read && canRead(), 404);
  const origin = parsePeerOrigin(process.env.PARTNERSHIPS_MAIL_ORIGIN);
  requireThat(origin, 503);
  if (actor) await verifyActor(actor, opportunityId);
  else requireThat(path === 'threads/state' || path === 'delivery/lookup');

  const linkSnapshot = await withDealState(opportunityId, (s) => {
    const blockedActor = local() ? s.exited.includes(owner) : Boolean(actor && s.exited.includes(actor.member));
    requireThat(s.link.version === linkVersion && !blockedActor, 409);
    if (actor) {
      permission(actor, action, s.link.active);
      s.intents[requestId] = { actor, action, linkVersion, until: issuedAt + 15000 };
    } else requireThat(s.link.active);
    return { link: s.link, ...dealLinkInfo(s, opportunityId) };
  });

  const fieldRecord = fields as { mailboxId?: string; threadId?: string };
  const resolvedMailboxId = fieldRecord.mailboxId || linkSnapshot.mailboxId || defaultMailboxId() || '';
  requireThat(uuid.safeParse(resolvedMailboxId).success, 503);
  const resolvedThreadId = linkSnapshot.link.active
    ? linkSnapshot.threadId || (local() ? threadId : '')
    : null;

  const repairMember = actor?.member ?? linkSnapshot.link.linkActor?.member ?? (local() ? owner : '');
  const repairMail = actor?.mail ?? linkSnapshot.link.linkActor?.mail ?? (local() ? fixture(201) : '');
  requireThat(uuid.safeParse(repairMember).success && uuid.safeParse(repairMail).success, 403);
  if (!actor) {
    requireThat(
      !(await isRevokedAsync(repairMember, undefined, undefined, { failClosed: true })),
      403,
    );
  }

  try {
    const raw = JSON.stringify({
      v: 1,
      requestId,
      issuedAt,
      scope: 'client-mail:' + action,
      leadsId: repairMember,
      mailId: repairMail,
      dealId: opportunityId,
      mailboxId: resolvedMailboxId,
      linkId: linkSnapshot.link.active ? linkSnapshot.link.id : null,
      threadId: resolvedThreadId,
      linkVersion,
      ...fields,
    });
    const res = await fetch(origin + base + path, {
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
    if (actor) await verifyActor(actor, opportunityId);
    await withDealState(opportunityId, (s) => {
      const blockedActor = local() ? s.exited.includes(owner) : Boolean(actor && s.exited.includes(actor.member));
      requireThat(s.link.version === linkVersion && !blockedActor, 409);
      if (actor) requireThat(!s.intents[requestId], 503); // callback is mandatory
    });
    return data;
  } finally {
    await withDealState(opportunityId, (s) => {
      delete s.intents[requestId];
    });
  }
}
