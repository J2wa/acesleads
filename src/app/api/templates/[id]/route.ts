import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import type { OutreachTemplate } from '@/lib/types';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const patch = (await req.json()) as Partial<OutreachTemplate>;
    const template = await db.updateTemplate(id, patch);
    return jsonOk({ template });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update template.';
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
    await db.deleteTemplate(id);
    return jsonOk({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete template.';
    return jsonError(message, 500);
  }
}
