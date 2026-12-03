import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads, canEditOwnedRecord } from '@/lib/auth';
import { db } from '@/lib/db';
import type { Opportunity } from '@/lib/types';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const existing = await db.findOpportunityById(id);
    if (!existing) return jsonError('Opportunity not found.', 404);

    if (!canEditOwnedRecord(user, existing.owner_id)) {
      return jsonError(
        'Team members can only update their assigned opportunities. Ask a manager to reassign.',
        403
      );
    }

    const patch = (await req.json()) as Partial<Opportunity>;
    if (patch.owner_id !== undefined && patch.owner_id !== existing.owner_id && !canAssignLeads(user)) {
      return jsonError('Only managers and admins can assign or reassign opportunities.', 403);
    }

    const updated = await db.updateOpportunity(id, patch);
    return jsonOk({ opportunity: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update opportunity.';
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
    const existing = await db.findOpportunityById(id);
    if (!existing) return jsonError('Opportunity not found.', 404);
    if (!canAssignLeads(user) && existing.owner_id !== user.id) {
      return jsonError('You do not have permission to delete this opportunity.', 403);
    }
    await db.deleteOpportunity(id);
    return jsonOk({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete opportunity.';
    return jsonError(message, 500);
  }
}
