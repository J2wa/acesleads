import {
  enabled,
  isProductionMode,
  isRevokedAsync,
  local,
  localReadPilot,
  recordLogoutAsync,
  revoked,
} from './partnerships/store';
import crypto from 'crypto';
import { cookies } from 'next/headers';
import type { Role, TeamMember } from './types';
import { db } from './db';

export const SESSION_COOKIE_NAME = 'aces_leads_session';

const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14; // 14 days

interface SessionPayload {
  uid: string;
  individualSubject?: string;
  sessionId?: string;
  email: string;
  role: Role;
  exp: number;
}

function getSecret(): string {
  return (
    process.env.SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'aces-leads-dev-session-secret-change-me'
  );
}

export function getAllowedDomain(): string {
  return (process.env.ALLOWED_EMAIL_DOMAIN || 'acesintelligence.xyz').trim().toLowerCase();
}

export function getTeamPassword(): string {
  return process.env.ACES_TEAM_PASSWORD?.trim() || '';
}

export function isSharedTeamPasswordEnabled(): boolean {
  if (!getTeamPassword()) return false;
  const flag = process.env.ACES_ALLOW_SHARED_TEAM_PASSWORD?.trim().toLowerCase();
  if (flag === '1' || flag === 'true') return true;
  if (flag === '0' || flag === 'false') return false;
  // Default OFF in hosted production; allow in local dev/test when ACES_TEAM_PASSWORD is explicitly set.
  const isProd =
    isProductionMode() ||
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production';
  return !isProd;
}

export function verifyTeamPassword(password: string): boolean {
  const expected = getTeamPassword();
  const provided = password.trim();
  if (!expected || !provided || !isSharedTeamPasswordEnabled()) return false;
  const actualHash = crypto.createHash('sha256').update(provided).digest();
  const expectedHash = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

export function getAdminEmailSet(): Set<string> {
  const raw = process.env.ADMIN_EMAILS || 'admin@acesintelligence.xyz,founders@acesintelligence.xyz';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isAllowedDomainEmail(email: string, allowedDomain = getAllowedDomain()): boolean {
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[0]) return false;
  return parts[1] === allowedDomain.toLowerCase();
}

export function signSessionToken(member: TeamMember, individualSubject?: string): string {
  const payload: SessionPayload = {
    uid: member.id,
    sessionId: local() || isProductionMode() ? crypto.randomUUID() : undefined,
    individualSubject:
      (process.env.PARTNERSHIPS_READ === '1' || enabled().projects) &&
      (localReadPilot() || isProductionMode())
        ? individualSubject
        : undefined,
    email: member.email.toLowerCase(),
    role: member.role,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', getSecret()).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed.uid || !parsed.email || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    if (revoked(parsed.uid, parsed.sessionId)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function setSessionCookie(member: TeamMember, individualSubject?: string): Promise<void> {
  const token = signSessionToken(member, individualSubject);
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  if (local() || isProductionMode()) {
    const session = verifySessionToken(store.get(SESSION_COOKIE_NAME)?.value);
    if (session?.sessionId) await recordLogoutAsync(session.sessionId, session.exp);
  }
  store.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export async function getSessionUser(): Promise<TeamMember | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token);
  if (!payload) return null;
  if (await isRevokedAsync(payload.uid, payload.sessionId)) return null;

  const member = await db.findTeamMemberById(payload.uid);
  if (!member || !member.active) return null;
  return member;
}

export function deriveDisplayNameFromEmail(email: string): string {
  const local = email.split('@')[0] || 'ACES Member';
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function canManageTeam(user: TeamMember): boolean {
  return user.role === 'admin';
}

export function canAssignLeads(user: TeamMember): boolean {
  return user.role === 'admin' || user.role === 'manager';
}

export function canManageProjects(user: TeamMember): boolean {
  return user.role === 'admin' || user.role === 'manager';
}

export function canEditOwnedRecord(user: TeamMember, ownerId?: string | null): boolean {
  if (user.role === 'admin' || user.role === 'manager') return true;
  if (!ownerId) return true;
  return ownerId === user.id;
}
