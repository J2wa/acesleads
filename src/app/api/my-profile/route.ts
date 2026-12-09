import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { parseExperienceYears, parseSkillsList } from '@/lib/employee-csv';
import type {
  EmployeeCertification,
  EmployeeEducation,
  EmployeeLanguage,
  EmployeeRecord,
  EmployeeWorkExperience,
  ResumeContactVisibility,
} from '@/lib/types';

function sanitizeWorkExperiences(raw: unknown): EmployeeWorkExperience[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      id: String(item.id || crypto.randomUUID()),
      company_name: String(item.company_name || '').trim() || 'Company',
      role_title: String(item.role_title || '').trim() || 'Specialist',
      employment_type: (item.employment_type as EmployeeWorkExperience['employment_type']) || 'prior_role',
      related_company_id: item.related_company_id ? String(item.related_company_id) : null,
      start_date: String(item.start_date || '').trim(),
      end_date: String(item.end_date || '').trim(),
      location: String(item.location || '').trim(),
      project_categories: Array.isArray(item.project_categories)
        ? (item.project_categories as EmployeeWorkExperience['project_categories'])
        : [],
      summary: String(item.summary || '').trim(),
      highlights: Array.isArray(item.highlights)
        ? item.highlights.map((h) => String(h ?? '').trim()).filter(Boolean)
        : [],
      tools_used: Array.isArray(item.tools_used)
        ? item.tools_used.map((t) => String(t ?? '').trim()).filter(Boolean)
        : [],
      languages_used: Array.isArray(item.languages_used)
        ? item.languages_used.map((l) => String(l ?? '').trim()).filter(Boolean)
        : [],
      confirmed: item.confirmed !== false,
      is_transferable_only: Boolean(item.is_transferable_only),
    }));
}

export async function GET() {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const employee = await db.findEmployeeForTeamMember(user);
    return jsonOk({ employee });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load profile.';
    return jsonError(message, 500);
  }
}

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<
      Omit<EmployeeRecord, 'skills' | 'experience_years'>
    > & {
      skills?: string[] | string;
      tools?: string[] | string;
      experience_years?: number | string | null;
      contact_visibility?: Partial<ResumeContactVisibility>;
      work_experiences?: EmployeeWorkExperience[];
      education?: EmployeeEducation[];
      languages?: EmployeeLanguage[];
      certifications?: EmployeeCertification[];
      add_work_experience?: Omit<EmployeeWorkExperience, 'id'> & { id?: string };
      update_work_experience?: Partial<EmployeeWorkExperience> & { id: string };
      delete_work_experience_id?: string;
    };

    let existing = await db.findEmployeeForTeamMember(user);
    if (!existing) {
      existing = await db.createEmployee({
        full_name: (body.full_name || user.full_name).trim(),
        preferred_resume_name: (body.preferred_resume_name || user.full_name).trim(),
        team_member_id: user.id,
        email: user.email,
        domain: (body.domain || '').trim(),
        role_title: (body.role_title || user.title || '').trim(),
        skills: parseSkillsList(body.skills),
        credentials: (body.credentials || '').trim(),
        experience_years: parseExperienceYears(body.experience_years),
        location: (body.location || '').trim(),
        availability: 'available',
        hourly_rate: '',
        phone: (body.phone || '').trim(),
        linkedin_url: (body.linkedin_url || '').trim(),
        portfolio_url: (body.portfolio_url || '').trim(),
        contact_visibility: {
          show_email: body.contact_visibility?.show_email ?? true,
          show_phone: body.contact_visibility?.show_phone ?? false,
          show_location: body.contact_visibility?.show_location ?? true,
          show_linkedin: body.contact_visibility?.show_linkedin ?? true,
          show_portfolio: body.contact_visibility?.show_portfolio ?? true,
        },
        work_experiences: sanitizeWorkExperiences(body.work_experiences),
        education: Array.isArray(body.education) ? body.education : [],
        languages: Array.isArray(body.languages) ? body.languages : [],
        tools: parseSkillsList(body.tools),
        certifications: Array.isArray(body.certifications) ? body.certifications : [],
        resume_text: (body.resume_text || '').trim(),
        resume_filename: '',
        resume_url: '',
        tailored_resumes: [],
        notes: '',
        profile_updated_at: new Date().toISOString(),
        created_by: user.id,
      });
      return jsonOk({ employee: existing });
    }

    const patch: Partial<EmployeeRecord> = {};
    if (body.full_name !== undefined && body.full_name.trim()) {
      patch.full_name = body.full_name.trim();
    }
    if (body.preferred_resume_name !== undefined) {
      patch.preferred_resume_name = body.preferred_resume_name.trim() || existing.full_name;
    }
    if (body.domain !== undefined) patch.domain = body.domain.trim();
    if (body.role_title !== undefined) patch.role_title = body.role_title.trim();
    if (body.credentials !== undefined) patch.credentials = body.credentials.trim();
    if (body.experience_years !== undefined) {
      patch.experience_years = parseExperienceYears(body.experience_years);
    }
    if (body.location !== undefined) patch.location = body.location.trim();
    if (body.phone !== undefined) patch.phone = body.phone.trim();
    if (body.linkedin_url !== undefined) patch.linkedin_url = body.linkedin_url.trim();
    if (body.portfolio_url !== undefined) patch.portfolio_url = body.portfolio_url.trim();
    if (body.skills !== undefined) patch.skills = parseSkillsList(body.skills);
    if (body.tools !== undefined) patch.tools = parseSkillsList(body.tools);
    if (body.resume_text !== undefined) patch.resume_text = body.resume_text;
    if (body.education !== undefined) patch.education = body.education;
    if (body.languages !== undefined) patch.languages = body.languages;
    if (body.certifications !== undefined) patch.certifications = body.certifications;
    if (body.contact_visibility !== undefined) {
      patch.contact_visibility = {
        ...existing.contact_visibility,
        ...body.contact_visibility,
      };
    }

    let nextWork = body.work_experiences !== undefined
      ? sanitizeWorkExperiences(body.work_experiences)
      : [...existing.work_experiences];

    if (body.add_work_experience) {
      const added = sanitizeWorkExperiences([body.add_work_experience])[0];
      if (added) {
        nextWork = [added, ...nextWork];
      }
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

    const updated = await db.updateEmployee(existing.id, patch);
    return jsonOk({ employee: updated });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update your master profile.';
    return jsonError(message, 500);
  }
}
