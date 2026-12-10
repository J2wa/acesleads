import type { NextRequest } from 'next/server';
import { jsonError, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { buildResumePdfBytes } from '@/lib/resume-pdf';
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

  try {
    const { id } = await context.params;
    const resume = await db.findProjectResumeById(id);
    if (!resume) {
      return jsonError('Project resume not found.', 404);
    }

    if (!canManageProjects(user)) {
      const ownEmp = await db.findEmployeeForTeamMember(user);
      if (!ownEmp || ownEmp.id !== resume.employee_id || resume.status !== 'finalized') {
        return jsonError('Access denied: you may only download your own finalized resumes.', 403);
      }
    }

    const url = new URL(req.url);
    const inlineParam = (url.searchParams.get('inline') || '').toLowerCase();
    const dispParam = (url.searchParams.get('disposition') || '').toLowerCase();
    const isInline = inlineParam === '1' || inlineParam === 'true' || dispParam === 'inline';

    const templateParam = (url.searchParams.get('template') || '').trim() as ResumeDesignTemplate;
    const resolvedTemplate: ResumeDesignTemplate = ALLOWED_TEMPLATES.has(templateParam)
      ? templateParam
      : resume.design_template;

    const pdfBytes = buildResumePdfBytes({
      fullName: resume.preferred_resume_name || resume.employee_name,
      headline: resume.headline,
      targetRoleLabel: resume.target_role_label,
      email: resume.visible_contact?.email,
      phone: resume.visible_contact?.phone,
      location: resume.visible_contact?.location,
      linkedinUrl: resume.visible_contact?.linkedin_url,
      portfolioUrl: resume.visible_contact?.portfolio_url,
      projectLabel: resume.project_name,
      resumeMarkdown: resume.resume_markdown,
      designTemplate: resolvedTemplate,
      customFilename: resume.filename,
      submissionHeader: resume.submission_header,
      compactOnePage: resume.one_page_strict,
    });

    return new Response(Buffer.from(pdfBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `${isInline ? 'inline' : 'attachment'}; filename="${resume.filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to export project resume PDF.';
    return jsonError(message, 500);
  }
}
