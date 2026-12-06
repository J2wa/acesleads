import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads, canEditOwnedRecord } from '@/lib/auth';
import { db } from '@/lib/db';
import type { OutreachLog } from '@/lib/types';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const patch = (await req.json()) as Partial<OutreachLog>;
    if (patch.logged_by !== undefined && !canAssignLeads(user)) {
      return jsonError('Only managers and admins can reassign outreach ownership.', 403);
    }
    const log = await db.updateOutreachLog(id, patch);
    return jsonOk({ log });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update outreach log.';
    return jsonError(message, 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const existing = await db.findOutreachLogById(id);
    if (!existing) return jsonError('Outreach log not found.', 404);

    if (!canEditOwnedRecord(user, existing.logged_by)) {
      return jsonError(
        'Only the team member who logged this outreach, managers, or admins can delete it.',
        403
      );
    }

    await db.deleteOutreachLog(id);
    return jsonOk({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete outreach log.';
    return jsonError(message, 500);
  }
}

