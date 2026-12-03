import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageTeam, deriveDisplayNameFromEmail } from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import type { Role } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageTeam(user)) {
    return jsonError('Only admins can invite or manage team accounts.', 403);
  }

  try {
    const body = (await req.json()) as {
      email?: string;
      full_name?: string;
      role?: Role;
      title?: string;
    };
    const email = normalizeEmail(body.email);
    if (!email || !email.includes('@')) {
      return jsonError('Please enter a valid email address.', 400);
    }

    const member = await db.upsertTeamMember({
      email,
      full_name: body.full_name?.trim() || deriveDisplayNameFromEmail(email),
      role: body.role || 'member',
      title: (body.title || '').trim(),
      active: true,
      invited_by: user.id,
    });

    return jsonOk({ member }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to invite team member.';
    return jsonError(message, 500);
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageTeam(user)) {
    return jsonError('Only admins can modify team roles or access.', 403);
  }

  try {
    const body = (await req.json()) as {
      id?: string;
      role?: Role;
      title?: string;
      full_name?: string;
      active?: boolean;
    };
    if (!body.id) return jsonError('Team member id is required.', 400);

    if (body.id === user.id && body.active === false) {
      return jsonError('You cannot deactivate your own admin account.', 400);
    }

    const member = await db.updateTeamMember(body.id, {
      ...(body.role ? { role: body.role } : {}),
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.full_name !== undefined ? { full_name: body.full_name } : {}),
      ...(body.active !== undefined ? { active: body.active } : {}),
    });

    return jsonOk({ member });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update team member.';
    return jsonError(message, 500);
  }
}
