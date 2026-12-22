import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as login } from '@/app/api/auth/login/route';
import { getTeamPassword, isSharedTeamPasswordEnabled, verifyTeamPassword } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSupabaseAdmin } from '@/lib/supabase';

vi.mock('@/lib/db', () => ({
  db: {
    getSettings: vi.fn(async () => ({ allowed_domain: 'acesintelligence.xyz' })),
    findTeamMemberByEmail: vi.fn(async () => null),
    listTeamMembers: vi.fn(async () => []),
    upsertTeamMember: vi.fn(async (input) => ({
      id: '00000000-0000-4000-8000-000000000001',
      email: input.email,
      full_name: input.full_name,
      role: input.role,
      title: input.title,
      active: true,
    })),
    getStorageMode: vi.fn(() => 'local'),
  },
}));

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    set: vi.fn(),
    get: vi.fn(() => undefined),
  })),
}));

vi.mock('@/lib/supabase', () => ({
  getSupabaseAdmin: vi.fn(() => null),
}));

beforeEach(() => {
  vi.stubEnv('SESSION_SECRET', 'test-session-secret-at-least-32-chars!!');
  vi.stubEnv('ACES_TEAM_PASSWORD', '');
  vi.stubEnv('ACES_ALLOW_SHARED_TEAM_PASSWORD', '');
  vi.stubEnv('VERCEL', '');
  vi.stubEnv('VERCEL_ENV', '');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('ACES Leads P0 auth containment', () => {
  it('returns empty string from getTeamPassword() when ACES_TEAM_PASSWORD is unset', () => {
    vi.stubEnv('ACES_TEAM_PASSWORD', '');
    expect(getTeamPassword()).toBe('');
    expect(isSharedTeamPasswordEnabled()).toBe(false);
    expect(verifyTeamPassword('anything')).toBe(false);
  });

  it('fails closed with 401 when ACES_TEAM_PASSWORD is unset and no Supabase Auth password matches', async () => {
    const req = new NextRequest('http://localhost/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'member@acesintelligence.xyz',
        password: 'test-only-wrong-password',
      }),
    });
    const res = await login(req);
    expect(res.status).toBe(401);
    expect(db.upsertTeamMember).not.toHaveBeenCalled();
  });

  it('blocks shared team password in production unless ACES_ALLOW_SHARED_TEAM_PASSWORD=1 is explicitly set', async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('ACES_TEAM_PASSWORD', 'synthetic-shared-pass-32-chars!!');

    expect(isSharedTeamPasswordEnabled()).toBe(false);
    const blockedRes = await login(
      new NextRequest('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'member@acesintelligence.xyz',
          password: 'synthetic-shared-pass-32-chars!!',
        }),
      })
    );
    expect(blockedRes.status).toBe(401);
    expect(db.upsertTeamMember).not.toHaveBeenCalled();
    expect(getSupabaseAdmin).toHaveBeenCalledTimes(1);

    vi.clearAllMocks();
    vi.stubEnv('ACES_ALLOW_SHARED_TEAM_PASSWORD', '1');
    expect(isSharedTeamPasswordEnabled()).toBe(true);
    const allowedRes = await login(
      new NextRequest('http://localhost/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'member@acesintelligence.xyz',
          password: 'synthetic-shared-pass-32-chars!!',
        }),
      })
    );
    expect(allowedRes.status).toBe(200);
    expect(getSupabaseAdmin).not.toHaveBeenCalled();
  });
});
