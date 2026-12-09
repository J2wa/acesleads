import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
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

export async function GET() {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    if (!canManageProjects(user)) {
      const ownEmp = await db.findEmployeeForTeamMember(user);
      return jsonOk({ employees: ownEmp ? [ownEmp] : [] });
    }
    const employees = await db.listEmployees();
    return jsonOk({ employees });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load employees.';
    return jsonError(message, 500);
  }
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can create employee records.', 403);
  }

  try {
    const body = (await req.json()) as Partial<
      Omit<EmployeeRecord, 'skills' | 'experience_years'>
    > & {
      skills?: string[] | string;
      tools?: string[] | string;
      experience_years?: number | string | null;
      contact_visibility?: Partial<ResumeContactVisibility>;
    };

    const fullName = (body.full_name || '').trim();
    if (!fullName) {
      return jsonError('Employee full name is required.', 400);
    }

    const email = normalizeEmail(body.email);
    if (email) {
      const dup = await db.findEmployeeByEmail(email);
      if (dup) {
        return jsonError(
          `Duplicate employee email: ${email} is already assigned to "${dup.full_name}".`,
          409,
          { duplicate: dup }
        );
      }
    }

    const employee = await db.createEmployee({
      full_name: fullName,
      preferred_resume_name: (body.preferred_resume_name || fullName).trim(),
      team_member_id: body.team_member_id ?? null,
      email,
      domain: (body.domain || '').trim(),
      role_title: (body.role_title || '').trim(),
      skills: parseSkillsList(body.skills),
      credentials: (body.credentials || '').trim(),
      experience_years: parseExperienceYears(body.experience_years),
      location: (body.location || '').trim(),
      availability: normalizeAvailability(body.availability),
      hourly_rate: (body.hourly_rate || '').trim(),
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
      work_experiences: Array.isArray(body.work_experiences)
        ? (body.work_experiences as EmployeeWorkExperience[])
        : [],
      education: Array.isArray(body.education) ? (body.education as EmployeeEducation[]) : [],
      languages: Array.isArray(body.languages) ? (body.languages as EmployeeLanguage[]) : [],
      tools: parseSkillsList(body.tools),
      certifications: Array.isArray(body.certifications)
        ? (body.certifications as EmployeeCertification[])
        : [],
      resume_text: (body.resume_text || '').trim(),
      resume_filename: (body.resume_filename || '').trim(),
      resume_url: (body.resume_url || '').trim(),
      tailored_resumes: Array.isArray(body.tailored_resumes)
        ? (body.tailored_resumes as TailoredResumeVersion[])
        : [],
      notes: (body.notes || '').trim(),
      profile_updated_at: new Date().toISOString(),
      created_by: user.id,
    });

    return jsonOk({ employee }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create employee.';
    return jsonError(message, 500);
  }
}
