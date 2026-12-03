import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import type { OutreachLog } from '@/lib/types';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const patch = (await req.json()) as Partial<OutreachLog>;
    const log = await db.updateOutreachLog(id, patch);
    return jsonOk({ log });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update outreach log.';
    return jsonError(message, 500);
  }
}
