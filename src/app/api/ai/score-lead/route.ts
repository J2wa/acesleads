import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { scoreLeadWithGeminiDecisions } from '@/lib/gemini-decisions';
import type { LeadDecisionAttachmentInput } from '@/lib/types';

const ALLOWED_ATTACHMENT_MIMES = new Set<LeadDecisionAttachmentInput['mime_type']>([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

// ~7.5 MB binary (~10 MB base64) ceiling so request payloads stay fast and safe in serverless deployments
const MAX_ATTACHMENT_BASE64_LENGTH = 10 * 1024 * 1024;

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_id?: string;
      attachment?: {
        name?: string;
        mime_type?: string;
        data_base64?: string;
      } | null;
    };

    const companyId = body.company_id?.trim();
    if (!companyId) {
      return jsonError('company_id is required.', 400);
    }

    const { apiKey } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add your Gemini API key in Team & Settings → Gemini AI to run calibrated lead scoring.',
        400
      );
    }

    let attachment: LeadDecisionAttachmentInput | null = null;
    if (body.attachment) {
      const mimeType = body.attachment.mime_type?.trim() as LeadDecisionAttachmentInput['mime_type'];
      const rawBase64 = (body.attachment.data_base64 || '')
        .trim()
        .replace(/^data:[^;]+;base64,/, '');

      if (!ALLOWED_ATTACHMENT_MIMES.has(mimeType)) {
        return jsonError(
          'Unsupported attachment type. Upload a PDF, PNG, JPEG, or WebP file.',
          400
        );
      }
      if (!rawBase64) {
        return jsonError('Uploaded attachment is empty.', 400);
      }
      if (rawBase64.length > MAX_ATTACHMENT_BASE64_LENGTH) {
        return jsonError('Attachment is too large. Please keep files under 7.5 MB.', 400);
      }

      attachment = {
        name: (body.attachment.name || 'attachment').trim().slice(0, 140),
        mime_type: mimeType,
        data_base64: rawBase64,
      };
    }

    const [companies, contacts, opportunities, outreachLogs] = await Promise.all([
      db.listCompanies(),
      db.listContacts(),
      db.listOpportunities(),
      db.listOutreachLogs(),
    ]);

    const company = companies.find((c) => c.id === companyId);
    if (!company) {
      return jsonError('Company record not found.', 404);
    }

    const companyContacts = contacts.filter((c) => c.company_id === companyId);
    const companyOpps = opportunities.filter((o) => o.company_id === companyId);
    const companyLogs = outreachLogs
      .filter((l) => l.company_id === companyId)
      .sort((a, b) => b.sent_at.localeCompare(a.sent_at));

    const score = await scoreLeadWithGeminiDecisions(apiKey, {
      company,
      contacts: companyContacts,
      opportunities: companyOpps,
      outreachLogs: companyLogs,
      attachment,
    });

    return jsonOk({ score });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to score lead with Gemini Decision 1.';
    return jsonError(message, 500);
  }
}
