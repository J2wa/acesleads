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
      contact_id?: string;
      contact_name?: string;
      contact_role?: string;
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
    let website = '';
    let industry = '';
    let source = '';
    let sourcePostTitle = '';
    let sourcePostExcerpt = '';
    let buyingSignal = '';
    let lastOutreachSummary = '';

    if (body.company_id) {
      const [companies, outreachLogs] = await Promise.all([
        db.listCompanies(),
        db.listOutreachLogs(),
      ]);
      const found = companies.find((c) => c.id === body.company_id);
      if (found) {
        companyName = companyName || found.name;
        website = found.website || '';
        industry = found.industry || '';
        source = found.source || '';
        sourcePostTitle = found.source_post_title || '';
        sourcePostExcerpt = found.source_post_excerpt || '';
        buyingSignal = found.buying_signal || '';
      }
      const lastLog = outreachLogs.find((l) => l.company_id === body.company_id);
      if (lastLog) {
        lastOutreachSummary = `[${lastLog.sent_at.slice(0, 10)} via ${lastLog.channel}] Subject: ${lastLog.subject || '(none)'} · Summary: ${lastLog.pitch_summary}${lastLog.outcome ? ` · Outcome/Reply: ${lastLog.outcome}` : ''}`;
      }
    }

    let contactName = (body.contact_name || '').trim();
    let contactRole = (body.contact_role || '').trim();
    if (body.contact_id) {
      const contacts = await db.listContacts();
      const found = contacts.find((c) => c.id === body.contact_id);
      if (found) {
        contactName = contactName || found.full_name;
        contactRole = contactRole || found.role;
      }
    }

    const serviceKey = body.service_line || 'annotation_data';
    const serviceLabel = SERVICE_LINE_MAP[serviceKey]?.label || 'AI Data & Model Evaluation';

    const rephrased = await rephraseOutreachWithGemini(apiKey, model, {
      companyName: companyName || 'Prospect',
      website,
      industry,
      source,
      sourcePostTitle,
      sourcePostExcerpt,
      buyingSignal,
      contactName,
      contactRole,
      lastOutreachSummary,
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
