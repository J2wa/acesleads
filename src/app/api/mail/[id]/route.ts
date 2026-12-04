import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import type { InboundEmailStatus } from '@/lib/types';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      status?: InboundEmailStatus;
      starred?: boolean;
      company_id?: string | null;
      contact_id?: string | null;
      assigned_to?: string | null;
    };

    const patch: Record<string, unknown> = {};
    if (body.status && ['unread', 'read', 'archived'].includes(body.status)) {
      patch.status = body.status;
    }
    if (typeof body.starred === 'boolean') {
      patch.starred = body.starred;
    }
    if (body.company_id !== undefined) {
      patch.company_id = body.company_id || null;
    }
    if (body.contact_id !== undefined) {
      patch.contact_id = body.contact_id || null;
    }
    if (body.assigned_to !== undefined) {
      patch.assigned_to = body.assigned_to || null;
    }

    const updated = await db.updateInboundEmail(id, patch);
    return jsonOk({ email: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update inbound email.';
    return jsonError(message, 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    await db.deleteInboundEmail(id);
    return jsonOk({ deleted: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete inbound email.';
    return jsonError(message, 500);
  }
}
