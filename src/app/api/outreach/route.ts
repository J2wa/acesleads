import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { db } from '@/lib/db';
import type { OutreachLog } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<OutreachLog> & {
      advance_opportunity_stage?: boolean;
      next_action?: string;
      next_action_date?: string | null;
    };

    if (!body.company_id || !body.channel) {
      return jsonError('Company and outreach channel are required.', 400);
    }

    const pitchSummary =
      body.pitch_summary?.trim() ||
      body.subject?.trim() ||
      `Outreach via ${body.channel}`;

    const assignedOwner =
      body.logged_by !== undefined && canAssignLeads(user)
        ? body.logged_by || null
        : user.id;

    const log = await db.createOutreachLog({
      company_id: body.company_id,
      opportunity_id: body.opportunity_id || null,
      contact_id: body.contact_id || null,
      logged_by: assignedOwner,
      channel: body.channel,
      subject: (body.subject || '').trim(),
      body: (body.body || '').trim(),
      pitch_summary: pitchSummary,
      template_id: body.template_id || null,
      replied: Boolean(body.replied),
      reply_status: body.reply_status || (body.replied ? 'positive' : 'awaiting'),
      outcome: (body.outcome || '').trim(),
      sent_at: body.sent_at || new Date().toISOString(),
    });

    // Optionally advance opportunity from new/qualified -> contacted & set next follow-up
    if (body.opportunity_id) {
      const opp = await db.findOpportunityById(body.opportunity_id);
      if (opp) {
        const oppPatch: Record<string, unknown> = {};
        if (
          body.advance_opportunity_stage &&
          (opp.stage === 'new' || opp.stage === 'qualified')
        ) {
          oppPatch.stage = 'contacted';
        }
        if (body.next_action?.trim()) oppPatch.next_action = body.next_action.trim();
        if (body.next_action_date) oppPatch.next_action_date = body.next_action_date;
        if (Object.keys(oppPatch).length > 0) {
          await db.updateOpportunity(opp.id, oppPatch);
        }
      }
    }

    return jsonOk({ log }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to log outreach.';
    return jsonError(message, 500);
  }
}
