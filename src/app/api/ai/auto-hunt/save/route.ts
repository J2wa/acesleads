import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { saveAutoHuntedLeads } from '@/lib/auto-hunter-save';
import type { AutoHuntedLead, OpportunityStage } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      leads?: AutoHuntedLead[];
      owner_id?: string | null;
      prompt_summary?: string;
      stage?: OpportunityStage;
    };

    const leads = Array.isArray(body.leads) ? body.leads : [];
    if (leads.length === 0) {
      return jsonError('Select at least one discovered company to add to the pipeline.', 400);
    }

    const ownerId =
      body.owner_id !== undefined && canAssignLeads(user) ? body.owner_id : user.id;

    const saved = await saveAutoHuntedLeads({
      leads,
      user,
      ownerId,
      promptSummary: body.prompt_summary,
      stage: body.stage,
    });

    return jsonOk(saved, 201);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to save auto-hunted leads to pipeline.';
    return jsonError(message, 500);
  }
}
