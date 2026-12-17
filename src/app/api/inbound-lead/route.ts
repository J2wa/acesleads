import { timingSafeEqual } from 'node:crypto';
import { NextRequest } from 'next/server';
import { jsonError, jsonOk } from '@/lib/api-helpers';
import {
  ALL_SERVICE_LINE_IDS,
  inferRecommendedOutcomeOffer,
  normalizeDomain,
  normalizeEmail,
  normalizeServiceLine,
  todayIsoDate,
} from '@/lib/constants';
import { db } from '@/lib/db';
import type { ServiceLine } from '@/lib/types';

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.com.ph',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'proton.me',
  'protonmail.com',
  'aol.com',
  'ymail.com',
]);

const VALID_SERVICE_LINES = new Set<ServiceLine>(ALL_SERVICE_LINE_IDS);

interface InboundLeadPayload {
  submissionId?: string;
  sourceSite?: string;
  sourcePage?: string;
  campaign?: string;
  name?: string;
  email?: string;
  companyName?: string;
  website?: string;
  industry?: string;
  region?: string;
  serviceFocus?: string;
  serviceLine?: ServiceLine;
  message?: string;
  budgetRange?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  metadata?: Record<string, string | undefined>;
}

function verifySecret(req: NextRequest): boolean {
  const expected = (process.env.ACES_INBOUND_LEAD_SECRET || '').trim();
  if (!expected) return false;

  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const headerToken = (req.headers.get('x-aces-webhook-secret') || '').trim();
  const provided = bearer || headerToken;
  if (!provided) return false;

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function inferServiceLines(
  sourceSite: string,
  serviceFocus: string,
  message: string,
  explicit?: ServiceLine
): ServiceLine[] {
  const normalizedExplicit = normalizeServiceLine(explicit);
  if (normalizedExplicit && VALID_SERVICE_LINES.has(normalizedExplicit)) {
    return [normalizedExplicit];
  }

  const text = `${sourceSite} ${serviceFocus} ${message}`.toLowerCase();
  const lines: ServiceLine[] = [];

  if (sourceSite.includes('agents.acesintelligence.xyz')) {
    lines.push('ai_agents');
  } else if (sourceSite.includes('business.acesintelligence.xyz')) {
    lines.push('business_systems');
    if (/agent|social media|ai employee|messenger|instagram|dm/.test(text)) {
      lines.push('ai_agents');
    }
  } else {
    if (/clinical|medical|soap|healthcare|md|rn|pt|legal|attorney|lawyer|redlin|citation|compliance|domain\s*expert|pod/.test(text)) {
      lines.push('domain_expert_pods');
    }
    if (/egocentric|30fps|vla|robot|manipulation|trajectory|trajectories|gui\s*agent|data\s*collection|capture/.test(text)) {
      lines.push('data_collection');
    }
    if (/eval|rlhf|speech|voice|mos|cmos|turn-taking|reasoning|rubric|red-team|benchmark|hallucination/.test(text)) {
      lines.push('model_evaluation');
    }
    if (/annotat|label|gold\s*dataset|multimodal|vlm|ocr|chart|series-swap|dataset|sft|video|audio|multilingual|taglish|tagalog|code-switch/.test(text)) {
      lines.push('annotation_data');
    }
    if (/business ai|business system|pos|booking|payroll|wholesale/.test(text)) {
      lines.push('business_systems');
    }
    if (/ai agent|agentic|digital employee/.test(text)) {
      lines.push('ai_agents');
    }
  }

  if (lines.length === 0) {
    lines.push('model_evaluation');
  }
  return Array.from(new Set(lines));
}

function hasSubmissionIdInNotes(
  notes: string | null | undefined,
  submissionId: string
): boolean {
  const id = submissionId.trim().toLowerCase();
  if (!id || !notes) return false;
  const target = `submission id: ${id}`;
  return notes
    .split(/\r?\n/)
    .some((line) => line.trim().toLowerCase() === target);
}

function extractCorporateDomain(website: string, email: string): string {
  const fromSite = normalizeDomain(website);
  if (fromSite && !FREE_EMAIL_DOMAINS.has(fromSite)) return fromSite;

  const at = email.indexOf('@');
  if (at > -1) {
    const emailDomain = normalizeDomain(email.slice(at + 1));
    if (emailDomain && !FREE_EMAIL_DOMAINS.has(emailDomain)) return emailDomain;
  }
  return '';
}

function inferCompanyName(companyName: string, contactName: string, corpDomain: string): string {
  const trimmed = companyName.trim();
  if (trimmed) return trimmed;
  if (corpDomain) {
    const base = corpDomain.split('.')[0] || corpDomain;
    return base.charAt(0).toUpperCase() + base.slice(1);
  }
  return `${contactName.trim()} (Inbound Inquiry)`;
}

function normalizeSocialUrl(raw: string, platform: 'facebook' | 'instagram'): string {
  const val = raw.trim();
  if (!val) return '';
  if (/^https?:\/\//i.test(val)) return val;
  const handle = val.replace(/^@+/, '').replace(/^\/+/, '');
  return platform === 'instagram'
    ? `https://instagram.com/${handle}`
    : `https://facebook.com/${handle}`;
}

export async function POST(req: NextRequest) {
  if (!process.env.ACES_INBOUND_LEAD_SECRET?.trim()) {
    return jsonError('Inbound lead webhook is not configured.', 503);
  }
  if (!verifySecret(req)) {
    return jsonError('Unauthorized webhook request.', 401);
  }

  let body: InboundLeadPayload;
  try {
    body = (await req.json()) as InboundLeadPayload;
  } catch {
    return jsonError('Invalid JSON payload.', 400);
  }

  const name = (body.name || '').trim().slice(0, 120);
  const email = normalizeEmail(body.email);
  const message = (body.message || '').trim().slice(0, 5000);
  const sourceSite = (body.sourceSite || 'acesintelligence.xyz').trim().slice(0, 120);
  const sourcePage = (body.sourcePage || '/').trim().slice(0, 200);
  const serviceFocus = (body.serviceFocus || '').trim().slice(0, 180);
  const campaign = (body.campaign || '').trim().slice(0, 150);
  const submissionId = (body.submissionId || '').trim().slice(0, 120);

  if (!name || !email || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email)) {
    return jsonError('Valid contact name and email are required.', 400);
  }

  try {
    if (submissionId) {
      const existingOpps = await db.listOpportunities();
      const duplicateOpp = existingOpps.find((opp) =>
        hasSubmissionIdInNotes(opp.notes, submissionId)
      );
      if (duplicateOpp) {
        return jsonOk(
          {
            ok: true,
            duplicate: true,
            companyId: duplicateOpp.company_id,
            opportunityId: duplicateOpp.id,
            serviceLine: duplicateOpp.service_line,
            sourcePage: sourcePage || null,
            serviceFocus: serviceFocus || null,
            submissionId,
          },
          200
        );
      }
    }

    const team = await db.listTeamMembers();
    const activeTeam = team.filter((m) => m.active);
    const preferredOwner =
      activeTeam.find((m) => m.email.toLowerCase() === 'admin@acesintelligence.xyz') ||
      activeTeam.find((m) => m.role === 'admin') ||
      activeTeam.find((m) => m.role === 'manager') ||
      activeTeam[0] ||
      null;
    const ownerId = preferredOwner?.id ?? null;

    const serviceLines = inferServiceLines(sourceSite, serviceFocus, message, body.serviceLine);
    const primaryServiceLine = serviceLines[0];
    const corpDomain = extractCorporateDomain(body.website || '', email);
    const companyName = inferCompanyName(body.companyName || '', name, corpDomain);
    const sourceLabel = `Inbound · ${sourceSite}`;
    const sourceUrl = `https://${sourceSite.replace(/^https?:\/\//i, '')}${sourcePage.startsWith('/') ? sourcePage : `/${sourcePage}`}`;

    const metaLines: string[] = [
      `Inbound submission from ${sourceSite}${sourcePage}`,
      sourcePage ? `Landing Page: ${sourcePage}` : '',
      sourceUrl ? `Landing URL: ${sourceUrl}` : '',
      serviceFocus ? `Focus / Solution: ${serviceFocus}` : '',
      campaign ? `Campaign: ${campaign}` : '',
      body.budgetRange ? `Budget Range: ${body.budgetRange.trim()}` : '',
      submissionId ? `Submission ID: ${submissionId}` : '',
    ];
    if (body.metadata && typeof body.metadata === 'object') {
      for (const [k, v] of Object.entries(body.metadata)) {
        if (v && String(v).trim()) {
          metaLines.push(`${k}: ${String(v).trim()}`);
        }
      }
    }
    const cleanMeta = metaLines.filter(Boolean).join('\n');
    const fullNotes = [cleanMeta, message ? `\nInquiry Brief:\n${message}` : '']
      .filter(Boolean)
      .join('\n')
      .trim();

    // 1. Find existing company via corporate domain or existing contact email
    let existingContact = await db.findContactByEmail(email);
    let company = corpDomain ? await db.findCompanyByDomain(corpDomain) : null;
    if (!company && existingContact) {
      const allCompanies = await db.listCompanies();
      company = allCompanies.find((c) => c.id === existingContact!.company_id) || null;
    }

    const buyingSignal = `Inbound website inquiry (${sourceSite}): ${serviceFocus || primaryServiceLine}${
      body.budgetRange ? ` · Budget: ${body.budgetRange.trim()}` : ''
    }`;

    let companyCreated = false;
    if (!company) {
      company = await db.createCompany({
        name: companyName,
        website: (body.website || (corpDomain ? `https://${corpDomain}` : '')).trim(),
        domain: corpDomain,
        industry: (body.industry || '').trim(),
        region: (body.region || '').trim(),
        company_size: '',
        source: sourceLabel,
        source_url: sourceUrl,
        source_post_title: serviceFocus || `Inbound lead from ${sourceSite}`,
        source_post_excerpt: message.slice(0, 320),
        source_posted_at: todayIsoDate(),
        date_found: todayIsoDate(),
        buying_signal: buyingSignal,
        proposed_pitch:
          primaryServiceLine === 'business_systems' || primaryServiceLine === 'ai_agents'
            ? 'Schedule discovery call & share interactive ACES workflow prototype'
            : inferRecommendedOutcomeOffer(serviceLines, `${serviceFocus} ${message}`).pitchLine,
        service_fit: serviceLines,
        fit_tier: 'high',
        priority: 'P0',
        recent_funding: '',
        funding_date: '',
        outreach_wave: 'Inbound',
        instagram_url: normalizeSocialUrl(body.instagramUrl || '', 'instagram'),
        facebook_url: normalizeSocialUrl(body.facebookUrl || '', 'facebook'),
        owner_id: ownerId,
        notes: fullNotes,
        created_by: ownerId,
      });
      companyCreated = true;
    } else {
      const mergedServiceFit = Array.from(new Set([...(company.service_fit || []), ...serviceLines]));
      const appendedNotes = company.notes
        ? `${company.notes}\n\n--- New Inbound Inquiry (${todayIsoDate()}) ---\n${fullNotes}`
        : fullNotes;
      company = await db.updateCompany(company.id, {
        service_fit: mergedServiceFit,
        fit_tier: 'high',
        priority: 'P0',
        buying_signal: buyingSignal,
        notes: appendedNotes,
        owner_id: company.owner_id || ownerId,
      });
    }

    // 2. Create or reuse contact
    let contactCreated = false;
    if (!existingContact) {
      existingContact = await db.createContact({
        company_id: company.id,
        full_name: name,
        role: 'Inbound Inquiry',
        email,
        linkedin_url: '',
        whatsapp: '',
        phone: '',
        preferred_channel: 'email',
        is_primary: true,
        notes: `Submitted via ${sourceSite}${sourcePage}`,
      });
      contactCreated = true;
    }

    // 3. Always create a tracked New Opportunity for this inquiry
    const oppTitle = serviceFocus
      ? `${company.name} — ${serviceFocus}`
      : `${company.name} — Inbound ${sourceSite} Inquiry`;

    const opportunity = await db.createOpportunity({
      company_id: company.id,
      title: oppTitle.slice(0, 180),
      owner_id: company.owner_id || ownerId,
      stage: 'new',
      service_line: primaryServiceLine,
      estimated_value: 0,
      next_action: `Respond to inbound inquiry from ${name} (${sourceSite})`,
      next_action_date: todayIsoDate(),
      paused_until: null,
      source: sourceLabel,
      template_id: null,
      lost_reason: '',
      notes: fullNotes,
      created_by: ownerId,
    });

    return jsonOk(
      {
        ok: true,
        companyId: company.id,
        contactId: existingContact.id,
        opportunityId: opportunity.id,
        ownerId: company.owner_id || ownerId,
        serviceLine: primaryServiceLine,
        sourcePage: sourcePage || null,
        serviceFocus: serviceFocus || null,
        submissionId: submissionId || null,
        companyCreated,
        contactCreated,
      },
      201
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to ingest inbound lead.';
    console.error('aces_inbound_lead_error', msg);
    return jsonError('Failed to record inbound lead.', 500);
  }
}
