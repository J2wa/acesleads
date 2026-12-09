import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  extractJsonBlock,
  normalizeGeminiModel,
} from './gemini';
import type {
  EmployeeRecord,
  OmittedExperienceItem,
  ResumeTailoringMode,
  TailoredResumeResult,
} from './types';

export interface TailorResumeParams {
  employee: Pick<
    EmployeeRecord,
    | 'full_name'
    | 'email'
    | 'domain'
    | 'role_title'
    | 'skills'
    | 'credentials'
    | 'experience_years'
    | 'location'
    | 'linkedin_url'
    | 'portfolio_url'
  >;
  masterResumeText: string;
  jobDescription: string;
  customPrompt?: string;
  projectTitle?: string;
  companyContext?: {
    name: string;
    industry?: string;
    buying_signal?: string;
    proposed_pitch?: string;
  } | null;
  tailoringMode?: ResumeTailoringMode;
}

function getClient(apiKey: string): GoogleGenAI {
  if (!apiKey.trim()) {
    throw new Error(
      'Gemini API key is not configured. Add your Gemini API key in Team & Settings → Gemini AI.'
    );
  }
  return new GoogleGenAI({ apiKey: apiKey.trim() });
}

const MODE_INSTRUCTIONS: Record<ResumeTailoringMode, string> = {
  focused:
    'MODE: FOCUSED BEST-HIRE (DEFAULT) — Produce a crisp, high-signal 1–2 page client-ready Markdown resume. Lead with the strongest relevant domain achievements, actively prune unrelated or low-relevance jobs/filler, and frame bullets around measurable outcomes matching the project.',
  strict_ats:
    'MODE: STRICT ATS MATCH — Mirror the exact domain terminology, technical skills, and regulatory/evaluation keywords from the job description honestly. Aggressively omit unrelated roles and use clean, standard ATS Markdown sections (# Full Name, ## Summary, ## Core Competencies, ## Relevant Experience, ## Credentials & Education).',
  executive_bio:
    'MODE: EXECUTIVE POD BIO — Produce a tight, high-impact 1-page specialist pod profile ideal for attaching to ACES Intelligence client proposals and SOWs. Emphasize credentials, domain authority, evaluation/annotation accuracy, and overnight SLA readiness while omitting minor unrelated roles.',
};

function sanitizeStringArray(raw: unknown, maxItems = 12): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

function sanitizeOmittedList(raw: unknown): OmittedExperienceItem[] {
  if (!Array.isArray(raw)) return [];
  const out: OmittedExperienceItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as { item?: unknown; reason?: unknown };
    const item = String(rec.item ?? '').trim();
    const reason = String(rec.reason ?? '').trim();
    if (!item) continue;
    out.push({
      item,
      reason: reason || 'Unrelated to target project requirements.',
    });
  }
  return out.slice(0, 20);
}

export async function tailorEmployeeResumeWithGemini(
  apiKey: string,
  model: string,
  params: TailorResumeParams
): Promise<TailoredResumeResult> {
  const ai = getClient(apiKey);
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
  const mode: ResumeTailoringMode = params.tailoringMode || 'focused';
  const emp = params.employee;

  const companyBlock = params.companyContext
    ? `TARGET CLIENT / CRM ACCOUNT CONTEXT:
- Client Company: ${params.companyContext.name}${params.companyContext.industry ? ` (${params.companyContext.industry})` : ''}
${params.companyContext.buying_signal ? `- Buying Signal / Technical Need: ${params.companyContext.buying_signal}` : ''}
${params.companyContext.proposed_pitch ? `- ACES Pitch / Pilot Scope: ${params.companyContext.proposed_pitch}` : ''}`
    : '';

  const prompt = `You are an elite executive technical recruiter and specialist staffing strategist at ACES Intelligence (acesintelligence.xyz).
Your job is to tailor an employee's master resume so they stand out as the **strongest possible, best-fit hire** for a specific target project and job description — while remaining **100% TRUTHFUL**.

CRITICAL RULES (NON-NEGOTIABLE):
1. **ZERO FABRICATION**: NEVER invent employers, degrees, PRC/Bar licenses, certifications, dates, job titles, or fake statistics not supported by the master resume or employee profile. You may sharpen phrasing, reorder sections/bullets, synthesize role summaries, and surface relevant skills clearly — never fabricate facts.
2. **OMIT UNNECESSARY EXPERIENCES**: Actively identify and **remove** irrelevant past jobs, off-domain side gigs, outdated coursework, redundant duties, or filler bullets that distract from this specific project. Record every omitted item and a clear 1-sentence reason inside \`omitted_experiences\`.
3. **OPTIMIZE FOR THE PROJECT**: Reorder experiences and skills by relevance to the job description, start the resume with a razor-sharp tailored headline & summary targeting this exact project, and convert passive duties into high-signal, outcome-focused bullets.
4. **APPLY CUSTOM INSTRUCTIONS**: Follow every explicit instruction in the user's Custom Tailoring Prompt below.
5. **CLIENT-READY MARKDOWN**: Format \`tailored_resume_markdown\` cleanly with Markdown headings (\`#\`, \`##\`, \`###\`), concise \`-\` bullet points, and clear spacing so it exports beautifully to PDF or copy-paste.

${MODE_INSTRUCTIONS[mode]}

EMPLOYEE PROFILE:
- Name: ${emp.full_name}
- Email: ${emp.email || 'Not specified'}
- Primary Domain: ${emp.domain || 'Not specified'}
- Current Role / Title: ${emp.role_title || 'Not specified'}
- Credentials / Licenses: ${emp.credentials || 'None listed'}
- Years of Experience: ${emp.experience_years ?? 'Not specified'}
- Location / Timezone: ${emp.location || 'Not specified'}
- Core Skills: ${emp.skills.length > 0 ? emp.skills.join(', ') : 'See resume'}
${emp.linkedin_url ? `- LinkedIn: ${emp.linkedin_url}` : ''}
${emp.portfolio_url ? `- Portfolio: ${emp.portfolio_url}` : ''}

${params.projectTitle ? `TARGET PROJECT / ROLE TITLE: ${params.projectTitle}\n` : ''}${companyBlock ? `${companyBlock}\n` : ''}
TARGET JOB DESCRIPTION / PROJECT BRIEF:
"""
${(params.jobDescription || 'Tailor based on custom instructions below.').trim().slice(0, 25000)}
"""

CUSTOM TAILORING PROMPT / INSTRUCTIONS FROM USER:
"""
${(params.customPrompt || 'Omit unnecessary or off-domain experiences, highlight the strongest project-matched skills and credentials, and position this specialist as the ideal hire.').trim().slice(0, 4000)}
"""

MASTER RESUME (SOURCE OF TRUTH):
"""
${params.masterResumeText.trim().slice(0, 60000)}
"""

Return ONLY valid JSON matching the exact schema.`;

  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          tailored_headline: { type: 'string' },
          tailored_summary: { type: 'string' },
          tailored_resume_markdown: { type: 'string' },
          match_score: { type: 'number' },
          why_best_hire: { type: 'array', items: { type: 'string' } },
          key_changes: { type: 'array', items: { type: 'string' } },
          omitted_experiences: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                item: { type: 'string' },
                reason: { type: 'string' },
              },
              required: ['item', 'reason'],
            },
          },
          highlighted_skills: { type: 'array', items: { type: 'string' } },
          missing_or_watchout_gaps: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'tailored_headline',
          'tailored_summary',
          'tailored_resume_markdown',
          'match_score',
          'why_best_hire',
          'key_changes',
          'omitted_experiences',
          'highlighted_skills',
          'missing_or_watchout_gaps',
        ],
      },
    },
    generation_config: { thinking_level: 'medium' },
    store: false,
  });

  const parsed = extractJsonBlock<Partial<TailoredResumeResult>>(interaction.output_text || '{}');
  const rawScore = Number(parsed.match_score);
  const matchScore = Number.isFinite(rawScore)
    ? Math.max(0, Math.min(100, Math.round(rawScore)))
    : 75;

  const tailoredMarkdown = (parsed.tailored_resume_markdown || '').trim();
  if (!tailoredMarkdown) {
    throw new Error('Gemini returned an empty tailored resume. Please try again.');
  }

  return {
    tailored_headline:
      (parsed.tailored_headline || '').trim() ||
      `${emp.role_title || emp.domain || 'Specialist'} — ${params.projectTitle || 'Tailored Profile'}`,
    tailored_summary: (parsed.tailored_summary || '').trim(),
    tailored_resume_markdown: tailoredMarkdown,
    match_score: matchScore,
    why_best_hire: sanitizeStringArray(parsed.why_best_hire, 6),
    key_changes: sanitizeStringArray(parsed.key_changes, 10),
    omitted_experiences: sanitizeOmittedList(parsed.omitted_experiences),
    highlighted_skills: sanitizeStringArray(parsed.highlighted_skills, 18),
    missing_or_watchout_gaps: sanitizeStringArray(parsed.missing_or_watchout_gaps, 8),
    model: resolvedModel,
  };
}

export interface ExtractedResumeProfileFields {
  full_name?: string;
  email?: string;
  domain?: string;
  role_title?: string;
  skills?: string[];
  credentials?: string;
  location?: string;
  experience_years?: number | null;
  linkedin_url?: string;
  portfolio_url?: string;
  phone?: string;
}

export interface ExtractedResumePayload {
  resume_text: string;
  extracted_fields: ExtractedResumeProfileFields;
  used_gemini: boolean;
}

export async function extractResumeFromFileWithGemini(
  apiKey: string,
  model: string,
  params: {
    filename: string;
    mimeType: 'application/pdf' | 'text/plain' | 'text/markdown';
    dataBase64?: string;
    textContent?: string;
  }
): Promise<ExtractedResumePayload> {
  const cleanKey = apiKey.trim();

  if (params.mimeType !== 'application/pdf') {
    const plain = (params.textContent || '').trim();
    if (!plain) {
      throw new Error('Uploaded text/markdown resume is empty.');
    }
    if (!cleanKey) {
      return {
        resume_text: plain,
        extracted_fields: {},
        used_gemini: false,
      };
    }

    try {
      const ai = getClient(cleanKey);
      const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);
      const interaction = await ai.interactions.create({
        model: resolvedModel,
        input: `Extract structured employee profile fields from this resume text (do not modify the resume text; only extract fields present in the text).
Filename: ${params.filename}
Resume Text:
"""
${plain.slice(0, 40000)}
"""
Return ONLY valid JSON with: full_name, email, domain (concise expertise area e.g. Clinical & Healthcare AI, Legal & Compliance AI, Voice & Speech AI, Multimodal VLM & Robotics, STEM & Software Engineering), role_title, skills (array), credentials, location, experience_years (numeric string like "7" or empty string), linkedin_url, portfolio_url, phone.`,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              full_name: { type: 'string' },
              email: { type: 'string' },
              domain: { type: 'string' },
              role_title: { type: 'string' },
              skills: { type: 'array', items: { type: 'string' } },
              credentials: { type: 'string' },
              location: { type: 'string' },
              experience_years: { type: 'string' },
              linkedin_url: { type: 'string' },
              portfolio_url: { type: 'string' },
              phone: { type: 'string' },
            },
          },
        },
        generation_config: { thinking_level: 'low' },
        store: false,
      });

      const parsed = extractJsonBlock<ExtractedResumeProfileFields>(interaction.output_text || '{}');
      return {
        resume_text: plain,
        extracted_fields: normalizeExtractedFields(parsed),
        used_gemini: true,
      };
    } catch {
      return {
        resume_text: plain,
        extracted_fields: {},
        used_gemini: false,
      };
    }
  }

  // PDF extraction requires Gemini
  const cleanBase64 = (params.dataBase64 || '')
    .trim()
    .replace(/^data:[^;]+;base64,/, '');
  if (!cleanBase64) {
    throw new Error('Uploaded PDF file is empty.');
  }

  const ai = getClient(cleanKey);
  const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);

  const instruction = `Read the attached PDF resume ("${params.filename}") thoroughly.
1. Transcribe the ENTIRE resume faithfully into clean, well-structured Markdown (\`resume_text\`) preserving all roles, dates, bullets, metrics, education, and licenses — do NOT omit or summarize anything during transcription.
2. Also extract structured profile metadata if clearly visible in the document (\`full_name\`, \`email\`, \`domain\`, \`role_title\`, \`skills\`, \`credentials\`, \`location\`, \`experience_years\` as a numeric string like "7", \`linkedin_url\`, \`portfolio_url\`, \`phone\`). Leave missing fields as empty strings.

Return ONLY valid JSON matching the schema.`;

  const jsonSchema = {
    type: 'object',
    properties: {
      resume_text: { type: 'string' },
      full_name: { type: 'string' },
      email: { type: 'string' },
      domain: { type: 'string' },
      role_title: { type: 'string' },
      skills: { type: 'array', items: { type: 'string' } },
      credentials: { type: 'string' },
      location: { type: 'string' },
      experience_years: { type: 'string' },
      linkedin_url: { type: 'string' },
      portfolio_url: { type: 'string' },
      phone: { type: 'string' },
    },
    required: ['resume_text'],
  };

  let rawOutput = '';
  try {
    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: [
        { type: 'text', text: instruction },
        {
          type: 'document',
          data: cleanBase64,
          mime_type: 'application/pdf',
        },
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
        {
          inlineData: {
            data: cleanBase64,
            mimeType: 'application/pdf',
          },
        },
        { text: instruction },
      ],
      config: {
        responseMimeType: 'application/json',
        responseJsonSchema: jsonSchema,
      },
    });
    rawOutput = fallbackRes.text || '';
  }

  const parsed = extractJsonBlock<
    ExtractedResumeProfileFields & { resume_text?: string }
  >(rawOutput || '{}');
  const resumeText = (parsed.resume_text || '').trim();
  if (!resumeText) {
    throw new Error('Could not extract text from the uploaded PDF resume.');
  }

  return {
    resume_text: resumeText,
    extracted_fields: normalizeExtractedFields(parsed),
    used_gemini: true,
  };
}

function normalizeExtractedFields(
  raw: Omit<ExtractedResumeProfileFields, 'experience_years'> & {
    experience_years?: number | string | null;
  }
): ExtractedResumeProfileFields {
  let expNum: number | null = null;
  if (typeof raw.experience_years === 'number' && Number.isFinite(raw.experience_years)) {
    expNum = raw.experience_years >= 0 ? raw.experience_years : null;
  } else if (typeof raw.experience_years === 'string') {
    const m = raw.experience_years.trim().match(/\d+(?:\.\d+)?/);
    if (m) {
      const parsed = Number(m[0]);
      if (Number.isFinite(parsed) && parsed >= 0) expNum = parsed;
    }
  }

  return {
    full_name: (raw.full_name || '').trim() || undefined,
    email: (raw.email || '').trim().toLowerCase() || undefined,
    domain: (raw.domain || '').trim() || undefined,
    role_title: (raw.role_title || '').trim() || undefined,
    skills: Array.isArray(raw.skills)
      ? raw.skills.map((s) => String(s).trim()).filter(Boolean).slice(0, 20)
      : undefined,
    credentials: (raw.credentials || '').trim() || undefined,
    location: (raw.location || '').trim() || undefined,
    experience_years: expNum,
    linkedin_url: (raw.linkedin_url || '').trim() || undefined,
    portfolio_url: (raw.portfolio_url || '').trim() || undefined,
    phone: (raw.phone || '').trim() || undefined,
  };
}
