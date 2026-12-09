import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { buildGroundedProjectResumePreview } from '@/lib/project-resume-engine';
import { buildResumePdfBytes } from '@/lib/resume-pdf';
import type {
  ProjectResumeDraftPreview,
  ProjectResumeRecord,
  ResumeBatchRun,
  ResumeBatchRunItem,
  ResumeDesignTemplate,
  ResumeExperienceVariant,
} from '@/lib/types';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can run batch resume generation.', 403);
  }

  try {
    const { id } = await context.params;
    const project = await db.findResumeProjectById(id);
    if (!project) return jsonError('Project not found.', 404);

    const body = (await req.json()) as {
      drafts?: Array<Partial<ProjectResumeDraftPreview> & { employee_id: string }>;
      employee_ids?: string[];
      randomize_design?: boolean;
      randomize_experience?: boolean;
      default_design?: ResumeDesignTemplate;
      default_variant?: ResumeExperienceVariant;
      seed?: number;
      retry_batch_id?: string;
    };

    const allEmployees = await db.listEmployees();
    const empMap = new Map(allEmployees.map((e) => [e.id, e]));
    const seed = typeof body.seed === 'number' && Number.isFinite(body.seed) ? body.seed : Date.now();

    let existingBatch: ResumeBatchRun | null = null;
    if (body.retry_batch_id) {
      const batches = await db.listResumeBatchRuns(project.id);
      existingBatch = batches.find((b) => b.id === body.retry_batch_id) || null;
      if (!existingBatch) {
        return jsonError('Target batch run for retry was not found.', 404);
      }
    }

    const inputDrafts: Array<Partial<ProjectResumeDraftPreview> & { employee_id: string }> =
      Array.isArray(body.drafts) && body.drafts.length > 0
        ? body.drafts.filter((d) => d && d.employee_id)
        : existingBatch
          ? existingBatch.items
              .filter((item) => item.status === 'failed')
              .map((item) => ({ employee_id: item.employee_id }))
          : (Array.isArray(body.employee_ids) ? body.employee_ids : [])
              .filter(Boolean)
              .map((employee_id) => ({ employee_id }));

    if (inputDrafts.length === 0) {
      return jsonError('No employees or failed items selected for batch generation.', 400);
    }

    const batchIdPlaceholder = existingBatch?.id || crypto.randomUUID();
    const batchItems: ResumeBatchRunItem[] = [];
    const createdResumes: ProjectResumeRecord[] = [];
    const succeededEmpIds: string[] = [];

    for (let idx = 0; idx < inputDrafts.length; idx++) {
      const draftInput = inputDrafts[idx];
      const empId = draftInput.employee_id;
      const emp = empMap.get(empId);

      if (!emp) {
        batchItems.push({
          employee_id: empId,
          employee_name: draftInput.employee_name || 'Unknown Employee',
          status: 'failed',
          error: `Employee record (${empId}) not found.`,
        });
        continue;
      }

      const basePreview = buildGroundedProjectResumePreview(emp, project, {
        employeeIndex: idx,
        seed,
        randomizeDesign: Boolean(body.randomize_design),
        randomizeExperience: Boolean(body.randomize_experience),
        defaultDesign: body.default_design,
        defaultVariant: body.default_variant,
      });

      const designTemplate = draftInput.design_template || basePreview.design_template;
      const experienceVariant = draftInput.experience_variant || basePreview.experience_variant;
      const targetRoleLabel = (draftInput.target_role_label ?? basePreview.target_role_label).trim();
      const headline = (draftInput.headline ?? basePreview.headline).trim();
      const tailoredSummary = (draftInput.tailored_summary ?? basePreview.tailored_summary).trim();
      const resumeMarkdown = (draftInput.resume_markdown ?? basePreview.resume_markdown).trim();
      const filename = (draftInput.filename || basePreview.filename).trim();

      if (!basePreview.ready_to_generate || !resumeMarkdown) {
        batchItems.push({
          employee_id: emp.id,
          employee_name: emp.full_name,
          status: 'failed',
          design_template: designTemplate,
          experience_variant: experienceVariant,
          error:
            basePreview.error ||
            'Cannot generate empty resume. Update employee master profile with confirmed experience or skills first.',
        });
        continue;
      }

      try {
        const pdfBytes = buildResumePdfBytes({
          fullName: basePreview.preferred_resume_name,
          headline,
          targetRoleLabel,
          email: basePreview.visible_contact.email,
          phone: basePreview.visible_contact.phone,
          location: basePreview.visible_contact.location,
          linkedinUrl: basePreview.visible_contact.linkedin_url,
          portfolioUrl: basePreview.visible_contact.portfolio_url,
          projectLabel: project.name,
          resumeMarkdown,
          designTemplate,
          customFilename: filename,
        });

        if (!pdfBytes || pdfBytes.length < 100) {
          throw new Error('Generated PDF bytes were empty.');
        }

        const version = await db.getNextProjectResumeVersion(emp.id, project.id);
        const created = await db.createProjectResume({
          batch_id: batchIdPlaceholder,
          project_id: project.id,
          project_name: project.name,
          project_category: project.project_category,
          target_role: project.target_role,
          target_role_label: targetRoleLabel,
          employee_id: emp.id,
          employee_name: emp.full_name,
          preferred_resume_name: basePreview.preferred_resume_name,
          employee_email: emp.email,
          version,
          status: 'finalized',
          filename,
          design_template: designTemplate,
          experience_variant: experienceVariant,
          match_type: basePreview.match_type,
          match_score: basePreview.match_score,
          headline,
          tailored_summary: tailoredSummary,
          resume_markdown: resumeMarkdown,
          visible_contact: basePreview.visible_contact,
          selected_experience_ids: basePreview.selected_experiences.map((e) => e.id),
          highlighted_skills: basePreview.highlighted_skills,
          highlighted_tools: basePreview.highlighted_tools,
          highlighted_languages: basePreview.highlighted_languages,
          missing_details: basePreview.missing_details,
          source_profile_updated_at: emp.profile_updated_at,
          source_project_updated_at: project.requirements_updated_at,
          generated_by: user.id,
          generated_by_name: user.full_name,
        });

        createdResumes.push(created);
        succeededEmpIds.push(emp.id);
        batchItems.push({
          employee_id: emp.id,
          employee_name: emp.full_name,
          status: 'succeeded',
          resume_id: created.id,
          version: created.version,
          filename: created.filename,
          design_template: created.design_template,
          experience_variant: created.experience_variant,
        });
      } catch (err) {
        batchItems.push({
          employee_id: emp.id,
          employee_name: emp.full_name,
          status: 'failed',
          design_template: designTemplate,
          experience_variant: experienceVariant,
          error: err instanceof Error ? err.message : 'PDF generation failed.',
        });
      }
    }

    // Keep project assigned_employee_ids updated with succeeded employees cleanly
    let latestProject = project;
    if (succeededEmpIds.length > 0) {
      const mergedAssigned = Array.from(
        new Set([...(project.assigned_employee_ids || []), ...succeededEmpIds])
      );
      if (mergedAssigned.length !== (project.assigned_employee_ids || []).length) {
        latestProject = await db.updateResumeProject(project.id, {
          assigned_employee_ids: mergedAssigned,
        });
      }
    }

    let batchRun: ResumeBatchRun;
    if (existingBatch) {
      const retriedMap = new Map(batchItems.map((i) => [i.employee_id, i]));
      const mergedItems = existingBatch.items.map((orig) => retriedMap.get(orig.employee_id) || orig);
      for (const item of batchItems) {
        if (!existingBatch.items.some((o) => o.employee_id === item.employee_id)) {
          mergedItems.push(item);
        }
      }
      batchRun = await db.updateResumeBatchRun(existingBatch.id, {
        total_count: mergedItems.length,
        succeeded_count: mergedItems.filter((i) => i.status === 'succeeded').length,
        failed_count: mergedItems.filter((i) => i.status === 'failed').length,
        items: mergedItems,
      });
    } else {
      batchRun = await db.createResumeBatchRun({
        project_id: project.id,
        project_name: project.name,
        randomize_design: Boolean(body.randomize_design),
        randomize_experience: Boolean(body.randomize_experience),
        total_count: batchItems.length,
        succeeded_count: batchItems.filter((i) => i.status === 'succeeded').length,
        failed_count: batchItems.filter((i) => i.status === 'failed').length,
        items: batchItems,
        created_by: user.id,
        created_by_name: user.full_name,
      });
    }

    return jsonOk({ batchRun, createdResumes, project: latestProject });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch resume generation failed.';
    return jsonError(message, 500);
  }
}
