import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { generateFollowUpSequenceWithGemini } from '@/lib/gemini-tools';
import type { ServiceLine } from '@/lib/types';

const VALID_SERVICES: ServiceLine[] = [
  'annotation_data',
  'model_evaluation',
  'business_systems',
  'ai_agents',
];

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      service_line?: ServiceLine;
      extra_instructions?: string;
    };

    const companyId = body.company_id?.trim();
    if (!companyId) return jsonError('company_id is required.', 400);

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

    const company = companies.find((c) => c.id === companyId);
    if (!company) return jsonError('Company record not found.', 404);

    const serviceLine: ServiceLine =
      body.service_line && VALID_SERVICES.includes(body.service_line)
        ? body.service_line
        : company.service_fit[0] || 'annotation_data';

    const generated = await generateFollowUpSequenceWithGemini(apiKey, model, {
      ctx: {
        company,
        contacts: contacts.filter((c) => c.company_id === companyId),
        opportunities: opportunities.filter((o) => o.company_id === companyId),
        outreachLogs: outreachLogs
          .filter((l) => l.company_id === companyId)
          .sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
      },
      serviceLine,
      senderName: user.full_name,
      extraInstructions: body.extra_instructions,
    });

    return jsonOk({
      touches: generated.touches,
      model: generated.model,
      service_line: serviceLine,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate follow-up sequence.';
    return jsonError(message, 500);
  }
}
