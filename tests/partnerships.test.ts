import { randomBytes, createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { beforeEach, afterEach, it, expect, vi } from 'vitest';
import { POST as post } from '@/app/api/opportunities/[id]/partnerships/route';
import { POST as callback } from '@/app/api/internal/v1/client-mail/authorize/route';
import { POST as event } from '@/app/api/internal/v1/client-mail/events/route';
import { POST as workforce } from '@/app/api/internal/pilot/workforce/route';
import { fixture as id, transaction } from '@/lib/partnerships/store';
import { readDealMail } from '@/lib/deal-mail';
import { getSessionUser, signSessionToken, clearSessionCookie } from '@/lib/auth';
import type { TeamMember } from '@/lib/types';

const key = () => randomBytes(32).toString('hex');
const mailKey = key(),
  exitKey = key();
let root: string, leads: string, wz: string, cookie: string;
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data));
const database = () => read(join(root, 'db.json'));
const update = (changes: object) => write(join(root, 'db.json'), { ...database(), ...changes });
const mailbox = () => read(join(root, 'mail.json'));
const change = (changes: object) => write(join(root, 'mail.json'), { ...mailbox(), ...changes });
const member = (n: number) =>
  ({
    id: id(n),
    auth_user_id: id(n + 10),
    active: true,
    role: 'member',
    email: 's' + n + '@example.invalid',
    invited_by: id(931),
    last_login_at: null,
  }) as unknown as TeamMember;
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: () => ({ value: cookie }),
    set: (_: string, v: string) => {
      cookie = v;
    },
  }),
}));
vi.mock('@/lib/db', () => ({
  db: {
    getStorageMode: () => 'supabase',
    findOpportunityById: (deal: string) => database().deals.find((d: { id: string }) => d.id === deal),
    findTeamMemberById: (uid: string) => database().members.find((m: TeamMember) => m.id === uid),
    updateTeamMember: (uid: string, patch: object) =>
      update({ members: database().members.map((m: TeamMember) => (m.id === uid ? { ...m, ...patch } : m)) }),
  },
}));

function signed(path: string, raw: string, direction: string) {
  const scoped = createHmac('sha256', mailKey)
    .update(direction + '/' + path)
    .digest();
  return createHmac('sha256', scoped)
    .update(['POST', '/api/internal/v1/client-mail/' + path, raw].join('\n'))
    .digest('hex');
}
function serviceRequest(path: string, data: object) {
  const body = JSON.stringify(data);
  return new Request('http://localhost/api/internal/v1/client-mail/' + path, {
    method: 'POST',
    body,
    headers: {
      'x-pilot-signature': signed(path, body, 'leads'),
    },
  });
}
const denied = () => Response.json({ code: 'action_denied' }, { status: 403 });
const ok = (data: object) => Response.json(data);
const service = vi.fn(async (url: string, init: RequestInit) => {
  const raw = String(init.body),
    input = JSON.parse(raw),
    headers = new Headers(init.headers);
  if (!url.startsWith('http://127.0.0.1:3711/api/internal/v1/')) throw Error('unexpected destination');
  const box = mailbox();
  if (!box.read || input.mailId !== id(201) || input.leadsId !== id(101)) return denied();
  if (url.endsWith('/partnerships/read'))
    return ok({
      v: 1,
      threadId: id(501),
      messages: [
        {
          id: id(601),
          text: 'private body',
          subject: 'private title',
          receivedAt: new Date().toISOString(),
          attachments: [],
        },
      ],
    });
  const path = url.split('/client-mail/')[1];
  const sig = headers.get('x-pilot-signature');
  const repair = sig === signed(path, raw, 'repair');
  if (!repair) {
    if (sig !== signed(path, raw, 'mail')) return denied();
    const { v, leadsId, mailId, dealId, mailboxId, linkId, threadId, linkVersion, requestId } = input;
    const auth = await callback(
      serviceRequest('authorize', {
        v,
        leadsId,
        mailId,
        dealId,
        mailboxId,
        linkId,
        threadId,
        linkVersion,
        requestId: randomUUID(),
        scope: 'client-mail:authorize',
        issuedAt: Date.now(),
        forRequestId: requestId,
        action: path.replaceAll('/', '.'),
      }),
    );
    if (!auth.ok || !(await auth.json()).allowed) return denied();
  } else if (!['delivery/lookup', 'threads/state'].includes(path)) return denied();
  switch (path) {
    case 'picker':
      return ok({
        items: [{ threadId: id(501), mailboxId: id(401), candidateId: id(811), subject: 'private title' }],
        next: null,
      });
    case 'links/validate':
      return ok({ eligible: input.candidateId === id(811), threadId: id(501), mailboxId: id(401) });
    case 'threads/state':
      return ok({ threadId: id(501), sequence: box.cursor, confirmedReplyIds: box.replies });
    case 'drafts/save': {
      if (!box.send || input.expectedVersion !== box.version) return denied();
      const version = box.version + 1;
      change({ version, draft: input });
      return ok({ draftId: id(812), version });
    }
    case 'drafts/review': {
      if (!box.send || input.version !== box.version) return denied();
      const reviewId = randomUUID();
      change({ reviewId });
      return ok({
        ...box.draft,
        version: box.version,
        reviewId,
        from: 'partners@example.invalid',
        replyTo: 'reply@example.invalid',
        attachments: [{ id: id(813), name: 'sample.txt' }],
      });
    }
    case 'send': {
      if (!box.send) return denied();
      if (input.reviewId !== box.reviewId || input.version !== box.version)
        return Response.json({ code: 'review_required' }, { status: 409 });
      const q = input.sendRequestId;
      const persisted = transaction((s) => s.deliveries[q]);
      if (persisted?.reviewId !== input.reviewId || input.attachmentIds[0] !== id(813)) return denied();
      const result = { sendRequestId: q, deliveryId: randomUUID(), sequence: 1, state: box.outcome };
      change({ result, submissions: box.submissions + 1 });
      if (box.timeout) throw Error('lost response');
      return ok(result);
    }
    case 'delivery/lookup':
      return box.result?.sendRequestId === input.sendRequestId ? ok(box.result) : denied();
    case 'delivery/reconcile':
      return ok({
        deliveryId: box.result.deliveryId,
        sequence: box.result.sequence + 1,
        state: box.rejected ? 'not_accepted' : 'uncertain_pending_reconcile',
        retryAllowed: !!box.rejected,
      });
    default:
      return denied();
  }
});
const policy = { reader: id(101), managerEligible: true, allowedProjects: [id(901), id(902)] };
const scope = {
  approved: true,
  clientReference: id(310),
  opportunityId: id(301),
  deliverables: 'Speech annotations',
  acceptanceRules: 'Check each clip',
  unit: 'clips',
  volume: 300,
  deadline: '2027-01-10T16:00:00+08:00',
  timeZone: 'Asia/Manila',
  managerId: id(103),
  staffingNeeds: 'Two reviewers',
  privateRate: 711,
  applicant: id(911),
};
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'p4-'));
  leads = join(root, 'leads');
  wz = join(root, 'workzone');
  mkdirSync(leads);
  mkdirSync(wz);
  write(join(root, 'db.json'), {
    members: [101, 102, 103].map(member),
    deals: [301, 302].map((n) => ({
      id: id(n),
      company_id: id(310),
      owner_id: id(101),
      stage: 'qualified',
      next_action: 'Review',
    })),
    contacts: [{ id: id(311), company_id: id(310) }],
  });
  write(join(root, 'mail.json'), {
    original: id(601),
    version: 0,
    cursor: 0,
    replies: [],
    read: true,
    send: false,
    outcome: 'provider_accepted',
    submissions: 0,
  });
  write(join(wz, 'access.json'), policy);
  write(join(leads, 'approved.json'), scope);
  vi.stubEnv('LEADS_PILOT_DIR', leads)
    .stubEnv('WORKZONE_SIMULATOR_DIR', wz)
    .stubEnv('VERCEL', undefined)
    .stubEnv('SESSION_SECRET', key())
    .stubEnv('P4_EXIT_KEY', exitKey)
    .stubEnv('P4_MAIL_KEY', mailKey)
    .stubEnv('PARTNERSHIPS_READ', '1')
    .stubEnv('PARTNERSHIPS_READ_KEY', key())
    .stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:3712')
    .stubEnv('PARTNERSHIPS_MAIL_ORIGIN', 'http://127.0.0.1:3711')
    .stubEnv('PARTNERSHIPS_SEND', '0')
    .stubEnv('WORKZONE_HANDOFF', '0');
  vi.stubGlobal('fetch', service);
  cookie = signSessionToken(member(101), id(111));
  expect((await readDealMail(id(301), null)).status).toBe(200);
  expect((await readDealMail(id(302), null)).status).toBe(404);
  cookie = signSessionToken(member(102), id(112));
  expect((await readDealMail(id(301), null)).status).toBe(404);
  cookie = signSessionToken(member(101), id(111));
  change({ read: false });
  expect((await readDealMail(id(301), null)).status).toBe(404);
  expect(mailbox().submissions).toBe(0);
  change({ read: true, send: true });
  vi.stubEnv('PARTNERSHIPS_SEND', '1').stubEnv('WORKZONE_HANDOFF', '1');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  rmSync(root, { recursive: true, force: true });
});
async function api(action: string, data: object = {}, status = 200, n = 301) {
  const req = new Request('http://localhost/api/opportunities/' + id(n) + '/partnerships', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, ...data }),
  });
  const res = await post(req, { params: Promise.resolve({ id: id(n) }) });
  expect(res.status, action).toBe(status);
  expect(res.headers.get('cache-control')).toContain('no-store');
  return res.json();
}
const save = (version = 0) =>
  api('save', {
    operationId: randomUUID(),
    draftId: version ? id(812) : null,
    expectedVersion: version,
    to: ['client@example.invalid'],
    cc: [],
    bcc: ['copy@example.invalid'],
    subject: 'private subject',
    text: 'private body',
    replyMessageId: id(601),
    attachmentIds: [],
  });
async function review(version = 0) {
  const d = await save(version);
  const r = await api('review', d);
  expect(r).toMatchObject({
    from: 'partners@example.invalid',
    replyTo: 'reply@example.invalid',
    bcc: ['copy@example.invalid'],
  });
  return { ...d, confirmed: true, reviewId: r.reviewId, attachmentIds: [id(813)] };
}
const reply = (sequence: number, messageId = 602, parent = 601) => ({
  v: 1,
  id: randomUUID(),
  source: 'aces-mail',
  type: 'thread.reply',
  occurredAt: new Date().toISOString(),
  sequence,
  recordIds: { mailboxId: id(401), threadId: id(501), messageId: id(messageId), parentMessageId: id(parent) },
});
const emit = (e: object) => event(serviceRequest('events', e));

it('requires the verified owner, fresh mailbox access and a strict command', async () => {
  await api('open', {}, 404, 302);
  await api('open', { role: 'admin' }, 400);
  const signed = cookie;
  cookie = signSessionToken(member(101));
  await api('open', {}, 404);
  cookie = signSessionToken(member(102), id(112));
  await api('open', {}, 404);
  cookie = signed;
  const r = await review();
  change({ send: false });
  await api('send', r, 403);
  change({ read: false });
  await api('open', {}, 404);
  update({ deals: [{ ...database().deals[0], owner_id: id(103) }] });
  await api('send', r, 404);
  expect(mailbox().submissions).toBe(0);
});

it('unlinks through outage, fences old events and rechecks an explicit candidate', async () => {
  const unlink = { operationId: randomUUID(), expectedVersion: 1, confirmed: true };
  change({ read: false });
  await api('unlink', unlink);
  await api('unlink', unlink);
  expect((await readDealMail(id(301), null)).status).toBe(404);
  expect((await (await emit(reply(1))).json()).result).toBe('ignored');
  change({ read: true, cursor: 1, replies: [id(602)] });
  const { items } = await api('picker', { query: 'shared contact' });
  expect(items).toHaveLength(1);
  expect((await api('open')).active).toBe(false);
  const attempt = {
    candidateId: items[0].candidateId,
    operationId: randomUUID(),
    confirmed: true,
    expectedVersion: 2,
  };
  await api('link', { ...attempt, confirmed: false }, 400);
  await api('link', attempt, 404, 302);
  await api('link', attempt);
  await api('link', attempt);
  expect((await (await emit(reply(1))).json()).result).toBe('ignored');
  expect((await api('open')).replies).toEqual([]);
  expect(mailbox().original).toBe(id(601));
});

it('deduplicates replies by activity, ignores ambiguous parents and repairs gaps', async () => {
  const first = reply(1);
  expect((await emit({ ...first, subject: 'private' })).status).toBe(400);
  expect((await (await emit(reply(1, 603, 699))).json()).result).toBe('ignored');
  await emit(first);
  await emit(first);
  await emit(reply(1));
  expect((await api('open')).replies).toEqual([id(602)]);
  const gap = reply(4, 605);
  expect((await emit(gap)).status).toBe(503);
  expect((await api('open')).stale).toBe(true);
  change({ cursor: 4, replies: [id(602), id(604), id(605)] });
  await emit(gap);
  expect((await api('open')).replies).toEqual([id(602), id(604), id(605)]);
  expect(database().deals[0]).toMatchObject({ owner_id: id(101), stage: 'qualified', next_action: 'Review' });
});

it('binds versions and files, reserves once on double-click, and distinguishes a later bounce', async () => {
  const old = await review(),
    fresh = await review(1);
  await api('send', old, 409);
  await api('send', { ...fresh, attachmentIds: [] }, 409);
  await Promise.all([api('send', fresh), api('send', fresh)]);
  const d = mailbox().result;
  expect(mailbox().submissions).toBe(1);
  expect((await api('open')).deliveries).toHaveLength(1);
  expect((await api('send', fresh)).state).toBe('provider_accepted');
  await api('send', { ...fresh, version: 3 }, 409);
  change({ result: { ...d, sequence: 3, state: 'bounced' } });
  const status = {
    ...reply(3),
    type: 'delivery.status',
    recordIds: {
      mailboxId: id(401),
      threadId: id(501),
      sendRequestId: d.sendRequestId,
      deliveryId: d.deliveryId,
    },
  };
  await emit(status);
  await emit(status);
  expect((await api('open')).deliveries[0].state).toBe('bounced');
  expect(readFileSync(join(leads, 'leads.json'), 'utf8')).not.toMatch(/private|example.invalid|sample.txt/);
});

it('uses lookup after timeout and never submits twice', async () => {
  change({ timeout: true });
  const r = await review(),
    pending = await api('send', r);
  expect(pending.state).toBe('uncertain_pending_reconcile');
  change({ result: { ...mailbox().result, state: 'delivered', sequence: 2 } });
  expect((await api('check', { sendRequestId: pending.sendRequestId })).state).toBe('delivered');
  expect(mailbox().submissions).toBe(1);
});
it('requires definitive rejection, a new review and a new request ID', async () => {
  change({ outcome: 'uncertain_pending_reconcile' });
  const r = await review(),
    pending = await api('send', r);
  const again = await review(1);
  await api('send', again, 409);
  change({ rejected: true });
  expect((await api('check', { sendRequestId: pending.sendRequestId })).state).toBe('not_accepted');
  await api('send', again, 409);
  change({ outcome: 'provider_accepted' });
  expect((await api('send', await review(2))).sendRequestId).not.toBe(pending.sendRequestId);
});

it('requires approved, immutable scope and deliberate confirmation, then recovers A before creating B', async () => {
  const path = join(leads, 'approved.json');
  update({ deals: database().deals.map((d: object) => ({ ...d, stage: 'won' })) });
  rmSync(path);
  await api('preview', { another: false }, 403);
  write(path, { ...scope, unit: '' });
  await api('preview', { another: false }, 403);
  write(path, scope);
  write(join(wz, 'access.json'), { ...policy, managerEligible: false });
  await api('preview', { another: false }, 403);
  write(join(wz, 'access.json'), policy);
  const p = await api('preview', { another: false });
  expect(JSON.stringify(p)).not.toMatch(/privateRate|applicant|711/);
  expect(readdirSync(wz)).toEqual(['access.json']);
  const input = { handoffId: p.handoffId, confirmed: true };
  write(path, { ...scope, volume: 400 });
  await api('confirm', input, 409);
  write(path, scope);
  write(join(wz, 'lose-response'), true);
  await api('confirm', input, 503);
  expect((await api('projects')).pending).toBe(input.handoffId);
  await api('preview', { another: true }, 409);
  expect((await api('confirm', input)).projectId).toBe(id(901));
  expect((await api('confirm', input)).projectId).toBe(id(901));
  await api('preview', { another: false }, 409);
  const second = await api('preview', { another: true });
  expect(second.handoffId).not.toBe(input.handoffId);
  rmSync(join(wz, 'lose-response'));
  expect((await api('confirm', { handoffId: second.handoffId, confirmed: true })).projectId).toBe(id(902));
  expect((await api('projects')).projects).toEqual([id(901), id(902)]);
  expect(JSON.stringify(read(join(wz, input.handoffId + '.json')))).not.toMatch(/privateRate|applicant|711/);
});

it('filters private status, keeps a stale view only for eligible users, and never sends a suggestion', async () => {
  const { handoffId } = await api('preview', { another: false });
  const { projectId } = await api('confirm', { handoffId, confirmed: true });
  const file = join(wz, projectId + '.status.json');
  write(file, {
    status: 'Active',
    nextMilestone: 'Review',
    approvedBlockers: ['Awaiting sign-off'],
    refreshedAt: new Date().toISOString(),
    privateRate: 711,
    applicant: id(911),
    internalBlockers: ['private'],
  });
  const status = await api('refresh', { projectId });
  expect(Object.keys(status).sort()).toEqual([
    'approvedBlockers',
    'nextMilestone',
    'refreshedAt',
    'stale',
    'status',
  ]);
  expect((await api('milestone', { projectId })).text).toContain('Review');
  expect(JSON.stringify(await api('suggest'))).not.toMatch(/private|711|applicant/);
  expect(mailbox().submissions).toBe(0);
  rmSync(file);
  expect(await api('refresh', { projectId })).toEqual({ ...status, stale: true });
  await api('milestone', { projectId }, 503);
  write(join(wz, 'access.json'), { ...policy, allowedProjects: [] });
  await api('refresh', { projectId }, 404);
});

it('requires verified exit and current status, preserves project-only removal and revokes mapped sessions and pending member', async () => {
  const staffId = id(101);
  const ev = {
    v: 1,
    source: 'workzone',
    type: 'company.exit',
    sequence: 4,
    recordIds: { staffId },
    id: randomUUID(),
    occurredAt: new Date().toISOString(),
  };
  const sendEvent = (data: object, k = exitKey) => {
    const body = JSON.stringify(data);
    return workforce(
      new Request('http://localhost/api/internal/pilot/workforce', {
        method: 'POST',
        body,
        headers: { 'x-pilot-signature': createHmac('sha256', k).update(body).digest('hex') },
      }),
    );
  };
  expect((await sendEvent(ev, key())).status).toBe(403);
  expect((await sendEvent(ev)).status).toBe(503);
  await sendEvent({ ...ev, type: 'project.removed', recordIds: { staffId, projectId: id(901) } });
  expect((await getSessionUser())?.id).toBe(staffId);
  write(join(wz, staffId + '.exit.json'), { staffId, sequence: 4, exited: true });
  expect(await (await sendEvent(ev)).json()).toMatchObject({ revoked: true });
  expect(await (await sendEvent(ev)).json()).toMatchObject({ result: 'ignored', revoked: true });
  expect(database().members[0].active).toBe(false);
  expect(await getSessionUser()).toBeNull();
  await api('open', {}, 404);
  cookie = signSessionToken(member(102), id(112));
  expect((await getSessionUser())?.id).toBe(id(102));
});

it('keeps normal Leads usable with features disabled and refuses replay after logout', async () => {
  const original = cookie;
  await clearSessionCookie();
  cookie = original;
  expect(await getSessionUser()).toBeNull();
  cookie = signSessionToken(member(101), id(111));
  vi.stubEnv('PARTNERSHIPS_SEND', '0');
  await api('suggest', {}, 403);
  vi.stubEnv('PARTNERSHIPS_READ', '0');
  await api('open', {}, 404);
  expect((await api('projects')).approved).toBe(true);
  vi.stubEnv('WORKZONE_HANDOFF', '0');
  await api('projects', {}, 404);
  expect((await getSessionUser())?.id).toBe(id(101));
});

it('rejects unauthorized service calls and stops link changes across origins', async () => {
  const req = new Request('http://127.0.0.1:3710/api/opportunities/' + id(301) + '/partnerships', {
    method: 'POST',
    body: JSON.stringify({
      action: 'unlink',
      confirmed: true,
      operationId: randomUUID(),
      expectedVersion: 1,
    }),
    headers: { origin: 'http://127.0.0.1:9999', host: '127.0.0.1:3710', 'content-type': 'application/json' },
  });
  expect((await post(req, { params: Promise.resolve({ id: id(301) }) })).status).toBe(403);
  const forged = serviceRequest('events', reply(1));
  forged.headers.set('x-pilot-signature', '0'.repeat(64));
  expect((await event(forged)).status).toBe(403);
  const fake = serviceRequest('authorize', {
    v: 1,
    scope: 'client-mail:authorize',
    action: 'send',
    leadsId: id(101),
    mailId: id(201),
    dealId: id(301),
    mailboxId: id(401),
    threadId: id(501),
    linkId: id(802),
    linkVersion: 1,
    issuedAt: Date.now(),
    requestId: randomUUID(),
    forRequestId: randomUUID(),
  });
  expect((await callback(fake)).status).toBe(403);
  expect((await api('open')).replies).toEqual([]);
});

it('keeps mock suggestions independent of handoff and refuses a Mail-side edit after review', async () => {
  vi.stubEnv('WORKZONE_HANDOFF', '0');
  expect((await api('suggest')).text).toContain('300 clips');
  const r = await review();
  change({ version: 2 });
  await api('send', r, 409);
  expect(mailbox().submissions).toBe(0);
  expect((await api('open')).deliveries[0].state).toBe('not_accepted');
});
