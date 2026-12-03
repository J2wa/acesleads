import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { ACTIVE_STAGES } from '@/lib/constants';
import { db } from '@/lib/db';
import type { Opportunity } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<Opportunity>;
    if (!body.company_id || !body.title?.trim()) {
      return jsonError('Company and opportunity title are required.', 400);
    }

    const stage = body.stage || 'new';
    const ownerId =
      body.owner_id !== undefined && canAssignLeads(user)
        ? body.owner_id
        : body.owner_id || user.id;

    if (ACTIVE_STAGES.includes(stage)) {
      if (!ownerId) {
        return jsonError('Active opportunities require an assigned owner.', 400);
      }
      if (!body.next_action?.trim() || !body.next_action_date) {
        return jsonError(
          'Active opportunities require a concrete next action and a dated follow-up.',
          400
        );
      }
    }

    const opportunity = await db.createOpportunity({
      company_id: body.company_id,
      title: body.title.trim(),
      owner_id: ownerId,
      stage,
      service_line: body.service_line || 'annotation_data',
      estimated_value: Number(body.estimated_value || 0),
      next_action: (body.next_action || '').trim(),
      next_action_date: body.next_action_date || null,
      paused_until: body.paused_until || null,
      source: (body.source || 'Manual').trim(),
      template_id: body.template_id || null,
      lost_reason: (body.lost_reason || '').trim(),
      notes: (body.notes || '').trim(),
      created_by: user.id,
    });

    return jsonOk({ opportunity }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create opportunity.';
    return jsonError(message, 500);
  }
}
