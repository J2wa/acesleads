import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { getBatchResumeContent, getResourceCode } from '@/lib/batch-prompt-utils';
import { db } from '@/lib/db';
import {
  buildGroundedProjectResumePreview,
  resolveVisibleContact,
} from '@/lib/project-resume-engine';
import { buildResumePdfBytes } from '@/lib/resume-pdf';
import type {
  BatchResumeMode,
  ProjectResumeDraftPreview,
  ProjectResumeRecord,
  ResumeBatchRun,
  ResumeBatchRunItem,
  ResumeDesignTemplate,
  ResumeExperienceVariant,
} from '@/lib/types';

export const maxDuration = 60;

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
      mode?: BatchResumeMode;
      prompt_excerpt?: string;
      one_page_strict?: boolean;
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

    const detectedPromptMode =
      body.mode === 'prompt' || inputDrafts.some((d) => Boolean(d.prompt_mode));
    const batchMode: BatchResumeMode = detectedPromptMode ? 'prompt' : 'project';
    const promptExcerpt = body.prompt_excerpt ? body.prompt_excerpt.slice(0, 500) : undefined;

    const batchIdPlaceholder = existingBatch?.id || crypto.randomUUID();
    const batchItems: ResumeBatchRunItem[] = [];
    const createdResumes: ProjectResumeRecord[] = [];
    const succeededEmpIds: string[] = [];
    const needsReviewItems: Array<{
      employee_id: string;
      resource_id: string;
      employee_name: string;
      gap: string;
    }> = [];

    for (let idx = 0; idx < inputDrafts.length; idx++) {
      const draftInput = inputDrafts[idx];
      const empId = draftInput.employee_id;
      const isPromptDraft = batchMode === 'prompt' || Boolean(draftInput.prompt_mode);
      const resourceId = draftInput.resource_id || getResourceCode(empId);

      // Flagged "Needs review" records are excluded from client PDFs & logged separately
      if (draftInput.needs_review) {
        const gap =
          draftInput.needs_review_reason ||
          draftInput.error ||
          'Insufficient documented evidence for proposed role.';
        needsReviewItems.push({
          employee_id: empId,
          resource_id: resourceId,
          employee_name: draftInput.preferred_resume_name || draftInput.employee_name || 'Candidate',
          gap,
        });
        batchItems.push({
          employee_id: empId,
          employee_name: draftInput.preferred_resume_name || draftInput.employee_name || 'Candidate',
          status: 'failed',
          design_template: draftInput.design_template,
          experience_variant: draftInput.experience_variant,
          error: `Needs review (${resourceId}): ${gap}`,
        });
        continue;
      }

      // Ad-hoc pasted records are not saved as DB employee records (client uses instant ZIP / Markdown export)
      if (draftInput.is_adhoc) {
        batchItems.push({
          employee_id: empId,
          employee_name: draftInput.preferred_resume_name || draftInput.employee_name || 'Pasted Resource',
          status: 'failed',
          filename: draftInput.filename,
          design_template: draftInput.design_template,
          experience_variant: draftInput.experience_variant,
          error:
            'Pasted resource record is not linked to a saved DB employee profile; export via Instant ZIP or Copy Markdown.',
        });
        continue;
      }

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
      const tailoredSummary = (draftInput.tailored_summary ?? basePreview.tailored_summary).trim();
      const { headline, resumeMarkdown } = getBatchResumeContent({
        headline: (draftInput.headline ?? basePreview.headline).trim(),
        resume_markdown: (draftInput.resume_markdown ?? basePreview.resume_markdown).trim(),
        prompt_mode: isPromptDraft,
        submission_header: draftInput.submission_header,
      });
      const filename = (draftInput.filename || basePreview.filename).trim();
      const onePageStrict = draftInput.one_page_strict ?? body.one_page_strict ?? false;
      const visibleContact = draftInput.visible_contact || resolveVisibleContact(emp);
      const preferredName =
        (draftInput.preferred_resume_name || basePreview.preferred_resume_name || emp.full_name).trim();
      const projectLabel = (draftInput.project_name || project.name).trim();

      const canFinalize = isPromptDraft
        ? draftInput.ready_to_generate !== false && Boolean(resumeMarkdown)
        : basePreview.ready_to_generate && Boolean(resumeMarkdown);

      if (!canFinalize) {
        batchItems.push({
          employee_id: emp.id,
          employee_name: emp.full_name,
          status: 'failed',
          design_template: designTemplate,
          experience_variant: experienceVariant,
          error:
            draftInput.error ||
            basePreview.error ||
            'Cannot generate empty resume. Update employee master profile with confirmed experience or skills first.',
        });
        continue;
      }

      try {
        const pdfBytes = buildResumePdfBytes({
          fullName: preferredName,
          headline,
          targetRoleLabel,
          email: visibleContact.email,
          phone: visibleContact.phone,
          location: visibleContact.location,
          linkedinUrl: visibleContact.linkedin_url,
          portfolioUrl: visibleContact.portfolio_url,
          projectLabel,
          resumeMarkdown,
          designTemplate,
          customFilename: filename,
          compactOnePage: onePageStrict,
        });

        if (!pdfBytes || pdfBytes.length < 100) {
          throw new Error('Generated PDF bytes were empty.');
        }

        const version = await db.getNextProjectResumeVersion(emp.id, project.id);
        const created = await db.createProjectResume({
          batch_id: batchIdPlaceholder,
          project_id: project.id,
          project_name: projectLabel,
          project_category: project.project_category,
          target_role: project.target_role,
          target_role_label: targetRoleLabel,
          employee_id: emp.id,
          employee_name: emp.full_name,
          preferred_resume_name: preferredName,
          employee_email: emp.email,
          version,
          status: 'finalized',
          filename,
          design_template: designTemplate,
          experience_variant: experienceVariant,
          match_type: draftInput.match_type || basePreview.match_type,
          match_score:
            typeof draftInput.match_score === 'number'
              ? draftInput.match_score
              : basePreview.match_score,
          headline,
          tailored_summary: tailoredSummary,
          resume_markdown: resumeMarkdown,
          visible_contact: visibleContact,
          selected_experience_ids:
            Array.isArray(draftInput.selected_experiences) && draftInput.selected_experiences.length > 0
              ? draftInput.selected_experiences.map((e) => e.id)
              : basePreview.selected_experiences.map((e) => e.id),
          highlighted_skills:
            Array.isArray(draftInput.highlighted_skills)
              ? draftInput.highlighted_skills
              : basePreview.highlighted_skills,
          highlighted_tools:
            Array.isArray(draftInput.highlighted_tools)
              ? draftInput.highlighted_tools
              : basePreview.highlighted_tools,
          highlighted_languages:
            Array.isArray(draftInput.highlighted_languages)
              ? draftInput.highlighted_languages
              : basePreview.highlighted_languages,
          missing_details:
            Array.isArray(draftInput.missing_details)
              ? draftInput.missing_details
              : basePreview.missing_details,
          source_profile_updated_at: emp.profile_updated_at,
          source_project_updated_at: project.requirements_updated_at,
          generated_by: user.id,
          generated_by_name: user.full_name,
          resource_id: resourceId,
          prompt_mode: isPromptDraft,
          prompt_excerpt: promptExcerpt,
          one_page_strict: onePageStrict,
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
        mode: existingBatch.mode || batchMode,
        prompt_excerpt: existingBatch.prompt_excerpt || promptExcerpt,
        needs_review_items: needsReviewItems.length > 0 ? needsReviewItems : existingBatch.needs_review_items,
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
        mode: batchMode,
        prompt_excerpt: promptExcerpt,
        needs_review_items: needsReviewItems.length > 0 ? needsReviewItems : undefined,
      });
    }

    return jsonOk({ batchRun, createdResumes, project: latestProject });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Batch resume generation failed.';
    return jsonError(message, 500);
  }
}
