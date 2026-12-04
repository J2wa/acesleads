import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { SERVICE_LINE_MAP } from '@/lib/constants';
import { db } from '@/lib/db';
import { rephraseOutreachWithGemini } from '@/lib/gemini';
import type { OutreachChannel, OutreachTone, TemplateServiceLine } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      company_name?: string;
      draft_subject?: string;
      draft_body?: string;
      service_line?: TemplateServiceLine;
      channel?: OutreachChannel;
      tone?: OutreachTone;
      extra_instructions?: string;
    };

    const draftBody = (body.draft_body || '').trim();
    if (!draftBody) {
      return jsonError('Write your personalized draft in the message box before rephrasing.', 400);
    }

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add it in Team & Settings → Gemini AI to rephrase drafts.',
        400
      );
    }

    let companyName = (body.company_name || '').trim();
    let industry = '';
    if (body.company_id) {
      const companies = await db.listCompanies();
      const found = companies.find((c) => c.id === body.company_id);
      if (found) {
        companyName = companyName || found.name;
        industry = found.industry || '';
      }
    }

    const serviceKey = body.service_line || 'annotation_data';
    const serviceLabel = SERVICE_LINE_MAP[serviceKey]?.label || 'AI Data & Model Evaluation';

    const rephrased = await rephraseOutreachWithGemini(apiKey, model, {
      companyName: companyName || 'Prospect',
      industry,
      serviceLine: serviceLabel,
      channel: body.channel || 'email',
      tone: body.tone || 'founder_pitch',
      senderName: user.full_name,
      senderTitle: user.title,
      draftSubject: body.draft_subject || '',
      draftBody,
      extraInstructions: body.extra_instructions,
    });

    return jsonOk({ generated: rephrased, model });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to rephrase draft with Gemini.';
    return jsonError(message, 500);
  }
}
