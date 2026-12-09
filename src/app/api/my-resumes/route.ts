import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db } from '@/lib/db';
import { evaluateResumeFreshness } from '@/lib/project-resume-engine';

export async function GET() {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const employee = await db.findEmployeeForTeamMember(user);
    if (!employee) {
      return jsonOk({ employee: null, resumes: [] });
    }

    const [resumes, projects] = await Promise.all([
      db.listProjectResumes({ employeeId: employee.id }),
      db.listResumeProjects(),
    ]);

    const projMap = new Map(projects.map((p) => [p.id, p]));
    const finalizedOnly = resumes
      .filter((r) => r.employee_id === employee.id && r.status === 'finalized')
      .map((r) => {
        const proj = projMap.get(r.project_id) || null;
        return {
          ...r,
          freshness: evaluateResumeFreshness(r, employee, proj),
        };
      });

    return jsonOk({
      employee,
      resumes: finalizedOnly,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load your project resumes.';
    return jsonError(message, 500);
  }
}
