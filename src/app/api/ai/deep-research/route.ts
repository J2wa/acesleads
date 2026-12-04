import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { pollDeepResearchDossier, startDeepResearchDossier } from '@/lib/gemini-tools';

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      focus_prompt?: string;
    };

    const companyId = body.company_id?.trim();
    if (!companyId) return jsonError('company_id is required.', 400);

    const { apiKey } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add it in Team & Settings → Gemini AI to run Deep Research.',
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

    const started = await startDeepResearchDossier(
      apiKey,
      {
        company,
        contacts: contacts.filter((c) => c.company_id === companyId),
        opportunities: opportunities.filter((o) => o.company_id === companyId),
        outreachLogs: outreachLogs
          .filter((l) => l.company_id === companyId)
          .sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
      },
      body.focus_prompt
    );

    return jsonOk(started);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to start Deep Research dossier.';
    return jsonError(message, 500);
  }
}

export async function GET(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const interactionId = req.nextUrl.searchParams.get('id')?.trim();
    if (!interactionId) {
      return jsonError('id query parameter is required.', 400);
    }

    const { apiKey } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError('Gemini API key is not configured.', 400);
    }

    const status = await pollDeepResearchDossier(apiKey, interactionId);
    return jsonOk(status);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to poll Deep Research status.';
    return jsonError(message, 500);
  }
}
