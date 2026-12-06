import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads, canEditOwnedRecord } from '@/lib/auth';
import { db } from '@/lib/db';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      action?: 'assign' | 'delete';
      ids?: string[];
      owner_id?: string | null;
    };

    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return jsonError('Select at least one outreach entry first.', 400);
    }

    if (body.action === 'delete') {
      if (!canAssignLeads(user)) {
        const allLogs = await db.listOutreachLogs();
        const byId = new Map(allLogs.map((l) => [l.id, l]));
        const unauthorized = ids.some((id) => {
          const log = byId.get(id);
          return log && !canEditOwnedRecord(user, log.logged_by);
        });
        if (unauthorized) {
          return jsonError(
            'You can only batch delete outreach entries you logged. Ask a Manager or Admin to delete others.',
            403
          );
        }
      }
      const deletedCount = await db.deleteOutreachLogsBatch(ids);
      return jsonOk({ deletedCount });
    }

    if (body.action === 'assign') {
      if (!canAssignLeads(user)) {
        return jsonError('Only managers and admins can reassign outreach records.', 403);
      }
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

    return jsonError('Unsupported batch action. Use "assign" or "delete".', 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch outreach operation failed.';
    return jsonError(message, 500);
  }
}

