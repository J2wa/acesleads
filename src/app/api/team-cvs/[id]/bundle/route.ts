import { NextRequest } from 'next/server';
import { jsonError, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { buildResumePdfBytes } from '@/lib/resume-pdf';
import { buildTeamCvPdfBytes } from '@/lib/team-cv-pdf';
import { getConfirmedTeamCvQualifications } from '@/lib/team-cv-utils';
import type { TeamCvMemberEntry } from '@/lib/types';
import { buildZipBytes } from '@/lib/zip-builder';

function buildIndividualMemberMarkdown(
  member: TeamCvMemberEntry,
  isBlind: boolean
): string {
  const sections: string[] = [];
  if (member.bio_summary?.trim()) {
    sections.push(`## Profile\n${member.bio_summary.trim()}`);
  }
  const qualifications = getConfirmedTeamCvQualifications(member);
  if (qualifications.length > 0) {
    sections.push(`## ACES-Confirmed Qualifications\n${qualifications.map((item) => `- ${item}`).join('\n')}`);
  }
  const responsibilities = member.role_plan?.responsibilities || [];
  if (responsibilities.length > 0) {
    sections.push(`## Proposed Responsibilities\n${responsibilities.map((item) => `- ${item}`).join('\n')}`);
  }
  if (member.languages.length > 0) {
    sections.push(
      `## Language Skills\n${member.languages
        .map((l) => `- **${l.language}:** ${l.proficiency}${l.verified ? ' (Verified)' : ''}`)
        .join('\n')}`
    );
  }
  if (member.selected_highlights.length > 0) {
    const blocks = member.selected_highlights.map((h) => {
      const heading = `### ${h.role_title}${h.company_name ? ` — ${h.company_name}` : ''}${
        h.date_range ? ` (${h.date_range})` : ''
      }`;
      const bullets = h.bullets.map((b) => `- ${b}`).join('\n');
      return `${heading}\n${bullets}`;
    });
    sections.push(`## Relevant Experience\n${blocks.join('\n\n')}`);
  }
  if (member.skills.length > 0 || member.tools.length > 0) {
    const lines: string[] = [];
    if (member.skills.length > 0) lines.push(`- **Skills:** ${member.skills.join(', ')}`);
    if (member.tools.length > 0) lines.push(`- **Tools:** ${member.tools.join(', ')}`);
    sections.push(`## Core Capabilities & Tools\n${lines.join('\n')}`);
  }
  if ((member.education_summary || member.credentials) && !isBlind) {
    const lines = [member.credentials, member.education_summary]
      .filter(Boolean)
      .map((x) => `- ${x}`);
    sections.push(`## Education & Credentials\n${lines.join('\n')}`);
  } else if (member.education_summary) {
    sections.push(`## Education & Credentials\n- ${member.education_summary}`);
  }
  return sections.join('\n\n');
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can export Team CV Bundle ZIPs.', 403);
  }

  try {
    const { id } = await context.params;
    const teamCv = await db.findTeamCvById(id);
    if (!teamCv) return jsonError('Team CV packet not found.', 404);

    const acesProfile = await db.getAcesProfile();
    const isBlind = Boolean(teamCv.anonymized || teamCv.format === 'blind_roster');
    const orgContactLine =
      teamCv.include_contact_details && !isBlind
        ? [acesProfile.contact_email, acesProfile.website, acesProfile.hq_location]
            .filter(Boolean)
            .join('  |  ')
        : '';

    const teamPdfBytes = buildTeamCvPdfBytes({
      title: teamCv.title,
      projectName: teamCv.project_name,
      clientName: teamCv.client_name,
      submissionHeader: teamCv.submission_header,
      anonymized: isBlind,
      contactLine: orgContactLine,
      teamCvMarkdown: teamCv.team_cv_markdown,
      coverageSummary: teamCv.coverage_summary,
      designTemplate: teamCv.design_template,
      customFilename: teamCv.filename,
    });

    const entries: Array<{ name: string; data: Uint8Array }> = [
      {
        name: `00_${(teamCv.filename || 'ACES_Team_CV.pdf').replace(/[^a-zA-Z0-9._-]+/g, '_')}`,
        data: teamPdfBytes,
      },
    ];

    const usedNames = new Set<string>([entries[0].name.toLowerCase()]);

    for (let idx = 0; idx < teamCv.members.length; idx++) {
      const m = teamCv.members[idx];
      const memberDisplay = isBlind ? `Resource ${m.resource_code}` : m.display_name;
      const rawSlug = isBlind
        ? `ACES-${m.resource_code}-CV`
        : `${m.display_name.replace(/[^a-zA-Z0-9]+/g, '_')}_CV`;
      let memberFilename = `${String(idx + 1).padStart(2, '0')}_${rawSlug}.pdf`;
      if (usedNames.has(memberFilename.toLowerCase())) {
        memberFilename = memberFilename.replace(/\.pdf$/i, `_${idx + 1}.pdf`);
      }
      usedNames.add(memberFilename.toLowerCase());

      const indBytes = buildResumePdfBytes({
        fullName: memberDisplay,
        headline: `${m.proposed_title} (${m.pod_role})`,
        targetRoleLabel: `${m.proposed_title} — ${teamCv.project_name}`,
        email: !isBlind && teamCv.include_contact_details ? m.visible_contact?.email : undefined,
        phone: !isBlind && teamCv.include_contact_details ? m.visible_contact?.phone : undefined,
        location: !isBlind && teamCv.include_contact_details ? m.visible_contact?.location : undefined,
        linkedinUrl:
          !isBlind && teamCv.include_contact_details ? m.visible_contact?.linkedin_url : undefined,
        portfolioUrl:
          !isBlind && teamCv.include_contact_details ? m.visible_contact?.portfolio_url : undefined,
        projectLabel: teamCv.project_name,
        resumeMarkdown: buildIndividualMemberMarkdown(m, isBlind),
        designTemplate: teamCv.design_template,
        customFilename: memberFilename,
        submissionHeader: teamCv.submission_header,
        compactOnePage: true,
      });

      entries.push({ name: memberFilename, data: indBytes });
    }

    const zipBytes = buildZipBytes(entries);
    const bundleSlug = (teamCv.title || 'ACES_Team_Bundle')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);

    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${bundleSlug || 'ACES_Team'}_Bundle_v${teamCv.version}.zip"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build Team Bundle ZIP.';
    return jsonError(message, 500);
  }
}
