import { afterEach, describe, expect, it, vi } from 'vitest';
import { isSameAppOrigin, parsePeerOrigin } from '@/lib/service-origins';
import {
  consumeReplayNonceAsync,
  enabled,
  isProductionMode,
  isRevokedAsync,
  withDealState,
  type SupabaseClientLike,
} from '@/lib/partnerships/store';

function createMockSupabase(opts?: {
  simulateConflictOnce?: boolean;
  failSelect?: boolean;
}) {
  const dealRows = new Map<string, Record<string, unknown>>();
  const wfRows = new Map<string, Record<string, unknown>>();
  let conflictInjected = Boolean(opts?.simulateConflictOnce);

  const tableMap = (table: string) =>
    table === 'partnerships_deal_state' ? dealRows : wfRows;
  const pkCol = (table: string) =>
    table === 'partnerships_deal_state' ? 'opportunity_id' : 'id';

  const client: SupabaseClientLike = {
    from(table: string) {
      const store = tableMap(table);
      const pk = pkCol(table);
      return {
        select() {
          return {
            eq(col: string, val: unknown) {
              return {
                async maybeSingle() {
                  if (opts?.failSelect) {
                    return { data: null, error: { message: 'connection reset' } };
                  }
                  const row = store.get(String(val));
                  return { data: row ? structuredClone(row) : null, error: null };
                },
                async eq(col2: string, val2: unknown) {
                  if (opts?.failSelect) {
                    return { data: null, error: { message: 'connection reset' } };
                  }
                  const matches: Array<Record<string, unknown>> = [];
                  for (const row of store.values()) {
                    if (row[col] === val && row[col2] === val2) {
                      matches.push(structuredClone(row));
                    }
                  }
                  return { data: matches, error: null };
                },
              };
            },
          };
        },
        async upsert(row: Record<string, unknown>, upsertOpts) {
          const key = String(row[pk]);
          if (upsertOpts?.ignoreDuplicates && store.has(key)) {
            return { error: null };
          }
          store.set(key, structuredClone(row));
          return { error: null };
        },
        update(patch: Record<string, unknown>) {
          return {
            eq(col1: string, val1: unknown) {
              return {
                eq(col2: string, val2: unknown) {
                  return {
                    select() {
                      return {
                        async maybeSingle() {
                          const key = String(val1);
                          const current = store.get(key);
                          if (!current || current[col1] !== val1) {
                            return { data: null, error: null };
                          }
                          if (conflictInjected) {
                            conflictInjected = false;
                            // Simulate a concurrent writer advancing version before our CAS.
                            store.set(key, {
                              ...structuredClone(current),
                              version: Number(current.version) + 1,
                            });
                            return { data: null, error: null };
                          }
                          if (Number(current[col2]) !== Number(val2)) {
                            return { data: null, error: null };
                          }
                          const next = { ...structuredClone(current), ...structuredClone(patch) };
                          store.set(key, next);
                          return { data: { version: next.version }, error: null };
                        },
                      };
                    },
                  };
                },
              };
            },
          };
        },
      };
    },
  };

  return { client, dealRows, wfRows };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('ACES Leads production hardening', () => {
  it('parsePeerOrigin permits loopback only locally and requires HTTPS allowlist on Vercel', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_ENV', '');
    vi.stubEnv('ACES_ALLOWED_PEER_ORIGINS', '');
    expect(parsePeerOrigin('http://127.0.0.1:3810')).toBe('http://127.0.0.1:3810');
    expect(parsePeerOrigin('http://localhost:3810')).toBeNull();
    expect(parsePeerOrigin('https://mail.acesintelligence.xyz')).toBe('https://mail.acesintelligence.xyz');

    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(parsePeerOrigin('http://127.0.0.1:3810')).toBeNull();
    expect(parsePeerOrigin('http://mail.acesintelligence.xyz')).toBeNull();
    expect(parsePeerOrigin('https://evil.example.com')).toBeNull();
    expect(parsePeerOrigin('https://mail.acesintelligence.xyz/path')).toBeNull();
    expect(parsePeerOrigin('https://mail.acesintelligence.xyz?q=1')).toBeNull();
    expect(parsePeerOrigin('https://user:pass@mail.acesintelligence.xyz')).toBeNull();
    expect(parsePeerOrigin('https://mail.acesintelligence.xyz')).toBe('https://mail.acesintelligence.xyz');
    expect(parsePeerOrigin('https://aces-mail.vercel.app')).toBe('https://aces-mail.vercel.app');

    vi.stubEnv('ACES_ALLOWED_PEER_ORIGINS', 'https://partner.example.org,http://insecure.example.org');
    expect(parsePeerOrigin('https://partner.example.org')).toBe('https://partner.example.org');
    expect(parsePeerOrigin('http://insecure.example.org')).toBeNull();
  });

  it('isSameAppOrigin enforces matching HTTPS origin on Vercel and loopback locally', () => {
    vi.stubEnv('VERCEL', '');
    vi.stubEnv('VERCEL_ENV', '');
    const localOk = new Request('http://127.0.0.1:3000/api/test', {
      headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' },
    });
    const localBad = new Request('http://127.0.0.1:3000/api/test', {
      headers: { host: '127.0.0.1:3000', origin: 'http://evil.example.com' },
    });
    expect(isSameAppOrigin(localOk)).toBe(true);
    expect(isSameAppOrigin(localBad)).toBe(false);

    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    const prodOk = new Request('https://leads.acesintelligence.xyz/api/test', {
      headers: {
        'x-forwarded-host': 'leads.acesintelligence.xyz',
        origin: 'https://leads.acesintelligence.xyz',
      },
    });
    const prodHttp = new Request('https://leads.acesintelligence.xyz/api/test', {
      headers: {
        'x-forwarded-host': 'leads.acesintelligence.xyz',
        origin: 'http://leads.acesintelligence.xyz',
      },
    });
    const prodCross = new Request('https://leads.acesintelligence.xyz/api/test', {
      headers: {
        'x-forwarded-host': 'leads.acesintelligence.xyz',
        origin: 'https://evil.example.com',
      },
    });
    expect(isSameAppOrigin(prodOk)).toBe(true);
    expect(isSameAppOrigin(prodHttp)).toBe(false);
    expect(isSameAppOrigin(prodCross)).toBe(false);
  });

  it('enabled() stays default-off on Vercel and refuses preview environments', () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'sr_test_key_placeholder');
    vi.stubEnv('SESSION_SECRET', 's'.repeat(40));
    vi.stubEnv('PARTNERSHIPS_READ', '');
    vi.stubEnv('PARTNERSHIPS_SEND', '');
    vi.stubEnv('WORKZONE_HANDOFF', '');

    expect(isProductionMode()).toBe(true);
    expect(enabled()).toEqual({ read: false, send: false, projects: false });

    vi.stubEnv('PARTNERSHIPS_READ', '1');
    vi.stubEnv('PARTNERSHIPS_SEND', '1');
    vi.stubEnv('WORKZONE_HANDOFF', '1');
    expect(enabled()).toEqual({ read: true, send: true, projects: true });

    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(isProductionMode()).toBe(false);
    expect(enabled()).toEqual({ read: false, send: false, projects: false });
  });

  it('withDealState isolates deals and retries optimistic CAS version conflicts', async () => {
    const { client, dealRows } = createMockSupabase({ simulateConflictOnce: true });
    const d1 = '11111111-1111-4111-8111-111111111111';
    const d2 = '22222222-2222-4222-8222-222222222222';
    const mb = '33333333-3333-4333-8333-333333333333';
    const th1 = '44444444-4444-4444-8444-444444444444';

    await withDealState(
      d1,
      (s) => {
        s.link.active = true;
        s.link.id = '55555555-5555-4555-8555-555555555555';
        s.link.mailboxId = mb;
        s.link.threadId = th1;
      },
      client,
    );
    await withDealState(
      d2,
      (s) => {
        s.link.active = false;
      },
      client,
    );

    const row1 = dealRows.get(d1);
    const row2 = dealRows.get(d2);
    expect(row1?.active_mailbox_id).toBe(mb);
    expect(row1?.active_thread_id).toBe(th1);
    expect(Number(row1?.version)).toBeGreaterThanOrEqual(3);
    expect(row2?.active_mailbox_id).toBeNull();
    expect(row2?.active_thread_id).toBeNull();
  });

  it('consumeReplayNonceAsync rejects duplicates and isRevokedAsync fails closed on DB errors', async () => {
    const okMock = createMockSupabase();
    const now = Date.now();
    expect(await consumeReplayNonceAsync('scope-verify:abc12345', now, 15_000, okMock.client)).toBe(true);
    expect(await consumeReplayNonceAsync('scope-verify:abc12345', now, 15_000, okMock.client)).toBe(false);

    const failingMock = createMockSupabase({ failSelect: true });
    await expect(
      isRevokedAsync('11111111-1111-4111-8111-111111111111', 'sess-1', failingMock.client, {
        failClosed: true,
      }),
    ).rejects.toMatchObject({ status: 503 });
  });
});
