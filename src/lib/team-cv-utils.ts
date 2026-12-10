import type {
  AcesCompanyProfile,
  ResumeProject,
  TeamCvCoverageSummary,
  TeamCvFormat,
  TeamCvMemberEntry,
  TeamCvPodRole,
  TeamCvRecord,
} from './types';

export const TEAM_CV_FORMATS: Array<{
  id: TeamCvFormat;
  label: string;
  description: string;
}> = [
  {
    id: 'executive_pod',
    label: 'Executive Pod Proposal',
    description:
      'Client-ready 1–2 page pod overview combining ACES credentials, delivery workflow, coverage snapshot, and crisp member bios.',
  },
  {
    id: 'full_dossier',
    label: 'Full Project Staffing Dossier',
    description:
      'Comprehensive staffing packet with complete relevant work history, duties, education, and confirmed competencies per team member.',
  },
  {
    id: 'blind_roster',
    label: 'Anonymized / Blind Roster',
    description:
      'NDA-safe roster using Resource Codes (RES-...) instead of real names and stripping all personal contact details.',
  },
];

export const TEAM_CV_POD_ROLES: TeamCvPodRole[] = [
  'Project Lead',
  'QA Adjudicator',
  'Senior Specialist',
  'Core Specialist',
  'Backup / Surge',
];

export interface TeamCvPreset {
  id: 'aces_project_pod' | 'client_staffing_dossier' | 'blind_evaluation_roster' | 'localization_qa_pod';
  label: string;
  default_format: TeamCvFormat;
  anonymized: boolean;
  include_aces_overview: boolean;
  include_qa_methodology: boolean;
  submission_header: string;
  prompt: string;
}

export const TEAM_CV_PRESETS: TeamCvPreset[] = [
  {
    id: 'aces_project_pod',
    label: 'ACES Evaluation Pod Proposal',
    default_format: 'executive_pod',
    anonymized: false,
    include_aces_overview: true,
    include_qa_methodology: true,
    submission_header: 'Submitted by ACES Intelligence',
    prompt:
      'Prepare an executive client-ready ACES Project Team CV highlighting the proposed Project Lead, QA Adjudicator, and specialized evaluators. Emphasize verified domain work, language coverage, and ACES disagreement adjudication without fabricating credentials or metrics.',
  },
  {
    id: 'client_staffing_dossier',
    label: 'Full Staffing Dossier (Named Roles)',
    default_format: 'full_dossier',
    anonymized: false,
    include_aces_overview: true,
    include_qa_methodology: true,
    submission_header: 'Submitted by ACES Intelligence',
    prompt:
      'Build a structured project staffing dossier presenting each selected ACES leader and bench specialist with their confirmed project duties, tools, languages, and education in reverse chronological order.',
  },
  {
    id: 'blind_evaluation_roster',
    label: 'Blind Roster (Anonymized NDA)',
    default_format: 'blind_roster',
    anonymized: true,
    include_aces_overview: true,
    include_qa_methodology: true,
    submission_header: 'Submitted by ACES Intelligence — Blind Talent Pod',
    prompt:
      'Generate an anonymized blind specialist roster for initial client evaluation. Keep every candidate strictly anonymous using only Resource Codes and omit personal email, phone, and social links while accurately presenting verified duties and skills.',
  },
  {
    id: 'localization_qa_pod',
    label: 'Bilingual Localization & Proofreading Pod',
    default_format: 'executive_pod',
    anonymized: false,
    include_aces_overview: true,
    include_qa_methodology: true,
    submission_header: 'Submitted by ACES Intelligence',
    prompt:
      'Present a bilingual localization and quality-assurance team pod uniting source-to-target reviewers, glossary leads, and linguistic QA adjudicators. Clearly distinguish direct translation/proofreading proof from adjacent language QA or audio evaluation work.',
  },
];

export function buildTeamCvFilename(
  title: string,
  clientName?: string,
  version = 1
): string {
  const baseSlug = [clientName, title]
    .filter((s) => Boolean(s && s.trim()))
    .join('_')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 52);

  return `ACES_Team_CV_${baseSlug || 'Project_Pod'}_v${Math.max(1, version)}.pdf`;
}

function rankProficiency(raw: string): number {
  const low = (raw || '').toLowerCase();
  if (low.includes('native')) return 6;
  if (low.includes('fluent') || low.includes('c2')) return 5;
  if (low.includes('professional') || low.includes('c1')) return 4;
  if (low.includes('upper') || low.includes('b2')) return 3;
  if (low.includes('intermediate') || low.includes('b1')) return 2;
  if (low.includes('basic') || low.includes('a2')) return 1;
  return 0;
}

function canonicalLang(name: string): string {
  const low = (name || '').trim().toLowerCase();
  if (low.includes('filipino') || low.includes('tagalog')) return 'tagalog';
  if (low.includes('mandarin') || low === 'chinese') return 'mandarin';
  if (low.includes('indonesian') || low.includes('bahasa')) return 'indonesian';
  return low;
}

function displayLangName(canon: string, fallback: string): string {
  if (canon === 'tagalog') return 'Filipino (Tagalog)';
  if (canon === 'mandarin') return 'Mandarin Chinese';
  return fallback.trim();
}

export function computeTeamCoverageSummary(
  members: TeamCvMemberEntry[],
  project?: ResumeProject | null
): TeamCvCoverageSummary {
  const leadCount = members.filter(
    (m) => m.pod_role === 'Project Lead' || m.pod_role === 'QA Adjudicator'
  ).length;
  const specialistCount = Math.max(0, members.length - leadCount);

  const langAgg = new Map<
    string,
    { label: string; memberKeys: Set<string>; topProf: string; topRank: number }
  >();
  const skillFreq = new Map<string, { label: string; count: number }>();
  const toolFreq = new Map<string, { label: string; count: number }>();

  for (const m of members) {
    for (const l of m.languages || []) {
      const canon = canonicalLang(l.language);
      if (!canon) continue;
      const rank = rankProficiency(l.proficiency);
      const existing = langAgg.get(canon);
      if (!existing) {
        langAgg.set(canon, {
          label: displayLangName(canon, l.language),
          memberKeys: new Set([m.member_key]),
          topProf: l.proficiency,
          topRank: rank,
        });
      } else {
        existing.memberKeys.add(m.member_key);
        if (rank > existing.topRank) {
          existing.topRank = rank;
          existing.topProf = l.proficiency;
        }
      }
    }

    for (const sk of m.skills || []) {
      const clean = sk.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      const prev = skillFreq.get(key);
      skillFreq.set(key, { label: prev?.label || clean, count: (prev?.count || 0) + 1 });
    }

    for (const tl of m.tools || []) {
      const clean = tl.trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      const prev = toolFreq.get(key);
      toolFreq.set(key, { label: prev?.label || clean, count: (prev?.count || 0) + 1 });
    }
  }

  const language_coverage = Array.from(langAgg.values())
    .sort((a, b) => b.memberKeys.size - a.memberKeys.size || b.topRank - a.topRank)
    .map((x) => ({
      language: x.label,
      member_count: x.memberKeys.size,
      highest_proficiency: x.topProf,
    }));

  const top_skills = Array.from(skillFreq.values())
    .sort((a, b) => b.count - a.count)
    .map((s) => s.label)
    .slice(0, 12);

  const top_tools = Array.from(toolFreq.values())
    .sort((a, b) => b.count - a.count)
    .map((t) => t.label)
    .slice(0, 10);

  // Internal gap audit against project requirements
  const coverage_gaps: string[] = [];
  if (members.length === 0) {
    coverage_gaps.push('No team members selected yet.');
  } else if (leadCount === 0) {
    coverage_gaps.push('No Project Lead or QA Adjudicator assigned in pod structure.');
  }

  if (project) {
    const memberCorpus = members
      .map((m) =>
        [
          m.skills.join(' '),
          m.tools.join(' '),
          m.selected_highlights.map((h) => `${h.role_title} ${h.bullets.join(' ')}`).join(' '),
        ].join(' ')
      )
      .join(' ')
      .toLowerCase();

    for (const reqLang of project.required_languages || []) {
      const canon = canonicalLang(reqLang.language);
      if (!canon) continue;
      const covered = langAgg.get(canon);
      const reqRank = rankProficiency(reqLang.min_proficiency);
      if (!covered) {
        coverage_gaps.push(
          `Required language "${reqLang.language} (${reqLang.min_proficiency})" has 0 verified speakers on this roster.`
        );
      } else if (reqRank > 0 && covered.topRank < reqRank) {
        coverage_gaps.push(
          `Language "${reqLang.language}" highest verified level is ${covered.topProf}, below project minimum ${reqLang.min_proficiency}.`
        );
      }
    }

    for (const reqSkill of project.required_skills || []) {
      const clean = reqSkill.trim();
      if (!clean) continue;
      const tokens = clean.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
      const direct = top_skills.some(
        (s) => s.toLowerCase().includes(clean.toLowerCase()) || clean.toLowerCase().includes(s.toLowerCase())
      );
      const partial = tokens.length > 0 && tokens.some((t) => memberCorpus.includes(t));
      if (!direct && !partial) {
        coverage_gaps.push(`Required project skill "${clean}" is not yet documented on selected member records.`);
      }
    }

    for (const reqTool of project.required_tools || []) {
      const base = reqTool.trim().toLowerCase().split('/')[0].trim();
      if (!base) continue;
      const hasTool =
        top_tools.some((t) => t.toLowerCase().includes(base) || base.includes(t.toLowerCase())) ||
        memberCorpus.includes(base);
      if (!hasTool) {
        coverage_gaps.push(`Required project tool "${reqTool}" is missing from selected member toolsets.`);
      }
    }
  }

  return {
    total_members: members.length,
    lead_count: leadCount,
    specialist_count: specialistCount,
    language_coverage,
    top_skills,
    top_tools,
    coverage_gaps,
  };
}

export function getConfirmedTeamCvQualifications(member: TeamCvMemberEntry): string[] {
  const qualifications = [
    ...(member.shared_qualifications || []),
    ...(member.role_qualifications_confirmed ? member.role_plan?.required_qualifications || [] : []),
  ];
  return Array.from(new Map(qualifications.map((item) => [item.toLowerCase(), item])).values());
}

export function renderTeamCvDraft<T extends Omit<TeamCvRecord, 'id' | 'created_at' | 'updated_at'>>(
  draft: T,
  acesProfile: AcesCompanyProfile
): T {
  return {
    ...draft,
    team_cv_markdown: renderTeamCvMarkdown({
      title: draft.title,
      projectName: draft.project_name,
      clientName: draft.client_name,
      submissionHeader: draft.submission_header,
      format: draft.format,
      anonymized: draft.anonymized,
      includeAcesOverview: draft.include_aces_overview,
      includeQaMethodology: draft.include_qa_methodology,
      includeContactDetails: draft.include_contact_details,
      executiveSummary: draft.executive_summary,
      deliveryApproach: draft.delivery_approach,
      acesProfile,
      members: draft.members,
      coverage: draft.coverage_summary,
    }),
  };
}

export function renderTeamCvMarkdown(params: {
  title: string;
  projectName: string;
  clientName?: string;
  submissionHeader: string;
  format: TeamCvFormat;
  anonymized: boolean;
  includeAcesOverview: boolean;
  includeQaMethodology: boolean;
  includeContactDetails: boolean;
  executiveSummary: string;
  deliveryApproach: string;
  acesProfile?: AcesCompanyProfile | null;
  members: TeamCvMemberEntry[];
  coverage: TeamCvCoverageSummary;
}): string {
  const isBlind = params.anonymized || params.format === 'blind_roster';
  const sections: string[] = [];

  // 1. Executive Team Overview
  const execParts: string[] = [];
  if (params.executiveSummary.trim()) {
    execParts.push(params.executiveSummary.trim());
  }
  if (params.includeAcesOverview && params.acesProfile?.company_overview?.trim()) {
    const cleanOverview = params.acesProfile.company_overview
      .replace(/\s+/g, ' ')
      .trim()
      .split(/(?<=[.!?])\s+/)
      .slice(0, 2)
      .join(' ');
    if (cleanOverview) {
      execParts.push(`**About ACES Intelligence:** ${cleanOverview}`);
    }
  }
  if (execParts.length > 0) {
    sections.push(`## Executive Team Overview\n${execParts.join('\n\n')}`);
  }

  // 2. Collective Pod Structure & Coverage
  const covLines: string[] = [
    `- **Proposed Team Composition:** ${params.coverage.total_members} specialist(s) (${params.coverage.lead_count} Lead / QA Adjudicator, ${params.coverage.specialist_count} Specialist contributors)`,
  ];
  if (params.coverage.language_coverage.length > 0) {
    covLines.push(
      `- **Verified Language Coverage:** ${params.coverage.language_coverage
        .map((l) => `${l.language} (${l.member_count} member${l.member_count === 1 ? '' : 's'}, up to ${l.highest_proficiency})`)
        .join(' · ')}`
    );
  }
  if (params.coverage.top_skills.length > 0) {
    covLines.push(`- **Collective Core Capabilities:** ${params.coverage.top_skills.slice(0, 8).join(' · ')}`);
  }
  if (params.coverage.top_tools.length > 0) {
    covLines.push(`- **Verified Toolsets & Environments:** ${params.coverage.top_tools.slice(0, 8).join(' · ')}`);
  }
  sections.push(`## Pod Structure & Collective Coverage\n${covLines.join('\n')}`);

  // 3. Delivery & QA Methodology
  if (params.includeQaMethodology && params.deliveryApproach.trim()) {
    sections.push(`## Delivery & Quality Assurance Methodology\n${params.deliveryApproach.trim()}`);
  }

  // 4. Proposed Team Roster
  if (params.members.length > 0) {
    const memberBlocks = params.members.map((m) => {
      const label = isBlind ? `Resource ${m.resource_code}` : m.display_name;
      const allocTag = m.allocation?.trim() ? ` · ${m.allocation.trim()}` : '';
      const heading = `### ${label} — ${m.proposed_title} [${m.pod_role}${allocTag}]`;
      const lines: string[] = [];

      if (m.bio_summary.trim()) {
        lines.push(m.bio_summary.trim());
      }

      if (m.languages.length > 0) {
        lines.push(
          `- **Languages:** ${m.languages.map((l) => `${l.language} (${l.proficiency}${l.verified ? ' · Verified' : ''})`).join(', ')}`
        );
      }

      if (m.skills.length > 0) {
        lines.push(`- **Core Skills:** ${m.skills.slice(0, params.format === 'full_dossier' ? 8 : 5).join(', ')}`);
      }

      if (m.tools.length > 0 && (params.format === 'full_dossier' || m.tools.length <= 4)) {
        lines.push(`- **Tools:** ${m.tools.slice(0, 6).join(', ')}`);
      }

      if (m.credentials.trim() || m.education_summary.trim()) {
        const qual = [m.credentials.trim(), m.education_summary.trim()].filter(Boolean).join(' · ');
        lines.push(`- **Education & Credentials:** ${qual}`);
      }

      const qualifications = getConfirmedTeamCvQualifications(m);
      if (qualifications.length > 0) {
        lines.push('- **ACES-confirmed qualifications**', ...qualifications.map((item) => `- ${item}`));
      }
      if (m.role_plan?.responsibilities.length) {
        lines.push('- **Proposed responsibilities**', ...m.role_plan.responsibilities.map((item) => `- ${item}`));
      }

      const highlightLimit = params.format === 'full_dossier' ? 3 : 1;
      for (const h of m.selected_highlights.slice(0, highlightLimit)) {
        const expHead = `${h.role_title}${h.company_name ? ` at ${h.company_name}` : ''}${h.date_range ? ` (${h.date_range})` : ''}`;
        if (params.format === 'full_dossier') {
          lines.push(`- **${expHead}:** ${h.bullets.slice(0, 2).join(' ')}`);
        } else if (h.bullets.length > 0) {
          lines.push(`- **Relevant Proof (${expHead}):** ${h.bullets[0]}`);
        } else {
          lines.push(`- **Relevant Role:** ${expHead}`);
        }
      }

      if (params.includeContactDetails && !isBlind) {
        const cParts = [
          m.visible_contact?.email,
          m.visible_contact?.location,
          m.visible_contact?.linkedin_url,
          m.visible_contact?.portfolio_url,
        ].filter(Boolean);
        if (cParts.length > 0) {
          lines.push(`- **Approved Contact:** ${cParts.join(' · ')}`);
        }
      }

      return `${heading}\n${lines.join('\n')}`;
    });

    sections.push(`## Proposed Team Roster\n${memberBlocks.join('\n\n')}`);
  }

  return sections.join('\n\n');
}
