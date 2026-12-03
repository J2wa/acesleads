import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import type { OutreachTemplate } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<OutreachTemplate>;
    if (!body.name?.trim() || !body.body_template?.trim()) {
      return jsonError('Template name and body are required.', 400);
    }

    const template = await db.createTemplate({
      name: body.name.trim(),
      service_line: body.service_line || 'general',
      channel: body.channel || 'email',
      subject_template: (body.subject_template || '').trim(),
      body_template: body.body_template.trim(),
      created_by: user.id,
    });

    return jsonOk({ template }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create template.';
    return jsonError(message, 500);
  }
}
