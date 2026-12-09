import { redirect } from 'next/navigation';
import WorkspaceApp from '@/components/WorkspaceApp';
import { getSessionUser } from '@/lib/auth';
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
    inboundEmails,
    companyIntel,
    employees,
    acesProfile,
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
    db.listTemplates(),
    db.listDiscoveryAlerts(),
    db.listDiscoveryMatches(),
    db.listCsvImports(),
    db.getSettings(),
  ]);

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
    inboundEmails,
    companyIntel,
    employees,
    acesProfile,
    templates,
    discoveryAlerts,
    discoveryMatches,
    csvImports,
    settings: toSafeSettings(settings),
  };

  return <WorkspaceApp initialData={initialData} />;
}
