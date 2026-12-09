import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { db, toSafeSettings } from '@/lib/db';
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
