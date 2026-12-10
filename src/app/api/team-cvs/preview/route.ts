import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db } from '@/lib/db';
import {
  buildGroundedTeamCvDraft,
  synthesizeTeamCvWithGemini,
  type TeamCvPreviewRequestInput,
} from '@/lib/team-cv-server';

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can preview Team / Project CV packets.', 403);
  }

  try {
    const body = (await req.json()) as TeamCvPreviewRequestInput;
    const hasSelections =
      (Array.isArray(body.members) && body.members.length > 0) ||
      (Array.isArray(body.employee_ids) && body.employee_ids.length > 0) ||
      (Array.isArray(body.team_member_ids) && body.team_member_ids.length > 0);

    if (!hasSelections) {
      return jsonError('Select at least one ACES employee or team member to build a Team CV.', 400);
    }

    const [employees, teamMembers, acesProfile, project, company, geminiConfig] = await Promise.all([
      db.listEmployees(),
      db.listTeamMembers(),
      db.getAcesProfile(),
      body.project_id ? db.findResumeProjectById(body.project_id) : Promise.resolve(null),
      body.client_company_id
        ? db.listCompanies().then((list) => list.find((c) => c.id === body.client_company_id) || null)
        : Promise.resolve(null),
      body.use_gemini !== false ? db.getEffectiveGeminiConfig() : Promise.resolve(null),
    ]);

    const draft = buildGroundedTeamCvDraft({
      input: body,
      employees,
      teamMembers,
      acesProfile,
      project,
      clientName: body.client_name?.trim() || company?.name || project?.client_name || '',
      generatedById: user.id,
      generatedByName: user.full_name,
    });

    if (draft.members.length === 0) {
      return jsonError('None of the selected member IDs were found.', 404);
    }

    if (body.use_gemini !== false && geminiConfig?.apiKey) {
      const synth = await synthesizeTeamCvWithGemini({
        apiKey: geminiConfig.apiKey,
        model: geminiConfig.model,
        draft,
        acesProfile,
        project,
        employees,
        teamMembers,
      });
      return jsonOk({ draft: synth.draft, generation_engine: synth.engine });
    }

    return jsonOk({ draft, generation_engine: 'deterministic' });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build Team CV preview.';
    return jsonError(message, 500);
  }
}
