import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { findCompanyContactsWithGemini } from '@/lib/gemini-tools';

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      target_person?: string;
    };

    if (!body.company_id) {
      return jsonError('company_id is required.', 400);
    }

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add it in Team & Settings → Gemini AI.',
        400
      );
    }

    const [companies, contacts] = await Promise.all([db.listCompanies(), db.listContacts()]);
    const company = companies.find((c) => c.id === body.company_id);
    if (!company) {
      return jsonError('Company not found.', 404);
    }

    const companyContacts = contacts.filter((c) => c.company_id === company.id);

    const result = await findCompanyContactsWithGemini(apiKey, model, {
      company,
      existingContacts: companyContacts,
      targetPerson: body.target_person?.trim() || undefined,
    });

    return jsonOk({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to search company contacts.';
    return jsonError(message, 500);
  }
}
