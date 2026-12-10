import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import type { TeamCvRecord } from '@/lib/types';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can view Team CV packets.', 403);
  }

  try {
    const { id } = await context.params;
    const teamCv = await db.findTeamCvById(id);
    if (!teamCv) return jsonError('Team CV packet not found.', 404);
    return jsonOk({ teamCv });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Team CV.';
    return jsonError(message, 500);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can update Team CV packets.', 403);
  }

  try {
    const { id } = await context.params;
    const patch = (await req.json()) as Partial<TeamCvRecord>;
    const teamCv = await db.updateTeamCv(id, patch);
    return jsonOk({ teamCv });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update Team CV.';
    return jsonError(message, message.includes('not found') ? 404 : 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can delete Team CV packets.', 403);
  }

  try {
    const { id } = await context.params;
    const existing = await db.findTeamCvById(id);
    if (!existing) return jsonError('Team CV packet not found.', 404);
    await db.deleteTeamCv(id);
    return jsonOk({ deleted: true, id });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete Team CV.';
    return jsonError(message, 500);
  }
}
