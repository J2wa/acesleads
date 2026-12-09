import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { tailorEmployeeResumeWithGemini } from '@/lib/gemini-resume';
import type { ResumeTailoringMode, TailoredResumeVersion } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      employee_id?: string;
      resume_text_override?: string;
      job_description?: string;
      custom_prompt?: string;
      project_title?: string;
      company_id?: string | null;
      tailoring_mode?: ResumeTailoringMode;
      save_version?: boolean;
    };

    const employeeId = (body.employee_id || '').trim();
    if (!employeeId) {
      return jsonError('employee_id is required.', 400);
    }

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Gemini API key is not configured. Add your Gemini API key in Team & Settings → Gemini AI to tailor resumes.',
        400
      );
    }

    const employee = await db.findEmployeeById(employeeId);
    if (!employee) {
      return jsonError('Employee record not found.', 404);
    }

    const masterResumeText = (body.resume_text_override ?? employee.resume_text ?? '')
      .trim()
      .slice(0, 60000);
    if (!masterResumeText) {
      return jsonError(
        'This employee does not have a Master Resume yet. Paste or upload a resume first.',
        400
      );
    }

    const jobDescription = (body.job_description || '').trim().slice(0, 25000);
    const customPrompt = (body.custom_prompt || '').trim().slice(0, 4000);
    if (!jobDescription && !customPrompt) {
      return jsonError(
        'Provide a Job Description / Project Brief or a Custom Tailoring Prompt.',
        400
      );
    }

    let companyContext: {
      name: string;
      industry?: string;
      buying_signal?: string;
      proposed_pitch?: string;
    } | null = null;

    if (body.company_id) {
      const companies = await db.listCompanies();
      const foundCompany = companies.find((c) => c.id === body.company_id);
      if (foundCompany) {
        companyContext = {
          name: foundCompany.name,
          industry: foundCompany.industry,
          buying_signal: foundCompany.buying_signal,
          proposed_pitch: foundCompany.proposed_pitch,
        };
      }
    }

    const mode: ResumeTailoringMode =
      body.tailoring_mode === 'strict_ats' || body.tailoring_mode === 'executive_bio'
        ? body.tailoring_mode
        : 'focused';

    const projectTitle =
      (body.project_title || '').trim() ||
      (companyContext ? `${companyContext.name} Specialist Engagement` : 'Tailored Project Resume');

    const result = await tailorEmployeeResumeWithGemini(apiKey, model, {
      employee,
      masterResumeText,
      jobDescription,
      customPrompt,
      projectTitle,
      companyContext,
      tailoringMode: mode,
    });

    if (body.save_version) {
      const savedVersion: TailoredResumeVersion = {
        id: crypto.randomUUID(),
        project_title: projectTitle,
        company_id: body.company_id || null,
        company_name: companyContext?.name || '',
        job_description: jobDescription,
        custom_prompt: customPrompt,
        tailoring_mode: mode,
        result,
        created_by: user.id,
        created_by_name: user.full_name,
        created_at: new Date().toISOString(),
      };
      const updatedEmployee = await db.updateEmployee(employee.id, {
        tailored_resumes: [savedVersion, ...(employee.tailored_resumes || [])].slice(0, 25),
      });
      return jsonOk({ result, savedVersion, employee: updatedEmployee });
    }

    return jsonOk({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to tailor resume with Gemini.';
    return jsonError(message, 500);
  }
}
