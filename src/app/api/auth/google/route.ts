import { NextRequest } from 'next/server';
import { jsonError, jsonOk } from '@/lib/api-helpers';
import {
  deriveDisplayNameFromEmail,
  getAdminEmailSet,
  isAllowedDomainEmail,
  setSessionCookie,
} from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import { getSupabaseAdmin } from '@/lib/supabase';
import type { Role } from '@/lib/types';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { access_token?: string };
    const accessToken = (body.access_token || '').trim();
    if (!accessToken) {
      return jsonError('Missing Google OAuth access token.', 400);
    }

    const sb = getSupabaseAdmin();
    if (!sb) {
      return jsonError('Supabase is not configured for Google sign-in.', 503);
    }

    const { data, error } = await sb.auth.getUser(accessToken);
    if (error || !data.user?.email) {
      return jsonError('Could not verify Google sign-in session.', 401);
    }

    const verifiedSubject = data.user.id;
    const email = normalizeEmail(data.user.email);
    const settings = await db.getSettings();
    const allowedDomain = settings.allowed_domain || 'acesintelligence.xyz';
    const existingMember = await db.findTeamMemberByEmail(email);

    if (!isAllowedDomainEmail(email, allowedDomain) && !existingMember) {
      return jsonError(
        `Google account ${email} is not invited and does not belong to @${allowedDomain}.`,
        403
      );
    }

    if (existingMember && !existingMember.active) {
      return jsonError('Your ACES Leads account is deactivated. Contact an admin.', 403);
    }

    const adminEmails = getAdminEmailSet();
    const existingTeam = await db.listTeamMembers();
    const fallbackRole: Role =
      adminEmails.has(email) || existingTeam.length === 0 ? 'admin' : 'member';

    const metaName =
      (data.user.user_metadata?.full_name as string | undefined) ||
      (data.user.user_metadata?.name as string | undefined);

    const member = await db.upsertTeamMember({
      email,
      full_name: existingMember?.full_name || metaName || deriveDisplayNameFromEmail(email),
      role: existingMember?.role || fallbackRole,
      auth_user_id: data.user.id,
      active: true,
      touch_login: true,
    });

    // Domain enrollment and a shared password never attest an individual.
    const bound = existingMember?.auth_user_id === verifiedSubject &&
      existingMember?.id === member.id && member.auth_user_id === verifiedSubject;
    await setSessionCookie(member, bound ? verifiedSubject : undefined);

    return jsonOk({ user: member });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Google sign-in failed.';
    return jsonError(message, 500);
  }
}
