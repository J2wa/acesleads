import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { db } from '@/lib/db';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  if (!canAssignLeads(user)) {
    return jsonError('Only managers and admins can reassign outreach records.', 403);
  }

  try {
    const body = (await req.json()) as {
      action?: 'assign';
      ids?: string[];
      owner_id?: string | null;
    };

    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return jsonError('Select at least one outreach entry first.', 400);
    }

    if (body.action === 'assign') {
      const ownerId = body.owner_id || null;
      if (ownerId) {
        const target = await db.findTeamMemberById(ownerId);
        if (!target || !target.active) {
          return jsonError('Selected team member was not found or is inactive.', 400);
        }
      }
      const updatedCount = await db.assignOutreachBatch(ids, ownerId);
      return jsonOk({ updatedCount });
    }

    return jsonError('Unsupported batch action.', 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch outreach assignment failed.';
    return jsonError(message, 500);
  }
}
