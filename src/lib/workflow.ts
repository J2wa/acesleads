import type { Company, Opportunity, OutreachLog, PartnerRecord } from './types';

export type CompanyWorkflowBucket =
  | 'company_list'
  | 'pipeline'
  | 'outreach'
  | 'failed_outreach'
  | 'active_partner'
  | 'past_partner';

export interface CompanyWorkflowInfo {
  bucket: CompanyWorkflowBucket;
  archivedFromCompanyList: boolean;
  label: string;
  pillClass: string;
}

export function isPartnerPastOrArchived(partner: PartnerRecord): boolean {
  return partner.status === 'completed' || partner.status === 'archived';
}

export function isPartnerWorkFinished(partner: PartnerRecord): boolean {
  const hasContracts = partner.contracts.length > 0;
  const hasJobs = partner.jobs.length > 0;
  if (!hasContracts && !hasJobs) return false;
  const allContractsDone =
    !hasContracts ||
    partner.contracts.every((c) => c.status === 'completed' || c.status === 'expired');
  const allJobsDone =
    !hasJobs || partner.jobs.every((j) => j.status === 'delivered');
  return allContractsDone && allJobsDone;
}

export function isOutreachFailedOrArchived(log: OutreachLog): boolean {
  return Boolean(log.is_archived || log.reply_status === 'no_response');
}

export function findMatchingPartnerForCompany(
  company: Pick<Company, 'id' | 'name'>,
  partners: PartnerRecord[]
): PartnerRecord | undefined {
  const lowerName = company.name.trim().toLowerCase();
  return partners.find(
    (p) =>
      (p.company_id && p.company_id === company.id) ||
      p.partner_name.trim().toLowerCase() === lowerName
  );
}

/**
 * Classifies a company along the ACES workflow:
 * Scrape -> Company List -> Pipeline -> Outreach -> Failed/Archived Outreach OR Partner -> Past Partner.
 * Any company active in Pipeline, Outreach, or Partners is automatically archived from the Company List.
 */
export function getCompanyWorkflowInfo(
  company: Company,
  opportunities: Opportunity[],
  outreachLogs: OutreachLog[],
  partners: PartnerRecord[]
): CompanyWorkflowInfo {
  const partner = findMatchingPartnerForCompany(company, partners);
  if (partner) {
    if (isPartnerPastOrArchived(partner)) {
      return {
        bucket: 'past_partner',
        archivedFromCompanyList: true,
        label: 'Past Partner',
        pillClass: '',
      };
    }
    return {
      bucket: 'active_partner',
      archivedFromCompanyList: true,
      label: 'Active Partner',
      pillClass: 'pill-ok',
    };
  }

  const companyLogs = outreachLogs.filter((l) => l.company_id === company.id);
  if (companyLogs.length > 0) {
    const allFailed = companyLogs.every((l) => isOutreachFailedOrArchived(l));
    if (allFailed) {
      return {
        bucket: 'failed_outreach',
        archivedFromCompanyList: true,
        label: 'Failed / Archived Outreach',
        pillClass: 'pill-danger',
      };
    }
    return {
      bucket: 'outreach',
      archivedFromCompanyList: true,
      label: 'In Outreach',
      pillClass: 'pill-blue',
    };
  }

  const companyOpps = opportunities.filter((o) => o.company_id === company.id);
  if (companyOpps.length > 0) {
    const allLost = companyOpps.every((o) => o.stage === 'lost');
    return {
      bucket: 'pipeline',
      archivedFromCompanyList: true,
      label: allLost ? 'Pipeline (Lost)' : 'In Pipeline',
      pillClass: allLost ? 'pill-warn' : 'pill-blue',
    };
  }

  return {
    bucket: 'company_list',
    archivedFromCompanyList: false,
    label: 'Company List',
    pillClass: '',
  };
}
