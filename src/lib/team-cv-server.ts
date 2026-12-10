import { GoogleGenAI } from '@google/genai';
import {
  extractExperienceSortTimestamp,
  getResourceCode,
  parseMarkdownExperiencesFallback,
} from './batch-prompt-utils';
import { normalizeEmail } from './constants';
import { DEFAULT_GEMINI_MODEL, extractJsonBlock, normalizeGeminiModel } from './gemini';
import { resolveVisibleContact } from './project-resume-engine';
import {
  buildTeamCvFilename,
  computeTeamCoverageSummary,
  renderTeamCvMarkdown,
} from './team-cv-utils';
import type {
  AcesCompanyProfile,
  EmployeeRecord,
  EmployeeWorkExperience,
  ResumeDesignTemplate,
  ResumeProject,
  TeamCvFormat,
  TeamCvMemberEntry,
  TeamCvPodRole,
  TeamCvRecord,
  TeamMember,
} from './types';

export interface TeamCvMemberSelection {
  member_key?: string;
  source: 'employee' | 'team_member';
  id: string;
  pod_role?: TeamCvPodRole;
  proposed_title?: string;
  allocation?: string;
}

export interface TeamCvPreviewRequestInput {
  title?: string;
  project_id?: string | null;
  client_company_id?: string | null;
  client_name?: string;
  submission_header?: string;
  format?: TeamCvFormat;
  design_template?: ResumeDesignTemplate;
  anonymized?: boolean;
  include_aces_overview?: boolean;
  include_qa_methodology?: boolean;
  include_contact_details?: boolean;
  custom_prompt?: string;
  members?: TeamCvMemberSelection[];
  employee_ids?: string[];
  team_member_ids?: string[];
  use_gemini?: boolean;
}

const POD_ROLE_ORDER: Record<TeamCvPodRole, number> = {
  'Project Lead': 1,
  'QA Adjudicator': 2,
  'Senior Specialist': 3,
  'Core Specialist': 4,
  'Backup / Surge': 5,
};

function scoreExpForProject(
  exp: EmployeeWorkExperience,
  project?: ResumeProject | null
): number {
  if (!project) return (exp.highlights.length > 0 ? 3 : 1) + (exp.tools_used.length > 0 ? 1 : 0);
  const terms = [
    project.target_role,
    ...project.required_skills,
    ...project.required_tools,
    ...(project.required_languages || []).map((l) => l.language),
  ]
    .join(' ')
    .toLowerCase()
    .split(/[^a-z0-9/+.-]+/)
    .filter((w) => w.length >= 3);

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
  for (const t of terms) {
    if (hay.includes(t)) score += 3;
  }
  if (project.project_category && exp.project_categories.includes(project.project_category)) {
    score += 8;
  }
  return score;
}

function buildEmployeeMemberEntry(
  emp: EmployeeRecord,
  opts: {
    podRole: TeamCvPodRole;
    proposedTitle?: string;
    allocation?: string;
    anonymized: boolean;
    includeContactDetails: boolean;
    project?: ResumeProject | null;
    overrideSource?: 'employee' | 'team_member';
    teamMemberId?: string;
    fallbackCode?: string;
  }
): TeamCvMemberEntry {
  const resourceCode = opts.fallbackCode || getResourceCode(emp.id);
  const isBlind = opts.anonymized;
  const displayName = (emp.preferred_resume_name || emp.full_name || `Resource ${resourceCode}`).trim();
  const proposedTitle = (
    opts.proposedTitle ||
    emp.role_title ||
    (opts.project?.target_role ? `${opts.project.target_role} Specialist` : '') ||
    emp.domain ||
    'Specialist'
  ).trim();

  const confirmedWork =
    emp.work_experiences && emp.work_experiences.length > 0
      ? emp.work_experiences.filter((w) => w.confirmed !== false)
      : parseMarkdownExperiencesFallback(emp);

  const rankedWork = [...confirmedWork].sort((a, b) => {
    const scoreDiff = scoreExpForProject(b, opts.project) - scoreExpForProject(a, opts.project);
    if (Math.abs(scoreDiff) >= 3) return scoreDiff;
    const tsB = extractExperienceSortTimestamp(b);
    const tsA = extractExperienceSortTimestamp(a);
    if (tsA !== tsB) return tsB - tsA;
    return scoreDiff;
  });

  const selected_highlights = rankedWork.slice(0, 3).map((w) => ({
    role_title: w.role_title,
    company_name: w.company_name,
    date_range: [w.start_date, w.end_date].filter(Boolean).join(' – '),
    bullets:
      w.highlights.length > 0
        ? w.highlights.slice(0, 2)
        : w.summary?.trim()
          ? [w.summary.trim()]
          : [],
  }));

  const eduBits: string[] = [];
  for (const ed of emp.education || []) {
    const yrs = [ed.start_year, ed.end_year].filter(Boolean).join('–');
    eduBits.push(`${ed.degree}${ed.field_of_study ? ` (${ed.field_of_study})` : ''} — ${ed.institution}${yrs ? ` [${yrs}]` : ''}`);
  }
  for (const cert of emp.certifications || []) {
    eduBits.push(`${cert.name}${cert.issuer ? ` — ${cert.issuer}` : ''}${cert.year ? ` (${cert.year})` : ''}`);
  }

  const langLabel =
    emp.languages.length > 0
      ? emp.languages.map((l) => `${l.language} (${l.proficiency})`).join(', ')
      : '';
  const yearsPhrase =
    typeof emp.experience_years === 'number' && emp.experience_years > 0
      ? ` with ${emp.experience_years} years of documented experience`
      : '';
  const topSkillsPhrase = emp.skills.slice(0, 3).join(', ');
  const subjectName = isBlind ? `Resource ${resourceCode}` : displayName;

  const bioSummary = `${subjectName} serves as ${opts.podRole} (${proposedTitle})${yearsPhrase}${langLabel ? ` across ${langLabel}` : ''}.${
    topSkillsPhrase ? ` Confirmed strengths cover ${topSkillsPhrase}.` : ''
  }`;

  const visibleContact =
    opts.includeContactDetails && !isBlind ? resolveVisibleContact(emp) : {};

  return {
    member_key: opts.overrideSource === 'team_member' && opts.teamMemberId ? `tm:${opts.teamMemberId}` : `emp:${emp.id}`,
    source: opts.overrideSource || 'employee',
    employee_id: emp.id,
    team_member_id: opts.teamMemberId,
    resource_code: resourceCode,
    display_name: isBlind ? `Resource ${resourceCode}` : displayName,
    pod_role: opts.podRole,
    proposed_title: proposedTitle,
    allocation: opts.allocation?.trim() || undefined,
    bio_summary: bioSummary,
    languages: emp.languages || [],
    skills: emp.skills || [],
    tools: emp.tools || [],
    credentials: emp.credentials || '',
    education_summary: eduBits.slice(0, 2).join('; '),
    selected_highlights,
    visible_contact: visibleContact,
  };
}

function buildTeamMemberOnlyEntry(
  tm: TeamMember,
  opts: {
    podRole: TeamCvPodRole;
    proposedTitle?: string;
    allocation?: string;
    anonymized: boolean;
    includeContactDetails: boolean;
  }
): TeamCvMemberEntry {
  const resourceCode = `TM-${getResourceCode(tm.id)}`;
  const isBlind = opts.anonymized;
  const proposedTitle = (opts.proposedTitle || tm.title || 'ACES Project Lead').trim();
  const label = isBlind ? `Resource ${resourceCode}` : tm.full_name;
  const bioSummary = `${label} serves as ${opts.podRole} (${proposedTitle}) on the ACES Intelligence delivery leadership team.`;

  return {
    member_key: `tm:${tm.id}`,
    source: 'team_member',
    team_member_id: tm.id,
    resource_code: resourceCode,
    display_name: label,
    pod_role: opts.podRole,
    proposed_title: proposedTitle,
    allocation: opts.allocation?.trim() || undefined,
    bio_summary: bioSummary,
    languages: [],
    skills: tm.title ? [tm.title] : [],
    tools: [],
    credentials: '',
    education_summary: '',
    selected_highlights: [
      {
        role_title: proposedTitle,
        company_name: 'ACES Intelligence',
        date_range: 'Current',
        bullets: [
          'Internal ACES leadership and delivery governance for specialist pod coordination and quality review.',
        ],
      },
    ],
    visible_contact:
      opts.includeContactDetails && !isBlind && tm.email
        ? { email: tm.email }
        : {},
  };
}

export function buildGroundedTeamCvDraft(params: {
  input: TeamCvPreviewRequestInput;
  employees: EmployeeRecord[];
  teamMembers: TeamMember[];
  acesProfile: AcesCompanyProfile;
  project?: ResumeProject | null;
  clientName?: string;
  generatedById?: string | null;
  generatedByName?: string;
}): Omit<TeamCvRecord, 'id' | 'created_at' | 'updated_at'> {
  const { input, employees, teamMembers, acesProfile, project } = params;
  const format: TeamCvFormat = input.format || 'executive_pod';
  const anonymized = Boolean(input.anonymized || format === 'blind_roster');
  const includeAcesOverview = input.include_aces_overview !== false;
  const includeQaMethodology = input.include_qa_methodology !== false;
  const includeContactDetails = anonymized ? false : input.include_contact_details !== false;
  const designTemplate: ResumeDesignTemplate = input.design_template || 'cobalt_executive';

  const empMap = new Map(employees.map((e) => [e.id, e]));
  const tmMap = new Map(teamMembers.map((t) => [t.id, t]));

  // Merge normalized selections
  const normalizedSelections: TeamCvMemberSelection[] = [];
  const seenKeys = new Set<string>();

  if (Array.isArray(input.members) && input.members.length > 0) {
    for (const sel of input.members) {
      if (!sel || !sel.id) continue;
      const key = `${sel.source}:${sel.id}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      normalizedSelections.push(sel);
    }
  } else {
    for (const tmId of input.team_member_ids || []) {
      const key = `team_member:${tmId}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        normalizedSelections.push({ source: 'team_member', id: tmId, pod_role: 'Project Lead' });
      }
    }
    for (const empId of input.employee_ids || []) {
      const key = `employee:${empId}`;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        normalizedSelections.push({ source: 'employee', id: empId, pod_role: 'Core Specialist' });
      }
    }
  }

  const builtMembers: TeamCvMemberEntry[] = [];
  const usedEmpIds = new Set<string>();

  for (const sel of normalizedSelections) {
    if (sel.source === 'team_member') {
      const tm = tmMap.get(sel.id);
      if (!tm) continue;
      const cleanEmail = normalizeEmail(tm.email);
      const linkedEmp =
        employees.find((e) => e.team_member_id === tm.id) ||
        (cleanEmail ? employees.find((e) => normalizeEmail(e.email) === cleanEmail) : undefined);

      if (linkedEmp && !usedEmpIds.has(linkedEmp.id)) {
        usedEmpIds.add(linkedEmp.id);
        builtMembers.push(
          buildEmployeeMemberEntry(linkedEmp, {
            podRole: sel.pod_role || 'Project Lead',
            proposedTitle: sel.proposed_title || tm.title || linkedEmp.role_title,
            allocation: sel.allocation,
            anonymized,
            includeContactDetails,
            project,
            overrideSource: 'team_member',
            teamMemberId: tm.id,
            fallbackCode: `TM-${getResourceCode(tm.id)}`,
          })
        );
      } else {
        builtMembers.push(
          buildTeamMemberOnlyEntry(tm, {
            podRole: sel.pod_role || 'Project Lead',
            proposedTitle: sel.proposed_title,
            allocation: sel.allocation,
            anonymized,
            includeContactDetails,
          })
        );
      }
    } else {
      const emp = empMap.get(sel.id);
      if (!emp || usedEmpIds.has(emp.id)) continue;
      usedEmpIds.add(emp.id);
      builtMembers.push(
        buildEmployeeMemberEntry(emp, {
          podRole: sel.pod_role || 'Core Specialist',
          proposedTitle: sel.proposed_title,
          allocation: sel.allocation,
          anonymized,
          includeContactDetails,
          project,
        })
      );
    }
  }

  builtMembers.sort(
    (a, b) => (POD_ROLE_ORDER[a.pod_role] || 9) - (POD_ROLE_ORDER[b.pod_role] || 9)
  );

  const projectName = (project?.name || 'ACES Specialist Project').trim();
  const clientName = (params.clientName || input.client_name || project?.client_name || '').trim();
  const title = (
    input.title?.trim() ||
    `${clientName ? `${clientName} — ` : ''}${projectName} Team Pod CV`
  ).trim();
  const submissionHeader =
    (input.submission_header || '').trim() ||
    (anonymized ? 'Submitted by ACES Intelligence — Blind Talent Pod' : 'Submitted by ACES Intelligence');

  const coverage = computeTeamCoverageSummary(builtMembers, project);

  const langText =
    coverage.language_coverage.length > 0
      ? coverage.language_coverage
          .slice(0, 4)
          .map((l) => `${l.language} (${l.member_count})`)
          .join(', ')
      : 'verified specialist capabilities';
  const execSummary = `ACES Intelligence proposes a dedicated ${builtMembers.length}-person team pod (${coverage.lead_count} leadership/QA adjudicator role(s) and ${coverage.specialist_count} specialist contributor(s)) configured for ${projectName}${
    clientName ? ` for ${clientName}` : ''
  }. Combined verified coverage spans ${langText}${
    coverage.top_skills.length > 0 ? ` with documented expertise in ${coverage.top_skills.slice(0, 4).join(', ')}` : ''
  }.`;

  const slaSnippet = (acesProfile.flagship_offers_sla || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(' ');
  const securitySnippet = (acesProfile.security_and_compliance || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 2)
    .join(' ');
  const deliveryApproach =
    [
      slaSnippet ||
        'ACES deploys structured multi-tier review workflows with independent second-pass QA adjudication and clear calibration rubrics.',
      securitySnippet,
    ]
      .filter(Boolean)
      .join('\n\n')
      .trim();

  const teamCvMarkdown = renderTeamCvMarkdown({
    title,
    projectName,
    clientName,
    submissionHeader,
    format,
    anonymized,
    includeAcesOverview,
    includeQaMethodology,
    includeContactDetails,
    executiveSummary: execSummary,
    deliveryApproach,
    acesProfile,
    members: builtMembers,
    coverage,
  });

  return {
    title,
    project_id: project?.id || input.project_id || null,
    project_name: projectName,
    client_company_id: input.client_company_id || project?.client_company_id || null,
    client_name: clientName || undefined,
    submission_header: submissionHeader,
    format,
    design_template: designTemplate,
    anonymized,
    include_aces_overview: includeAcesOverview,
    include_qa_methodology: includeQaMethodology,
    include_contact_details: includeContactDetails,
    custom_prompt: (input.custom_prompt || '').trim(),
    executive_summary: execSummary,
    delivery_approach: deliveryApproach,
    team_cv_markdown: teamCvMarkdown,
    members: builtMembers,
    coverage_summary: coverage,
    filename: buildTeamCvFilename(title, clientName, 1),
    version: 1,
    generated_by: params.generatedById || null,
    generated_by_name: params.generatedByName || undefined,
  };
}

export async function synthesizeTeamCvWithGemini(params: {
  apiKey: string;
  model: string;
  draft: Omit<TeamCvRecord, 'id' | 'created_at' | 'updated_at'>;
  acesProfile: AcesCompanyProfile;
  project?: ResumeProject | null;
  employees: EmployeeRecord[];
  teamMembers: TeamMember[];
}): Promise<{
  draft: Omit<TeamCvRecord, 'id' | 'created_at' | 'updated_at'>;
  engine: 'gemini' | 'deterministic';
}> {
  const cleanKey = (params.apiKey || '').trim();
  const { draft, acesProfile, project } = params;
  if (!cleanKey || draft.members.length === 0) {
    return { draft, engine: 'deterministic' };
  }

  const ai = new GoogleGenAI({ apiKey: cleanKey });
  const resolvedModel = normalizeGeminiModel(params.model || DEFAULT_GEMINI_MODEL);
  const isBlind = Boolean(draft.anonymized || draft.format === 'blind_roster');

  const safeMembersForAi = draft.members.map((m) => ({
    member_key: m.member_key,
    label: isBlind ? `Resource ${m.resource_code}` : m.display_name,
    pod_role: m.pod_role,
    proposed_title: m.proposed_title,
    allocation: m.allocation || undefined,
    languages: m.languages,
    skills: m.skills.slice(0, 8),
    tools: m.tools.slice(0, 6),
    credentials: m.credentials || undefined,
    education_summary: m.education_summary || undefined,
    selected_highlights: m.selected_highlights.slice(0, 3),
  }));

  const prompt = `You are drafting a client-ready Executive Summary, Delivery Methodology, and concise per-member bios for an ACES Intelligence Team / Project CV packet.

CLIENT BRIEF / CUSTOM INSTRUCTIONS:
${draft.custom_prompt || 'Present this ACES Intelligence project pod clearly and truthfully for client evaluation.'}

PROJECT CONTEXT:
- Packet Title: ${draft.title}
- Project: ${draft.project_name}
- Client: ${draft.client_name || 'Prospective Partner'}
- Format: ${draft.format} (Anonymized / Blind Mode: ${isBlind ? 'YES — STRICTLY USE RESOURCE CODES ONLY, NEVER REAL NAMES OR EMAILS' : 'NO'})

ACES COMPANY FACTUAL PROFILE (ORG-LEVEL ONLY — NEVER ATTRIBUTE ORG METRICS TO INDIVIDUALS):
- Overview: ${(acesProfile.company_overview || '').slice(0, 900)}
- Delivery & SLA: ${(acesProfile.flagship_offers_sla || '').slice(0, 700)}
- Security & Compliance: ${(acesProfile.security_and_compliance || '').slice(0, 500)}

GROUNDED TEAM ROSTER DOSSIER (ONLY SOURCE OF TRUTH FOR MEMBERS):
${JSON.stringify(safeMembersForAi, null, 2)}

PROJECT REQUIREMENTS SUMMARY:
${project ? JSON.stringify({ target_role: project.target_role, required_skills: project.required_skills, required_tools: project.required_tools, required_languages: project.required_languages }) : 'Custom Project Scope'}

STRICT RULES:
1. ZERO FABRICATION: Never invent employers, degrees, languages, metrics, headcount, or experience not in the dossier above.
2. ${isBlind ? 'BLIND ANONYMITY: Refer to team members strictly as "Resource <code >" (never invent or guess personal names).' : 'Keep each person’s individual achievements strictly tied to that exact member_key.'}
3. Keep \`executive_summary\` to 2–3 tight executive sentences.
4. Keep \`delivery_approach\` to 2–4 concise, grounded sentences tailored to ACES QA/adjudication and client security if applicable.
5. Keep each item in \`member_bios\` to 1–2 crisp sentences tailored to the brief and that member's confirmed work.

Return ONLY valid JSON matching the schema.`;

  const schema = {
    type: 'object',
    properties: {
      executive_summary: { type: 'string' },
      delivery_approach: { type: 'string' },
      member_bios: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            member_key: { type: 'string' },
            bio_summary: { type: 'string' },
          },
          required: ['member_key', 'bio_summary'],
        },
      },
    },
    required: ['executive_summary', 'delivery_approach', 'member_bios'],
  };

  let rawText = '';
  try {
    const interaction = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema,
      },
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    rawText = interaction.output_text || '';
  } catch {
    try {
      const fallback = await ai.models.generateContent({
        model: resolvedModel,
        contents: `${prompt}\n\nReturn strictly valid JSON with keys: executive_summary (string), delivery_approach (string), member_bios (array of {member_key, bio_summary}).`,
      });
      rawText = fallback.text || '';
    } catch {
      return { draft, engine: 'deterministic' };
    }
  }

  try {
    const parsed = extractJsonBlock<{
      executive_summary?: string;
      delivery_approach?: string;
      member_bios?: Array<{ member_key?: string; bio_summary?: string }>;
    }>(rawText || '{}');

    let nextExec = (parsed.executive_summary || '').trim() || draft.executive_summary;
    let nextDelivery = (parsed.delivery_approach || '').trim() || draft.delivery_approach;
    const bioMap = new Map<string, string>();
    for (const item of parsed.member_bios || []) {
      if (item?.member_key && item?.bio_summary?.trim()) {
        bioMap.set(item.member_key.trim(), item.bio_summary.trim());
      }
    }

    // Extra blind-mode safety scrub against accidental leakage of real DB names/emails
    if (isBlind) {
      const secretTokens: string[] = [];
      for (const m of draft.members) {
        if (m.employee_id) {
          const emp = params.employees.find((e) => e.id === m.employee_id);
          if (emp?.full_name) secretTokens.push(emp.full_name);
          if (emp?.preferred_resume_name) secretTokens.push(emp.preferred_resume_name);
          if (emp?.email) secretTokens.push(emp.email);
        }
        if (m.team_member_id) {
          const tm = params.teamMembers.find((t) => t.id === m.team_member_id);
          if (tm?.full_name) secretTokens.push(tm.full_name);
          if (tm?.email) secretTokens.push(tm.email);
        }
      }
      for (const secret of secretTokens) {
        if (!secret || secret.length < 3) continue;
        const esc = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(esc, 'gi');
        nextExec = nextExec.replace(re, 'ACES Specialist');
        nextDelivery = nextDelivery.replace(re, 'ACES Specialist');
      }
    }

    const updatedMembers = draft.members.map((m) => {
      const aiBio = bioMap.get(m.member_key);
      return {
        ...m,
        bio_summary: aiBio || m.bio_summary,
      };
    });

    const nextMarkdown = renderTeamCvMarkdown({
      title: draft.title,
      projectName: draft.project_name,
      clientName: draft.client_name,
      submissionHeader: draft.submission_header,
      format: draft.format,
      anonymized: isBlind,
      includeAcesOverview: draft.include_aces_overview,
      includeQaMethodology: draft.include_qa_methodology,
      includeContactDetails: draft.include_contact_details,
      executiveSummary: nextExec,
      deliveryApproach: nextDelivery,
      acesProfile,
      members: updatedMembers,
      coverage: draft.coverage_summary,
    });

    return {
      draft: {
        ...draft,
        executive_summary: nextExec,
        delivery_approach: nextDelivery,
        members: updatedMembers,
        team_cv_markdown: nextMarkdown,
      },
      engine: 'gemini',
    };
  } catch {
    return { draft, engine: 'deterministic' };
  }
}
