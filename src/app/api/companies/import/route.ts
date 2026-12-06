import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { normalizeDomain, normalizeEmail, todayIsoDate } from '@/lib/constants';
import {
  type BatchCsvRowInput,
  inferRecommendedOfferFromBatchRow,
  inferServiceFitFromBatchRow,
  inferSourceFromBatchRow,
  normalizePriority,
  parseKeyContactsOrTitles,
  priorityToFitTier,
  waveToNextActionDate,
} from '@/lib/csv-batch';
import { db } from '@/lib/db';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      filename?: string;
      rows?: BatchCsvRowInput[];
      duplicateStrategy?: 'skip' | 'merge';
      assignmentMode?: 'single' | 'round_robin';
      defaultOwnerId?: string | null;
      createOpportunities?: boolean;
      qualifyP0?: boolean;
    };

    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) {
      return jsonError('No CSV rows supplied for import.', 400);
    }
    if (rows.length > 1000) {
      return jsonError('Please import up to 1,000 rows per CSV batch.', 400);
    }

    const strategy = body.duplicateStrategy || 'skip';
    const canAssign = canAssignLeads(user);
    const assignmentMode =
      canAssign && body.assignmentMode === 'round_robin' ? 'round_robin' : 'single';

    const [existingCompanies, existingContacts, team] = await Promise.all([
      db.listCompanies(),
      db.listContacts(),
      db.listTeamMembers(),
    ]);

    const activeTeam = team.filter((m) => m.active);
    const fallbackOwnerId =
      canAssign && body.defaultOwnerId ? body.defaultOwnerId : user.id;

    const domainMap = new Map(
      existingCompanies
        .filter((c) => c.domain)
        .map((c) => [normalizeDomain(c.domain), c])
    );
    const nameMap = new Map(
      existingCompanies.map((c) => [c.name.trim().toLowerCase(), c])
    );
    const emailSet = new Set(
      existingContacts.filter((c) => c.email).map((c) => normalizeEmail(c.email))
    );
    const contactsByCompany = new Map<string, Set<string>>();
    for (const ct of existingContacts) {
      const set = contactsByCompany.get(ct.company_id) || new Set<string>();
      set.add(ct.full_name.trim().toLowerCase());
      contactsByCompany.set(ct.company_id, set);
    }

    let createdCount = 0;
    let mergedCount = 0;
    let duplicateCount = 0;
    let contactsCreatedCount = 0;
    let opportunitiesCreatedCount = 0;
    let errorCount = 0;
    let rrCursor = 0;
    const duplicates: Array<{ row: number; name: string; reason: string }> = [];

    const pickOwnerId = () => {
      if (assignmentMode === 'round_robin' && activeTeam.length > 0) {
        const chosen = activeTeam[rrCursor % activeTeam.length].id;
        rrCursor++;
        return chosen;
      }
      return fallbackOwnerId;
    };

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const name = (row.name || '').trim();
      const domain = normalizeDomain(row.website);

      if (!name) {
        errorCount++;
        continue;
      }

      const priority = normalizePriority(row.priority);
      const fitTier = priorityToFitTier(priority, row.fit_tier);
      const serviceFit = inferServiceFitFromBatchRow(row);
      const source = inferSourceFromBatchRow(row.industry, row.source);
      const recentFunding = (row.recent_funding || '').trim();
      const fundingDate = (row.funding_date || '').trim();
      const outreachWave = (row.outreach_wave || '').trim();
      const buyingSignal = (row.buying_signal || '').trim();
      const proposedPitch = inferRecommendedOfferFromBatchRow(row, serviceFit);

      const parsedContacts = parseKeyContactsOrTitles(
        row.key_contacts_or_titles,
        row.contact_name,
        row.contact_role,
        row.contact_email,
        row.contact_linkedin,
        row.contact_whatsapp
      );

      const existingByDomain = domain ? domainMap.get(domain) : undefined;
      const existingByName = !domain ? nameMap.get(name.toLowerCase()) : undefined;
      const existing = existingByDomain || existingByName;

      if (existing) {
        duplicateCount++;
        duplicates.push({
          row: i + 1,
          name,
          reason: existingByDomain
            ? `Domain ${domain} already exists (${existingByDomain.name})`
            : `Company "${name}" already exists`,
        });

        if (strategy === 'merge') {
          await db.updateCompany(existing.id, {
            industry: row.industry?.trim() || existing.industry,
            region: row.region?.trim() || existing.region,
            priority: priority || existing.priority || '',
            fit_tier: priority ? fitTier : existing.fit_tier,
            recent_funding: recentFunding || existing.recent_funding || '',
            funding_date: fundingDate || existing.funding_date || '',
            outreach_wave: outreachWave || existing.outreach_wave || '',
            buying_signal: buyingSignal || existing.buying_signal,
            proposed_pitch: proposedPitch || existing.proposed_pitch,
            service_fit:
              serviceFit.length > 0
                ? Array.from(new Set([...(existing.service_fit || []), ...serviceFit]))
                : existing.service_fit,
            notes: row.notes?.trim()
              ? [existing.notes, row.notes.trim()].filter(Boolean).join('\n')
              : existing.notes,
          });

          const existingNames = contactsByCompany.get(existing.id) || new Set<string>();
          for (const ct of parsedContacts) {
            if (ct.email && emailSet.has(ct.email)) continue;
            if (existingNames.has(ct.full_name.toLowerCase())) continue;
            await db.createContact({
              company_id: existing.id,
              full_name: ct.full_name,
              role: ct.role,
              email: ct.email,
              linkedin_url: ct.linkedin_url,
              whatsapp: ct.whatsapp,
              phone: '',
              preferred_channel: ct.email ? 'email' : 'linkedin',
              is_primary: existingNames.size === 0 && ct.is_primary,
              notes: 'Added via CSV batch merge',
            });
            if (ct.email) emailSet.add(ct.email);
            existingNames.add(ct.full_name.toLowerCase());
            contactsCreatedCount++;
          }
          contactsByCompany.set(existing.id, existingNames);
          mergedCount++;
        }
        continue;
      }

      try {
        const assignedOwnerId = pickOwnerId();
        const extraNotes = [
          row.external_id ? `Master CSV ID #${row.external_id}` : '',
          row.notes?.trim() || '',
        ]
          .filter(Boolean)
          .join(' · ');

        const company = await db.createCompany({
          name,
          website: (row.website || '').trim() || (domain ? `https://${domain}` : ''),
          domain,
          industry: (row.industry || '').trim(),
          region: (row.region || '').trim(),
          company_size: (row.company_size || '').trim(),
          source,
          source_url: (row.source_url || row.website || '').trim(),
          date_found: row.date_found || todayIsoDate(),
          buying_signal: buyingSignal,
          proposed_pitch: proposedPitch,
          service_fit: serviceFit,
          fit_tier: fitTier,
          priority,
          recent_funding: recentFunding,
          funding_date: fundingDate,
          outreach_wave: outreachWave,
          owner_id: assignedOwnerId,
          notes: extraNotes,
          created_by: user.id,
        });

        if (domain) domainMap.set(domain, company);
        nameMap.set(name.toLowerCase(), company);
        createdCount++;

        const createdNames = new Set<string>();
        for (const ct of parsedContacts) {
          if (ct.email && emailSet.has(ct.email)) {
            duplicates.push({
              row: i + 1,
              name,
              reason: `Contact email ${ct.email} already exists; skipped contact`,
            });
            continue;
          }
          if (createdNames.has(ct.full_name.toLowerCase())) continue;

          await db.createContact({
            company_id: company.id,
            full_name: ct.full_name,
            role: ct.role,
            email: ct.email,
            linkedin_url: ct.linkedin_url,
            whatsapp: ct.whatsapp,
            phone: '',
            preferred_channel: ct.email ? 'email' : 'linkedin',
            is_primary: ct.is_primary,
            notes: '',
          });
          if (ct.email) emailSet.add(ct.email);
          createdNames.add(ct.full_name.toLowerCase());
          contactsCreatedCount++;
        }
        contactsByCompany.set(company.id, createdNames);

        if (body.createOpportunities) {
          const shortOffer = proposedPitch
            ? proposedPitch.slice(0, 76) + (proposedPitch.length > 76 ? '…' : '')
            : `${serviceFit[0].replace('_', ' ')} pilot`;

          await db.createOpportunity({
            company_id: company.id,
            title: `${company.name} — ${shortOffer}`,
            owner_id: assignedOwnerId,
            stage: body.qualifyP0 && priority === 'P0' ? 'qualified' : 'new',
            service_line: serviceFit[0] || 'annotation_data',
            estimated_value: 0,
            next_action: proposedPitch
              ? `Pitch offer: ${proposedPitch}`
              : 'Review buying signal & send initial outreach',
            next_action_date: waveToNextActionDate(outreachWave),
            paused_until: null,
            source,
            template_id: null,
            lost_reason: '',
            notes: [
              priority ? `Priority: ${priority}` : '',
              outreachWave ? `Wave: ${outreachWave}` : '',
              recentFunding ? `Funding: ${recentFunding}${fundingDate ? ` (${fundingDate})` : ''}` : '',
            ]
              .filter(Boolean)
              .join(' · '),
            created_by: user.id,
          });
          opportunitiesCreatedCount++;
        }
      } catch {
        errorCount++;
      }
    }

    const importRecord = await db.createCsvImportRecord({
      filename: (body.filename || 'companies-batch-import.csv').trim(),
      imported_by: user.id,
      total_rows: rows.length,
      created_count: createdCount,
      duplicate_count: duplicateCount,
      error_count: errorCount,
      summary: {
        strategy,
        assignmentMode,
        mergedCount,
        contactsCreatedCount,
        opportunitiesCreatedCount,
        duplicateSamples: duplicates.slice(0, 20),
      },
    });

    return jsonOk(
      {
        importRecord,
        createdCount,
        mergedCount,
        duplicateCount,
        contactsCreatedCount,
        opportunitiesCreatedCount,
        errorCount,
        duplicates,
      },
      201
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'CSV batch import failed.';
    return jsonError(message, 500);
  }
}
