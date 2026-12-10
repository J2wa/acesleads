import type {
  EmployeeLanguage,
  EmployeeRecord,
  EmployeeWorkExperience,
  LanguageProficiencyLevel,
  ProjectResumeDraftPreview,
} from './types';

export interface BatchPromptPreset {
  id: 'verbolabs_education_localization' | 'aces_client_one_pager' | 'blank_custom';
  label: string;
  assignment_label: string;
  submission_header: string;
  company_pool: string[];
  filename_pattern: string;
  one_page_strict: boolean;
  prompt: string;
}

export const VERBOLABS_MASTER_PROMPT = `Generate a batch of individual CV drafts for the selected ACES Intelligence resources in ACES Leads.

Assignment: VerboLabs education localization. The work is bilingual proofreading of Filipino (Tagalog) translations against English source material across educational websites and courses. The client is evaluating the people ACES proposes for this job. Use the candidate record provided with each generation request. When multiple records arrive together, process each record independently. When the app passes one resource per call, produce only that resource’s result.

For each resource
1. Use the person’s actual display name and supplied proposed assignment. If a proposed role is absent, use “Proposed Filipino Proofreader” when the record supports bilingual text review, or “Proposed Language QA Reviewer” when the record supports Filipino language QA. Reserve “Lead” for documented leadership responsibilities relevant to this work. When the evidence is insufficient to propose a role, return “Needs review” with the resource ID and the specific gap.
2. Identify the person’s strongest relevant examples. Prioritize source-to-target review, natural Filipino phrasing, learner instructions, assessment wording, glossary decisions, or independent second review. Describe adjacent work accurately. Working with audio, customer support, or AI data can demonstrate a relevant skill without implying the person has proofread courses.
3. Apply this company pool for randomized selection per resource: RWS, Appen, Remotasks, Outlier, Mercor, Telus, Micro1, Alorica, Concentrix. Intersect the pool with organizations explicitly present in that person’s own history and cleared for disclosure. Choose the most relevant documented assignment first. If additional assignments are equally relevant and space is limited, randomly choose among them without replacement. Use a resource ID as the seed if the app supports seeded selection. Show selected work in reverse chronological order where dates are known. One eligible company means use that one when relevant. Zero matches means use other documented experience or an approved anonymized assignment. The pool supplies selection options only, never employment facts.
4. Preserve the exact relationship, role, dates, and duties for each selected entry. Identify contract or platform work as such where documented. Keep ACES Intelligence in the submission header and VerboLabs in the proposed assignment. Include either in employment history only when the resource record independently establishes past or current work there.
5. Write a one-page English CV. Include name, proposed role, “Submitted by ACES Intelligence,” two sentences of profile, language skills with supplied proficiency, selected experience with one or two specific bullets per role, and relevant documented education or credentials. Use only contact details approved for the client. Preserve meaningful differences between resources by using each person’s tasks and wording. Omit unsupported dates, metrics, availability, qualifications, and employers.
6. Before returning the draft, trace every employer, project, date, language claim, and achievement to the current resource. Keep the app’s existing output format if one is specified. Otherwise return one clearly separated CV per eligible resource, followed by a separate internal “Needs review” list only if needed. Keep internal flags outside client-facing CV text. Where filenames are supported, use ACES-VerboLabs-[ResourceID]-CV with the app’s normal file extension.`;

export const ACES_CLIENT_ONE_PAGER_PROMPT = `Generate a batch of tailored one-page English CVs for the selected ACES Intelligence resources.

Assignment: Client Specialist Evaluation. Use only the candidate record provided with each generation request and process each resource independently.

For each resource:
1. Use the person's actual display name and an honest proposed role grounded in their documented history. If insufficient evidence exists, flag "Needs review" with the Resource ID and specific gap.
2. Keep "Submitted by ACES Intelligence" in the submission header and include approved contact details only.
3. Include two concise sentences of profile, verified languages & skills, 2–3 most relevant work experiences (1–2 specific bullets per role in reverse chronological order), and documented education or credentials.
4. Never fabricate employers, dates, metrics, or credentials.`;

export const BATCH_PROMPT_PRESETS: BatchPromptPreset[] = [
  {
    id: 'verbolabs_education_localization',
    label: 'VerboLabs Education Localization (Tagalog/Filipino)',
    assignment_label: 'VerboLabs education localization',
    submission_header: 'Submitted by ACES Intelligence',
    company_pool: [
      'RWS',
      'Appen',
      'Remotasks',
      'Outlier',
      'Mercor',
      'Telus',
      'Micro1',
      'Alorica',
      'Concentrix',
    ],
    filename_pattern: 'ACES-VerboLabs-[ResourceID]-CV',
    one_page_strict: true,
    prompt: VERBOLABS_MASTER_PROMPT,
  },
  {
    id: 'aces_client_one_pager',
    label: 'ACES Client 1-Page Submission',
    assignment_label: 'Client Evaluation Pod',
    submission_header: 'Submitted by ACES Intelligence',
    company_pool: [],
    filename_pattern: 'ACES-[FullName]-[ResourceID]-CV',
    one_page_strict: true,
    prompt: ACES_CLIENT_ONE_PAGER_PROMPT,
  },
  {
    id: 'blank_custom',
    label: 'Custom Prompt (Blank)',
    assignment_label: '',
    submission_header: 'Submitted by ACES Intelligence',
    company_pool: [],
    filename_pattern: '[FullName]_[ProjectName]_Resume',
    one_page_strict: true,
    prompt: '',
  },
];

export interface DetectedPromptDirectives {
  assignment_label: string;
  submission_header: string;
  company_pool: string[];
  filename_pattern: string;
  one_page_strict: boolean;
  requires_filipino_bilingual: boolean;
}

export function parsePromptDirectives(rawPrompt: string): DetectedPromptDirectives {
  const text = (rawPrompt || '').trim();
  const assignmentMatch = text.match(/Assignment:\s*([^\n.!?]+)/i);
  const assignmentLabel = assignmentMatch ? assignmentMatch[1].trim().replace(/[,.;:]+$/g, '').trim() : '';

  let submissionHeader = 'Submitted by ACES Intelligence';
  const submittedQuoted = text.match(/["“](Submitted by [^"”\n]+)["”]/i);
  const submittedPlain = text.match(/\b(Submitted by ACES Intelligence)\b/i);
  if (submittedQuoted?.[1]) {
    submissionHeader = submittedQuoted[1].trim().replace(/[,.;:]+$/g, '').trim();
  } else if (submittedPlain?.[1]) {
    submissionHeader = submittedPlain[1].trim().replace(/[,.;:]+$/g, '').trim();
  }

  let companyPool: string[] = [];
  const poolMatch = text.match(/company pool[^:\n]*:\s*([^\n.]+)/i);
  if (poolMatch?.[1]) {
    companyPool = poolMatch[1]
      .split(/[,;|]+/)
      .map((item) => item.trim())
      .filter((item) => item.length >= 2 && item.length <= 60);
  }

  let filenamePattern = '';
  const fnTokenMatch = text.match(/([A-Za-z0-9_-]*\[(?:ResourceID|Resource_ID|FirstName|LastName|FullName|ProjectName)\][A-Za-z0-9_.\-\[\]]*)/i);
  if (fnTokenMatch?.[1]) {
    filenamePattern = fnTokenMatch[1].replace(/\.pdf$/i, '');
  }

  const onePageStrict = /\b(?:one[- ]page|1[- ]page)\b/i.test(text);
  const requiresFilipinoBilingual =
    /\b(?:filipino|tagalog)\b/i.test(text) &&
    /\b(?:proofread|bilingual|translation|localization|language qa)\b/i.test(text);

  return {
    assignment_label: assignmentLabel,
    submission_header: submissionHeader,
    company_pool: companyPool,
    filename_pattern: filenamePattern,
    one_page_strict: onePageStrict,
    requires_filipino_bilingual: requiresFilipinoBilingual,
  };
}

export function getResourceCode(employeeId: string): string {
  const raw = (employeeId || '').trim();
  if (!raw) return 'RES';
  const sanitized = raw.replace(/[^a-zA-Z0-9_-]+/g, '');
  if (!sanitized) return 'RES';
  // Standard UUID v4 -> compact readable 8-char code
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)) {
    return sanitized.slice(0, 8).toUpperCase();
  }
  return sanitized.length <= 18 ? sanitized : sanitized.slice(0, 12);
}

function slugToken(value: string): string {
  return (value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9-]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function buildPromptFilename(
  pattern: string,
  params: {
    fullName: string;
    resourceId: string;
    projectName: string;
    assignmentLabel?: string;
  }
): string {
  const nameTokens = (params.fullName || 'Candidate').trim().split(/\s+/).filter(Boolean);
  const first = nameTokens[0] || 'Candidate';
  const last = nameTokens.length > 1 ? nameTokens[nameTokens.length - 1] : '';
  const cleanPattern = (pattern || '').trim();

  if (!cleanPattern) {
    const baseName = last ? `${slugToken(first)}_${slugToken(last)}` : slugToken(first);
    const projSlug = slugToken(params.assignmentLabel || params.projectName || 'ACES_Project');
    return `${baseName || 'Candidate'}_${projSlug || 'Project'}_Resume.pdf`;
  }

  let base = cleanPattern.replace(/\.pdf$/i, '');
  const safeRes = (params.resourceId || 'RES').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'RES';
  base = base
    .replace(/\[Resource[_\s-]*ID\]/gi, safeRes)
    .replace(/\[First[_\s-]*Name\]/gi, slugToken(first) || 'Candidate')
    .replace(/\[Last[_\s-]*Name\]/gi, slugToken(last || first) || 'Candidate')
    .replace(/\[Full[_\s-]*Name\]/gi, slugToken(params.fullName) || 'Candidate')
    .replace(/\[Project[_\s-]*Name\]/gi, slugToken(params.projectName) || 'Project')
    .replace(/\[Assignment\]/gi, slugToken(params.assignmentLabel || params.projectName) || 'Assignment');

  const safeBase = base
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '');

  return `${safeBase || `ACES-${safeRes}-CV`}.pdf`;
}

export function hashStringSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function seededShuffleWithoutReplacement<T>(items: T[], seedStr: string): T[] {
  const copy = [...items];
  let state = hashStringSeed(seedStr) || 1;
  for (let i = copy.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

const ORG_LEGAL_SUFFIX_RE =
  /\b(?:inc\.?|llc|ltd\.?|corp\.?|corporation|international|services|solutions|global|technologies|digital|ai|philippines|ph)\b/gi;

function normalizeOrgComparison(name: string): string {
  return (name || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(ORG_LEGAL_SUFFIX_RE, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function organizationMatchesPoolEntry(
  candidateOrgText: string,
  poolCompany: string
): boolean {
  const hay = (candidateOrgText || '').toLowerCase();
  const needle = (poolCompany || '').trim().toLowerCase();
  if (!hay || !needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i');
  if (wordRe.test(hay)) return true;

  const normHay = normalizeOrgComparison(candidateOrgText);
  const normNeedle = normalizeOrgComparison(poolCompany);
  if (!normNeedle || normNeedle.length < 3) return false;
  return new RegExp(`(?:^|\\s)${normNeedle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s)`).test(normHay);
}

function isOrganizationNdaRestricted(
  orgName: string,
  disclosureNotesText: string
): boolean {
  const noteLow = (disclosureNotesText || '').toLowerCase();
  if (!noteLow || !orgName.trim()) return false;
  if (!/\b(?:do not disclose|don't disclose|nda|confidential|anonymize|cannot name|do not name)\b/i.test(noteLow)) {
    return false;
  }
  const cleanOrg = orgName.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const directPatterns = [
    new RegExp(`(?:do not disclose|don't disclose|cannot disclose|do not name|anonymize|nda[^.\\n]*?)[^.\\n]*\\b${cleanOrg}\\b`, 'i'),
    new RegExp(`\\b${cleanOrg}\\b[^.\\n]*(?:do not disclose|confidential|nda|anonymized)`, 'i'),
  ];
  return directPatterns.some((re) => re.test(noteLow));
}

const MONTH_INDEX: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function parseYearMonthValue(rawDate: string): number | null {
  const clean = (rawDate || '').trim();
  if (!clean) return null;
  if (/^(?:present|current|ongoing|now|to date)$/i.test(clean)) {
    return 999912;
  }
  const ym = clean.match(/\b(19\d{2}|20\d{2})[-/](\d{1,2})\b/);
  if (ym) {
    const yr = Number(ym[1]);
    const mo = Math.min(12, Math.max(1, Number(ym[2])));
    return yr * 100 + mo;
  }
  const monYr = clean.match(/\b([a-zA-Z]{3,9})\s+(19\d{2}|20\d{2})\b/);
  if (monYr) {
    const mo = MONTH_INDEX[monYr[1].toLowerCase()] || 6;
    return Number(monYr[2]) * 100 + mo;
  }
  const yrOnly = clean.match(/\b(19\d{2}|20\d{2})\b/);
  if (yrOnly) {
    return Number(yrOnly[1]) * 100 + 6;
  }
  return null;
}

export function extractExperienceSortTimestamp(exp: Pick<EmployeeWorkExperience, 'start_date' | 'end_date'>): number {
  const endVal = parseYearMonthValue(exp.end_date || '');
  if (endVal !== null) return endVal;
  const startVal = parseYearMonthValue(exp.start_date || '');
  if (startVal !== null) return startVal;
  return -1;
}

export function parseMarkdownExperiencesFallback(employee: EmployeeRecord): EmployeeWorkExperience[] {
  const text = (employee.resume_text || '').replace(/\r\n/g, '\n');
  if (!text.trim()) return [];
  const blocks: EmployeeWorkExperience[] = [];
  let current: EmployeeWorkExperience | null = null;
  let inExperienceSection = false;

  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ')) {
      const sec = line.slice(3).trim().toLowerCase();
      inExperienceSection = sec.includes('experience') || sec.includes('employment') || sec.includes('work') || sec.includes('assignment');
      if (!inExperienceSection && current) {
        blocks.push(current);
        current = null;
      }
      continue;
    }
    if (line.startsWith('### ')) {
      if (current) blocks.push(current);
      const heading = line.slice(4).trim();
      const dateMatch = heading.match(/\(([^)]+)\)\s*$/);
      const dateStr = dateMatch ? dateMatch[1] : '';
      const beforeDate = dateMatch ? heading.slice(0, dateMatch.index).trim() : heading;
      const parts = beforeDate.split(/\s+[—–-]\s+/);
      const roleTitle = (parts[0] || beforeDate).trim();
      const companyName = (parts[1] || 'Verified Assignment').trim();
      const dateParts = dateStr.split(/\s*[–-]\s*/);
      current = {
        id: `parsed-exp-${blocks.length + 1}`,
        company_name: companyName,
        role_title: roleTitle,
        employment_type: companyName.toLowerCase().includes('aces') ? 'aces_project' : 'prior_role',
        start_date: (dateParts[0] || '').trim(),
        end_date: (dateParts[1] || '').trim(),
        location: employee.location || '',
        project_categories: [],
        summary: '',
        highlights: [],
        tools_used: [],
        languages_used: [],
        confirmed: true,
      };
      inExperienceSection = true;
      continue;
    }
    if (current && inExperienceSection) {
      if (/^[-*•]\s+/.test(line)) {
        current.highlights.push(line.replace(/^[-*•]\s+/, '').trim());
      } else if (!line.startsWith('#')) {
        current.summary = current.summary ? `${current.summary} ${line}` : line;
      }
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

const PROMPT_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'into', 'from', 'that', 'this', 'using', 'each',
  'when', 'where', 'only', 'work', 'role', 'roles', 'record', 'records', 'resource',
  'resources', 'candidate', 'aces', 'intelligence', 'leads', 'client', 'proposed',
  'generate', 'batch', 'drafts', 'draft', 'selected', 'individual', 'assignment',
  'return', 'needs', 'review', 'keep', 'include', 'omit', 'preserve', 'use', 'pool',
]);

function extractPromptKeywords(promptText: string): string[] {
  const words = (promptText || '')
    .toLowerCase()
    .split(/[^a-z0-9/+.-]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !PROMPT_STOPWORDS.has(w));
  return Array.from(new Set(words)).slice(0, 45);
}

function scoreExperienceAgainstPrompt(
  exp: EmployeeWorkExperience,
  promptKeywords: string[],
  matchedPoolName: string | null
): number {
  const hay = [
    exp.role_title,
    exp.company_name,
    exp.summary,
    exp.highlights.join(' '),
    exp.tools_used.join(' '),
    exp.languages_used.join(' '),
  ]
    .join(' ')
    .toLowerCase();

  let score = 0;
  for (const kw of promptKeywords) {
    if (hay.includes(kw)) score += 3;
  }

  // Domain-sensitive boosts for bilingual review / QA / translation / localization
  const boostTerms = [
    { re: /\b(proofread|copyedit|editor|translation|translator|bilingual|localization|localisation|subtitl|caption|glossary|learner|course|curriculum|educational)\b/i, pts: 6 },
    { re: /\b(filipino|tagalog|taglish)\b/i, pts: 6 },
    { re: /\b(qa|quality assurance|second review|adjudicat|rubric|linguistic|annotation|transcription|speech|audio)\b/i, pts: 4 },
  ];
  for (const { re, pts } of boostTerms) {
    if (re.test(hay)) score += pts;
  }

  if (matchedPoolName) score += 2;
  if (exp.highlights.length > 0 || exp.summary.trim()) score += 1;
  return score;
}

export interface SeededPoolSelectionResult {
  selected: Array<{
    exp: EmployeeWorkExperience;
    score: number;
    poolCompany: string | null;
  }>;
  omitted: Array<{
    id: string;
    company_name: string;
    role_title: string;
    reason: string;
  }>;
  companyPoolMatches: string[];
  excludedPoolCompanies: string[];
  normalizedPool: string[];
}

export function selectSeededPoolExperiences(
  employee: EmployeeRecord,
  promptText: string,
  companyPool: string[],
  seed: number,
  resourceId: string
): SeededPoolSelectionResult {
  const normalizedPool = Array.from(
    new Set(companyPool.map((c) => c.trim()).filter(Boolean))
  );

  const confirmedWork =
    employee.work_experiences && employee.work_experiences.length > 0
      ? employee.work_experiences.filter((w) => w.confirmed !== false)
      : parseMarkdownExperiencesFallback(employee);

  const disclosureNotes = [
    employee.notes || '',
    ...confirmedWork.map((w) => w.summary || ''),
  ].join('\n');

  const promptKeywords = extractPromptKeywords(promptText);

  const enriched = confirmedWork.map((exp, idx) => {
    const matchedPool = normalizedPool.find(
      (poolName) =>
        organizationMatchesPoolEntry(`${exp.company_name} ${exp.role_title} ${exp.summary}`, poolName) &&
        !isOrganizationNdaRestricted(poolName, disclosureNotes)
    ) || null;

    const score = scoreExperienceAgainstPrompt(exp, promptKeywords, matchedPool);
    const sortTs = extractExperienceSortTimestamp(exp);
    return {
      exp,
      matchedPool,
      score,
      sortTs,
      idx,
    };
  });

  const matchedPoolSet = new Set<string>();
  for (const item of enriched) {
    if (item.matchedPool) matchedPoolSet.add(item.matchedPool);
  }
  const companyPoolMatches = normalizedPool.filter((c) => matchedPoolSet.has(c));
  const excludedPoolCompanies = normalizedPool.filter((c) => !matchedPoolSet.has(c));

  // Choose up to 3 roles for compact 1-page CVs:
  // If pool matches exist & >= 1, prioritize pool-matched assignments while allowing equally relevant adjacent roles if pool has only 1.
  const MAX_ROLES = 3;
  let chosen: typeof enriched = [];

  if (enriched.length > 0) {
    const sortedByScore = [...enriched].sort((a, b) => b.score - a.score || b.sortTs - a.sortTs);
    // Keep highest-scoring relevant entry first
    chosen.push(sortedByScore[0]);

    const remaining = sortedByScore.slice(1);
    if (remaining.length > 0 && chosen.length < MAX_ROLES) {
      // Group near-equal tiers (within 3 pts) so seeded random picks without replacement among equally relevant options
      const topRemScore = remaining[0].score;
      const topTier = remaining.filter((item) => topRemScore - item.score <= 3);
      const lowerTier = remaining.filter((item) => topRemScore - item.score > 3);

      const shuffledTier = seededShuffleWithoutReplacement(
        topTier,
        `${seed}:${resourceId}:${employee.id}`
      );

      for (const item of [...shuffledTier, ...lowerTier]) {
        if (chosen.length >= MAX_ROLES) break;
        if (item.score <= 0 && chosen.length >= 2) continue;
        chosen.push(item);
      }
    }
  }

  // Reverse chronological sort where dates are known
  chosen = [...chosen].sort((a, b) => {
    if (a.sortTs >= 0 && b.sortTs >= 0 && b.sortTs !== a.sortTs) {
      return b.sortTs - a.sortTs;
    }
    if (a.sortTs >= 0 && b.sortTs < 0) return -1;
    if (b.sortTs >= 0 && a.sortTs < 0) return 1;
    return b.score - a.score || a.idx - b.idx;
  });

  const chosenIds = new Set(chosen.map((c) => c.exp.id));
  const omitted = enriched
    .filter((item) => !chosenIds.has(item.exp.id))
    .map((item) => ({
      id: item.exp.id,
      company_name: item.exp.company_name,
      role_title: item.exp.role_title,
      reason: item.matchedPool
        ? `Omitted after seeded pool selection for 1-page brevity (${item.exp.company_name}).`
        : 'Omitted for 1-page focus on highest-relevance documented experience.',
    }));

  return {
    selected: chosen.map((c) => ({
      exp: c.exp,
      score: c.score,
      poolCompany: c.matchedPool,
    })),
    omitted,
    companyPoolMatches,
    excludedPoolCompanies,
    normalizedPool,
  };
}

function parseProficiencyLevel(raw: string): LanguageProficiencyLevel {
  const low = (raw || '').toLowerCase();
  if (low.includes('native')) return 'Native';
  if (low.includes('fluent') || low.includes('c2')) return 'Fluent (C2)';
  if (low.includes('professional') || low.includes('c1')) return 'Professional (C1)';
  if (low.includes('upper') || low.includes('b2')) return 'Upper Intermediate (B2)';
  if (low.includes('intermediate') || low.includes('b1')) return 'Intermediate (B1)';
  return 'Basic (A2)';
}

export interface ParsedAdhocResourceRecord {
  employee: EmployeeRecord;
  resourceId: string;
  rawBlock: string;
}

export function parsePastedResourceRecords(rawText: string): ParsedAdhocResourceRecord[] {
  const clean = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  let blocks: string[] = [];
  if (/\n\s*(?:---+|\=\=\=+)\s*\n/.test(clean)) {
    blocks = clean.split(/\n\s*(?:---+|\=\=\=+)\s*\n/).map((b) => b.trim()).filter(Boolean);
  } else {
    const resSplit = clean.split(/(?=^[ \t]*(?:Resource\s*ID|Candidate\s*ID)\s*:)/im).map((b) => b.trim()).filter(Boolean);
    blocks = resSplit.length > 1 ? resSplit : [clean];
  }

  return blocks.map((rawBlock, index) => {
    const lines = rawBlock.split('\n').map((l) => l.trim()).filter(Boolean);
    let resourceId = `REC-${String(index + 1).padStart(2, '0')}`;
    let displayName = '';
    let email = '';
    let location = '';
    let phone = '';
    let linkedin = '';
    let portfolio = '';
    let roleTitle = '';
    let domain = '';
    let credentials = '';
    const languages: EmployeeLanguage[] = [];
    const skills: string[] = [];
    const tools: string[] = [];
    const educationList: EmployeeRecord['education'] = [];
    const experiences: EmployeeWorkExperience[] = [];
    const disclosureNotes: string[] = [];
    let currentSection: '' | 'experience' | 'education' = '';
    let activeExp: EmployeeWorkExperience | null = null;

    const pushActiveExp = () => {
      if (activeExp) {
        experiences.push(activeExp);
        activeExp = null;
      }
    };

    for (const line of lines) {
      const kv = line.match(/^([A-Za-z][A-Za-z0-9 /_-]{1,36}):\s*(.*)$/);
      const keyLow = kv ? kv[1].trim().toLowerCase() : '';
      const val = kv ? kv[2].trim() : '';

      if (kv && (keyLow === 'resource id' || keyLow === 'id' || keyLow === 'candidate id')) {
        if (val) resourceId = val;
        currentSection = '';
        continue;
      }
      if (kv && (keyLow === 'display name' || keyLow === 'name' || keyLow === 'full name')) {
        displayName = val;
        currentSection = '';
        continue;
      }
      if (kv && (keyLow === 'proposed role' || keyLow === 'role' || keyLow === 'current role')) {
        roleTitle = val;
        currentSection = '';
        continue;
      }
      if (kv && keyLow === 'domain') {
        domain = val;
        currentSection = '';
        continue;
      }
      if (kv && (keyLow === 'email' || keyLow === 'approved email')) {
        email = val;
        currentSection = '';
        continue;
      }
      if (kv && (keyLow === 'location' || keyLow === 'approved location')) {
        location = val;
        currentSection = '';
        continue;
      }
      if (kv && (keyLow === 'phone' || keyLow === 'approved phone')) {
        phone = val;
        currentSection = '';
        continue;
      }
      if (kv && keyLow.includes('linkedin')) {
        linkedin = val;
        currentSection = '';
        continue;
      }
      if (kv && keyLow.includes('portfolio')) {
        portfolio = val;
        currentSection = '';
        continue;
      }
      if (kv && (keyLow === 'languages' || keyLow === 'language')) {
        currentSection = '';
        for (const part of val.split(/[;,]+/).map((p) => p.trim()).filter(Boolean)) {
          const m = part.match(/^(.+?)\s*\(([^)]+)\)\s*$/) || part.match(/^(.+?)\s*[-–—:]\s*(.+)$/);
          if (m) {
            languages.push({
              language: m[1].trim(),
              proficiency: parseProficiencyLevel(m[2]),
              verified: true,
            });
          } else {
            languages.push({
              language: part,
              proficiency: 'Professional (C1)',
              verified: false,
            });
          }
        }
        continue;
      }
      if (kv && keyLow === 'skills') {
        currentSection = '';
        skills.push(...val.split(/[;,]+/).map((s) => s.trim()).filter(Boolean));
        continue;
      }
      if (kv && keyLow === 'tools') {
        currentSection = '';
        tools.push(...val.split(/[;,]+/).map((s) => s.trim()).filter(Boolean));
        continue;
      }
      if (kv && keyLow.startsWith('education')) {
        pushActiveExp();
        currentSection = 'education';
        if (val) {
          educationList.push({
            id: `adhoc-edu-${educationList.length + 1}`,
            institution: val,
            degree: val,
            field_of_study: '',
            start_year: '',
            end_year: '',
          });
        }
        continue;
      }
      if (kv && (keyLow.startsWith('credential') || keyLow.startsWith('certification'))) {
        credentials = credentials ? `${credentials}; ${val}` : val;
        currentSection = '';
        continue;
      }
      if (kv && (keyLow.startsWith('disclosure') || keyLow.startsWith('nda') || keyLow === 'notes')) {
        if (val) disclosureNotes.push(`${kv[1]}: ${val}`);
        currentSection = '';
        continue;
      }
      if (
        kv &&
        (keyLow.includes('assignment') ||
          keyLow.includes('experience') ||
          keyLow.includes('history') ||
          keyLow === 'work' ||
          keyLow === 'organization' ||
          keyLow === 'evidence')
      ) {
        pushActiveExp();
        currentSection = 'experience';
        if (val) {
          const dateM = val.match(/\(([^)]+)\)\s*$/);
          const dStr = dateM ? dateM[1] : '';
          const withoutDate = dateM ? val.slice(0, dateM.index).trim() : val;
          const parts = withoutDate.split(/\s+[—–-]\s+|\s*\|\s*/);
          const role = (parts[0] || 'Contributor').trim();
          const org = (parts[1] || 'Verified Organization').trim();
          const dParts = dStr.split(/\s*[–-]\s*/);
          activeExp = {
            id: `adhoc-exp-${experiences.length + 1}`,
            company_name: org,
            role_title: role,
            employment_type: org.toLowerCase().includes('contract') || org.toLowerCase().includes('freelance')
              ? 'freelance'
              : 'prior_role',
            start_date: (dParts[0] || '').trim(),
            end_date: (dParts[1] || '').trim(),
            project_categories: [],
            summary: '',
            highlights: [],
            tools_used: [],
            languages_used: [],
            confirmed: true,
          };
        }
        continue;
      }

      // Line inside active experience or bullet line
      if (/^[-*•]\s+/.test(line)) {
        const cleanBullet = line.replace(/^[-*•]\s+/, '').trim();
        if (currentSection === 'education') {
          educationList.push({
            id: `adhoc-edu-${educationList.length + 1}`,
            institution: cleanBullet,
            degree: cleanBullet,
            field_of_study: '',
            start_year: '',
            end_year: '',
          });
        } else {
          if (!activeExp) {
            const parts = cleanBullet.split(/\s+[—–-]\s+|\s*\|\s*/);
            if (parts.length >= 2) {
              const dateM = parts[parts.length - 1].match(/\(([^)]+)\)\s*$/);
              const dStr = dateM ? dateM[1] : '';
              const dParts = dStr.split(/\s*[–-]\s*/);
              activeExp = {
                id: `adhoc-exp-${experiences.length + 1}`,
                role_title: parts[0].trim(),
                company_name: parts[1].replace(/\([^)]+\)\s*$/, '').trim(),
                employment_type: 'prior_role',
                start_date: (dParts[0] || '').trim(),
                end_date: (dParts[1] || '').trim(),
                project_categories: [],
                summary: parts.slice(2).join(' — '),
                highlights: parts.slice(2).length > 0 ? [parts.slice(2).join(' — ')] : [],
                tools_used: [],
                languages_used: [],
                confirmed: true,
              };
            } else {
              disclosureNotes.push(cleanBullet);
            }
          } else {
            activeExp.highlights.push(cleanBullet);
          }
        }
      } else if (activeExp) {
        activeExp.highlights.push(line);
      } else {
        disclosureNotes.push(line);
      }
    }
    pushActiveExp();

    const safeName = displayName || `Resource ${resourceId}`;
    const now = new Date().toISOString();

    const emp: EmployeeRecord = {
      id: `adhoc-${resourceId}`,
      full_name: safeName,
      preferred_resume_name: safeName,
      team_member_id: null,
      email,
      domain: domain || 'Localization & Language QA',
      role_title: roleTitle,
      skills: Array.from(new Set(skills)),
      credentials,
      experience_years: null,
      location,
      availability: 'available',
      hourly_rate: '',
      phone,
      linkedin_url: linkedin,
      portfolio_url: portfolio,
      contact_visibility: {
        show_email: Boolean(email),
        show_phone: Boolean(phone),
        show_location: Boolean(location),
        show_linkedin: Boolean(linkedin),
        show_portfolio: Boolean(portfolio),
      },
      work_experiences: experiences,
      education: educationList,
      languages,
      tools: Array.from(new Set(tools)),
      certifications: [],
      resume_text: rawBlock,
      resume_filename: '',
      resume_url: '',
      tailored_resumes: [],
      notes: disclosureNotes.join('\n'),
      profile_updated_at: now,
      created_by: null,
      created_at: now,
      updated_at: now,
    };

    return {
      employee: emp,
      resourceId,
      rawBlock,
    };
  });
}

export function formatNeedsReviewList(previews: ProjectResumeDraftPreview[]): string {
  const flagged = previews.filter((p) => p.needs_review);
  if (flagged.length === 0) return '';
  return flagged
    .map((p) => {
      const resId = p.resource_id || getResourceCode(p.employee_id);
      return `- Resource ID: ${resId} (${p.preferred_resume_name || p.employee_name}) — Needs review: ${p.needs_review_reason || p.error || 'Insufficient verified evidence for proposed assignment.'}`;
    })
    .join('\n');
}

export function formatPromptBatchMarkdown(previews: ProjectResumeDraftPreview[]): string {
  const eligible = previews.filter((p) => !p.needs_review && p.ready_to_generate && p.resume_markdown.trim());
  const cvBlocks = eligible.map((d) => {
    const contactParts = [
      d.visible_contact?.email,
      d.visible_contact?.phone,
      d.visible_contact?.location,
      d.visible_contact?.linkedin_url,
      d.visible_contact?.portfolio_url,
    ].filter(Boolean);

    const headerLines = [
      `# ${d.preferred_resume_name}`,
      `**${d.target_role_label}**`,
      `${d.submission_header || d.headline || 'Submitted by ACES Intelligence'}`,
    ];
    if (contactParts.length > 0) {
      headerLines.push(contactParts.join(' | '));
    }
    return `<!-- File: ${d.filename} -->\n${headerLines.join('\n')}\n\n${d.resume_markdown.trim()}`;
  });

  const needsReviewText = formatNeedsReviewList(previews);
  if (needsReviewText) {
    return `${cvBlocks.join('\n\n---\n\n')}\n\n============================================================\nINTERNAL ONLY — NEEDS REVIEW (DO NOT SEND TO CLIENT)\n============================================================\n${needsReviewText}`;
  }
  return cvBlocks.join('\n\n---\n\n');
}
