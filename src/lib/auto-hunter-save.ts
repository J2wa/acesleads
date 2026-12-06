import { addDaysIsoDate, normalizeDomain, normalizeEmail, todayIsoDate } from './constants';
import { db } from './db';
import type { AutoHuntedLead, Company, Opportunity, OpportunityStage, TeamMember } from './types';

export interface SaveHuntedLeadsResult {
  companiesCreated: number;
  contactsCreated: number;
  opportunitiesCreated: number;
  skippedDuplicates: number;
  savedItems: Array<{
    leadId: string;
    company: Company;
    opportunity: Opportunity | null;
  }>;
}

export async function saveAutoHuntedLeads(params: {
  leads: AutoHuntedLead[];
  user: TeamMember;
  ownerId: string | null;
  promptSummary?: string;
  stage?: OpportunityStage;
}): Promise<SaveHuntedLeadsResult> {
  const existingCompanies = await db.listCompanies();
  const existingContacts = await db.listContacts();
  const existingDomainSet = new Set(
    existingCompanies.filter((c) => c.domain).map((c) => normalizeDomain(c.domain))
  );
  const existingNameSet = new Set(
    existingCompanies.map((c) => c.name.trim().toLowerCase())
  );
  const existingEmailSet = new Set(
    existingContacts.filter((ct) => ct.email).map((ct) => normalizeEmail(ct.email))
  );

  let companiesCreated = 0;
  let contactsCreated = 0;
  let opportunitiesCreated = 0;
  let skippedDuplicates = 0;
  const savedItems: SaveHuntedLeadsResult['savedItems'] = [];

  for (const lead of params.leads) {
    const cleanName = (lead.company_name || '').trim();
    if (!cleanName) continue;
    const domain = normalizeDomain(lead.domain || lead.website);
    if (
      (domain && existingDomainSet.has(domain)) ||
      (!domain && existingNameSet.has(cleanName.toLowerCase()))
    ) {
      skippedDuplicates++;
      continue;
    }

    const viaLabel =
      lead.discovered_via?.length > 0
        ? lead.discovered_via
            .map((v) =>
              v === 'google'
                ? 'Google Search'
                : v === 'facebook'
                  ? 'Facebook'
                  : v === 'x'
                    ? 'X (Twitter)'
                    : 'Instagram'
            )
            .join(' + ')
        : 'AI Auto-Hunt';

    const sourceLabel =
      lead.discovered_via?.length === 1 && lead.discovered_via[0] === 'instagram'
        ? 'Instagram'
        : lead.discovered_via?.length === 1 && lead.discovered_via[0] === 'facebook'
          ? 'Facebook'
          : lead.discovered_via?.length === 1 && lead.discovered_via[0] === 'x'
            ? 'X (Twitter)'
            : 'AI Auto-Hunt';

    const notes = [
      `[Auto-Hunted via ${viaLabel}${lead.live_crawled ? ' + Live Website Crawl' : ''}]`,
      params.promptSummary ? `Prompt: ${params.promptSummary}` : '',
      lead.draft_outreach?.subject ? `Auto-Draft Subject: ${lead.draft_outreach.subject}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const company = await db.createCompany({
      name: cleanName,
      website: lead.website || (domain ? `https://${domain}` : ''),
      domain,
      industry: lead.industry || '',
      region: lead.region || '',
      company_size: lead.company_size || '',
      source: sourceLabel,
      source_url:
        lead.source_url ||
        lead.website ||
        lead.x_url ||
        lead.instagram_url ||
        lead.facebook_url ||
        '',
      source_post_title: lead.source_post_title || '',
      source_post_excerpt: lead.source_post_excerpt || '',
      source_posted_at: lead.source_posted_at || '',
      date_found: todayIsoDate(),
      buying_signal: lead.buying_signal || '',
      proposed_pitch: lead.proposed_pitch || '',
      service_fit: lead.service_fit?.length > 0 ? lead.service_fit : ['annotation_data'],
      fit_tier: lead.fit_tier || 'medium',
      priority: lead.priority || '',
      recent_funding: lead.recent_funding || '',
      funding_date: lead.funding_date || '',
      outreach_wave: '',
      instagram_url: lead.instagram_url || '',
      facebook_url: lead.facebook_url || '',
      x_url: lead.x_url || '',
      owner_id: params.ownerId,
      notes,
      created_by: params.user.id,
    });

    if (domain) existingDomainSet.add(domain);
    existingNameSet.add(cleanName.toLowerCase());
    companiesCreated++;

    // Save extracted contacts
    const contactPool = [...(lead.contacts || [])];
    for (const em of lead.emails || []) {
      const cleanEm = normalizeEmail(em);
      if (cleanEm && !contactPool.some((c) => normalizeEmail(c.email) === cleanEm)) {
        contactPool.push({
          full_name: cleanEm.split('@')[0].replace(/[._-]+/g, ' '),
          role: 'Discovered Contact',
          email: cleanEm,
          linkedin_url: lead.linkedin_urls?.[0] || '',
          whatsapp: lead.phones?.[0] || '',
        });
      }
    }

    let firstForCompany = true;
    for (const ct of contactPool.slice(0, 6)) {
      const em = normalizeEmail(ct.email);
      const fullName = (ct.full_name || '').trim();
      const whatsapp = (ct.whatsapp || '').trim();
      const linkedin = (ct.linkedin_url || '').trim();
      if (!fullName && !em && !whatsapp && !linkedin) continue;
      if (em && existingEmailSet.has(em)) continue;

      await db.createContact({
        company_id: company.id,
        full_name: fullName || em || whatsapp || 'Discovered Contact',
        role: (ct.role || '').trim(),
        email: em,
        linkedin_url: linkedin,
        whatsapp,
        phone: '',
        preferred_channel: em ? 'email' : whatsapp ? 'whatsapp' : 'linkedin',
        is_primary: firstForCompany,
        notes: '',
      });
      if (em) existingEmailSet.add(em);
      firstForCompany = false;
      contactsCreated++;
    }

    // Create pipeline opportunity
    const targetStage: OpportunityStage =
      params.stage || (lead.priority === 'P0' ? 'qualified' : 'new');
    const opportunity = await db.createOpportunity({
      company_id: company.id,
      title: lead.recommended_opp_title || `${cleanName} — ACES Pilot`,
      owner_id: params.ownerId,
      stage: targetStage,
      service_line: lead.service_fit?.[0] || 'annotation_data',
      estimated_value: Number(lead.recommended_opp_value || 25000),
      next_action:
        lead.recommended_next_action ||
        `Send ${lead.draft_outreach?.channel || 'email'} outreach & qualify scope`,
      next_action_date: addDaysIsoDate(1),
      paused_until: null,
      source: sourceLabel,
      template_id: null,
      lost_reason: '',
      notes: lead.buying_signal || '',
      created_by: params.user.id,
    });
    opportunitiesCreated++;

    savedItems.push({ leadId: lead.id, company, opportunity });
  }

  return {
    companiesCreated,
    contactsCreated,
    opportunitiesCreated,
    skippedDuplicates,
    savedItems,
  };
}
