import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import {
  normalizeAvailability,
  parseExperienceYears,
  parseSkillsList,
} from '@/lib/employee-csv';
import type { EmployeeRecord, TailoredResumeVersion } from '@/lib/types';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const employee = await db.findEmployeeById(id);
    if (!employee) {
      return jsonError('Employee not found.', 404);
    }
    return jsonOk({ employee });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load employee.';
    return jsonError(message, 500);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const existing = await db.findEmployeeById(id);
    if (!existing) {
      return jsonError('Employee not found.', 404);
    }

    const body = (await req.json()) as Partial<
      Omit<EmployeeRecord, 'skills' | 'experience_years'>
    > & {
      skills?: string[] | string;
      experience_years?: number | string | null;
      add_tailored_version?: Omit<TailoredResumeVersion, 'id' | 'created_at'> & {
        id?: string;
        created_at?: string;
      };
      delete_tailored_version_id?: string;
    };

    const patch: Partial<EmployeeRecord> = {};

    if (body.full_name !== undefined) {
      const cleanName = body.full_name.trim();
      if (!cleanName) return jsonError('Employee full name cannot be empty.', 400);
      patch.full_name = cleanName;
    }

    if (body.email !== undefined) {
      const cleanEmail = normalizeEmail(body.email);
      if (cleanEmail && cleanEmail !== normalizeEmail(existing.email)) {
        const dup = await db.findEmployeeByEmail(cleanEmail);
        if (dup && dup.id !== id) {
          return jsonError(
            `Duplicate employee email: ${cleanEmail} belongs to "${dup.full_name}".`,
            409
          );
        }
      }
      patch.email = cleanEmail;
    }

    if (body.domain !== undefined) patch.domain = body.domain.trim();
    if (body.role_title !== undefined) patch.role_title = body.role_title.trim();
    if (body.skills !== undefined) patch.skills = parseSkillsList(body.skills);
    if (body.credentials !== undefined) patch.credentials = body.credentials.trim();
    if (body.experience_years !== undefined) {
      patch.experience_years = parseExperienceYears(body.experience_years);
    }
    if (body.location !== undefined) patch.location = body.location.trim();
    if (body.availability !== undefined) {
      patch.availability = normalizeAvailability(body.availability);
    }
    if (body.hourly_rate !== undefined) patch.hourly_rate = body.hourly_rate.trim();
    if (body.phone !== undefined) patch.phone = body.phone.trim();
    if (body.linkedin_url !== undefined) patch.linkedin_url = body.linkedin_url.trim();
    if (body.portfolio_url !== undefined) patch.portfolio_url = body.portfolio_url.trim();
    if (body.resume_text !== undefined) patch.resume_text = body.resume_text;
    if (body.resume_filename !== undefined) patch.resume_filename = body.resume_filename.trim();
    if (body.resume_url !== undefined) patch.resume_url = body.resume_url.trim();
    if (body.notes !== undefined) patch.notes = body.notes;

    let nextVersions = Array.isArray(body.tailored_resumes)
      ? (body.tailored_resumes as TailoredResumeVersion[])
      : [...existing.tailored_resumes];

    if (body.add_tailored_version) {
      const v = body.add_tailored_version;
      const versionItem: TailoredResumeVersion = {
        id: v.id || crypto.randomUUID(),
        project_title: (v.project_title || 'Tailored Resume').trim(),
        company_id: v.company_id ?? null,
        company_name: v.company_name || '',
        job_description: v.job_description || '',
        custom_prompt: v.custom_prompt || '',
        tailoring_mode: v.tailoring_mode || 'focused',
        result: v.result,
        created_by: v.created_by ?? user.id,
        created_by_name: v.created_by_name || user.full_name,
        created_at: v.created_at || new Date().toISOString(),
      };
      nextVersions = [
        versionItem,
        ...nextVersions.filter((item) => item.id !== versionItem.id),
      ].slice(0, 25);
      patch.tailored_resumes = nextVersions;
    }

    if (body.delete_tailored_version_id) {
      nextVersions = nextVersions.filter((v) => v.id !== body.delete_tailored_version_id);
      patch.tailored_resumes = nextVersions;
    } else if (body.tailored_resumes !== undefined && !body.add_tailored_version) {
      patch.tailored_resumes = nextVersions;
    }

    const employee = await db.updateEmployee(id, patch);
    return jsonOk({ employee });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update employee.';
    return jsonError(message, 500);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const existing = await db.findEmployeeById(id);
    if (!existing) {
      return jsonError('Employee not found.', 404);
    }
    await db.deleteEmployee(id);
    return jsonOk({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete employee.';
    return jsonError(message, 500);
  }
}
