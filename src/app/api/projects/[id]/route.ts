import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import type { ProjectLanguageRequirement, ResumeProject } from '@/lib/types';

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

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const project = await db.findResumeProjectById(id);
    if (!project) return jsonError('Project not found.', 404);
    return jsonOk({ project });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to fetch project.';
    return jsonError(message, 500);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can update projects.', 403);
  }

  try {
    const { id } = await context.params;
    const existing = await db.findResumeProjectById(id);
    if (!existing) return jsonError('Project not found.', 404);

    const body = (await req.json()) as Partial<ResumeProject> & {
      responsibilities?: unknown;
      required_skills?: unknown;
      preferred_skills?: unknown;
      required_tools?: unknown;
      relevant_qualifications?: unknown;
      required_languages?: unknown;
    };

    const patch: Partial<ResumeProject> = {};
    if (body.name !== undefined) {
      const cleanName = body.name.trim();
      if (!cleanName) return jsonError('Project name cannot be empty.', 400);
      patch.name = cleanName;
    }
    if (body.project_category !== undefined) patch.project_category = body.project_category;
    if (body.target_role !== undefined) {
      const tr = body.target_role.trim();
      if (!tr) return jsonError('Target role cannot be empty.', 400);
      patch.target_role = tr;
    }
    if (body.client_company_id !== undefined) patch.client_company_id = body.client_company_id;
    if (body.partner_id !== undefined) patch.partner_id = body.partner_id;
    if (body.client_name !== undefined) patch.client_name = body.client_name.trim();
    if (body.status !== undefined) patch.status = body.status;
    if (body.description !== undefined) patch.description = body.description;
    if (body.responsibilities !== undefined) patch.responsibilities = cleanList(body.responsibilities);
    if (body.required_skills !== undefined) patch.required_skills = cleanList(body.required_skills);
    if (body.preferred_skills !== undefined) patch.preferred_skills = cleanList(body.preferred_skills);
    if (body.required_tools !== undefined) patch.required_tools = cleanList(body.required_tools);
    if (body.relevant_qualifications !== undefined) {
      patch.relevant_qualifications = cleanList(body.relevant_qualifications);
    }
    if (body.required_languages !== undefined) {
      patch.required_languages = cleanLanguages(body.required_languages);
    }
    if (body.allow_transferable !== undefined) {
      patch.allow_transferable = Boolean(body.allow_transferable);
    }
    if (Array.isArray(body.assigned_employee_ids)) {
      patch.assigned_employee_ids = body.assigned_employee_ids.filter(Boolean);
    }

    const project = await db.updateResumeProject(id, patch);
    return jsonOk({ project });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update project.';
    return jsonError(message, 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can delete projects.', 403);
  }

  try {
    const { id } = await context.params;
    await db.deleteResumeProject(id);
    return jsonOk({ deleted: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete project.';
    return jsonError(message, 500);
  }
}
