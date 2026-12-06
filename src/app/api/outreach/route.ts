import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { normalizeDomain, normalizeEmail, todayIsoDate } from '@/lib/constants';
import {
  appendContactFormToNotes,
  appendContactMethodToNotes,
  normalizeUrlSafe,
} from '@/lib/contact-utils';
import { db } from '@/lib/db';
import { normalizeContactMethods, normalizeRecipientEmails } from '@/lib/outreach-meta';
import type { Company, OutreachContactMethod, OutreachLog } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as Partial<OutreachLog> & {
      advance_opportunity_stage?: boolean;
      next_action?: string;
      next_action_date?: string | null;
      external_company_name?: string;
      external_website?: string;
      external_contact_name?: string;
      save_methods_to_company?: boolean;
    };

    if (!body.channel) {
      return jsonError('Outreach channel is required.', 400);
    }

    let resolvedCompanyId = body.company_id || '';
    let resolvedContactId = body.contact_id || null;
    const cleanSentFromEmail = normalizeEmail(body.sent_from_email);

    const normalizedMethods = normalizeContactMethods(body.contact_methods);
    const allRecipientEmails = normalizeRecipientEmails(
      body.recipient_email,
      body.recipient_emails,
      normalizedMethods
    );
    const primaryRecipientEmail = allRecipientEmails[0] || '';

    // Ensure every recipient email is also represented in contact_methods when multiple methods or emails exist
    const combinedMethods: OutreachContactMethod[] = normalizeContactMethods([
      ...normalizedMethods,
      ...allRecipientEmails.map((em) => ({
        type: 'email' as const,
        value: em,
      })),
    ]);

    let resolvedCompany: Company | null = null;

    // Support logging outreach done outside the website for a company not yet in the CRM
    if (!resolvedCompanyId && body.external_company_name?.trim()) {
      const extName = body.external_company_name.trim();
      const extWebsite = (body.external_website || '').trim();
      const extDomain = normalizeDomain(extWebsite);

      let company = extDomain ? await db.findCompanyByDomain(extDomain) : null;
      if (!company) {
        const allCompanies = await db.listCompanies();
        company =
          allCompanies.find(
            (c) => c.name.trim().toLowerCase() === extName.toLowerCase()
          ) || null;
      }
      if (!company) {
        company = await db.createCompany({
          name: extName,
          website: extWebsite,
          domain: extDomain,
          industry: '',
          region: '',
          company_size: '',
          source: body.external_source?.trim()
            ? `External Outreach (${body.external_source.trim()})`
            : 'External Outreach',
          source_url: '',
          date_found: todayIsoDate(),
          buying_signal: '',
          proposed_pitch: '',
          service_fit: ['annotation_data'],
          fit_tier: 'medium',
          owner_id: user.id,
          notes: 'Created automatically while logging external outreach.',
          created_by: user.id,
        });
      }
      resolvedCompanyId = company.id;
      resolvedCompany = company;
    } else if (resolvedCompanyId) {
      const allCompanies = await db.listCompanies();
      resolvedCompany = allCompanies.find((c) => c.id === resolvedCompanyId) || null;
    }

    if (!resolvedCompanyId) {
      return jsonError('Select a company or enter an external company name.', 400);
    }

    // Save multiple contact emails & outreach methods onto the company's contacts & profile notes
    let savedMethodsCount = 0;
    const shouldSaveToCompany = body.save_methods_to_company !== false;
    if (shouldSaveToCompany && (combinedMethods.length > 0 || body.external_contact_name?.trim())) {
      const allContacts = await db.listContacts();
      const companyContacts = allContacts.filter((c) => c.company_id === resolvedCompanyId);
      const existingEmails = new Set(
        companyContacts.map((c) => normalizeEmail(c.email)).filter(Boolean)
      );
      const existingLinkedins = new Set(
        companyContacts.map((c) => normalizeUrlSafe(c.linkedin_url).toLowerCase()).filter(Boolean)
      );
      const existingWhatsapps = new Set(
        companyContacts.map((c) => c.whatsapp.trim().toLowerCase()).filter(Boolean)
      );
      const existingPhones = new Set(
        companyContacts.map((c) => c.phone.trim().toLowerCase()).filter(Boolean)
      );
      let hasAnyContact = companyContacts.length > 0;
      let nextNotes = resolvedCompany?.notes || '';
      const originalNotes = nextNotes;

      for (let i = 0; i < combinedMethods.length; i++) {
        const method = combinedMethods[i];
        if (method.type === 'email') {
          const em = normalizeEmail(method.value);
          if (!em) continue;
          if (existingEmails.has(em)) {
            if (!resolvedContactId) {
              const found = companyContacts.find((c) => normalizeEmail(c.email) === em);
              if (found) resolvedContactId = found.id;
            }
            continue;
          }
          const fallbackName =
            method.label?.trim() ||
            (i === 0 && body.external_contact_name?.trim()) ||
            em.split('@')[0];
          const createdCt = await db.createContact({
            company_id: resolvedCompanyId,
            full_name: fallbackName,
            role: body.is_external ? 'External Contact' : 'Outreach Contact',
            email: em,
            linkedin_url: '',
            whatsapp: '',
            phone: '',
            preferred_channel: 'email',
            is_primary: !hasAnyContact,
            notes: 'Saved from outreach log.',
          });
          existingEmails.add(em);
          hasAnyContact = true;
          savedMethodsCount++;
          if (!resolvedContactId) resolvedContactId = createdCt.id;
        } else if (method.type === 'contact_form' || method.type === 'vendor_portal') {
          const url = normalizeUrlSafe(method.value);
          if (url) {
            const label =
              method.label?.trim() ||
              (method.type === 'vendor_portal' ? 'Vendor Portal' : 'Contact Form');
            const updated = appendContactFormToNotes(nextNotes, url, label);
            if (updated !== nextNotes) {
              nextNotes = updated;
              savedMethodsCount++;
            }
          }
        } else if (method.type === 'linkedin') {
          const li = normalizeUrlSafe(method.value) || method.value.trim();
          if (!li || existingLinkedins.has(li.toLowerCase())) continue;
          const createdCt = await db.createContact({
            company_id: resolvedCompanyId,
            full_name:
              method.label?.trim() ||
              body.external_contact_name?.trim() ||
              `${resolvedCompany?.name || 'Company'} (LinkedIn)`,
            role: 'LinkedIn Contact',
            email: '',
            linkedin_url: li,
            whatsapp: '',
            phone: '',
            preferred_channel: 'linkedin',
            is_primary: !hasAnyContact,
            notes: 'Saved from outreach log.',
          });
          existingLinkedins.add(li.toLowerCase());
          hasAnyContact = true;
          savedMethodsCount++;
          if (!resolvedContactId) resolvedContactId = createdCt.id;
        } else if (method.type === 'whatsapp') {
          const wa = method.value.trim();
          if (!wa || existingWhatsapps.has(wa.toLowerCase())) continue;
          const createdCt = await db.createContact({
            company_id: resolvedCompanyId,
            full_name:
              method.label?.trim() ||
              body.external_contact_name?.trim() ||
              `${resolvedCompany?.name || 'Company'} (WhatsApp)`,
            role: 'WhatsApp Contact',
            email: '',
            linkedin_url: '',
            whatsapp: wa,
            phone: '',
            preferred_channel: 'whatsapp',
            is_primary: !hasAnyContact,
            notes: 'Saved from outreach log.',
          });
          existingWhatsapps.add(wa.toLowerCase());
          hasAnyContact = true;
          savedMethodsCount++;
          if (!resolvedContactId) resolvedContactId = createdCt.id;
        } else if (method.type === 'phone') {
          const ph = method.value.trim();
          if (!ph || existingPhones.has(ph.toLowerCase())) continue;
          const createdCt = await db.createContact({
            company_id: resolvedCompanyId,
            full_name:
              method.label?.trim() ||
              body.external_contact_name?.trim() ||
              `${resolvedCompany?.name || 'Company'} (Phone)`,
            role: 'Phone Contact',
            email: '',
            linkedin_url: '',
            whatsapp: '',
            phone: ph,
            preferred_channel: 'call',
            is_primary: !hasAnyContact,
            notes: 'Saved from outreach log.',
          });
          existingPhones.add(ph.toLowerCase());
          hasAnyContact = true;
          savedMethodsCount++;
          if (!resolvedContactId) resolvedContactId = createdCt.id;
        } else {
          const updated = appendContactMethodToNotes(
            nextNotes,
            method.label?.trim() || 'Other Contact Method',
            method.value
          );
          if (updated !== nextNotes) {
            nextNotes = updated;
            savedMethodsCount++;
          }
        }
      }

      if (
        !resolvedContactId &&
        body.external_contact_name?.trim() &&
        combinedMethods.length === 0
      ) {
        const createdCt = await db.createContact({
          company_id: resolvedCompanyId,
          full_name: body.external_contact_name.trim(),
          role: 'External Contact',
          email: '',
          linkedin_url: '',
          whatsapp: '',
          phone: '',
          preferred_channel: body.channel === 'meeting' ? 'email' : body.channel,
          is_primary: !hasAnyContact,
          notes: 'Added from external outreach log.',
        });
        resolvedContactId = createdCt.id;
      }

      if (resolvedCompany && nextNotes !== originalNotes) {
        await db.updateCompany(resolvedCompanyId, { notes: nextNotes });
      }
    }

    const pitchSummary =
      body.pitch_summary?.trim() ||
      body.subject?.trim() ||
      `Outreach via ${body.channel}`;

    const assignedOwner =
      body.logged_by !== undefined && canAssignLeads(user)
        ? body.logged_by || null
        : user.id;

    const log = await db.createOutreachLog({
      company_id: resolvedCompanyId,
      opportunity_id: body.opportunity_id || null,
      contact_id: resolvedContactId,
      logged_by: assignedOwner,
      channel: body.channel,
      subject: (body.subject || '').trim(),
      body: (body.body || '').trim(),
      pitch_summary: pitchSummary,
      template_id: body.template_id || null,
      replied: Boolean(body.replied),
      reply_status: body.reply_status || (body.replied ? 'positive' : 'awaiting'),
      outcome: (body.outcome || '').trim(),
      sent_at: body.sent_at || new Date().toISOString(),
      sent_from_email: cleanSentFromEmail,
      recipient_email: primaryRecipientEmail,
      recipient_emails: allRecipientEmails,
      contact_methods: combinedMethods,
      is_external: Boolean(body.is_external || body.external_company_name?.trim()),
      external_source: (body.external_source || '').trim(),
      is_archived: Boolean(body.is_archived),
      archive_reason: (body.archive_reason || '').trim(),
    });

    // Optionally advance opportunity from new/qualified -> contacted & set next follow-up
    if (body.opportunity_id) {
      const opp = await db.findOpportunityById(body.opportunity_id);
      if (opp) {
        const oppPatch: Record<string, unknown> = {};
        if (
          body.advance_opportunity_stage &&
          (opp.stage === 'new' || opp.stage === 'qualified')
        ) {
          oppPatch.stage = 'contacted';
        }
        if (body.next_action?.trim()) oppPatch.next_action = body.next_action.trim();
        if (body.next_action_date) oppPatch.next_action_date = body.next_action_date;
        if (Object.keys(oppPatch).length > 0) {
          await db.updateOpportunity(opp.id, oppPatch);
        }
      }
    }

    // Clear pending autosaved draft for this company now that outreach has been logged
    try {
      const existingIntel = await db.getCompanyIntel(resolvedCompanyId);
      if (existingIntel?.outreach_draft) {
        await db.upsertCompanyIntel(
          resolvedCompanyId,
          { outreach_draft: null },
          { id: user.id, name: user.full_name }
        );
      }
    } catch {
      // Non-fatal: outreach log already succeeded
    }

    return jsonOk({ log, savedMethodsCount }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to log outreach.';
    return jsonError(message, 500);
  }
}
