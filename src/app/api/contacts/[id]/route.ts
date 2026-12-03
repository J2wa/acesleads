import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import type { Contact } from '@/lib/types';

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const patch = (await req.json()) as Partial<Contact>;
    if (patch.email) {
      const clean = normalizeEmail(patch.email);
      const dup = await db.findContactByEmail(clean);
      if (dup && dup.id !== id) {
        return jsonError(`Duplicate contact email: ${clean} already exists.`, 409);
      }
    }
    const contact = await db.updateContact(id, patch);
    return jsonOk({ contact });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update contact.';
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
    await db.deleteContact(id);
    return jsonOk({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete contact.';
    return jsonError(message, 500);
  }
}
