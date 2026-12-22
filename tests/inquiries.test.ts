import { randomUUID } from 'node:crypto';
import { NextRequest } from 'next/server';
import { Pool } from 'pg';
import { expect, test, vi } from 'vitest';
import { POST as inbound } from '@/app/api/inbound-lead/route';
import { POST as cron } from '@/app/api/cron/retry-inquiries/route';
import { GET as queue, POST as manual } from '@/app/api/inquiries/route';

const callbacks: Array<() => Promise<void>> = [];
vi.mock('next/server', async importOriginal => ({
  ...await importOriginal<typeof import('next/server')>(),
  after: (fn: () => Promise<void>) => callbacks.push(fn),
}));
let role = 'member';
vi.mock('@/lib/auth', () => ({ getSessionUser: async () => ({ role }) }));
vi.mock('@/lib/supabase', () => ({ hasSupabaseServiceRole: () => true, getSupabaseAdmin: () => adapter }));

const endpoint = 'http://localhost/api/inbound-lead';
const request = (body: object, token = 'test-secret') => new NextRequest(endpoint, {
  method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

test('requires secret, consent, and admin role for manual retries', async () => {
  vi.stubEnv('ACES_INBOUND_LEAD_SECRET', 'test-secret');
  vi.stubEnv('CRON_SECRET', 'test-secret');
  expect((await inbound(request({}, 'incorrect'))).status).toBe(401);
  expect((await inbound(request({ ...input, consent: false }))).status).toBe(400);
  expect((await cron(request({}, 'incorrect'))).status).toBe(401);
  expect((await manual(request({ id: randomUUID() }))).status).toBe(403);
  vi.unstubAllEnvs();
});

const input = {
  name: 'Test Contact', email: 'inquiry-test@example.test', submissionId: randomUUID(),
  sourceSite: 'acesintelligence.xyz', sourcePage: '/inquiry', serviceCode: 'music',
  serviceFocus: 'Music AI Evaluation and Audio Annotation', consent: true, notifyEmail: true,
  message: 'Test private brief',
};

// Translate the narrow PostgREST interface into actual PostgreSQL operations.
// Run only against a dedicated, empty local test database with schema + 015.
const url = process.env.INQUIRY_TEST_DATABASE_URL;
let pool: Pool;
const adapter = {
  async rpc(name: string, args: {p?: unknown; inquiry_id?: string; force_retry?: boolean}) {
    if (name === 'capture_inquiry') {
      const result = await pool.query('select capture_inquiry($1) as receipt', [args.p]);
      return { data: result.rows[0].receipt };
    }
    expect(name).toBe('claim_inquiry_email');
    return { data: (await pool.query('select * from claim_inquiry_email($1,$2)', [args.inquiry_id, args.force_retry])).rows };
  },
  from(table: string) {
    expect(table).toBe('inbound_inquiries');
    const where: string[] = [];
    const args: unknown[] = [];
    let query = '';
    function bind(value: unknown) { args.push(value); return '$' + args.length; }
    return {
      update(fields: Record<string, unknown>) {
        query = 'update inbound_inquiries set ' + Object.entries(fields).map(([key, val]) => key + '=' + bind(val)).join(',');
        return this;
      },
      select(fields: string) { query = 'select ' + fields + ' from inbound_inquiries'; return this; },
      eq(key: string, value: unknown) { where.push(key + '=' + bind(value)); return this; },
      lte(key: string, value: string) { where.push(key + '<=' + bind(value)); return this; },
      not(key: string) { where.push(key + ' is not null'); return this; },
      order() { return this; }, limit() { return this; },
      async then(resolve: (value: unknown) => void, reject: (error: unknown) => void) {
        try {
          const result = await pool.query(query + ' where ' + where.join(' and '), args);
          resolve({ data: result.rows, count: result.rowCount });
        } catch (err) { reject(err); }
      },
    };
  },
};

test.skipIf(!url)('CRM rollback, concurrent replay, leased email retry and Sales resolution', async () => {
  if (!url || !/^postgres(ql)?:\/\/[^/]*@(localhost|127\.0\.0\.1):\d+\/inquiry_test$/.test(url)) throw Error('Local inquiry_test database required');
  pool = new Pool({ connectionString: url });
  const send = vi.fn().mockResolvedValueOnce(Response.json({}, {status: 502}))
    .mockResolvedValueOnce(Response.json({id: 'mail-id'}));
  vi.stubGlobal('fetch', send);
  for (const key of ['ACES_INBOUND_LEAD_SECRET','CRON_SECRET','RESEND_API_KEY','RESEND_FROM_EMAIL']) vi.stubEnv(key, 'test-secret');
  const counts = async () => (await pool.query(`select
    (select count(*)::int from companies) as companies,
    (select count(*)::int from contacts) as contacts,
    (select count(*)::int from opportunities) as opportunities`)).rows[0];
  try {
    expect(await counts()).toEqual({companies:0,contacts:0,opportunities:0});
    const privileges = await pool.query(`select rolname,
      has_table_privilege(rolname,'public.inbound_inquiries','select') as readable,
      has_function_privilege(rolname,'public.capture_inquiry(jsonb)','execute') as writable,
      has_function_privilege(rolname,'public.claim_inquiry_email(uuid,boolean)','execute') as claimable
      from pg_roles where rolname in ('anon','authenticated','service_role')`);
    expect(privileges.rows).toHaveLength(3);
    for (const row of privileges.rows) {
      const allowed = row.rolname === 'service_role';
      expect(row).toMatchObject({ readable:allowed,writable:allowed,claimable:allowed });
    }
    await pool.query("alter table opportunities add constraint reject_test check (source <> 'Inbound · acesintelligence.xyz')");
    expect((await inbound(request(input))).status).toBe(500);
    expect(await counts()).toEqual({companies:0,contacts:0,opportunities:0});
    expect((await (await queue()).json()).items[0].crm_status).toBe('failed');
    expect(send).not.toHaveBeenCalled();
    await pool.query('alter table opportunities drop constraint reject_test');
    const receipts = await Promise.all([1,2].map(async () => (await inbound(request(input))).json()));
    expect(receipts[0]).toMatchObject({ok:true,duplicate:true,submissionId:input.submissionId,emailQueued:true});
    for (const key of ['companyId','contactId','opportunityId']) {
      expect(receipts[0][key]).toBeTruthy();
      expect(receipts[1][key]).toBe(receipts[0][key]);
    }
    await Promise.all(callbacks.splice(0).map(work => work()));
    expect(send).toHaveBeenCalledTimes(1);
    const pending = await (await queue()).json();
    expect(pending.count).toBe(1);
    expect(pending.items[0]).toMatchObject({crm_status:'synced',email_status:'failed',service_code:'music'});
    expect(JSON.stringify(pending)).not.toContain(input.email);
    await pool.query('update inbound_inquiries set next_retry_at=now()');
    const result = await Promise.all([cron(request({})), cron(request({}))]);
    expect(result.map(r => r.status)).toEqual([200,200]);
    expect(send).toHaveBeenCalledTimes(2);
    for (const [,options] of send.mock.calls) expect(options.headers['Idempotency-Key']).toBe('aces/' + input.submissionId);
    expect(send.mock.calls[0][1].body).toBe(send.mock.calls[1][1].body);
    expect((await (await queue()).json()).count).toBe(0);
    const saved = (await pool.query('select * from inbound_inquiries')).rows;
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({email_provider_id:'mail-id',opportunity_id:receipts[0].opportunityId,submission_id:input.submissionId});
    expect(saved[0].consent_recorded_at).toBeTruthy();
    role = 'admin';
    expect((await manual(request({ id:saved[0].id }))).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await counts()).toEqual({companies:1,contacts:1,opportunities:1});

    // Race the first insert as well as replays of an earlier failure.
    const fresh = { ...input, submissionId:randomUUID(), notifyEmail:false };
    const starts = await Promise.all([inbound(request(fresh)),inbound(request(fresh))]);
    expect(starts.map(r=>r.status).sort()).toEqual([200,201]);
    const [a,b] = await Promise.all(starts.map(r=>r.json()));
    expect(a.opportunityId).toBe(b.opportunityId);
    expect(a.companyId).toBe(receipts[0].companyId);
    expect(a.contactId).toBe(receipts[0].contactId);
    expect(a.emailQueued).toBe(false);
    expect(await counts()).toEqual({companies:1,contacts:1,opportunities:2});
    expect((await (await queue()).json()).count).toBe(0);
  } finally {
    await pool.end();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    role = 'member';
  }
}, 20000);
