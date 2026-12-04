import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { daysBetween } from '@/lib/constants';
import { db } from '@/lib/db';
import { generateStaleDealRescueWithGemini } from '@/lib/gemini-tools';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as { opportunity_id?: string };
    const opportunityId = body.opportunity_id?.trim();
    if (!opportunityId) return jsonError('opportunity_id is required.', 400);

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add it in Team & Settings → Gemini AI.',
        400
      );
    }

    const [companies, contacts, opportunities, outreachLogs] = await Promise.all([
      db.listCompanies(),
      db.listContacts(),
      db.listOpportunities(),
      db.listOutreachLogs(),
    ]);

    const opportunity = opportunities.find((o) => o.id === opportunityId);
    if (!opportunity) return jsonError('Opportunity not found.', 404);

    const company = companies.find((c) => c.id === opportunity.company_id);
    if (!company) return jsonError('Company record not found.', 404);

    const daysStale = daysBetween(opportunity.stage_entered_at);
    const draft = await generateStaleDealRescueWithGemini(apiKey, model, {
      ctx: {
        company,
        contacts: contacts.filter((c) => c.company_id === company.id),
        opportunities: opportunities.filter((o) => o.company_id === company.id),
        outreachLogs: outreachLogs
          .filter((l) => l.company_id === company.id)
          .sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
      },
      opportunity,
      daysStale,
      senderName: user.full_name,
    });

    return jsonOk({ draft });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate stale deal rescue bump.';
    return jsonError(message, 500);
  }
}
