import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import {
  buildAnonymizedBenchSummary,
  generateAcesDocumentWithGemini,
} from '@/lib/gemini-aces-docs';
import type { AcesDocType, AcesKnowledgeCategory } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      prompt?: string;
      document_type?: AcesDocType;
      target_company_id?: string | null;
      target_partner_id?: string | null;
      include_employee_bench?: boolean;
      supplied_form_answers?: Array<{
        id?: string;
        label?: string;
        answer?: string;
      }>;
      save_answers_to_profile?: Array<{
        title?: string;
        category?: AcesKnowledgeCategory;
        content?: string;
      }>;
      previous_document_markdown?: string;
      force_generate?: boolean;
    };

    const promptText = (body.prompt || '').trim();
    if (!promptText) {
      return jsonError('Enter a prompt or describe the document you need.', 400);
    }

    // Persist durable answers chosen by the user into the ACES Profile Knowledge Base first
    let currentProfile = await db.getAcesProfile();
    const toSave = Array.isArray(body.save_answers_to_profile)
      ? body.save_answers_to_profile.filter((item) => item && item.content?.trim())
      : [];

    if (toSave.length > 0) {
      currentProfile = await db.updateAcesProfile(
        {
          add_knowledge_entries: toSave.map((item) => ({
            title: (item.title || 'ACES Profile Detail').trim(),
            category: item.category || 'general',
            content: (item.content || '').trim(),
            tags: ['ai-form', 'verified'],
            source: 'ai_form_answer',
            updated_by: user.full_name,
          })),
        },
        { id: user.id, name: user.full_name }
      );
    }

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add your Gemini API key in Team & Settings → Gemini AI to generate ACES documents.',
        400,
        { profile: currentProfile }
      );
    }

    const [companies, partners, employees] = await Promise.all([
      body.target_company_id ? db.listCompanies() : Promise.resolve([]),
      body.target_partner_id ? db.listPartners() : Promise.resolve([]),
      body.include_employee_bench !== false ? db.listEmployees() : Promise.resolve([]),
    ]);

    const targetCompany = body.target_company_id
      ? companies.find((c) => c.id === body.target_company_id) || null
      : null;
    const targetPartner = body.target_partner_id
      ? partners.find((p) => p.id === body.target_partner_id) || null
      : null;

    const employeesSummary =
      body.include_employee_bench !== false
        ? buildAnonymizedBenchSummary(employees)
        : '';

    const suppliedAnswers = Array.isArray(body.supplied_form_answers)
      ? body.supplied_form_answers
          .filter((a) => a && a.label?.trim() && a.answer?.trim())
          .map((a, idx) => ({
            id: (a.id || `ans_${idx + 1}`).trim(),
            label: (a.label || '').trim(),
            answer: (a.answer || '').trim(),
          }))
      : [];

    const validDocTypes: AcesDocType[] = [
      'capability_statement',
      'pilot_proposal',
      'rfp_questionnaire',
      'company_one_pager',
      'security_compliance_brief',
      'sow_scope',
      'custom',
    ];
    const docType: AcesDocType = validDocTypes.includes(body.document_type as AcesDocType)
      ? (body.document_type as AcesDocType)
      : 'custom';

    const result = await generateAcesDocumentWithGemini(apiKey, model, {
      acesProfile: currentProfile,
      prompt: promptText,
      documentType: docType,
      targetCompany,
      targetPartner,
      employeesSummary,
      suppliedFormAnswers: suppliedAnswers,
      previousDocumentMarkdown: body.previous_document_markdown,
      forceGenerate: Boolean(body.force_generate),
    });

    return jsonOk({ result, profile: currentProfile });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to generate ACES company document.';
    return jsonError(message, 500);
  }
}
