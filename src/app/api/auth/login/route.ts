import { NextRequest } from 'next/server';
import { jsonError, jsonOk } from '@/lib/api-helpers';
import {
  deriveDisplayNameFromEmail,
  getAdminEmailSet,
  isAllowedDomainEmail,
  setSessionCookie,
  verifyTeamPassword,
} from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import { getSupabaseAdmin } from '@/lib/supabase';
import type { Role } from '@/lib/types';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { email?: string; password?: string; full_name?: string };
    const email = normalizeEmail(body.email);
    const password = (body.password || '').trim();

    if (!email || !email.includes('@')) {
      return jsonError('Please enter a valid work email address.', 400);
    }
    if (!password) {
      return jsonError('Please enter your password.', 400);
    }

    const settings = await db.getSettings();
    const allowedDomain = settings.allowed_domain || 'acesintelligence.xyz';
    const existingMember = await db.findTeamMemberByEmail(email);
    const domainAllowed = isAllowedDomainEmail(email, allowedDomain);

    if (!domainAllowed && !existingMember) {
      return jsonError(
        `Access is invite-only or restricted to @${allowedDomain} email accounts.`,
        403
      );
    }

    if (existingMember && !existingMember.active) {
      return jsonError(
        'Your ACES Leads account has been deactivated. Contact an admin to restore access.',
        403
      );
    }

    // Verify password:
    // 1) Optional deprecated shared team password (only when ACES_TEAM_PASSWORD is set AND ACES_ALLOW_SHARED_TEAM_PASSWORD permits it)
    // 2) Individual Supabase Auth password (primary email/password flow alongside Google OAuth)
    let verifiedSubject: string | undefined;
    let authenticated = verifyTeamPassword(password);

    if (!authenticated) {
      const sb = getSupabaseAdmin();
      if (sb && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (!error && data.user) {
          authenticated = true;
          verifiedSubject = data.user.id;
        }
      }
    }

    if (!authenticated) {
      return jsonError('Invalid credentials. Check your ACES email and password.', 401);
    }

    const adminEmails = getAdminEmailSet();
    const existingTeam = await db.listTeamMembers();
    let defaultRole: Role = 'member';
    if (adminEmails.has(email) || existingTeam.length === 0) {
      defaultRole = 'admin';
    }

    const member = await db.upsertTeamMember({
      email,
      full_name:
        existingMember?.full_name ||
        body.full_name?.trim() ||
        deriveDisplayNameFromEmail(email),
      role: existingMember?.role || defaultRole,
      title: existingMember?.title || (defaultRole === 'admin' ? 'ACES Admin' : 'ACES Team'),
      active: true,
      touch_login: true,
    });

    // Domain enrollment and a shared password never attest an individual.
    const bound = existingMember?.auth_user_id === verifiedSubject &&
      existingMember?.id === member.id && member.auth_user_id === verifiedSubject;
    await setSessionCookie(member, bound ? verifiedSubject : undefined);

    return jsonOk({
      user: member,
      storageMode: db.getStorageMode(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Login failed.';
    return jsonError(message, 500);
  }
}
