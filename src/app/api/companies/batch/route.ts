import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads, canEditOwnedRecord } from '@/lib/auth';
import { db } from '@/lib/db';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      action?: 'delete' | 'assign';
      ids?: string[];
      owner_id?: string | null;
      include_opportunities?: boolean;
    };

    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return jsonError('Select at least one company first.', 400);
    }

    if (body.action === 'delete') {
      if (!canAssignLeads(user)) {
        const allCompanies = await db.listCompanies();
        const byId = new Map(allCompanies.map((c) => [c.id, c]));
        const unauthorized = ids.some((id) => {
          const company = byId.get(id);
          return company && !canEditOwnedRecord(user, company.owner_id);
        });
        if (unauthorized) {
          return jsonError(
            'Team Members can only batch delete companies they own. Ask an Admin or Manager to delete other team members’ companies.',
            403
          );
        }
      }
      const deletedCount = await db.deleteCompaniesBatch(ids);
      return jsonOk({ deletedCount });
    }

    if (body.action === 'assign') {
      if (!canAssignLeads(user)) {
        return jsonError('Only managers and admins can assign companies to team members.', 403);
      }
      const ownerId = body.owner_id || null;
      if (ownerId) {
        const target = await db.findTeamMemberById(ownerId);
        if (!target || !target.active) {
          return jsonError('Selected team member was not found or is inactive.', 400);
        }
      }
      const includeOpps = body.include_opportunities !== false;
      const result = await db.assignCompaniesBatch(ids, ownerId, includeOpps);
      return jsonOk(result);
    }

    return jsonError('Unsupported batch action. Use "delete" or "assign".', 400);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch company operation failed.';
    return jsonError(message, 500);
  }
}
