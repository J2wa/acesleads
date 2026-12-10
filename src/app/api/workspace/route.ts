import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { db, toSafeSettings } from '@/lib/db';
import { normalizeEmail } from '@/lib/constants';
import { isGoogleAuthConfigured } from '@/lib/supabase';
import type { WorkspacePayload } from '@/lib/types';

export async function GET() {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const [
      team,
      companies,
      contacts,
      opportunities,
      outreachLogs,
      partners,
      inboundEmails,
      companyIntel,
      allEmployees,
      acesProfile,
      resumeProjects,
      allProjectResumes,
      allBatchRuns,
      allTeamCvs,
      templates,
      discoveryAlerts,
      discoveryMatches,
      csvImports,
      settings,
    ] = await Promise.all([
      db.listTeamMembers(),
      db.listCompanies(),
      db.listContacts(),
      db.listOpportunities(),
      db.listOutreachLogs(),
      db.listPartners(),
      db.listInboundEmails(),
      db.listCompanyIntel(),
      db.listEmployees(),
      db.getAcesProfile(),
      db.listResumeProjects(),
      db.listProjectResumes(),
      db.listResumeBatchRuns(),
      db.listTeamCvs(),
      db.listTemplates(),
      db.listDiscoveryAlerts(),
      db.listDiscoveryMatches(),
      db.listCsvImports(),
      db.getSettings(),
    ]);

    const isPrivileged = canManageProjects(user);
    const cleanEmail = normalizeEmail(user.email);
    const ownEmployee =
      allEmployees.find((e) => e.team_member_id && e.team_member_id === user.id) ||
      allEmployees.find((e) => cleanEmail && normalizeEmail(e.email) === cleanEmail) ||
      null;

    const employees = isPrivileged ? allEmployees : ownEmployee ? [ownEmployee] : [];
    const projectResumes = isPrivileged
      ? allProjectResumes
      : ownEmployee
        ? allProjectResumes.filter(
            (r) => r.employee_id === ownEmployee.id && r.status === 'finalized'
          )
        : [];
    const resumeBatchRuns = isPrivileged ? allBatchRuns : [];
    const teamCvs = isPrivileged ? allTeamCvs : [];

    const payload: WorkspacePayload = {
      currentUser: user,
      storageMode: db.getStorageMode(),
      googleAuthEnabled: isGoogleAuthConfigured(),
      team,
      companies,
      contacts,
      opportunities,
      outreachLogs,
      partners,
      inboundEmails,
      companyIntel,
      employees,
      acesProfile,
      resumeProjects,
      projectResumes,
      resumeBatchRuns,
      teamCvs,
      templates,
      discoveryAlerts,
      discoveryMatches,
      csvImports,
      settings: toSafeSettings(settings),
    };

    return jsonOk(payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load workspace.';
    return jsonError(message, 500);
  }
}
