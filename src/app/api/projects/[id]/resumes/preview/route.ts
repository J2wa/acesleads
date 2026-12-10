import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { buildPromptBatchPreviewForCandidate } from '@/lib/batch-prompt-server';
import {
  getResourceCode,
  parsePastedResourceRecords,
  parsePromptDirectives,
} from '@/lib/batch-prompt-utils';
import { db } from '@/lib/db';
import {
  buildGroundedProjectResumePreview,
  polishProjectResumeDraftWithGemini,
} from '@/lib/project-resume-engine';
import type {
  BatchResumeMode,
  EmployeeRecord,
  ProjectResumeDraftPreview,
  ResumeDesignTemplate,
  ResumeExperienceVariant,
} from '@/lib/types';

export const maxDuration = 60;

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function runWorker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return results;
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can preview batch resumes.', 403);
  }

  try {
    const { id } = await context.params;
    const project = await db.findResumeProjectById(id);
    if (!project) return jsonError('Project not found.', 404);

    const body = (await req.json()) as {
      mode?: BatchResumeMode;
      employee_ids?: string[];
      randomize_design?: boolean;
      randomize_experience?: boolean;
      default_design?: ResumeDesignTemplate;
      default_variant?: ResumeExperienceVariant;
      seed?: number;
      use_ai_polish?: boolean;
      custom_prompt?: string;
      assignment_label?: string;
      submission_header?: string;
      company_pool?: string[];
      filename_pattern?: string;
      one_page_strict?: boolean;
      pasted_resources_text?: string;
      use_gemini?: boolean;
    };

    const mode: BatchResumeMode = body.mode === 'prompt' ? 'prompt' : 'project';
    const seed = typeof body.seed === 'number' && Number.isFinite(body.seed) ? body.seed : Date.now();
    const allEmployees = await db.listEmployees();
    const empMap = new Map(allEmployees.map((e) => [e.id, e]));

    // ==================== PROMPT MODE PREVIEW PIPELINE ====================
    if (mode === 'prompt') {
      const customPrompt = (body.custom_prompt || '').trim();
      if (!customPrompt) {
        return jsonError('Enter or select a master prompt to run Prompt Mode.', 400);
      }

      const employeeIds = Array.isArray(body.employee_ids)
        ? Array.from(new Set(body.employee_ids.filter(Boolean)))
        : [];
      const adhocRecords = parsePastedResourceRecords(body.pasted_resources_text || '');

      if (employeeIds.length === 0 && adhocRecords.length === 0) {
        return jsonError(
          'Select at least one employee or paste verified resource records to run Prompt Mode.',
          400
        );
      }

      const directives = parsePromptDirectives(customPrompt);
      const assignmentLabel = (body.assignment_label ?? directives.assignment_label).trim();
      const submissionHeader =
        (body.submission_header ?? directives.submission_header ?? 'Submitted by ACES Intelligence').trim() ||
        'Submitted by ACES Intelligence';
      const companyPool =
        Array.isArray(body.company_pool) && body.company_pool.length > 0
          ? body.company_pool.map((c) => String(c).trim()).filter(Boolean)
          : directives.company_pool;
      const filenamePattern = (body.filename_pattern ?? directives.filename_pattern).trim();
      const onePageStrict = body.one_page_strict ?? (directives.one_page_strict || true);
      const useGemini = body.use_gemini !== false;
      const geminiConfig = useGemini ? await db.getEffectiveGeminiConfig() : null;

      interface PromptTarget {
        employee: EmployeeRecord | null;
        resourceId: string;
        empId: string;
        isAdhoc: boolean;
        rawPastedRecord?: string;
      }

      const targets: PromptTarget[] = [
        ...employeeIds.map((empId) => {
          const emp = empMap.get(empId) || null;
          return {
            employee: emp,
            resourceId: getResourceCode(empId),
            empId,
            isAdhoc: false,
          };
        }),
        ...adhocRecords.map((rec) => ({
          employee: rec.employee,
          resourceId: rec.resourceId,
          empId: rec.employee.id,
          isAdhoc: true,
          rawPastedRecord: rec.rawBlock,
        })),
      ];

      const previews = await mapWithConcurrency(targets, 3, async (target, idx) => {
        if (!target.employee) {
          const missingGap = `Employee record (${target.empId}) not found in ACES Leads.`;
          const missingDraft: ProjectResumeDraftPreview = {
            employee_id: target.empId,
            employee_name: 'Missing Employee',
            preferred_resume_name: 'Missing Employee',
            employee_email: '',
            project_id: project.id,
            project_name: assignmentLabel || project.name,
            filename: `Unknown_${target.resourceId}_CV.pdf`,
            target_role_label: assignmentLabel || project.target_role,
            match_type: 'transferable',
            match_score: 0,
            design_template: body.default_design || 'cobalt_executive',
            experience_variant: 'transferable_specialist',
            headline: submissionHeader,
            tailored_summary: '',
            resume_markdown: '',
            visible_contact: {},
            selected_experiences: [],
            omitted_experiences: [],
            highlighted_skills: [],
            highlighted_tools: [],
            highlighted_languages: [],
            missing_details: [
              {
                category: 'profile',
                item: 'Employee Record',
                severity: 'required',
                note: missingGap,
              },
            ],
            warnings: [missingGap],
            ready_to_generate: false,
            error: missingGap,
            resource_id: target.resourceId,
            is_adhoc: target.isAdhoc,
            prompt_mode: true,
            submission_header: submissionHeader,
            needs_review: true,
            needs_review_reason: missingGap,
            company_pool_matches: [],
            traceability_notes: [missingGap],
            generation_engine: 'deterministic_prompt',
            one_page_strict: onePageStrict,
          };
          return missingDraft;
        }

        return buildPromptBatchPreviewForCandidate(target.employee, project, {
          customPrompt,
          assignmentLabel,
          submissionHeader,
          companyPool,
          filenamePattern,
          onePageStrict,
          seed,
          employeeIndex: idx,
          randomizeDesign: Boolean(body.randomize_design),
          randomizeExperience: body.randomize_experience !== false,
          defaultDesign: body.default_design,
          useGemini,
          geminiApiKey: geminiConfig?.apiKey,
          geminiModel: geminiConfig?.model,
          resourceIdOverride: target.resourceId,
          isAdhoc: target.isAdhoc,
          rawPastedRecord: target.rawPastedRecord,
        });
      });

      const needs_review_items = previews
        .filter((p) => p.needs_review)
        .map((p) => ({
          employee_id: p.employee_id,
          resource_id: p.resource_id || getResourceCode(p.employee_id),
          employee_name: p.preferred_resume_name || p.employee_name,
          gap: p.needs_review_reason || p.error || 'Insufficient verified evidence for proposed assignment.',
        }));

      return jsonOk({
        project,
        previews,
        seed,
        mode: 'prompt',
        needs_review_items,
      });
    }

    // ==================== STANDARD PROJECT MODE PIPELINE ====================
    const employeeIds = Array.isArray(body.employee_ids)
      ? Array.from(new Set(body.employee_ids.filter(Boolean)))
      : [];
    if (employeeIds.length === 0) {
      return jsonError('Select at least one employee to preview resumes.', 400);
    }

    const geminiConfig = body.use_ai_polish ? await db.getEffectiveGeminiConfig() : null;

    const previews: ProjectResumeDraftPreview[] = [];
    for (let idx = 0; idx < employeeIds.length; idx++) {
      const empId = employeeIds[idx];
      const emp = empMap.get(empId);
      if (!emp) {
        previews.push({
          employee_id: empId,
          employee_name: 'Missing Employee',
          preferred_resume_name: 'Missing Employee',
          employee_email: '',
          project_id: project.id,
          project_name: project.name,
          filename: `Unknown_${empId}_Resume.pdf`,
          target_role_label: `Target Project Role: ${project.target_role}`,
          match_type: 'transferable',
          match_score: 0,
          design_template: body.default_design || 'cobalt_executive',
          experience_variant: body.default_variant || 'relevance_classic',
          headline: '',
          tailored_summary: '',
          resume_markdown: '',
          visible_contact: {},
          selected_experiences: [],
          omitted_experiences: [],
          highlighted_skills: [],
          highlighted_tools: [],
          highlighted_languages: [],
          missing_details: [
            {
              category: 'profile',
              item: 'Employee Record',
              severity: 'required',
              note: 'Employee record not found.',
            },
          ],
          warnings: [],
          ready_to_generate: false,
          error: 'Employee record not found.',
        });
        continue;
      }

      let preview = buildGroundedProjectResumePreview(emp, project, {
        employeeIndex: idx,
        seed,
        randomizeDesign: Boolean(body.randomize_design),
        randomizeExperience: Boolean(body.randomize_experience),
        defaultDesign: body.default_design,
        defaultVariant: body.default_variant,
      });

      if (body.use_ai_polish && geminiConfig?.apiKey && preview.ready_to_generate) {
        preview = await polishProjectResumeDraftWithGemini(
          geminiConfig.apiKey,
          geminiConfig.model,
          preview,
          emp,
          project
        );
      }
      previews.push(preview);
    }

    return jsonOk({ project, previews, seed, mode: 'project' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build batch resume previews.';
    return jsonError(message, 500);
  }
}
