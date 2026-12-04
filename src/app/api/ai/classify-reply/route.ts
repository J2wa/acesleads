import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { classifyInboundReplyWithGemini } from '@/lib/gemini-tools';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      reply_text?: string;
      original_subject?: string;
    };

    const companyId = body.company_id?.trim();
    const replyText = body.reply_text?.trim();
    if (!companyId) return jsonError('company_id is required.', 400);
    if (!replyText) return jsonError('Paste the prospect reply text first.', 400);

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

    const result = await classifyInboundReplyWithGemini(apiKey, model, {
      ctx: {
        company,
        contacts: contacts.filter((c) => c.company_id === companyId),
        opportunities: opportunities.filter((o) => o.company_id === companyId),
        outreachLogs: outreachLogs
          .filter((l) => l.company_id === companyId)
          .sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
      },
      replyText,
      senderName: user.full_name,
      originalSubject: body.original_subject,
    });

    return jsonOk({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to classify reply.';
    return jsonError(message, 500);
  }
}
