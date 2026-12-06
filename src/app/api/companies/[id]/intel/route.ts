import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import type {
  Company,
  CompanyContactSearchResult,
  CompanyOfferFitCheck,
  FollowUpSequence,
  LeadDecisionScore,
  ReplyClassificationResult,
  SavedOutreachDraftIntel,
} from '@/lib/types';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const intel = await db.getCompanyIntel(id);
    return jsonOk({ intel });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load company intel.';
    return jsonError(message, 500);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      fit_check?: CompanyOfferFitCheck | null;
      lead_score?: LeadDecisionScore | null;
      deep_research?: {
        report: string;
        buying_signal_summary?: string;
        agent?: string;
        focus_prompt?: string;
      } | null;
      deal_coach_entry?: {
        prompt: string;
        response: string;
        model?: string;
        citations?: Array<{ title: string; url: string }>;
      };
      delete_deal_coach_id?: string;
      contact_search?: CompanyContactSearchResult | null;
      sequence?: FollowUpSequence | null;
      reply_analysis_entry?: {
        reply_excerpt: string;
        result: ReplyClassificationResult;
      };
      delete_reply_analysis_id?: string;
      outreach_draft?: Omit<SavedOutreachDraftIntel, 'saved_at' | 'saved_by' | 'saved_by_id'> | null;
      research_status?: 'draft' | 'in_progress' | 'ready';
      company_patch?: Partial<
        Pick<
          Company,
          'buying_signal' | 'proposed_pitch' | 'service_fit' | 'priority' | 'fit_tier' | 'notes'
        >
      >;
    };

    const intel = await db.upsertCompanyIntel(
      id,
      {
        fit_check: body.fit_check,
        lead_score: body.lead_score,
        deep_research: body.deep_research,
        deal_coach_entry: body.deal_coach_entry,
        delete_deal_coach_id: body.delete_deal_coach_id,
        contact_search: body.contact_search,
        sequence: body.sequence,
        reply_analysis_entry: body.reply_analysis_entry,
        delete_reply_analysis_id: body.delete_reply_analysis_id,
        outreach_draft: body.outreach_draft,
        research_status: body.research_status,
      },
      { id: user.id, name: user.full_name }
    );

    let updatedCompany: Company | null = null;
    if (body.company_patch && Object.keys(body.company_patch).length > 0) {
      updatedCompany = await db.updateCompany(id, body.company_patch);
    }

    return jsonOk({ intel, company: updatedCompany });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save company intel.';
    return jsonError(message, 500);
  }
}
