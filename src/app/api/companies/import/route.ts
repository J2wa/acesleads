import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { normalizeDomain, normalizeEmail, todayIsoDate } from '@/lib/constants';
import { db } from '@/lib/db';
import type { FitTier, ServiceLine } from '@/lib/types';

interface CsvImportRow {
  name: string;
  website?: string;
  industry?: string;
  region?: string;
  company_size?: string;
  source?: string;
  source_url?: string;
  date_found?: string;
  buying_signal?: string;
  proposed_pitch?: string;
  service_fit?: string;
  fit_tier?: string;
  contact_name?: string;
  contact_role?: string;
  contact_email?: string;
  contact_linkedin?: string;
  contact_whatsapp?: string;
  notes?: string;
}

const VALID_SERVICES = new Set<ServiceLine>([
  'annotation_data',
  'model_evaluation',
  'business_systems',
  'ai_agents',
]);

function parseServiceFit(raw?: string): ServiceLine[] {
  if (!raw) return [];
  const lower = raw.toLowerCase();
  const out = new Set<ServiceLine>();
  for (const part of lower.split(/[;|,]+/).map((s) => s.trim())) {
    if (VALID_SERVICES.has(part as ServiceLine)) {
      out.add(part as ServiceLine);
    } else if (part.includes('annot') || part.includes('data') || part.includes('speech') || part.includes('video')) {
      out.add('annotation_data');
    } else if (part.includes('eval') || part.includes('rlhf') || part.includes('qa')) {
      out.add('model_evaluation');
    } else if (part.includes('system') || part.includes('workflow') || part.includes('auto')) {
      out.add('business_systems');
    } else if (part.includes('agent') || part.includes('assistant')) {
      out.add('ai_agents');
    }
  }
  return Array.from(out);
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      filename?: string;
      rows?: CsvImportRow[];
      duplicateStrategy?: 'skip' | 'merge';
      defaultOwnerId?: string | null;
      createOpportunities?: boolean;
    };

    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) {
      return jsonError('No CSV rows supplied for import.', 400);
    }
    if (rows.length > 500) {
      return jsonError('Please import up to 500 rows per CSV batch.', 400);
    }

    const strategy = body.duplicateStrategy || 'skip';
    const ownerId = body.defaultOwnerId || user.id;

    const existingCompanies = await db.listCompanies();
    const existingContacts = await db.listContacts();

    const domainMap = new Map(
      existingCompanies
        .filter((c) => c.domain)
        .map((c) => [normalizeDomain(c.domain), c])
    );
    const emailSet = new Set(
      existingContacts.filter((c) => c.email).map((c) => normalizeEmail(c.email))
    );

    let createdCount = 0;
    let mergedCount = 0;
    let duplicateCount = 0;
    let errorCount = 0;
    const duplicates: Array<{ row: number; name: string; reason: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const name = (row.name || '').trim();
      const domain = normalizeDomain(row.website);
      const contactEmail = normalizeEmail(row.contact_email);

      if (!name) {
        errorCount++;
        continue;
      }

      const existingByDomain = domain ? domainMap.get(domain) : undefined;
      if (existingByDomain) {
        duplicateCount++;
        duplicates.push({
          row: i + 1,
          name,
          reason: `Domain ${domain} already exists (${existingByDomain.name})`,
        });

        if (strategy === 'merge') {
          await db.updateCompany(existingByDomain.id, {
            buying_signal: row.buying_signal?.trim() || existingByDomain.buying_signal,
            proposed_pitch: row.proposed_pitch?.trim() || existingByDomain.proposed_pitch,
            industry: row.industry?.trim() || existingByDomain.industry,
            notes: row.notes?.trim()
              ? [existingByDomain.notes, row.notes.trim()].filter(Boolean).join('\n')
              : existingByDomain.notes,
          });
          if (contactEmail && !emailSet.has(contactEmail)) {
            await db.createContact({
              company_id: existingByDomain.id,
              full_name: row.contact_name?.trim() || contactEmail,
              role: (row.contact_role || '').trim(),
              email: contactEmail,
              linkedin_url: (row.contact_linkedin || '').trim(),
              whatsapp: (row.contact_whatsapp || '').trim(),
              phone: '',
              preferred_channel: 'email',
              is_primary: false,
              notes: 'Added via CSV merge',
            });
            emailSet.add(contactEmail);
          }
          mergedCount++;
        }
        continue;
      }

      try {
        const fitTier: FitTier =
          row.fit_tier === 'high' || row.fit_tier === 'exploratory' ? row.fit_tier : 'medium';
        const serviceFit = parseServiceFit(row.service_fit);

        const company = await db.createCompany({
          name,
          website: (row.website || '').trim() || (domain ? `https://${domain}` : ''),
          domain,
          industry: (row.industry || '').trim(),
          region: (row.region || '').trim(),
          company_size: (row.company_size || '').trim(),
          source: (row.source || 'CSV Import').trim(),
          source_url: (row.source_url || '').trim(),
          date_found: row.date_found || todayIsoDate(),
          buying_signal: (row.buying_signal || '').trim(),
          proposed_pitch: (row.proposed_pitch || '').trim(),
          service_fit: serviceFit,
          fit_tier: fitTier,
          owner_id: ownerId,
          notes: (row.notes || '').trim(),
          created_by: user.id,
        });

        if (domain) domainMap.set(domain, company);
        createdCount++;

        if (row.contact_name?.trim() || contactEmail) {
          if (contactEmail && emailSet.has(contactEmail)) {
            duplicates.push({
              row: i + 1,
              name,
              reason: `Contact email ${contactEmail} already exists; skipped contact`,
            });
          } else {
            await db.createContact({
              company_id: company.id,
              full_name: row.contact_name?.trim() || contactEmail || 'Primary Contact',
              role: (row.contact_role || '').trim(),
              email: contactEmail,
              linkedin_url: (row.contact_linkedin || '').trim(),
              whatsapp: (row.contact_whatsapp || '').trim(),
              phone: '',
              preferred_channel: 'email',
              is_primary: true,
              notes: '',
            });
            if (contactEmail) emailSet.add(contactEmail);
          }
        }

        if (body.createOpportunities) {
          await db.createOpportunity({
            company_id: company.id,
            title: `${company.name} — ${serviceFit[0] ? serviceFit[0].replace('_', ' ') : 'ACES Pilot'}`,
            owner_id: ownerId,
            stage: 'new',
            service_line: serviceFit[0] || 'annotation_data',
            estimated_value: 0,
            next_action: 'Review signal & send initial outreach',
            next_action_date: todayIsoDate(),
            paused_until: null,
            source: company.source,
            template_id: null,
            lost_reason: '',
            notes: '',
            created_by: user.id,
          });
        }
      } catch {
        errorCount++;
      }
    }

    const importRecord = await db.createCsvImportRecord({
      filename: (body.filename || 'companies-import.csv').trim(),
      imported_by: user.id,
      total_rows: rows.length,
      created_count: createdCount,
      duplicate_count: duplicateCount,
      error_count: errorCount,
      summary: {
        strategy,
        mergedCount,
        duplicateSamples: duplicates.slice(0, 15),
      },
    });

    return jsonOk(
      {
        importRecord,
        createdCount,
        mergedCount,
        duplicateCount,
        errorCount,
        duplicates,
      },
      201
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'CSV import failed.';
    return jsonError(message, 500);
  }
}
