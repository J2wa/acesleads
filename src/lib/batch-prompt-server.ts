import { GoogleGenAI } from '@google/genai';
import {
  DEFAULT_GEMINI_MODEL,
  extractJsonBlock,
  normalizeGeminiModel,
} from './gemini';
import {
  buildPromptFilename,
  getResourceCode,
  hashStringSeed,
  parsePromptDirectives,
  selectSeededPoolExperiences,
} from './batch-prompt-utils';
import {
  RESUME_DESIGN_TEMPLATES,
  resolveVisibleContact,
} from './project-resume-engine';
import type {
  EmployeeRecord,
  ProjectResumeDraftPreview,
  ProjectResumeMissingDetail,
  ResumeDesignTemplate,
  ResumeProject,
} from './types';

export interface PromptModeRunOptions {
  customPrompt: string;
  assignmentLabel?: string;
  submissionHeader?: string;
  companyPool?: string[];
  filenamePattern?: string;
  onePageStrict?: boolean;
  seed: number;
  employeeIndex: number;
  randomizeDesign: boolean;
  randomizeExperience: boolean;
  defaultDesign?: ResumeDesignTemplate;
  useGemini?: boolean;
  geminiApiKey?: string;
  geminiModel?: string;
  resourceIdOverride?: string;
  isAdhoc?: boolean;
  rawPastedRecord?: string;
}

function buildEmployeeCorpus(employee: EmployeeRecord): string {
  const workParts = (employee.work_experiences || []).map((w) =>
    [
      w.company_name,
      w.role_title,
      w.summary,
      w.highlights.join(' '),
      w.tools_used.join(' '),
      w.languages_used.join(' '),
    ].join(' ')
  );
  return [
    employee.full_name,
    employee.role_title,
    employee.domain,
    employee.credentials,
    employee.skills.join(' '),
    employee.tools.join(' '),
    (employee.languages || []).map((l) => `${l.language} ${l.proficiency}`).join(' '),
    workParts.join(' '),
    employee.resume_text || '',
    employee.notes || '',
  ]
    .join(' ')
    .toLowerCase();
}

function hasDocumentedFilipinoEvidence(employee: EmployeeRecord, corpusLow: string): boolean {
  const hasExplicitLang = (employee.languages || []).some((l) =>
    /\b(?:filipino|tagalog|taglish)\b/i.test(l.language)
  );
  if (hasExplicitLang) return true;
  return /\b(?:filipino|tagalog|taglish)\b/i.test(corpusLow);
}

function inferTruthfulProposedRole(
  employee: EmployeeRecord,
  corpusLow: string,
  requiresFilipinoBilingual: boolean,
  project: ResumeProject
): { proposedRole: string; supportsBilingualTextReview: boolean; supportsLanguageQa: boolean } {
  const hasBilingualTextReview =
    /\b(?:proofread|proofreading|copyedit|copy-edit|translation|translator|bilingual\s+(?:review|editing|text|localization|subtitling|caption)|editorial review|source[- ]to[- ]target|glossary|lesson wording|educational content)\b/i.test(
      corpusLow
    );

  const hasLanguageQa =
    /\b(?:language\s*qa|linguistic\s*qa|speech\s*qa|audio\s*qa|qa\s*reviewer|quality\s*assurance|annotation|annotator|transcription|captioning|subtitle|localization|evaluator|bilingual\s*support)\b/i.test(
      corpusLow
    );

  const hasRelevantLeadership =
    /\b(?:qa\s*lead|team\s*lead|editorial\s*lead|linguistic\s*lead|reviewer\s*lead|lead\s*(?:annotator|proofreader|editor|reviewer)|supervisor|adjudicat)\b/i.test(
      corpusLow
    );

  if (requiresFilipinoBilingual) {
    let base = hasBilingualTextReview
      ? 'Proposed Filipino Proofreader'
      : hasLanguageQa
        ? 'Proposed Language QA Reviewer'
        : 'Proposed Filipino Proofreader';
    if (hasRelevantLeadership && /\b(?:proofread|translation|localization|linguistic|language qa)\b/i.test(corpusLow)) {
      base = hasBilingualTextReview
        ? 'Proposed Lead Filipino Proofreader'
        : 'Proposed Lead Language QA Reviewer';
    }
    return {
      proposedRole: base,
      supportsBilingualTextReview: hasBilingualTextReview,
      supportsLanguageQa: hasLanguageQa,
    };
  }

  const fallbackRole = (employee.role_title || project.target_role || 'Specialist').trim();
  const cleanRole = /^proposed\b/i.test(fallbackRole) ? fallbackRole : `Proposed ${project.target_role || fallbackRole}`;
  return {
    proposedRole: cleanRole,
    supportsBilingualTextReview: hasBilingualTextReview,
    supportsLanguageQa: hasLanguageQa,
  };
}

function formatRelationshipLabel(empType: string): string {
  switch (empType) {
    case 'aces_project':
      return 'ACES Project Contract';
    case 'company_related':
      return 'Project Assignment';
    case 'freelance':
      return 'Freelance / Platform Contributor';
    default:
      return '';
  }
}

export function buildDeterministicPromptResumePreview(
  employee: EmployeeRecord,
  project: ResumeProject,
  opts: PromptModeRunOptions
): ProjectResumeDraftPreview & {
  excludedPoolCompanies: string[];
  selectedCompanyPoolMatches: string[];
} {
  const directives = parsePromptDirectives(opts.customPrompt);
  const resourceId = (opts.resourceIdOverride || getResourceCode(employee.id)).trim();
  const preferredName = (employee.preferred_resume_name || employee.full_name || `Resource ${resourceId}`).trim();
  const assignmentLabel = (opts.assignmentLabel ?? directives.assignment_label).trim();
  const submissionHeader =
    (opts.submissionHeader ?? directives.submission_header ?? 'Submitted by ACES Intelligence').trim() ||
    'Submitted by ACES Intelligence';
  const companyPool =
    opts.companyPool && opts.companyPool.length > 0
      ? opts.companyPool
      : directives.company_pool;
  const filenamePattern = (opts.filenamePattern ?? directives.filename_pattern).trim();
  const onePageStrict = opts.onePageStrict ?? (directives.one_page_strict || true);

  const filename = buildPromptFilename(filenamePattern, {
    fullName: preferredName,
    resourceId,
    projectName: project.name,
    assignmentLabel,
  });

  const visibleContact = resolveVisibleContact(employee);
  const poolResult = selectSeededPoolExperiences(
    employee,
    opts.customPrompt,
    companyPool,
    opts.seed,
    resourceId
  );

  const corpusLow = buildEmployeeCorpus(employee);
  const hasFilipinoEvidence = hasDocumentedFilipinoEvidence(employee, corpusLow);
  const hasUsableWorkOrSkills = Boolean(
    poolResult.selected.length > 0 ||
      employee.skills.length > 0 ||
      employee.resume_text.trim()
  );

  const { proposedRole, supportsBilingualTextReview, supportsLanguageQa } = inferTruthfulProposedRole(
    employee,
    corpusLow,
    directives.requires_filipino_bilingual,
    project
  );

  // Determine sufficiency / Needs review gating
  let needsReview = false;
  let needsReviewReason = '';
  const missingDetails: ProjectResumeMissingDetail[] = [];

  if (!hasUsableWorkOrSkills) {
    needsReview = true;
    needsReviewReason =
      'Insufficient documented work history, assignments, or skills on record to propose a role.';
    missingDetails.push({
      category: 'profile',
      item: 'Confirmed Experience / Skills',
      severity: 'required',
      note: needsReviewReason,
    });
  } else if (directives.requires_filipino_bilingual && !hasFilipinoEvidence) {
    needsReview = true;
    needsReviewReason =
      'No documented Filipino (Tagalog) language proficiency or Filipino language review/QA work on record.';
    missingDetails.push({
      category: 'language',
      item: 'Filipino (Tagalog) Proficiency',
      severity: 'required',
      note: needsReviewReason,
    });
  } else if (
    directives.requires_filipino_bilingual &&
    !supportsBilingualTextReview &&
    !supportsLanguageQa &&
    poolResult.selected.length === 0
  ) {
    needsReview = true;
    needsReviewReason =
      'Documented Filipino language exists, but no bilingual text review, language QA, or adjacent assignment duties are recorded.';
    missingDetails.push({
      category: 'profile',
      item: 'Relevant Review / QA Evidence',
      severity: 'required',
      note: needsReviewReason,
    });
  }

  // Design template selection (honoring randomizeDesign)
  const seedHash = hashStringSeed(`${opts.seed}:${resourceId}:${opts.employeeIndex}`);
  const designIds = RESUME_DESIGN_TEMPLATES.map((t) => t.id);
  const designTemplate: ResumeDesignTemplate = opts.randomizeDesign
    ? designIds[(seedHash + opts.employeeIndex) % designIds.length]
    : opts.defaultDesign || 'cobalt_executive';

  const targetRoleLabel = assignmentLabel
    ? `${proposedRole} — ${assignmentLabel}`
    : proposedRole;

  // Language lines preserving supplied proficiency only
  const highlightedLanguages = (employee.languages || []).map(
    (l) => `${l.language} (${l.proficiency}${l.verified ? ' · Verified' : ''})`
  );

  // Concise two-sentence English profile grounded strictly in this employee's record
  const baseTitle = employee.role_title?.trim() || employee.domain?.trim() || 'Linguistic & QA Specialist';
  const topLangText = (employee.languages || []).map((l) => `${l.language} (${l.proficiency})`).join(', ');
  const topDutySnippet =
    poolResult.selected[0]?.exp.highlights[0]?.trim() ||
    poolResult.selected[0]?.exp.summary?.trim() ||
    employee.skills.slice(0, 3).join(', ');

  const sentence1 = `${baseTitle}${topLangText ? ` with documented proficiency in ${topLangText}` : ''} proposed as ${proposedRole}${assignmentLabel ? ` for ${assignmentLabel}` : ''}.`;
  const sentence2 = topDutySnippet
    ? `Confirmed hands-on background spans ${topDutySnippet.replace(/\.$/, '')}.`
    : `Confirmed background aligns with structured bilingual review and quality assurance deliverables.`;
  const profileSummary = `${sentence1} ${sentence2}`;

  // Format Selected Experience (reverse chronological, 1-2 bullets per role)
  const expSections = poolResult.selected.map(({ exp }) => {
    const rel = formatRelationshipLabel(exp.employment_type);
    const orgLabel = rel && !exp.company_name.toLowerCase().includes('contract') && !exp.company_name.toLowerCase().includes('freelance')
      ? `${exp.company_name} (${rel})`
      : exp.company_name;
    const dates = [exp.start_date, exp.end_date].filter(Boolean).join(' – ');
    const heading = `### ${exp.role_title} — ${orgLabel}${dates ? ` (${dates})` : ''}`;
    const bullets: string[] = [];
    for (const h of exp.highlights.slice(0, 2)) {
      if (h.trim()) bullets.push(`- ${h.trim()}`);
    }
    if (bullets.length === 0 && exp.summary?.trim()) {
      bullets.push(`- ${exp.summary.trim()}`);
    }
    return `${heading}\n${bullets.join('\n')}`;
  });

  const mdSections: string[] = [];
  mdSections.push(`## Profile\n${profileSummary}`);

  if (highlightedLanguages.length > 0) {
    mdSections.push(
      `## Language Skills\n${(employee.languages || [])
        .map((l) => `- **${l.language}:** ${l.proficiency}${l.verified ? ' (Verified)' : ''}`)
        .join('\n')}`
    );
  } else if (hasFilipinoEvidence) {
    mdSections.push(`## Language Skills\n- Filipino (Tagalog) & English documented in work history`);
  }

  if (expSections.length > 0) {
    mdSections.push(`## Selected Experience\n${expSections.join('\n\n')}`);
  } else if (employee.skills.length > 0) {
    mdSections.push(
      `## Core Capabilities\n${employee.skills.slice(0, 6).map((s) => `- ${s}`).join('\n')}`
    );
  }

  const eduLines: string[] = [];
  for (const ed of employee.education || []) {
    const yrs = [ed.start_year, ed.end_year].filter(Boolean).join(' – ');
    eduLines.push(
      `- **${ed.degree}${ed.field_of_study ? `, ${ed.field_of_study}` : ''}** — ${ed.institution}${yrs ? ` (${yrs})` : ''}`
    );
  }
  for (const cert of employee.certifications || []) {
    eduLines.push(
      `- **${cert.name}**${cert.issuer ? ` — ${cert.issuer}` : ''}${cert.year ? ` (${cert.year})` : ''}`
    );
  }
  if (eduLines.length === 0 && employee.credentials?.trim()) {
    eduLines.push(`- ${employee.credentials.trim()}`);
  }
  if (eduLines.length > 0) {
    mdSections.push(`## Education & Credentials\n${eduLines.join('\n')}`);
  }

  const selectedFormatted = poolResult.selected.map(({ exp, score }) => ({
    id: exp.id,
    company_name: exp.company_name,
    role_title: exp.role_title,
    date_range: [exp.start_date, exp.end_date].filter(Boolean).join(' – '),
    relevance_score: score,
    matched_highlights: exp.highlights.slice(0, 2),
  }));

  const traceabilityNotes: string[] = [
    `Resource ID: ${resourceId} | Mode: Prompt Batch`,
    poolResult.normalizedPool.length > 0
      ? `Company Pool Intersection: ${
          poolResult.companyPoolMatches.length > 0
            ? poolResult.companyPoolMatches.join(', ')
            : '0 pool matches (used documented history only)'
        }`
      : 'No company pool filter specified',
    `Selected ${poolResult.selected.length} experience(s) sorted in reverse chronological order.`,
  ];
  if (needsReview && needsReviewReason) {
    traceabilityNotes.push(`Internal Gate: Needs review — ${needsReviewReason}`);
  }

  const matchType: 'direct' | 'transferable' =
    supportsBilingualTextReview ? 'direct' : 'transferable';
  const matchScore = needsReview
    ? 32
    : Math.min(96, 62 + (supportsBilingualTextReview ? 16 : 6) + Math.min(18, poolResult.selected.length * 6));

  return {
    employee_id: employee.id,
    employee_name: employee.full_name,
    preferred_resume_name: preferredName,
    employee_email: employee.email,
    project_id: project.id,
    project_name: assignmentLabel || project.name,
    filename,
    target_role_label: targetRoleLabel,
    match_type: matchType,
    match_score: matchScore,
    design_template: designTemplate,
    experience_variant: matchType === 'direct' ? 'relevance_classic' : 'transferable_specialist',
    headline: submissionHeader,
    tailored_summary: profileSummary,
    resume_markdown: needsReview ? '' : mdSections.join('\n\n'),
    visible_contact: visibleContact,
    selected_experiences: selectedFormatted,
    omitted_experiences: poolResult.omitted,
    highlighted_skills: employee.skills.slice(0, 8),
    highlighted_tools: employee.tools.slice(0, 6),
    highlighted_languages: highlightedLanguages,
    missing_details: missingDetails,
    warnings: needsReview ? [needsReviewReason] : [],
    ready_to_generate: !needsReview && hasUsableWorkOrSkills,
    error: needsReview ? needsReviewReason : undefined,
    resource_id: resourceId,
    is_adhoc: Boolean(opts.isAdhoc),
    prompt_mode: true,
    submission_header: submissionHeader,
    needs_review: needsReview,
    needs_review_reason: needsReview ? needsReviewReason : undefined,
    company_pool_matches: poolResult.companyPoolMatches,
    traceability_notes: traceabilityNotes,
    generation_engine: 'deterministic_prompt',
    one_page_strict: onePageStrict,
    excludedPoolCompanies: poolResult.excludedPoolCompanies,
    selectedCompanyPoolMatches: poolResult.companyPoolMatches,
  };
}

export function auditGeneratedPromptDraft(
  markdown: string,
  profileSummary: string,
  excludedPoolCompanies: string[]
): {
  leakedPoolCompanies: string[];
  cleanedMarkdown: string;
  cleanedSummary: string;
} {
  const combined = `${profileSummary}\n${markdown}`;
  const leakedPoolCompanies: string[] = [];

  for (const org of excludedPoolCompanies) {
    const clean = org.trim();
    if (!clean) continue;
    const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|[^a-zA-Z0-9])${escaped}(?:$|[^a-zA-Z0-9])`, 'i');
    if (re.test(combined)) {
      leakedPoolCompanies.push(clean);
    }
  }

  // Strip any accidental internal sections / Needs review / traceability blocks from client-facing CV markdown
  const cleanText = (txt: string) =>
    (txt || '')
      .replace(/##\s*(?:Internal|Needs Review|Traceability|Verification)[\s\S]*$/i, '')
      .replace(/^.*?\bNeeds review:.*$/gim, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();

  return {
    leakedPoolCompanies,
    cleanedMarkdown: cleanText(markdown),
    cleanedSummary: cleanText(profileSummary),
  };
}

function stripInternalPoolMeta(
  draft: ProjectResumeDraftPreview & {
    excludedPoolCompanies?: string[];
    selectedCompanyPoolMatches?: string[];
  }
): ProjectResumeDraftPreview {
  const copy = { ...draft };
  delete copy.excludedPoolCompanies;
  delete copy.selectedCompanyPoolMatches;
  return copy;
}

export async function generatePromptResumePreviewWithGemini(
  baseDraft: ProjectResumeDraftPreview & {
    excludedPoolCompanies: string[];
    selectedCompanyPoolMatches: string[];
  },
  employee: EmployeeRecord,
  project: ResumeProject,
  opts: PromptModeRunOptions
): Promise<ProjectResumeDraftPreview> {
  const apiKey = (opts.geminiApiKey || '').trim();
  if (!apiKey || opts.useGemini === false) {
    return stripInternalPoolMeta(baseDraft);
  }

  const ai = new GoogleGenAI({ apiKey });
  const resolvedModel = normalizeGeminiModel(opts.geminiModel || DEFAULT_GEMINI_MODEL);
  const resourceId = baseDraft.resource_id || getResourceCode(employee.id);

  // Build strict single-resource factual dossier (ONLY approved visible contact details)
  const confirmedExps =
    employee.work_experiences && employee.work_experiences.length > 0
      ? employee.work_experiences.filter((w) => w.confirmed !== false)
      : baseDraft.selected_experiences.map((e) => ({
          id: e.id,
          company_name: e.company_name,
          role_title: e.role_title,
          employment_type: 'prior_role' as const,
          start_date: e.date_range.split('–')[0]?.trim() || '',
          end_date: e.date_range.split('–')[1]?.trim() || '',
          highlights: e.matched_highlights,
          summary: '',
          tools_used: [],
          languages_used: [],
        }));

  const dossier = {
    resource_id: resourceId,
    display_name: baseDraft.preferred_resume_name,
    existing_role_title: employee.role_title || undefined,
    domain: employee.domain || undefined,
    credentials: employee.credentials || undefined,
    approved_contact_details_only: baseDraft.visible_contact,
    languages: employee.languages || [],
    skills: employee.skills || [],
    tools: employee.tools || [],
    confirmed_experiences_in_seed_order: baseDraft.selected_experiences,
    all_confirmed_work_records: confirmedExps.map((w) => ({
      company_name: w.company_name,
      role_title: w.role_title,
      relationship: w.employment_type,
      start_date: w.start_date || 'Not stated',
      end_date: w.end_date || 'Not stated',
      summary: w.summary,
      highlights: w.highlights,
    })),
    education: employee.education || [],
    certifications: employee.certifications || [],
    notes_and_disclosure_limits: employee.notes || '',
    raw_resume_text_excerpt: opts.rawPastedRecord || (employee.resume_text || '').slice(0, 3500),
    allowed_company_pool_matches: baseDraft.selectedCompanyPoolMatches,
    forbidden_company_pool_names_do_not_mention: baseDraft.excludedPoolCompanies,
  };

  const prompt = `You are generating ONE client-facing CV draft (or an internal Needs review flag) for a SINGLE ACES Intelligence resource.
Follow every instruction in the USER MASTER PROMPT and STRICT GROUNDING GUARDRAILS below.

USER MASTER PROMPT:
"""
${opts.customPrompt}
"""

APP CONFIGURATION & DETERMINISTIC PRE-SELECTION FOR THIS SINGLE RESOURCE:
- Target Project Name: ${project.name}
- Assignment Label: ${baseDraft.project_name}
- Required Submission Header: ${baseDraft.submission_header || 'Submitted by ACES Intelligence'}
- One-Page Strict Limit: ${baseDraft.one_page_strict ? 'YES (keep concise: 2 sentences profile + verified languages + 1-3 roles x 1-2 bullets + education)' : 'No'}
- Seeded Selected Experience Order (already resolved against allowed company pool & reverse chronological order):
${JSON.stringify(baseDraft.selected_experiences, null, 2)}

STRICT ZERO-FABRICATION & SAFETY GUARDRAILS:
1. SINGLE RESOURCE ISOLATION: Process ONLY Resource ID "${resourceId}" (${baseDraft.preferred_resume_name}).
2. NEVER FABRICATE COMPANIES: Mention ONLY organizations explicitly present in this resource's dossier. NEVER mention any of these excluded pool companies: ${baseDraft.excludedPoolCompanies.join(', ') || 'None'}.
3. APPROVED CONTACTS ONLY: Use only \`approved_contact_details_only\`.
4. ACES & CLIENT ASSIGNMENT RULES: Keep "${baseDraft.submission_header || 'Submitted by ACES Intelligence'}" in header context and assignment in target role — include ACES or client in employment history ONLY if explicitly present in \`all_confirmed_work_records\`.
5. CLEAN CLIENT OUTPUT: Keep any internal flags or Needs review explanations strictly inside \`needs_review_reason\` and \`traceability_notes\`, NEVER inside \`resume_markdown\` or \`profile_summary\`.
6. MARKDOWN STRUCTURE FOR CLIENT CV: When \`eligible\` is true, output clean English Markdown with:
   - \`## Profile\` (exactly 2 crisp truthful sentences)
   - \`## Language Skills\` (verified languages with exact supplied proficiency)
   - \`## Selected Experience\` (using \`### Role — Organization (relationship) (Dates)\` headings in reverse chronological order and 1-2 specific bullets each)
   - \`## Education & Credentials\` (only if documented)

SINGLE RESOURCE RECORD (TRUTH SOURCE):
${JSON.stringify(dossier, null, 2)}

Return ONLY valid JSON matching the schema.`;

  const jsonSchema = {
    type: 'object',
    properties: {
      eligible: { type: 'boolean' },
      needs_review_reason: { type: 'string' },
      proposed_role: { type: 'string' },
      match_type: { type: 'string', enum: ['direct', 'transferable'] },
      match_score: { type: 'integer' },
      profile_summary: { type: 'string' },
      resume_markdown: { type: 'string' },
      traceability_notes: { type: 'array', items: { type: 'string' } },
    },
    required: [
      'eligible',
      'needs_review_reason',
      'proposed_role',
      'match_type',
      'match_score',
      'profile_summary',
      'resume_markdown',
      'traceability_notes',
    ],
  };

  let rawText = '';
  try {
    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: jsonSchema,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    rawText = interaction.output_text || '';
  } catch {
    try {
      const fallback = await ai.models.generateContent({
        model: resolvedModel,
        contents: `${prompt}\n\nReturn strictly valid JSON object with keys: eligible (boolean), needs_review_reason (string), proposed_role (string), match_type ("direct"|"transferable"), match_score (integer), profile_summary (string), resume_markdown (string), traceability_notes (string[]).`,
      });
      rawText = fallback.text || '';
    } catch {
      return stripInternalPoolMeta(baseDraft);
    }
  }

  try {
    const parsed = extractJsonBlock<{
      eligible?: boolean;
      needs_review_reason?: string;
      proposed_role?: string;
      match_type?: 'direct' | 'transferable';
      match_score?: number;
      profile_summary?: string;
      resume_markdown?: string;
      traceability_notes?: unknown[];
    }>(rawText || '{}');

    const excludedPoolCompanies = baseDraft.excludedPoolCompanies;
    const cleanBase = stripInternalPoolMeta(baseDraft);

    const traceNotes = Array.isArray(parsed.traceability_notes)
      ? parsed.traceability_notes.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 10)
      : cleanBase.traceability_notes || [];

    if (parsed.eligible === false) {
      const reason =
        (parsed.needs_review_reason || '').trim() ||
        cleanBase.needs_review_reason ||
        'Insufficient documented qualifications on resource record for this assignment.';
      return {
        ...cleanBase,
        needs_review: true,
        needs_review_reason: reason,
        ready_to_generate: false,
        resume_markdown: '',
        error: reason,
        warnings: [reason],
        missing_details: [
          {
            category: 'profile',
            item: 'Prompt Eligibility Gate',
            severity: 'required',
            note: reason,
          },
        ],
        traceability_notes: [...traceNotes, `Internal Gate: Needs review — ${reason}`],
        generation_engine: 'gemini_prompt',
      };
    }

    const proposedRole = (parsed.proposed_role || '').trim();
    const audit = auditGeneratedPromptDraft(
      parsed.resume_markdown || '',
      parsed.profile_summary || '',
      excludedPoolCompanies
    );

    // Reject hallucinated company pool leakage and fall back cleanly to deterministic grounded draft
    if (audit.leakedPoolCompanies.length > 0 || !audit.cleanedMarkdown) {
      return {
        ...cleanBase,
        traceability_notes: [
          ...(cleanBase.traceability_notes || []),
          audit.leakedPoolCompanies.length > 0
            ? `Guardrail reverted Gemini output because forbidden pool company (${audit.leakedPoolCompanies.join(', ')}) appeared despite exclusion.`
            : 'Guardrail kept deterministic draft after empty AI response.',
        ],
        generation_engine: 'deterministic_prompt',
      };
    }

    const directives = parsePromptDirectives(opts.customPrompt);
    const assignmentLabel = (opts.assignmentLabel ?? directives.assignment_label).trim();
    const nextRoleLabel = proposedRole
      ? assignmentLabel && !proposedRole.toLowerCase().includes(assignmentLabel.toLowerCase())
        ? `${proposedRole} — ${assignmentLabel}`
        : proposedRole
      : cleanBase.target_role_label;

    const rawScore = Number(parsed.match_score);
    const matchScore = Number.isFinite(rawScore)
      ? Math.max(25, Math.min(98, Math.round(rawScore)))
      : cleanBase.match_score;

    return {
      ...cleanBase,
      target_role_label: nextRoleLabel,
      match_type: parsed.match_type === 'direct' ? 'direct' : cleanBase.match_type,
      match_score: matchScore,
      tailored_summary: audit.cleanedSummary || cleanBase.tailored_summary,
      resume_markdown: audit.cleanedMarkdown,
      needs_review: false,
      needs_review_reason: undefined,
      ready_to_generate: true,
      error: undefined,
      warnings: [],
      traceability_notes: traceNotes.length > 0 ? traceNotes : cleanBase.traceability_notes,
      generation_engine: 'gemini_prompt',
    };
  } catch {
    return stripInternalPoolMeta(baseDraft);
  }
}

export async function buildPromptBatchPreviewForCandidate(
  employee: EmployeeRecord,
  project: ResumeProject,
  opts: PromptModeRunOptions
): Promise<ProjectResumeDraftPreview> {
  const baseWithPool = buildDeterministicPromptResumePreview(employee, project, opts);
  return generatePromptResumePreviewWithGemini(baseWithPool, employee, project, opts);
}
