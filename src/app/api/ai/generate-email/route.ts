import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { SERVICE_LINE_MAP } from '@/lib/constants';
import { db } from '@/lib/db';
import { generateOutreachWithGemini } from '@/lib/gemini';
import type { OutreachChannel, OutreachTone, TemplateServiceLine } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      company_name?: string;
      website?: string;
      industry?: string;
      buying_signal?: string;
      proposed_pitch?: string;
      contact_id?: string;
      contact_name?: string;
      contact_role?: string;
      service_line?: TemplateServiceLine;
      channel?: OutreachChannel;
      tone?: OutreachTone;
      template_id?: string;
      extra_instructions?: string;
      previous_subject?: string;
      previous_body?: string;
      is_regenerate?: boolean;
    };

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add your Gemini API key in Settings → Gemini AI to generate personalized outreach.',
        400
      );
    }

    let companyName = body.company_name || '';
    let website = body.website || '';
    let industry = body.industry || '';
    let source = '';
    let sourceUrl = '';
    let sourcePostTitle = '';
    let sourcePostExcerpt = '';
    let recentFunding = '';
    let fundingDate = '';
    let buyingSignal = body.buying_signal || '';
    let proposedPitch = body.proposed_pitch || '';
    let notes = '';
    let lastOutreachSummary = '';

    if (body.company_id) {
      const [companies, outreachLogs] = await Promise.all([
        db.listCompanies(),
        db.listOutreachLogs(),
      ]);
      const found = companies.find((c) => c.id === body.company_id);
      if (found) {
        companyName = companyName || found.name;
        website = website || found.website;
        industry = industry || found.industry;
        source = found.source || '';
        sourceUrl = found.source_url || '';
        sourcePostTitle = found.source_post_title || '';
        sourcePostExcerpt = found.source_post_excerpt || '';
        recentFunding = found.recent_funding || '';
        fundingDate = found.funding_date || '';
        buyingSignal = buyingSignal || found.buying_signal;
        proposedPitch = proposedPitch || found.proposed_pitch;
        notes = found.notes || '';
      }
      const lastLog = outreachLogs.find((l) => l.company_id === body.company_id);
      if (lastLog) {
        lastOutreachSummary = `[${lastLog.sent_at.slice(0, 10)} via ${lastLog.channel}] Subject: ${lastLog.subject || '(none)'} · Summary: ${lastLog.pitch_summary}${lastLog.outcome ? ` · Outcome/Reply: ${lastLog.outcome}` : ''}`;
      }
    }

    let contactName = body.contact_name || '';
    let contactRole = body.contact_role || '';
    if (body.contact_id) {
      const contacts = await db.listContacts();
      const found = contacts.find((c) => c.id === body.contact_id);
      if (found) {
        contactName = contactName || found.full_name;
        contactRole = contactRole || found.role;
      }
    }

    let templateBody = '';
    if (body.template_id) {
      const templates = await db.listTemplates();
      const tpl = templates.find((t) => t.id === body.template_id);
      if (tpl) templateBody = tpl.body_template;
    }

    if (!companyName) {
      return jsonError('Select a company before generating outreach.', 400);
    }

    const serviceKey = body.service_line || 'annotation_data';
    const serviceLabel = SERVICE_LINE_MAP[serviceKey]?.label || 'AI Data & Model Evaluation';

    const generated = await generateOutreachWithGemini(apiKey, model, {
      companyName,
      website,
      industry,
      source,
      sourceUrl,
      sourcePostTitle,
      sourcePostExcerpt,
      recentFunding,
      fundingDate,
      buyingSignal,
      proposedPitch,
      notes,
      contactName,
      contactRole,
      lastOutreachSummary,
      serviceLine: serviceLabel,
      channel: body.channel || 'email',
      tone: body.tone || 'founder_pitch',
      senderName: user.full_name,
      senderTitle: user.title,
      templateBody,
      extraInstructions: body.extra_instructions,
      previousSubject: body.previous_subject,
      previousBody: body.previous_body,
      isRegenerate: Boolean(body.is_regenerate),
    });

    return jsonOk({ generated, model });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to generate email with Gemini.';
    return jsonError(message, 500);
  }
}
