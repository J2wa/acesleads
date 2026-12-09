import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  buildGroundedProjectResumePreview,
  polishProjectResumeDraftWithGemini,
} from '@/lib/project-resume-engine';
import type {
  ProjectResumeDraftPreview,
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
    return jsonError('Only admins or managers can preview batch resumes.', 403);
  }

  try {
    const { id } = await context.params;
    const project = await db.findResumeProjectById(id);
    if (!project) return jsonError('Project not found.', 404);

    const body = (await req.json()) as {
      employee_ids?: string[];
      randomize_design?: boolean;
      randomize_experience?: boolean;
      default_design?: ResumeDesignTemplate;
      default_variant?: ResumeExperienceVariant;
      seed?: number;
      use_ai_polish?: boolean;
    };

    const employeeIds = Array.isArray(body.employee_ids)
      ? Array.from(new Set(body.employee_ids.filter(Boolean)))
      : [];
    if (employeeIds.length === 0) {
      return jsonError('Select at least one employee to preview resumes.', 400);
    }

    const allEmployees = await db.listEmployees();
    const empMap = new Map(allEmployees.map((e) => [e.id, e]));
    const seed = typeof body.seed === 'number' && Number.isFinite(body.seed) ? body.seed : Date.now();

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

    return jsonOk({ project, previews, seed });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build batch resume previews.';
    return jsonError(message, 500);
  }
}
