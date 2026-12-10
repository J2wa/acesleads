import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import {
  looksLikeRawEmailHandle,
  parseEmailProfileInput,
} from '@/lib/email-profile';
import {
  normalizeAvailability,
  parseExperienceYears,
  parseSkillsList,
} from '@/lib/employee-csv';
import type {
  EmployeeCertification,
  EmployeeEducation,
  EmployeeLanguage,
  EmployeeRecord,
  EmployeeWorkExperience,
  ResumeContactVisibility,
  TailoredResumeVersion,
} from '@/lib/types';

function canAccessOrEditEmployee(
  user: { id: string; email: string; role: 'admin' | 'manager' | 'member' },
  employee: EmployeeRecord
): boolean {
  if (user.role === 'admin' || user.role === 'manager') return true;
  if (employee.team_member_id && employee.team_member_id === user.id) return true;
  return Boolean(employee.email && normalizeEmail(employee.email) === normalizeEmail(user.email));
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const { id } = await context.params;
    const employee = await db.findEmployeeById(id);
    if (!employee) {
      return jsonError('Employee not found.', 404);
    }
    if (!canAccessOrEditEmployee(user, employee)) {
      return jsonError('Access denied: you may only view your own employee record.', 403);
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
    if (!canAccessOrEditEmployee(user, existing)) {
      return jsonError('Access denied: you may only update your own employee profile.', 403);
    }

    const body = (await req.json()) as Partial<
      Omit<EmployeeRecord, 'skills' | 'experience_years'>
    > & {
      skills?: string[] | string;
      tools?: string[] | string;
      experience_years?: number | string | null;
      contact_visibility?: Partial<ResumeContactVisibility>;
      add_work_experience?: Omit<EmployeeWorkExperience, 'id'> & { id?: string };
      update_work_experience?: Partial<EmployeeWorkExperience> & { id: string };
      delete_work_experience_id?: string;
      add_tailored_version?: Omit<TailoredResumeVersion, 'id' | 'created_at'> & {
        id?: string;
        created_at?: string;
      };
      delete_tailored_version_id?: string;
    };

    const patch: Partial<EmployeeRecord> = {};
    const parsedEmailInput =
      body.email !== undefined && body.email.trim() ? parseEmailProfileInput(body.email) : null;

    if (body.email !== undefined) {
      const cleanEmail = parsedEmailInput?.email || normalizeEmail(body.email);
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

    const targetEmail = patch.email !== undefined ? patch.email : existing.email;

    if (body.full_name !== undefined) {
      const rawName = body.full_name.trim();
      if (rawName && rawName.includes('@')) {
        const parsedFromName = parseEmailProfileInput(rawName);
        patch.full_name = parsedFromName.derivedName || rawName;
        if (!targetEmail && parsedFromName.email) {
          patch.email = parsedFromName.email;
        }
      } else if (rawName) {
        patch.full_name = rawName;
      } else if (targetEmail) {
        patch.full_name = parseEmailProfileInput(targetEmail).derivedName;
      } else {
        return jsonError('Employee full name cannot be empty when no email is set.', 400);
      }
    } else if (
      parsedEmailInput?.explicitDisplayName &&
      looksLikeRawEmailHandle(existing.full_name, targetEmail)
    ) {
      patch.full_name = parsedEmailInput.explicitDisplayName;
    }

    if (body.preferred_resume_name !== undefined) {
      patch.preferred_resume_name =
        body.preferred_resume_name.trim() || patch.full_name || existing.full_name;
    } else if (
      patch.full_name &&
      looksLikeRawEmailHandle(existing.preferred_resume_name || '', targetEmail)
    ) {
      patch.preferred_resume_name = patch.full_name;
    }
    if (body.team_member_id !== undefined && canManageProjects(user)) {
      patch.team_member_id = body.team_member_id;
    }

    if (body.domain !== undefined) patch.domain = body.domain.trim();
    if (body.role_title !== undefined) patch.role_title = body.role_title.trim();
    if (body.skills !== undefined) patch.skills = parseSkillsList(body.skills);
    if (body.tools !== undefined) patch.tools = parseSkillsList(body.tools);
    if (body.credentials !== undefined) patch.credentials = body.credentials.trim();
    if (body.experience_years !== undefined) {
      patch.experience_years = parseExperienceYears(body.experience_years);
    }
    if (body.location !== undefined) patch.location = body.location.trim();
    if (body.availability !== undefined && canManageProjects(user)) {
      patch.availability = normalizeAvailability(body.availability);
    }
    if (body.hourly_rate !== undefined && canManageProjects(user)) {
      patch.hourly_rate = body.hourly_rate.trim();
    }
    if (body.phone !== undefined) patch.phone = body.phone.trim();
    if (body.linkedin_url !== undefined) patch.linkedin_url = body.linkedin_url.trim();
    if (body.portfolio_url !== undefined) patch.portfolio_url = body.portfolio_url.trim();
    if (body.contact_visibility !== undefined) {
      patch.contact_visibility = {
        ...existing.contact_visibility,
        ...body.contact_visibility,
      };
    }
    if (body.education !== undefined) {
      patch.education = body.education as EmployeeEducation[];
    }
    if (body.languages !== undefined) {
      patch.languages = body.languages as EmployeeLanguage[];
    }
    if (body.certifications !== undefined) {
      patch.certifications = body.certifications as EmployeeCertification[];
    }

    let nextWork = Array.isArray(body.work_experiences)
      ? (body.work_experiences as EmployeeWorkExperience[])
      : [...(existing.work_experiences || [])];

    if (body.add_work_experience) {
      const item = body.add_work_experience;
      const newExp: EmployeeWorkExperience = {
        id: item.id || crypto.randomUUID(),
        company_name: (item.company_name || '').trim() || 'ACES Intelligence',
        role_title: (item.role_title || '').trim() || 'Specialist',
        employment_type: item.employment_type || 'company_related',
        related_company_id: item.related_company_id ?? null,
        start_date: (item.start_date || '').trim(),
        end_date: (item.end_date || '').trim(),
        location: (item.location || '').trim(),
        project_categories: Array.isArray(item.project_categories) ? item.project_categories : [],
        summary: (item.summary || '').trim(),
        highlights: Array.isArray(item.highlights)
          ? item.highlights.map((h) => String(h).trim()).filter(Boolean)
          : [],
        tools_used: Array.isArray(item.tools_used)
          ? item.tools_used.map((t) => String(t).trim()).filter(Boolean)
          : [],
        languages_used: Array.isArray(item.languages_used)
          ? item.languages_used.map((l) => String(l).trim()).filter(Boolean)
          : [],
        confirmed: item.confirmed !== false,
        is_transferable_only: Boolean(item.is_transferable_only),
      };
      nextWork = [newExp, ...nextWork.filter((w) => w.id !== newExp.id)];
      patch.work_experiences = nextWork;
    } else if (body.update_work_experience?.id) {
      const targetId = body.update_work_experience.id;
      nextWork = nextWork.map((w) =>
        w.id === targetId ? { ...w, ...body.update_work_experience } : w
      );
      patch.work_experiences = nextWork;
    } else if (body.delete_work_experience_id) {
      nextWork = nextWork.filter((w) => w.id !== body.delete_work_experience_id);
      patch.work_experiences = nextWork;
    } else if (body.work_experiences !== undefined) {
      patch.work_experiences = nextWork;
    }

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
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can delete employees.', 403);
  }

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
