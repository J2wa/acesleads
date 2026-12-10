import { NextRequest } from 'next/server';
import { jsonError, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { buildTeamCvPdfBytes } from '@/lib/team-cv-pdf';
import type { ResumeDesignTemplate } from '@/lib/types';

const ALLOWED_TEMPLATES = new Set<ResumeDesignTemplate>([
  'cobalt_executive',
  'slate_minimal',
  'editorial_serif',
  'emerald_modern',
  'charcoal_compact',
]);

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can export Team CV PDFs.', 403);
  }

  try {
    const { id } = await context.params;
    const teamCv = await db.findTeamCvById(id);
    if (!teamCv) return jsonError('Team CV packet not found.', 404);

    const url = new URL(req.url);
    const inlineParam = (url.searchParams.get('inline') || '').toLowerCase();
    const isInline = inlineParam === '1' || inlineParam === 'true';
    const tplParam = (url.searchParams.get('template') || '').trim() as ResumeDesignTemplate;
    const resolvedTemplate = ALLOWED_TEMPLATES.has(tplParam) ? tplParam : teamCv.design_template;

    const acesProfile = await db.getAcesProfile();
    const contactLine =
      teamCv.include_contact_details && !teamCv.anonymized
        ? [acesProfile.contact_email, acesProfile.website, acesProfile.hq_location]
            .filter(Boolean)
            .join('  |  ')
        : '';

    const pdfBytes = buildTeamCvPdfBytes({
      title: teamCv.title,
      projectName: teamCv.project_name,
      clientName: teamCv.client_name,
      submissionHeader: teamCv.submission_header,
      anonymized: teamCv.anonymized || teamCv.format === 'blind_roster',
      contactLine,
      teamCvMarkdown: teamCv.team_cv_markdown,
      coverageSummary: teamCv.coverage_summary,
      designTemplate: resolvedTemplate,
      customFilename: teamCv.filename,
    });

    const filename = (teamCv.filename || 'ACES_Team_CV.pdf').replace(/[^a-zA-Z0-9._-]+/g, '_');

    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${isInline ? 'inline' : 'attachment'}; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to render Team CV PDF.';
    return jsonError(message, 500);
  }
}
