import { NextRequest } from 'next/server';
import { jsonError, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { buildResumePdfBytes } from '@/lib/resume-pdf';
import type { ProjectResumeDraftPreview, ProjectResumeRecord } from '@/lib/types';
import { buildZipBytes } from '@/lib/zip-builder';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can download batch resume ZIP archives.', 403);
  }

  try {
    const { id } = await context.params;
    const project = await db.findResumeProjectById(id);
    if (!project) return jsonError('Project not found.', 404);

    const url = new URL(req.url);
    const batchId = (url.searchParams.get('batchId') || '').trim();
    const resumeIdsParam = (url.searchParams.get('resumeIds') || '').trim();
    const requestedIds = resumeIdsParam
      ? new Set(resumeIdsParam.split(',').map((s) => s.trim()).filter(Boolean))
      : null;

    const projectResumes = await db.listProjectResumes({ projectId: project.id });

    let selected: ProjectResumeRecord[] = [];
    if (requestedIds && requestedIds.size > 0) {
      selected = projectResumes.filter((r) => requestedIds.has(r.id));
    } else if (batchId) {
      const batches = await db.listResumeBatchRuns(project.id);
      const batch = batches.find((b) => b.id === batchId);
      if (batch) {
        const succeededIds = new Set(
          batch.items.filter((i) => i.status === 'succeeded' && i.resume_id).map((i) => i.resume_id!)
        );
        selected = projectResumes.filter((r) => succeededIds.has(r.id) || r.batch_id === batchId);
      }
      if (selected.length === 0) {
        selected = projectResumes.filter((r) => r.batch_id === batchId);
      }
    }

    // Default: latest finalized resume per employee for this project
    if (selected.length === 0 && !requestedIds && !batchId) {
      const latestByEmp = new Map<string, ProjectResumeRecord>();
      for (const r of projectResumes) {
        const existing = latestByEmp.get(r.employee_id);
        if (!existing || r.version > existing.version) {
          latestByEmp.set(r.employee_id, r);
        }
      }
      selected = Array.from(latestByEmp.values());
    }

    if (selected.length === 0) {
      return jsonError('No finalized resumes found to package in ZIP.', 404);
    }

    const zipEntries = selected.map((r) => ({
      name: r.filename,
      data: buildResumePdfBytes({
        fullName: r.preferred_resume_name || r.employee_name,
        headline: r.headline,
        targetRoleLabel: r.target_role_label,
        email: r.visible_contact?.email,
        phone: r.visible_contact?.phone,
        location: r.visible_contact?.location,
        linkedinUrl: r.visible_contact?.linkedin_url,
        portfolioUrl: r.visible_contact?.portfolio_url,
        projectLabel: r.project_name,
        resumeMarkdown: r.resume_markdown,
        designTemplate: r.design_template,
        customFilename: r.filename,
        submissionHeader: r.submission_header,
        compactOnePage: r.one_page_strict,
      }),
    }));

    const zipBytes = buildZipBytes(zipEntries);
    const projSlug = project.name
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'ACES_Project';

    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${projSlug}_Resumes_Batch.zip"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build batch ZIP archive.';
    return jsonError(message, 500);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can download draft resume ZIP archives.', 403);
  }

  try {
    const { id } = await context.params;
    const project = await db.findResumeProjectById(id);
    if (!project) return jsonError('Project not found.', 404);

    const body = (await req.json()) as {
      drafts?: ProjectResumeDraftPreview[];
      archive_name?: string;
    };

    const eligibleDrafts = (Array.isArray(body.drafts) ? body.drafts : []).filter(
      (d) => d && !d.needs_review && d.ready_to_generate !== false && Boolean((d.resume_markdown || '').trim())
    );

    if (eligibleDrafts.length === 0) {
      return jsonError('No eligible non-flagged CV drafts supplied for ZIP packaging.', 400);
    }

    const usedNames = new Set<string>();
    const zipEntries = eligibleDrafts.map((d, idx) => {
      let fname = (d.filename || `ACES-${d.resource_id || d.employee_id || idx + 1}-CV.pdf`).trim();
      if (!fname.toLowerCase().endsWith('.pdf')) fname = `${fname}.pdf`;
      if (usedNames.has(fname.toLowerCase())) {
        fname = fname.replace(/\.pdf$/i, `-${idx + 1}.pdf`);
      }
      usedNames.add(fname.toLowerCase());

      return {
        name: fname,
        data: buildResumePdfBytes({
          fullName: d.preferred_resume_name || d.employee_name || 'Candidate',
          headline: d.headline,
          targetRoleLabel: d.target_role_label,
          email: d.visible_contact?.email,
          phone: d.visible_contact?.phone,
          location: d.visible_contact?.location,
          linkedinUrl: d.visible_contact?.linkedin_url,
          portfolioUrl: d.visible_contact?.portfolio_url,
          projectLabel: d.project_name || project.name,
          resumeMarkdown: d.resume_markdown,
          designTemplate: d.design_template,
          customFilename: fname,
          submissionHeader: d.submission_header,
          compactOnePage: d.one_page_strict,
        }),
      };
    });

    const zipBytes = buildZipBytes(zipEntries);
    const rawArchive = (body.archive_name || project.name || 'ACES_Prompt_Batch')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');

    return new Response(Buffer.from(zipBytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${rawArchive || 'ACES_Prompt_Batch'}_CVs.zip"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build draft ZIP archive.';
    return jsonError(message, 500);
  }
}
