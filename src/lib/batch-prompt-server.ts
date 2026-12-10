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

function inferProposedRole(
  employee: EmployeeRecord,
  corpusLow: string,
  requiresFilipinoBilingual: boolean,
  project: ResumeProject
): { proposedRole: string; supportsBilingualTextReview: boolean } {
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
    };
  }

  const fallbackRole = (employee.role_title || project.target_role || 'Specialist').trim();
  const cleanRole = /^proposed\b/i.test(fallbackRole) ? fallbackRole : `Proposed ${project.target_role || fallbackRole}`;
  return {
    proposedRole: cleanRole,
    supportsBilingualTextReview: hasBilingualTextReview,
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
): ProjectResumeDraftPreview {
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
  const { proposedRole, supportsBilingualTextReview } = inferProposedRole(
    employee,
    corpusLow,
    directives.requires_filipino_bilingual,
    project
  );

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
  const baseTitle = employee.role_title?.trim() || employee.domain?.trim() || 'Team member';
  const topLangText = (employee.languages || []).map((l) => `${l.language} (${l.proficiency})`).join(', ');
  const topDutySnippet =
    poolResult.selected[0]?.exp.highlights[0]?.trim() ||
    poolResult.selected[0]?.exp.summary?.trim() ||
    employee.skills.slice(0, 3).join(', ');

  const sentence1 = `${baseTitle}${topLangText ? ` with documented proficiency in ${topLangText}` : ''} proposed as ${proposedRole}${assignmentLabel ? ` for ${assignmentLabel}` : ''}.`;
  const sentence2 = topDutySnippet
    ? `Confirmed hands-on background spans ${topDutySnippet.replace(/\.$/, '')}.`
    : `The proposed assignment focuses on ${project.target_role || project.name}.`;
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
  const matchType: 'direct' | 'transferable' =
    supportsBilingualTextReview ? 'direct' : 'transferable';
  const matchScore = Math.min(96, 62 + (supportsBilingualTextReview ? 16 : 6) + Math.min(18, poolResult.selected.length * 6));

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
    resume_markdown: mdSections.join('\n\n'),
    visible_contact: visibleContact,
    selected_experiences: selectedFormatted,
    omitted_experiences: poolResult.omitted,
    highlighted_skills: employee.skills.slice(0, 8),
    highlighted_tools: employee.tools.slice(0, 6),
    highlighted_languages: highlightedLanguages,
    missing_details: [],
    warnings: [],
    ready_to_generate: true,
    resource_id: resourceId,
    is_adhoc: Boolean(opts.isAdhoc),
    prompt_mode: true,
    submission_header: submissionHeader,
    needs_review: false,
    company_pool_matches: poolResult.companyPoolMatches,
    traceability_notes: traceabilityNotes,
    generation_engine: 'deterministic_prompt',
    one_page_strict: onePageStrict,
  };
}

export async function generatePromptResumePreviewWithGemini(
  baseDraft: ProjectResumeDraftPreview,
  employee: EmployeeRecord,
  project: ResumeProject,
  opts: PromptModeRunOptions
): Promise<ProjectResumeDraftPreview> {
  const apiKey = (opts.geminiApiKey || '').trim();
  if (!apiKey || opts.useGemini === false) {
    return baseDraft;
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
    company_pool: opts.companyPool?.length ? opts.companyPool : parsePromptDirectives(opts.customPrompt).company_pool,
  };

  const prompt = `Draft one client-facing CV for resource ${resourceId} using the manager’s brief and the individual profile. Apply batch instructions to each selected person.

USER MASTER PROMPT:
"""
${opts.customPrompt}
"""

APP CONFIGURATION:
- Target Project Name: ${project.name}
- Assignment Label: ${baseDraft.project_name}
- Required Submission Header: ${baseDraft.submission_header || 'Submitted by ACES Intelligence'}
- One-Page Strict Limit: ${baseDraft.one_page_strict ? 'YES (keep concise: 2 sentences profile + languages + 1-3 roles x 1-2 bullets + education)' : 'No'}
- Suggested experience order:
${JSON.stringify(baseDraft.selected_experiences, null, 2)}

Use approved contact details and the requested submission header. Use the format requested in the brief, or use Profile, Language Skills, Selected Experience and Education sections. Return the completed CV in resume_markdown.

RESOURCE PROFILE:
${JSON.stringify(dossier, null, 2)}

Return ONLY valid JSON matching the schema.`;

  const jsonSchema = {
    type: 'object',
    properties: {
      proposed_role: { type: 'string' },
      match_type: { type: 'string', enum: ['direct', 'transferable'] },
      match_score: { type: 'integer' },
      profile_summary: { type: 'string' },
      resume_markdown: { type: 'string' },
      traceability_notes: { type: 'array', items: { type: 'string' } },
    },
    required: [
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
        contents: `${prompt}\n\nReturn strictly valid JSON object with keys: proposed_role (string), match_type ("direct"|"transferable"), match_score (integer), profile_summary (string), resume_markdown (string), traceability_notes (string[]).`,
      });
      rawText = fallback.text || '';
    } catch {
      return baseDraft;
    }
  }

  try {
    const parsed = extractJsonBlock<{
      proposed_role?: string;
      match_type?: 'direct' | 'transferable';
      match_score?: number;
      profile_summary?: string;
      resume_markdown?: string;
      traceability_notes?: unknown[];
    }>(rawText || '{}');

    const traceNotes = Array.isArray(parsed.traceability_notes)
      ? parsed.traceability_notes.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 10)
      : baseDraft.traceability_notes || [];

    const proposedRole = (parsed.proposed_role || '').trim();
    const markdown = (parsed.resume_markdown || '').trim();
    if (!markdown) return baseDraft;

    const directives = parsePromptDirectives(opts.customPrompt);
    const assignmentLabel = (opts.assignmentLabel ?? directives.assignment_label).trim();
    const nextRoleLabel = proposedRole
      ? assignmentLabel && !proposedRole.toLowerCase().includes(assignmentLabel.toLowerCase())
        ? `${proposedRole} — ${assignmentLabel}`
        : proposedRole
      : baseDraft.target_role_label;

    const rawScore = Number(parsed.match_score);
    const matchScore = Number.isFinite(rawScore)
      ? Math.max(25, Math.min(100, Math.round(rawScore)))
      : baseDraft.match_score;

    return {
      ...baseDraft,
      target_role_label: nextRoleLabel,
      match_type: parsed.match_type === 'direct' ? 'direct' : baseDraft.match_type,
      match_score: matchScore,
      tailored_summary: (parsed.profile_summary || '').trim() || baseDraft.tailored_summary,
      resume_markdown: markdown,
      needs_review: false,
      needs_review_reason: undefined,
      ready_to_generate: true,
      error: undefined,
      warnings: [],
      traceability_notes: traceNotes.length > 0 ? traceNotes : baseDraft.traceability_notes,
      generation_engine: 'gemini_prompt',
    };
  } catch {
    return baseDraft;
  }
}

export async function buildPromptBatchPreviewForCandidate(
  employee: EmployeeRecord,
  project: ResumeProject,
  opts: PromptModeRunOptions
): Promise<ProjectResumeDraftPreview> {
  const draft = buildDeterministicPromptResumePreview(employee, project, opts);
  return generatePromptResumePreviewWithGemini(draft, employee, project, opts);
}
