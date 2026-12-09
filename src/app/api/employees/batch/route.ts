import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { normalizeAvailability } from '@/lib/employee-csv';
import type { EmployeeAvailability } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can perform batch employee actions.', 403);
  }

  try {
    const body = (await req.json()) as {
      action?: 'delete' | 'update_status' | 'update_domain';
      ids?: string[];
      availability?: EmployeeAvailability;
      domain?: string;
    };

    const ids = Array.isArray(body.ids) ? body.ids.filter(Boolean) : [];
    if (ids.length === 0) {
      return jsonError('Select at least one employee first.', 400);
    }

    if (body.action === 'delete') {
      const deletedCount = await db.deleteEmployeesBatch(ids);
      return jsonOk({ deletedCount });
    }

    if (body.action === 'update_status') {
      const valid: EmployeeAvailability[] = ['available', 'assigned', 'on_project', 'inactive'];
      const avail = normalizeAvailability(body.availability);
      if (!valid.includes(avail)) {
        return jsonError('Invalid availability status.', 400);
      }
      const updatedCount = await db.updateEmployeesBatch(ids, { availability: avail });
      return jsonOk({ updatedCount });
    }

    if (body.action === 'update_domain') {
      const domain = (body.domain || '').trim();
      if (!domain) {
        return jsonError('Domain value is required for bulk domain update.', 400);
      }
      const updatedCount = await db.updateEmployeesBatch(ids, { domain });
      return jsonOk({ updatedCount });
    }

    return jsonError(
      'Unsupported batch action. Use "delete", "update_status", or "update_domain".',
      400
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch employee operation failed.';
    return jsonError(message, 500);
  }
}
