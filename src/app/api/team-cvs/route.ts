import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { buildTeamCvFilename, computeTeamCoverageSummary } from '@/lib/team-cv-utils';
import type { TeamCvRecord } from '@/lib/types';

export async function GET() {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can view saved Team CV packets.', 403);
  }

  try {
    const teamCvs = await db.listTeamCvs();
    return jsonOk({ teamCvs });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Team CVs.';
    return jsonError(message, 500);
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can save Team CV packets.', 403);
  }

  try {
    const body = (await req.json()) as Partial<TeamCvRecord>;
    const title = (body.title || '').trim();
    const markdown = (body.team_cv_markdown || '').trim();
    if (!title || !markdown) {
      return jsonError('Team CV title and markdown content are required.', 400);
    }

    const existingAll = await db.listTeamCvs();
    const sameScope = existingAll.filter(
      (t) =>
        (body.project_id && t.project_id === body.project_id) ||
        t.title.toLowerCase() === title.toLowerCase()
    );
    const maxVersion = sameScope.reduce((m, t) => Math.max(m, t.version || 1), 0);
    const version = maxVersion + 1;

    const project = body.project_id ? await db.findResumeProjectById(body.project_id) : null;
    const members = Array.isArray(body.members) ? body.members : [];
    const coverageSummary = body.coverage_summary || computeTeamCoverageSummary(members, project);
    const anonymized = Boolean(body.anonymized || body.format === 'blind_roster');
    const filename =
      (body.filename || '').trim() ||
      buildTeamCvFilename(title, body.client_name, version);

    const teamCv = await db.createTeamCv({
      title,
      project_id: body.project_id || null,
      project_name: (body.project_name || project?.name || 'ACES Specialist Project').trim(),
      client_company_id: body.client_company_id || null,
      client_name: (body.client_name || '').trim() || undefined,
      submission_header: (body.submission_header || 'Submitted by ACES Intelligence').trim(),
      format: body.format || 'executive_pod',
      design_template: body.design_template || 'cobalt_executive',
      anonymized,
      include_aces_overview: body.include_aces_overview !== false,
      include_qa_methodology: body.include_qa_methodology !== false,
      include_contact_details: anonymized ? false : body.include_contact_details !== false,
      custom_prompt: (body.custom_prompt || '').trim(),
      job_brief: body.job_brief?.trim(),
      job_brief_analyzed: body.job_brief_analyzed,
      shared_qualifications_text: body.shared_qualifications_text?.trim(),
      executive_summary: (body.executive_summary || '').trim(),
      delivery_approach: (body.delivery_approach || '').trim(),
      team_cv_markdown: markdown,
      members,
      coverage_summary: coverageSummary,
      filename,
      version,
      generated_by: user.id,
      generated_by_name: user.full_name,
    });

    return jsonOk({ teamCv }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save Team CV packet.';
    return jsonError(message, 500);
  }
}
