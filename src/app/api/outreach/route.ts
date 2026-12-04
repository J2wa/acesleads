import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { normalizeDomain, normalizeEmail, todayIsoDate } from '@/lib/constants';
import { db } from '@/lib/db';
import type { OutreachLog } from '@/lib/types';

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
    };

    if (!body.channel) {
      return jsonError('Outreach channel is required.', 400);
    }

    let resolvedCompanyId = body.company_id || '';
    let resolvedContactId = body.contact_id || null;
    const cleanRecipientEmail = normalizeEmail(body.recipient_email);
    const cleanSentFromEmail = normalizeEmail(body.sent_from_email);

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

      if (!resolvedContactId && (body.external_contact_name?.trim() || cleanRecipientEmail)) {
        if (cleanRecipientEmail) {
          const existingCt = await db.findContactByEmail(cleanRecipientEmail);
          if (existingCt && existingCt.company_id === resolvedCompanyId) {
            resolvedContactId = existingCt.id;
          } else if (!existingCt) {
            const createdCt = await db.createContact({
              company_id: resolvedCompanyId,
              full_name: body.external_contact_name?.trim() || cleanRecipientEmail.split('@')[0],
              role: 'External Contact',
              email: cleanRecipientEmail,
              linkedin_url: '',
              whatsapp: '',
              phone: '',
              preferred_channel:
                body.channel === 'meeting' ? 'email' : body.channel,
              is_primary: true,
              notes: 'Added from external outreach log.',
            });
            resolvedContactId = createdCt.id;
          }
        } else if (body.external_contact_name?.trim()) {
          const createdCt = await db.createContact({
            company_id: resolvedCompanyId,
            full_name: body.external_contact_name.trim(),
            role: 'External Contact',
            email: '',
            linkedin_url: '',
            whatsapp: '',
            phone: '',
            preferred_channel:
              body.channel === 'meeting' ? 'email' : body.channel,
            is_primary: true,
            notes: 'Added from external outreach log.',
          });
          resolvedContactId = createdCt.id;
        }
      }
    }

    if (!resolvedCompanyId) {
      return jsonError('Select a company or enter an external company name.', 400);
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
      recipient_email: cleanRecipientEmail,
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

    return jsonOk({ log }, 201);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to log outreach.';
    return jsonError(message, 500);
  }
}
