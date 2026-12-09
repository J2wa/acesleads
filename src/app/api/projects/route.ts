import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import { ACES_PROJECT_PRESET_MAP } from '@/lib/project-resume-engine';
import type { AcesProjectCategory, ProjectLanguageRequirement, ResumeProject } from '@/lib/types';

function cleanList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x ?? '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function cleanLanguages(raw: unknown): ProjectLanguageRequirement[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectLanguageRequirement[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as { language?: unknown; min_proficiency?: unknown };
    const lang = String(rec.language ?? '').trim();
    if (!lang) continue;
    out.push({
      language: lang,
      min_proficiency: String(rec.min_proficiency ?? 'Fluent (C2)').trim() || 'Fluent (C2)',
    });
  }
  return out;
}

export async function GET() {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const projects = await db.listResumeProjects();
    return jsonOk({ projects });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load projects.';
    return jsonError(message, 500);
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can create projects.', 403);
  }

  try {
    const body = (await req.json()) as Partial<ResumeProject> & {
      responsibilities?: unknown;
      required_skills?: unknown;
      preferred_skills?: unknown;
      required_tools?: unknown;
      relevant_qualifications?: unknown;
      required_languages?: unknown;
    };

    const name = (body.name || '').trim();
    if (!name) {
      return jsonError('Project name is required.', 400);
    }

    const category: AcesProjectCategory =
      body.project_category && body.project_category in ACES_PROJECT_PRESET_MAP
        ? body.project_category
        : 'custom';
    const preset = ACES_PROJECT_PRESET_MAP[category];

    const targetRole = (body.target_role || '').trim() || preset.default_target_role;

    const project = await db.createResumeProject({
      name,
      project_category: category,
      target_role: targetRole,
      client_company_id: body.client_company_id ?? null,
      partner_id: body.partner_id ?? null,
      client_name: (body.client_name || '').trim(),
      status: body.status || 'active',
      description: (body.description ?? preset.description).trim(),
      responsibilities:
        body.responsibilities !== undefined
          ? cleanList(body.responsibilities)
          : preset.default_responsibilities,
      required_skills:
        body.required_skills !== undefined
          ? cleanList(body.required_skills)
          : preset.default_required_skills,
      preferred_skills: cleanList(body.preferred_skills),
      required_languages: cleanLanguages(body.required_languages),
      required_tools:
        body.required_tools !== undefined
          ? cleanList(body.required_tools)
          : preset.default_required_tools,
      relevant_qualifications:
        body.relevant_qualifications !== undefined
          ? cleanList(body.relevant_qualifications)
          : preset.default_qualifications,
      allow_transferable: body.allow_transferable !== false,
      assigned_employee_ids: Array.isArray(body.assigned_employee_ids)
        ? body.assigned_employee_ids.filter(Boolean)
        : [],
      created_by: user.id,
    });

    return jsonOk({ project }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create project.';
    return jsonError(message, 500);
  }
}
