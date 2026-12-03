import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import type { Contact } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<Contact>;
    if (!body.company_id || !body.full_name?.trim()) {
      return jsonError('Company and contact full name are required.', 400);
    }

    const email = normalizeEmail(body.email);
    if (email) {
      const dup = await db.findContactByEmail(email);
      if (dup) {
        return jsonError(
          `Duplicate contact email: ${email} is already listed under "${dup.full_name}".`,
          409,
          { duplicate: dup }
        );
      }
    }

    const contact = await db.createContact({
      company_id: body.company_id,
      full_name: body.full_name.trim(),
      role: (body.role || '').trim(),
      email,
      linkedin_url: (body.linkedin_url || '').trim(),
      whatsapp: (body.whatsapp || '').trim(),
      phone: (body.phone || '').trim(),
      preferred_channel: body.preferred_channel || 'email',
      is_primary: Boolean(body.is_primary),
      notes: (body.notes || '').trim(),
    });

    return jsonOk({ contact }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create contact.';
    return jsonError(message, 500);
  }
}
