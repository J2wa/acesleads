import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageProjects } from '@/lib/auth';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import {
  looksLikeRawEmailHandle,
  parseEmailProfileInput,
} from '@/lib/email-profile';
import { resolveEmailProfilesBatch } from '@/lib/email-profile-server';
import {
  type EmployeeCsvRowInput,
  normalizeAvailability,
  parseExperienceYears,
  parseSkillsList,
} from '@/lib/employee-csv';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageProjects(user)) {
    return jsonError('Only admins or managers can mass import employees.', 403);
  }

  try {
    const body = (await req.json()) as {
      filename?: string;
      rows?: EmployeeCsvRowInput[];
      duplicateStrategy?: 'skip' | 'merge';
    };

    const rows = Array.isArray(body.rows) ? body.rows : [];
    if (rows.length === 0) {
      return jsonError('No employee rows supplied for import.', 400);
    }
    if (rows.length > 1000) {
      return jsonError('Please import up to 1,000 employees per batch.', 400);
    }

    // Batch-resolve email-only rows (RFC display name, workspace mail/contacts, Gravatar, AI handle split)
    const emailInputsToResolve: string[] = [];
    for (const r of rows) {
      const rawName = (r.full_name || '').trim();
      const rawEm = (r.email || (rawName.includes('@') ? rawName : '')).trim();
      if (!rawEm) continue;
      if (
        !rawName ||
        rawName.includes('@') ||
        rawEm.includes('<') ||
        looksLikeRawEmailHandle(rawName, rawEm)
      ) {
        emailInputsToResolve.push(rawEm);
      }
    }
    const resolvedByEmail =
      emailInputsToResolve.length > 0
        ? await resolveEmailProfilesBatch(emailInputsToResolve, { useAi: true })
        : new Map();

    const strategy = body.duplicateStrategy === 'merge' ? 'merge' : 'skip';
    const existing = await db.listEmployees();

    const byEmail = new Map(
      existing
        .filter((e) => e.email)
        .map((e) => [normalizeEmail(e.email), e])
    );
    const byNameDomain = new Map(
      existing.map((e) => [
        `${e.full_name.trim().toLowerCase()}::${e.domain.trim().toLowerCase()}`,
        e,
      ])
    );

    let createdCount = 0;
    let mergedCount = 0;
    let duplicateCount = 0;
    let errorCount = 0;
    const duplicates: Array<{ row: number; name: string; reason: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rawFullName = (row.full_name || '').trim();
      const rawEmailInput = (
        row.email || (rawFullName.includes('@') ? rawFullName : '')
      ).trim();
      const parsedEmail = rawEmailInput ? parseEmailProfileInput(rawEmailInput) : null;
      const email = parsedEmail?.email || normalizeEmail(row.email);
      const domain = (row.domain || '').trim();

      if (!rawFullName && !email) {
        errorCount++;
        continue;
      }

      const resolved = email ? resolvedByEmail.get(email) : undefined;
      const cleanName =
        rawFullName && !rawFullName.includes('@') && !looksLikeRawEmailHandle(rawFullName, email)
          ? rawFullName
          : '';
      const effectiveName =
        cleanName ||
        parsedEmail?.explicitDisplayName ||
        resolved?.full_name ||
        parsedEmail?.derivedName ||
        rawFullName ||
        email.split('@')[0];

      const nameDomainKey = `${effectiveName.toLowerCase()}::${domain.toLowerCase()}`;
      const match = (email ? byEmail.get(email) : undefined) || byNameDomain.get(nameDomainKey);

      const incomingSkills = parseSkillsList(row.skills);
      const incomingYears = parseExperienceYears(row.experience_years);

      if (match) {
        duplicateCount++;
        duplicates.push({
          row: i + 1,
          name: effectiveName,
          reason: email
            ? `Email ${email} already exists (${match.full_name})`
            : `Employee "${effectiveName}" in domain "${domain || 'Unassigned'}" already exists`,
        });

        if (strategy === 'merge') {
          try {
            const mergedSkills = Array.from(
              new Set([...(match.skills || []), ...incomingSkills])
            );
            const updatedName =
              looksLikeRawEmailHandle(match.full_name, match.email) && effectiveName
                ? effectiveName
                : match.full_name;
            const updated = await db.updateEmployee(match.id, {
              full_name: updatedName,
              preferred_resume_name:
                looksLikeRawEmailHandle(match.preferred_resume_name || '', match.email) && effectiveName
                  ? effectiveName
                  : match.preferred_resume_name || updatedName,
              email: email || match.email,
              domain: domain || match.domain,
              role_title: (row.role_title || '').trim() || match.role_title || resolved?.role_title || '',
              skills: mergedSkills,
              credentials: (row.credentials || '').trim() || match.credentials,
              experience_years: incomingYears ?? match.experience_years,
              location: (row.location || '').trim() || match.location || resolved?.location || '',
              availability: row.availability?.trim()
                ? normalizeAvailability(row.availability)
                : match.availability,
              hourly_rate: (row.hourly_rate || '').trim() || match.hourly_rate,
              phone: (row.phone || '').trim() || match.phone || resolved?.phone || '',
              linkedin_url:
                (row.linkedin_url || '').trim() || match.linkedin_url || resolved?.linkedin_url || '',
              portfolio_url:
                (row.portfolio_url || '').trim() || match.portfolio_url || resolved?.portfolio_url || '',
              resume_url: (row.resume_url || '').trim() || match.resume_url,
              resume_text: (row.resume_text || '').trim() || match.resume_text,
              notes: row.notes?.trim()
                ? [match.notes, row.notes.trim()].filter(Boolean).join('\n')
                : match.notes,
            });
            if (updated.email) byEmail.set(normalizeEmail(updated.email), updated);
            byNameDomain.set(
              `${updated.full_name.toLowerCase()}::${updated.domain.toLowerCase()}`,
              updated
            );
            mergedCount++;
          } catch {
            errorCount++;
          }
        }
        continue;
      }

      try {
        const created = await db.createEmployee({
          full_name: effectiveName,
          preferred_resume_name: resolved?.preferred_resume_name || effectiveName,
          team_member_id: null,
          email,
          domain,
          role_title: (row.role_title || resolved?.role_title || '').trim(),
          skills: incomingSkills,
          credentials: (row.credentials || '').trim(),
          experience_years: incomingYears,
          location: (row.location || resolved?.location || '').trim(),
          availability: normalizeAvailability(row.availability),
          hourly_rate: (row.hourly_rate || '').trim(),
          phone: (row.phone || resolved?.phone || '').trim(),
          linkedin_url: (row.linkedin_url || resolved?.linkedin_url || '').trim(),
          portfolio_url: (row.portfolio_url || resolved?.portfolio_url || '').trim(),
          contact_visibility: {
            show_email: true,
            show_phone: false,
            show_location: true,
            show_linkedin: true,
            show_portfolio: true,
          },
          work_experiences: [],
          education: [],
          languages: [],
          tools: [],
          certifications: [],
          resume_text: (row.resume_text || '').trim(),
          resume_filename: '',
          resume_url: (row.resume_url || '').trim(),
          tailored_resumes: [],
          notes: (row.notes || '').trim(),
          profile_updated_at: new Date().toISOString(),
          created_by: user.id,
        });
        if (created.email) byEmail.set(normalizeEmail(created.email), created);
        byNameDomain.set(
          `${created.full_name.toLowerCase()}::${created.domain.toLowerCase()}`,
          created
        );
        createdCount++;
      } catch {
        errorCount++;
      }
    }

    const importRecord = await db.createCsvImportRecord({
      filename: (body.filename || 'employees-mass-import.csv').trim(),
      imported_by: user.id,
      total_rows: rows.length,
      created_count: createdCount,
      duplicate_count: duplicateCount,
      error_count: errorCount,
      summary: {
        entity: 'employees',
        strategy,
        mergedCount,
        duplicateSamples: duplicates.slice(0, 20),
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
    const message = err instanceof Error ? err.message : 'Employee mass import failed.';
    return jsonError(message, 500);
  }
}
