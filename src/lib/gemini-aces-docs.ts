import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  extractJsonBlock,
  normalizeGeminiModel,
} from './gemini';
import type {
  AcesCompanyProfile,
  AcesDocType,
  AcesDocumentGenerationResult,
  AcesKnowledgeCategory,
  AcesMissingFormField,
  AcesMissingFormFieldType,
  AcesMissingInfoForm,
  Company,
  EmployeeRecord,
  PartnerRecord,
} from './types';

export const ACES_KNOWLEDGE_CATEGORIES: Array<{
  id: AcesKnowledgeCategory;
  label: string;
}> = [
  { id: 'company_profile', label: 'Company Overview' },
  { id: 'capabilities', label: 'Capabilities & Workflows' },
  { id: 'pricing_commercial', label: 'Pricing & Commercials' },
  { id: 'security_compliance', label: 'Security & Compliance' },
  { id: 'case_studies', label: 'Case Studies & Proof' },
  { id: 'legal_corporate', label: 'Legal & Corporate Info' },
  { id: 'faq_answers', label: 'Vendor / RFP FAQs' },
  { id: 'general', label: 'General Notes' },
];

export const ACES_KNOWLEDGE_CATEGORY_MAP: Record<AcesKnowledgeCategory, string> = {
  company_profile: 'Company Overview',
  capabilities: 'Capabilities & Workflows',
  pricing_commercial: 'Pricing & Commercials',
  security_compliance: 'Security & Compliance',
  case_studies: 'Case Studies & Proof',
  legal_corporate: 'Legal & Corporate Info',
  faq_answers: 'Vendor / RFP FAQs',
  general: 'General Notes',
};

export const ACES_DOC_TYPES: Array<{
  id: AcesDocType;
  label: string;
  hint: string;
}> = [
  {
    id: 'capability_statement',
    label: 'Capability Statement',
    hint: 'Client-facing ACES pillars, SLAs, QA workflow & specialist bench',
  },
  {
    id: 'pilot_proposal',
    label: 'Pilot Proposal',
    hint: '50-Sample Proof Before Scale (3 days) or Managed Eval Retainer proposal',
  },
  {
    id: 'rfp_questionnaire',
    label: 'RFP / Security Questionnaire',
    hint: 'Point-by-point answers grounded strictly in saved ACES profile & KB',
  },
  {
    id: 'company_one_pager',
    label: 'Company One-Pager',
    hint: 'Executive overview ready for founders, investors, or procurement',
  },
  {
    id: 'security_compliance_brief',
    label: 'Security & Compliance Brief',
    hint: 'Data handling, privacy, NDA, and human reviewer controls',
  },
  {
    id: 'sow_scope',
    label: 'Scope of Work (SOW)',
    hint: 'Deliverables, acceptance criteria, SLA, and commercial schedule',
  },
  {
    id: 'custom',
    label: 'Custom Document',
    hint: 'Any tailored brief, vendor registration packet, or client memo',
  },
];

export const ACES_DOC_TYPE_MAP: Record<AcesDocType, string> = {
  capability_statement: 'Capability Statement',
  pilot_proposal: 'Pilot Proposal',
  rfp_questionnaire: 'RFP / Security Questionnaire',
  company_one_pager: 'Company One-Pager',
  security_compliance_brief: 'Security & Compliance Brief',
  sow_scope: 'Scope of Work (SOW)',
  custom: 'Custom Document',
};

function getClient(apiKey: string): GoogleGenAI {
  if (!apiKey.trim()) {
    throw new Error(
      'Gemini API key is not configured. Add your Gemini API key in Team & Settings → Gemini AI.'
    );
  }
  return new GoogleGenAI({ apiKey: apiKey.trim() });
}

export function buildAnonymizedBenchSummary(employees: EmployeeRecord[]): string {
  if (!employees || employees.length === 0) {
    return 'No specialist bench records currently entered.';
  }

  const byDomain = new Map<
    string,
    {
      total: number;
      available: number;
      roles: Set<string>;
      credentials: Set<string>;
      skills: Set<string>;
    }
  >();

  for (const emp of employees) {
    const dom = emp.domain.trim() || 'General AI & Data Ops';
    const bucket = byDomain.get(dom) || {
      total: 0,
      available: 0,
      roles: new Set<string>(),
      credentials: new Set<string>(),
      skills: new Set<string>(),
    };
    bucket.total++;
    if (emp.availability === 'available') bucket.available++;
    if (emp.role_title.trim()) bucket.roles.add(emp.role_title.trim());
    if (emp.credentials.trim()) bucket.credentials.add(emp.credentials.trim());
    for (const sk of emp.skills || []) {
      if (sk.trim()) bucket.skills.add(sk.trim());
    }
    byDomain.set(dom, bucket);
  }

  const lines: string[] = [
    `Total Indexed Specialists: ${employees.length} (${employees.filter((e) => e.availability === 'available').length} currently available for immediate pods)`,
  ];
  for (const [dom, b] of byDomain.entries()) {
    lines.push(
      `- ${dom}: ${b.total} specialist(s) (${b.available} available) | Roles: ${Array.from(b.roles).slice(0, 4).join(', ') || 'Specialist'} | Credentials: ${Array.from(b.credentials).slice(0, 4).join('; ') || 'Verified'} | Top Skills: ${Array.from(b.skills).slice(0, 8).join(', ')}`
    );
  }
  return lines.join('\n');
}

function buildAcesProfileContext(profile: AcesCompanyProfile): string {
  const sections: string[] = [
    `Company Name: ${profile.company_name}`,
    `Legal Entity Name: ${profile.legal_entity_name || '(MISSING / NOT SET)'}`,
    `Tagline: ${profile.tagline || '(MISSING / NOT SET)'}`,
    `Website: ${profile.website || '(MISSING / NOT SET)'}`,
    `Primary Contact Email: ${profile.contact_email || '(MISSING / NOT SET)'}`,
    `HQ Location: ${profile.hq_location || '(MISSING / NOT SET)'}`,
    `Founded Year: ${profile.founded_year || '(MISSING / NOT SET)'}`,
    `Founder & Leadership: ${profile.founder_leadership || '(MISSING / NOT SET)'}`,
    `\nCompany Overview:\n${profile.company_overview || '(MISSING / NOT SET)'}`,
    `\nCore Service Pillars:\n${profile.core_pillars || '(MISSING / NOT SET)'}`,
    `\nFlagship Offers & SLAs:\n${profile.flagship_offers_sla || '(MISSING / NOT SET)'}`,
    `\nPricing & Commercials:\n${profile.pricing_and_commercials || '(MISSING / NOT SET)'}`,
    `\nSecurity & Compliance Posture:\n${profile.security_and_compliance || '(MISSING / NOT SET)'}`,
    `\nCase Studies & Proof Points:\n${profile.case_studies_and_proof || '(MISSING / NOT SET)'}`,
    `\nLegal, Tax & Billing Details:\n${profile.legal_and_billing_details || '(MISSING / NOT SET)'}`,
  ];

  if (profile.knowledge_entries.length > 0) {
    sections.push('\nSAVED CUSTOM KNOWLEDGE BASE ENTRIES:');
    for (const entry of profile.knowledge_entries.slice(0, 35)) {
      sections.push(
        `--- [${ACES_KNOWLEDGE_CATEGORY_MAP[entry.category] || entry.category}] ${entry.title} (source: ${entry.source}) ---\n${entry.content.slice(0, 2500)}`
      );
    }
  }

  return sections.join('\n');
}

const VALID_FIELD_TYPES = new Set<AcesMissingFormFieldType>([
  'text',
  'textarea',
  'select',
  'number',
  'date',
  'boolean',
]);

const VALID_CATEGORIES = new Set<AcesKnowledgeCategory>([
  'company_profile',
  'capabilities',
  'pricing_commercial',
  'security_compliance',
  'case_studies',
  'legal_corporate',
  'faq_answers',
  'general',
]);

interface RawDocumentResponse {
  status?: string;
  document_title?: string;
  document_type?: string;
  executive_summary?: string;
  document_markdown?: string;
  sources_used?: unknown;
  assumptions_or_notes?: unknown;
  has_missing_info_form?: boolean;
  missing_form_title?: string;
  missing_form_intro?: string;
  missing_form_fields?: Array<{
    id?: string;
    label?: string;
    field_type?: string;
    placeholder?: string;
    help_text?: string;
    options?: unknown;
    required?: boolean;
    suggested_category?: string;
    save_to_profile_default?: boolean;
  }>;
}

export async function generateAcesDocumentWithGemini(
  apiKey: string,
  model: string,
  params: {
    acesProfile: AcesCompanyProfile;
    prompt: string;
    documentType: AcesDocType;
    targetCompany?: Company | null;
    targetPartner?: PartnerRecord | null;
    employeesSummary?: string;
    suppliedFormAnswers?: Array<{ id: string; label: string; answer: string }>;
    previousDocumentMarkdown?: string;
    forceGenerate?: boolean;
  }
): Promise<AcesDocumentGenerationResult> {
  const ai = getClient(apiKey);
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);

  const targetContext = params.targetCompany
    ? `TARGET PROSPECT / CLIENT CONTEXT:
- Company: ${params.targetCompany.name} (${params.targetCompany.website || params.targetCompany.domain || 'no website'})
- Industry: ${params.targetCompany.industry || 'Not specified'} | Region: ${params.targetCompany.region || 'Global'} | Size: ${params.targetCompany.company_size || 'Unknown'}
- Buying Signal: ${params.targetCompany.buying_signal || 'None'}
- Proposed Pitch: ${params.targetCompany.proposed_pitch || 'None'}`
    : params.targetPartner
      ? `TARGET PARTNER ACCOUNT CONTEXT:
- Partner: ${params.targetPartner.partner_name} (${params.targetPartner.website || 'no website'})
- Status: ${params.targetPartner.status} | Agreed Rate: ${params.targetPartner.agreed_rate || 'Unset'} | Billing: ${params.targetPartner.billing_cycle || 'Unset'}
- Notes: ${params.targetPartner.notes || 'None'}`
      : '';

  const suppliedAnswersBlock =
    params.suppliedFormAnswers && params.suppliedFormAnswers.length > 0
      ? `\nSUPPLIED ANSWERS FROM MISSING-DETAILS FORM (TREAT AS VERIFIED FACTS):\n${params.suppliedFormAnswers
          .map((a) => `- ${a.label}: ${a.answer}`)
          .join('\n')}`
      : '';

  const revisionBlock = params.previousDocumentMarkdown?.trim()
    ? `\nPREVIOUS DOCUMENT DRAFT TO REVISE / UPDATE:\n"""\n${params.previousDocumentMarkdown.trim().slice(0, 35000)}\n"""`
    : '';

  const prompt = `You are ACES Intelligence's executive proposal, procurement, and company documentation strategist.
Your job is to inspect the user's request and produce the requested document grounded STRICTLY in the ACES Company Profile, Knowledge Base Entries, Anonymized Live Bench Summary, Target Client/Partner Context, and Supplied Form Answers below.

CRITICAL RULES (NON-NEGOTIABLE):
1. **ZERO FABRICATION**: NEVER invent facts not present in the context below. Never fabricate legal registration numbers, EIN/TIN, incorporation dates, SOC 2 / ISO 27001 certifications, insurance limits, client testimonials/logos, exact dollar pricing not listed, or custom SLA penalties.
2. **DETECT MISSING DETAILS & RETURN AN ACTIONABLE FORM**:
   ${
     params.forceGenerate
       ? `- The user clicked "Generate Best-Effort Draft Anyway" (forceGenerate = true). Produce the complete draft right now with clear \`[TBD: ...]\` markers where facts are still missing, set \`status = "complete"\`, \`has_missing_info_form = false\`, and \`missing_form_fields = []\`.`
       : `- Check whether any facts essential to producing a complete, accurate, procurement-ready document are marked \`(MISSING / NOT SET)\` or absent from the Knowledge Base and Supplied Form Answers.
   - If key facts are missing (for example: security/compliance certifications for an RFP questionnaire, legal entity/TIN/bank terms for a vendor onboarding packet or SOW, pricing schedule for a formal proposal, or specific project volume/start date):
     * Set \`has_missing_info_form = true\`.
     * Set \`status = "partial_with_questions"\` (and write a clean best-effort Markdown preview in \`document_markdown\` using \`[Pending: <field>]\` placeholders for the missing items) OR \`status = "needs_info"\` if almost nothing can be drafted without answers.
     * Populate \`missing_form_title\`, \`missing_form_intro\`, and 2 to 8 concrete, crisp fields in \`missing_form_fields\`.
     * NEVER ask again for information already provided in the profile, knowledge base, or Supplied Form Answers.
     * Set \`save_to_profile_default = true\` for durable ACES company facts (legal entity, compliance certifications, standard pricing, case study metrics, insurance/security policies) and \`false\` for one-off deal specifics (target start date, client-specific sample count).`
   }
3. **WHEN ALL NEEDED INFO IS PRESENT**:
   - Set \`status = "complete"\`, \`has_missing_info_form = false\`, \`missing_form_fields = []\`.
   - Deliver a polished, executive-ready Markdown document in \`document_markdown\` using clean \`#\`, \`##\`, \`###\` headings, tables/lists where helpful, and concrete ACES details.
4. **CITE SOURCES USED**: List which profile sections or knowledge entry titles you relied on inside \`sources_used\`.

REQUESTED DOCUMENT TYPE: ${ACES_DOC_TYPE_MAP[params.documentType] || params.documentType}
USER PROMPT / REQUEST:
"""
${params.prompt.trim().slice(0, 16000)}
"""

ACES COMPANY PROFILE & KNOWLEDGE BASE:
${buildAcesProfileContext(params.acesProfile)}

${params.employeesSummary ? `\nLIVE ANONYMIZED TALENT BENCH SUMMARY:\n${params.employeesSummary}` : ''}
${targetContext ? `\n${targetContext}` : ''}${suppliedAnswersBlock}${revisionBlock}

Return ONLY valid JSON matching the schema.`;

  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          status: {
            type: 'string',
            enum: ['complete', 'needs_info', 'partial_with_questions'],
          },
          document_title: { type: 'string' },
          document_type: { type: 'string' },
          executive_summary: { type: 'string' },
          document_markdown: { type: 'string' },
          sources_used: { type: 'array', items: { type: 'string' } },
          assumptions_or_notes: { type: 'array', items: { type: 'string' } },
          has_missing_info_form: { type: 'boolean' },
          missing_form_title: { type: 'string' },
          missing_form_intro: { type: 'string' },
          missing_form_fields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                label: { type: 'string' },
                field_type: {
                  type: 'string',
                  enum: ['text', 'textarea', 'select', 'number', 'date', 'boolean'],
                },
                placeholder: { type: 'string' },
                help_text: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                required: { type: 'boolean' },
                suggested_category: { type: 'string' },
                save_to_profile_default: { type: 'boolean' },
              },
              required: [
                'id',
                'label',
                'field_type',
                'placeholder',
                'help_text',
                'options',
                'required',
                'suggested_category',
                'save_to_profile_default',
              ],
            },
          },
        },
        required: [
          'status',
          'document_title',
          'document_type',
          'executive_summary',
          'document_markdown',
          'sources_used',
          'assumptions_or_notes',
          'has_missing_info_form',
          'missing_form_title',
          'missing_form_intro',
          'missing_form_fields',
        ],
      },
    },
    generation_config: { thinking_level: 'medium' },
    store: false,
  });

  const parsed = extractJsonBlock<RawDocumentResponse>(interaction.output_text || '{}');

  const rawFields = Array.isArray(parsed.missing_form_fields) ? parsed.missing_form_fields : [];
  const fields: AcesMissingFormField[] = rawFields
    .filter((f) => f && f.label?.trim())
    .slice(0, 12)
    .map((f, idx) => {
      const fType = VALID_FIELD_TYPES.has(f.field_type as AcesMissingFormFieldType)
        ? (f.field_type as AcesMissingFormFieldType)
        : 'text';
      const rawCat = (f.suggested_category || '').trim() as AcesKnowledgeCategory | 'project_specific';
      const suggestedCat: AcesKnowledgeCategory | 'project_specific' =
        rawCat === 'project_specific' || VALID_CATEGORIES.has(rawCat as AcesKnowledgeCategory)
          ? rawCat
          : 'general';

      return {
        id: (f.id || `field_${idx + 1}`).trim().replace(/[^a-zA-Z0-9_-]/g, '_'),
        label: (f.label || '').trim(),
        field_type: fType,
        placeholder: (f.placeholder || '').trim(),
        help_text: (f.help_text || '').trim(),
        options: Array.isArray(f.options)
          ? f.options.map((o) => String(o).trim()).filter(Boolean)
          : [],
        required: Boolean(f.required),
        suggested_category: suggestedCat,
        save_to_profile_default: Boolean(f.save_to_profile_default),
      };
    });

  const hasForm = !params.forceGenerate && Boolean(parsed.has_missing_info_form) && fields.length > 0;
  const missingInfoForm: AcesMissingInfoForm | null = hasForm
    ? {
        title:
          (parsed.missing_form_title || '').trim() ||
          'Missing ACES / Project Details Needed',
        intro:
          (parsed.missing_form_intro || '').trim() ||
          'Fill in the missing details below so Gemini can complete this document without guessing. Reusable company answers can be saved directly into the ACES Profile.',
        fields,
      }
    : null;

  const status: AcesDocumentGenerationResult['status'] =
    missingInfoForm && parsed.status === 'needs_info'
      ? 'needs_info'
      : missingInfoForm
        ? 'partial_with_questions'
        : 'complete';

  return {
    status,
    document_title:
      (parsed.document_title || '').trim() ||
      `${ACES_DOC_TYPE_MAP[params.documentType] || 'ACES Intelligence Document'}`,
    document_type: params.documentType,
    executive_summary: (parsed.executive_summary || '').trim(),
    document_markdown: (parsed.document_markdown || '').trim(),
    sources_used: Array.isArray(parsed.sources_used)
      ? parsed.sources_used.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : [],
    assumptions_or_notes: Array.isArray(parsed.assumptions_or_notes)
      ? parsed.assumptions_or_notes.map((s) => String(s).trim()).filter(Boolean).slice(0, 12)
      : [],
    missing_info_form: missingInfoForm,
    model: resolvedModel,
  };
}

export async function extractAcesKnowledgeDocWithGemini(
  apiKey: string,
  model: string,
  params: {
    filename: string;
    mimeType: 'application/pdf' | 'text/plain' | 'text/markdown';
    dataBase64?: string;
    textContent?: string;
  }
): Promise<{
  title: string;
  category: AcesKnowledgeCategory;
  content: string;
  used_gemini: boolean;
}> {
  const fallbackTitle = params.filename.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'ACES Knowledge Doc';
  const cleanKey = apiKey.trim();

  if (params.mimeType !== 'application/pdf') {
    const plain = (params.textContent || '').trim();
    if (!plain) {
      throw new Error('Uploaded document is empty.');
    }
    if (!cleanKey) {
      return {
        title: fallbackTitle,
        category: 'general',
        content: plain,
        used_gemini: false,
      };
    }

    try {
      const ai = getClient(cleanKey);
      const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
      const interaction = await ai.interactions.create({
        model: resolvedModel,
        input: `Classify this ACES Intelligence company reference document and return a concise title and category without altering the content.
Filename: ${params.filename}
Content excerpt:
"""
${plain.slice(0, 12000)}
"""
Return ONLY valid JSON with keys: title (string), category (one of: company_profile, capabilities, pricing_commercial, security_compliance, case_studies, legal_corporate, faq_answers, general).`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              category: {
                type: 'string',
                enum: [
                  'company_profile',
                  'capabilities',
                  'pricing_commercial',
                  'security_compliance',
                  'case_studies',
                  'legal_corporate',
                  'faq_answers',
                  'general',
                ],
              },
            },
            required: ['title', 'category'],
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      const parsed = extractJsonBlock<{ title?: string; category?: string }>(
        interaction.output_text || '{}'
      );
      const cat = VALID_CATEGORIES.has(parsed.category as AcesKnowledgeCategory)
        ? (parsed.category as AcesKnowledgeCategory)
        : 'general';
      return {
        title: (parsed.title || '').trim() || fallbackTitle,
        category: cat,
        content: plain,
        used_gemini: true,
      };
    } catch {
      return {
        title: fallbackTitle,
        category: 'general',
        content: plain,
        used_gemini: false,
      };
    }
  }

  const cleanBase64 = (params.dataBase64 || '')
    .trim()
    .replace(/^data:[^;]+;base64,/, '');
  if (!cleanBase64) {
    throw new Error('Uploaded PDF file is empty.');
  }

  const ai = getClient(cleanKey);
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);

  const instruction = `Read the attached ACES Intelligence company document ("${params.filename}") thoroughly.
1. Transcribe all factual company information, capabilities, SLAs, policies, pricing, case studies, or legal details faithfully into clean Markdown (\`content\`). Do not summarize away key specifics.
2. Provide a clean document \`title\` and best matching \`category\` (one of: company_profile, capabilities, pricing_commercial, security_compliance, case_studies, legal_corporate, faq_answers, general).

Return ONLY valid JSON.`;

  const jsonSchema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      category: {
        type: 'string',
        enum: [
          'company_profile',
          'capabilities',
          'pricing_commercial',
          'security_compliance',
          'case_studies',
          'legal_corporate',
          'faq_answers',
          'general',
        ],
      },
      content: { type: 'string' },
    },
    required: ['title', 'category', 'content'],
  };

  let rawOutput = '';
  try {
    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: [
        { type: 'text', text: instruction },
        { type: 'document', data: cleanBase64, mime_type: 'application/pdf' },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: jsonSchema,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    rawOutput = interaction.output_text || '';
  } catch {
    const fallbackRes = await ai.models.generateContent({
      model: resolvedModel,
      contents: [
        { inlineData: { data: cleanBase64, mimeType: 'application/pdf' } },
        { text: instruction },
      ],
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: jsonSchema,
      },
    });
    rawOutput = fallbackRes.text || '';
  }

  const parsed = extractJsonBlock<{
    title?: string;
    category?: string;
    content?: string;
  }>(rawOutput || '{}');

  const content = (parsed.content || '').trim();
  if (!content) {
    throw new Error('Could not extract text from the uploaded PDF.');
  }
  const cat = VALID_CATEGORIES.has(parsed.category as AcesKnowledgeCategory)
    ? (parsed.category as AcesKnowledgeCategory)
    : 'general';

  return {
    title: (parsed.title || '').trim() || fallbackTitle,
    category: cat,
    content,
    used_gemini: true,
  };
}
