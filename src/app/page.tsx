import { currentGrant } from '@/lib/partnerships/access';
import { enabled, isProductionMode, owner } from '@/lib/partnerships/store';
import { pilotDealFor } from '@/lib/deal-mail';
import { redirect } from 'next/navigation';
import WorkspaceApp from '@/components/WorkspaceApp';
import { canManageProjects, getSessionUser } from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db, toSafeSettings } from '@/lib/db';
import { isGoogleAuthConfigured } from '@/lib/supabase';
import type { WorkspacePayload } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) {
    redirect('/login');
  }

  const [
    team,
    companies,
    contacts,
    opportunities,
    outreachLogs,
    partners,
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

  const initialData: WorkspacePayload = {
    currentUser: user,
    storageMode: db.getStorageMode(),
    googleAuthEnabled: isGoogleAuthConfigured(),
    team,
    companies,
    contacts,
    opportunities,
    outreachLogs,
    partners,
    inboundEmails: [],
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

  const emailDealId = isProductionMode() ? undefined : await pilotDealFor(user.id);
  const canProjects = isProductionMode()
    ? enabled().projects && (await currentGrant(true).then((g) => !!g.sessionId && g.canHandoffProjects === true, () => false))
    : enabled().projects && user.id === owner && (await currentGrant(true).then((g) => !!g.sessionId, () => false));
  const canPartnerships = isProductionMode()
    ? enabled().read && (await currentGrant(false).then((g) => !!g.sessionId, () => false))
    : enabled().read && !!emailDealId && user.id === owner;
  const pilot = { projects: canProjects, partnerships: canPartnerships, allDeals: isProductionMode() };
  return <WorkspaceApp pilot={pilot} emailDealId={emailDealId} initialData={initialData} />;
}
