import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { db } from '@/lib/db';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  if (!canAssignLeads(user)) {
    return jsonError('Only managers and admins can perform batch pipeline actions.', 403);
  }

  try {
    const body = (await req.json()) as {
      action?: 'assign' | 'delete';
      ids?: string[];
      owner_id?: string | null;
    };

    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return jsonError('Select at least one opportunity first.', 400);
    }

    if (body.action === 'assign') {
      const ownerId = body.owner_id || null;
      if (ownerId) {
        const target = await db.findTeamMemberById(ownerId);
        if (!target || !target.active) {
          return jsonError('Selected team member was not found or is inactive.', 400);
        }
      }
      const updatedCount = await db.assignOpportunitiesBatch(ids, ownerId);
      return jsonOk({ updatedCount });
    }

    if (body.action === 'delete') {
      const deletedCount = await db.deleteOpportunitiesBatch(ids);
      return jsonOk({ deletedCount });
    }

    return jsonError('Unsupported batch action. Use "assign" or "delete".', 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch pipeline operation failed.';
    return jsonError(message, 500);
  }
}
