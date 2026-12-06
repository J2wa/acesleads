import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canAssignLeads } from '@/lib/auth';
import { normalizeDomain, normalizeEmail, todayIsoDate } from '@/lib/constants';
import { db } from '@/lib/db';
import type { FitTier, ServiceLine } from '@/lib/types';

export async function GET() {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  const companies = await db.listCompanies();
  return jsonOk({ companies });
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      name?: string;
      website?: string;
      domain?: string;
      industry?: string;
      region?: string;
      company_size?: string;
      source?: string;
      source_url?: string;
      source_post_title?: string;
      source_post_excerpt?: string;
      source_posted_at?: string;
      date_found?: string;
      buying_signal?: string;
      proposed_pitch?: string;
      service_fit?: ServiceLine[];
      fit_tier?: FitTier;
      priority?: '' | 'P0' | 'P1' | 'P2';
      recent_funding?: string;
      funding_date?: string;
      outreach_wave?: string;
      instagram_url?: string;
      facebook_url?: string;
      x_url?: string;
      owner_id?: string | null;
      notes?: string;
      initial_contact?: {
        full_name?: string;
        role?: string;
        email?: string;
        linkedin_url?: string;
        whatsapp?: string;
        phone?: string;
      };
      initial_contacts?: Array<{
        full_name?: string;
        role?: string;
        email?: string;
        linkedin_url?: string;
        whatsapp?: string;
        phone?: string;
      }>;
      create_opportunity?: {
        title?: string;
        service_line?: ServiceLine;
        estimated_value?: number;
        next_action?: string;
        next_action_date?: string | null;
      };
    };

    const name = (body.name || '').trim();
    if (!name) return jsonError('Company name is required.', 400);

    const domain = normalizeDomain(body.domain || body.website);
    if (domain) {
      const duplicate = await db.findCompanyByDomain(domain);
      if (duplicate) {
        return jsonError(
          `Duplicate domain detected: ${domain} is already tracked under "${duplicate.name}".`,
          409,
          { duplicate }
        );
      }
    }

    const contactEmail = normalizeEmail(body.initial_contact?.email);
    if (contactEmail) {
      const dupContact = await db.findContactByEmail(contactEmail);
      if (dupContact) {
        return jsonError(
          `Duplicate contact email detected: ${contactEmail} already belongs to "${dupContact.full_name}".`,
          409,
          { duplicateContact: dupContact }
        );
      }
    }

    const ownerId =
      body.owner_id !== undefined && canAssignLeads(user) ? body.owner_id : user.id;

    const company = await db.createCompany({
      name,
      website: (body.website || '').trim(),
      domain,
      industry: (body.industry || '').trim(),
      region: (body.region || '').trim(),
      company_size: (body.company_size || '').trim(),
      source: (body.source || 'Manual').trim(),
      source_url: (body.source_url || '').trim(),
      source_post_title: (body.source_post_title || '').trim(),
      source_post_excerpt: (body.source_post_excerpt || '').trim(),
      source_posted_at: (body.source_posted_at || '').trim(),
      date_found: body.date_found || todayIsoDate(),
      buying_signal: (body.buying_signal || '').trim(),
      proposed_pitch: (body.proposed_pitch || '').trim(),
      service_fit: Array.isArray(body.service_fit) ? body.service_fit : [],
      fit_tier: body.fit_tier || 'medium',
      priority: body.priority || '',
      recent_funding: (body.recent_funding || '').trim(),
      funding_date: (body.funding_date || '').trim(),
      outreach_wave: (body.outreach_wave || '').trim(),
      instagram_url: (body.instagram_url || '').trim(),
      facebook_url: (body.facebook_url || '').trim(),
      x_url: (body.x_url || '').trim(),
      owner_id: ownerId,
      notes: (body.notes || '').trim(),
      created_by: user.id,
    });

    const createdContacts = [];
    const seenContactEmails = new Set<string>();

    if (
      body.initial_contact &&
      (body.initial_contact.full_name?.trim() ||
        contactEmail ||
        body.initial_contact.whatsapp?.trim())
    ) {
      const created = await db.createContact({
        company_id: company.id,
        full_name:
          body.initial_contact.full_name?.trim() ||
          contactEmail ||
          body.initial_contact.whatsapp?.trim() ||
          'Primary Contact',
        role: (body.initial_contact.role || '').trim(),
        email: contactEmail,
        linkedin_url: (body.initial_contact.linkedin_url || '').trim(),
        whatsapp: (body.initial_contact.whatsapp || '').trim(),
        phone: (body.initial_contact.phone || '').trim(),
        preferred_channel: contactEmail
          ? 'email'
          : body.initial_contact.whatsapp?.trim()
            ? 'whatsapp'
            : 'linkedin',
        is_primary: true,
        notes: '',
      });
      createdContacts.push(created);
      if (contactEmail) seenContactEmails.add(contactEmail);
    }

    if (Array.isArray(body.initial_contacts)) {
      for (const ct of body.initial_contacts.slice(0, 8)) {
        const em = normalizeEmail(ct?.email);
        const fullName = (ct?.full_name || '').trim();
        const whatsapp = (ct?.whatsapp || '').trim();
        const linkedin = (ct?.linkedin_url || '').trim();
        if (!fullName && !em && !whatsapp && !linkedin) continue;
        if (em) {
          if (seenContactEmails.has(em)) continue;
          const dup = await db.findContactByEmail(em);
          if (dup) continue;
          seenContactEmails.add(em);
        }
        const created = await db.createContact({
          company_id: company.id,
          full_name: fullName || em || whatsapp || 'Discovered Contact',
          role: (ct?.role || '').trim(),
          email: em,
          linkedin_url: linkedin,
          whatsapp,
          phone: (ct?.phone || '').trim(),
          preferred_channel: em ? 'email' : whatsapp ? 'whatsapp' : 'linkedin',
          is_primary: createdContacts.length === 0,
          notes: '',
        });
        createdContacts.push(created);
      }
    }

    const createdContact = createdContacts[0] || null;

    let createdOpportunity = null;
    if (body.create_opportunity?.title?.trim()) {
      createdOpportunity = await db.createOpportunity({
        company_id: company.id,
        title: body.create_opportunity.title.trim(),
        owner_id: ownerId,
        stage: 'new',
        service_line:
          body.create_opportunity.service_line ||
          company.service_fit[0] ||
          'annotation_data',
        estimated_value: Number(body.create_opportunity.estimated_value || 0),
        next_action: (body.create_opportunity.next_action || 'Qualify & send initial outreach').trim(),
        next_action_date: body.create_opportunity.next_action_date || todayIsoDate(),
        paused_until: null,
        source: company.source,
        template_id: null,
        lost_reason: '',
        notes: '',
        created_by: user.id,
      });
    }

    return jsonOk(
      {
        company,
        contact: createdContact,
        contacts: createdContacts,
        opportunity: createdOpportunity,
      },
      201
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to create company.';
    return jsonError(message, 500);
  }
}
