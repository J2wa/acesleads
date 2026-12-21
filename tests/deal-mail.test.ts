import { createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST as login } from '@/app/api/auth/login/route';
import { POST as google } from '@/app/api/auth/google/route';
import { GET as read } from '@/app/api/opportunities/[id]/email/route';
import { GET as retired } from '@/app/api/mail/route';
import { POST as forward } from '@/app/api/mail/inbound/route';
import { pilotDealFor } from '@/lib/deal-mail';

const id = (n: number) => '00000000-0000-4000-8000-000000000' + n;
const key = randomBytes(32).toString('hex');
const team = randomBytes(24).toString('hex');
const legacyKey = randomBytes(32).toString('hex');
const origin = 'http://127.0.0.1:3101';
let root: string;
let cookie: string;
let canRead: boolean;
let preview: boolean;
let subject: string;
let enrolled: boolean;
const member = (n: number) => ({
  id: id(n), auth_user_id: id(n + 10), role: 'member',
  email: 's' + n + '@example.invalid', active: true,
});
const state = () => JSON.parse(readFileSync(join(root, 'store.json'), 'utf8'));
const save = (data: unknown) => writeFileSync(join(root, 'store.json'), JSON.stringify(data));

vi.mock('next/headers', () => ({ cookies: async () => ({
  get: () => ({ value: cookie }), set: (_name: string, value: string) => { cookie = value; },
}) }));
vi.mock('@/lib/db', () => ({ db: {
  getStorageMode: () => preview ? 'local' : 'supabase',
  getSettings: () => ({ allowed_domain: 'example.invalid' }),
  getEffectiveInboundMailSecret: () => team,
  listTeamMembers: () => state().members,
  findTeamMemberById: (uid: string) => state().members.find((m: { id: string }) => m.id === uid),
  findTeamMemberByEmail: (email: string) => enrolled && state().members.find((m: { email: string }) => m.email === email),
  upsertTeamMember: ({ email }: { email: string }) => state().members.find((m: { email: string }) => m.email === email),
  findOpportunityById: (uid: string) => state().deals.find((d: { id: string }) => d.id === uid),
} }));
vi.mock('@/lib/supabase', () => ({ getSupabaseAdmin: () => ({ auth: {
  signInWithPassword: async () => ({ data: { user: { id: subject } } }),
  getUser: async () => ({ data: { user: { id: subject, email: member(101).email } } }),
} }) }));

const service = vi.fn(async (url: string, init: RequestInit) => {
  expect(url).toBe(origin + '/api/internal/v1/partnerships/read');
  expect(init).toMatchObject({ method: 'POST', cache: 'no-store', redirect: 'error' });
  const raw = String(init.body);
  expect(new Headers(init.headers).get('x-read-signature')).toBe(createHmac('sha256', key).update(raw).digest('hex'));
  const input = JSON.parse(raw);
  expect(Object.keys(input).sort()).toEqual(['attachmentId','issuedAt','leadsId','mailId','requestId','scope','threadId','v']);
  expect(input.scope).toBe('leads:partnerships:read');
  expect(input.threadId).toBe(id(501));
  if (!canRead || input.mailId !== id(201) || input.leadsId !== id(101)) {
    return Response.json({ subject: 'never forward upstream errors' }, { status: 403 });
  }
  if (input.attachmentId) return new Response('fixture', { headers: { 'content-type': 'application/octet-stream' } });
  return Response.json({ v: 1, threadId: id(501), messages: [{ id: id(601), subject: 'Test conversation', text: 'Plain text',
    receivedAt: '2026-01-01T00:00:00Z', attachments: [{ id: id(701), name: 'sample.txt' }] }] });
});

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'p1-leads-'));
  save({ members: [member(101), member(102)], deals: [301,302].map(n => ({
    id: id(n), company_id: id(310), owner_id: id(101),
  })), contacts: [{ id: id(311), company_id: id(310) }] });
  cookie = '';
  canRead = enrolled = true;
  preview = false;
  subject = id(111);
  vi.stubEnv('PARTNERSHIPS_READ', '1').stubEnv('PARTNERSHIPS_READ_KEY', key)
    .stubEnv('PARTNERSHIPS_MAIL_ORIGIN', origin).stubEnv('SESSION_SECRET', randomBytes(32).toString('hex'))
    .stubEnv('VERCEL', undefined).stubEnv('ACES_TEAM_PASSWORD', team).stubEnv('ACES_LEGACY_INBOUND_SECRET', legacyKey)
    .stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:3102').stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'fixture');
  vi.stubGlobal('fetch', service);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  rmSync(root, { recursive: true });
});

async function signIn(n = 101, password = 'individual') {
  subject = id(n + 10);
  const response = await login(new NextRequest('http://localhost/api/auth/login', { method: 'POST',
    body: JSON.stringify({ email: member(n).email, password }) }));
  expect(response.status).toBe(200);
}

function get(n = 301, file = false) {
  const url = 'http://localhost/api/opportunities/' + id(n) + '/email?role=admin&mailId=' + id(201);
  return read(new NextRequest(url + (file ? '&attachmentId=' + id(701) : '')), { params: Promise.resolve({ id: id(n) }) });
}

async function denied(response: Response) {
  expect(response.status).toBe(404);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vary')).toBe('Cookie');
  expect(await response.json()).toEqual({ error: 'Email unavailable' });
}

it('checks each read and download anew and never serves S1 results to S2 or D2', async () => {
  await signIn();
  expect(await pilotDealFor(id(101))).toBe(id(301));
  const response = await get();
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect((await response.json()).messages[0].subject).toBe('Test conversation');
  expect(await (await get(301, true)).text()).toBe('fixture');
  await denied(await get(302));
  await denied(await get(302, true));
  expect(service).toHaveBeenCalledTimes(2);
  canRead = false;
  await denied(await get());
  await denied(await get(301, true));
  canRead = true;
  await signIn(102);
  await denied(await get());
  await denied(await get(301, true));
  expect(service).toHaveBeenCalledTimes(6);
  expect(JSON.parse(String(service.mock.calls[5][1].body)).mailId).toBe(id(202));
  expect(readFileSync(join(root, 'store.json'), 'utf8')).not.toContain('Test conversation');
});

it('blocks unsigned, shared, domain enrollment, preview, wrong subject and disabled pilot before contacting Mail', async () => {
  await denied(await get());
  await signIn(101, team);
  await denied(await get());
  enrolled = false;
  await signIn();
  await denied(await get());
  enrolled = true;
  await signIn();
  preview = true;
  await denied(await get());
  preview = false;
  cookie += 'x';
  await denied(await get());
  subject = id(112);
  await google(new NextRequest('http://localhost/api/auth/google', { method: 'POST', body: JSON.stringify({ access_token: 'mock' }) }));
  await denied(await get());
  await signIn();
  vi.stubEnv('PARTNERSHIPS_READ', undefined);
  await denied(await get());
  await signIn();
  vi.stubEnv('PARTNERSHIPS_READ', '1');
  await denied(await get());
  expect(service).not.toHaveBeenCalled();
});

it('uses verified OAuth and denies ownership changes and disabled staff with the same signed session', async () => {
  await google(new NextRequest('http://localhost/api/auth/google', { method: 'POST', body: JSON.stringify({ access_token: 'mock' }) }));
  expect((await get()).status).toBe(200);
  const data = state();
  data.deals[0].owner_id = id(103);
  save(data);
  await denied(await get(301, true));
  data.deals[0].owner_id = id(101);
  data.members[0].active = false;
  save(data);
  await denied(await get());
  expect(service).toHaveBeenCalledTimes(1);
});

it('fails closed on upstream failure without returning previous content', async () => {
  await signIn();
  expect((await get()).status).toBe(200);
  service.mockRejectedValueOnce(Error('private details'));
  const response = await get();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: 'Email unavailable' });
});

it('keeps inbox retired and forwards repeated legacy input only to the mocked Mail receiver', async () => {
  expect(retired().status).toBe(410);
  const body = JSON.stringify({ from: 'sender@example.invalid', to: 'partners@acesintelligence.xyz',
    subject: 'Separate inbound', text: 'Synthetic', message_id: '<repeat@example.invalid>' });
  const receiver = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal('fetch', receiver);
  for (let i = 0; i < 2; i++) {
    expect((await forward(new NextRequest('http://localhost/api/mail/inbound', {
      method: 'POST', body, headers: { 'x-aces-mail-secret': team, 'content-type': 'application/json' },
    }))).status).toBe(200);
  }
  expect(receiver).toHaveBeenCalledTimes(2);
  expect(receiver).toHaveBeenCalledWith('https://mail.acesintelligence.xyz/api/mail/legacy-inbound',
    expect.objectContaining({ body, redirect: 'error' }));
  expect(service).not.toHaveBeenCalled();
});
