import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads, canEditOwnedRecord } from '@/lib/auth';
import { normalizeDomain } from '@/lib/constants';
import { db } from '@/lib/db';
import type { Company } from '@/lib/types';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const companies = await db.listCompanies();
    const existing = companies.find((c) => c.id === id);
    if (!existing) return jsonError('Company not found.', 404);

    if (!canEditOwnedRecord(user, existing.owner_id)) {
      return jsonError('Only the assigned owner, managers, or admins can edit this company.', 403);
    }

    const patch = (await req.json()) as Partial<Company>;

    if (patch.owner_id !== undefined && patch.owner_id !== existing.owner_id && !canAssignLeads(user)) {
      return jsonError('Only managers and admins can reassign company ownership.', 403);
    }

    if (patch.website !== undefined || patch.domain !== undefined) {
      const nextDomain = normalizeDomain(patch.domain || patch.website);
      if (nextDomain && nextDomain !== normalizeDomain(existing.domain)) {
        const dup = await db.findCompanyByDomain(nextDomain);
        if (dup && dup.id !== id) {
          return jsonError(
            `Duplicate domain: ${nextDomain} is already tracked under "${dup.name}".`,
            409
          );
        }
      }
    }

    const updated = await db.updateCompany(id, patch);
    return jsonOk({ company: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update company.';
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
    const companies = await db.listCompanies();
    const existing = companies.find((c) => c.id === id);
    if (!existing) return jsonError('Company not found.', 404);

    if (!canEditOwnedRecord(user, existing.owner_id)) {
      return jsonError('Only the assigned owner, managers, or admins can delete this company.', 403);
    }

    await db.deleteCompany(id);
    return jsonOk({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete company.';
    return jsonError(message, 500);
  }
}
