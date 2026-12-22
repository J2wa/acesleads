import { timingSafeEqual } from 'node:crypto';
import { after, NextRequest } from 'next/server';
import { jsonError, jsonOk } from '@/lib/api-helpers';
import {
  ALL_SERVICE_LINE_IDS,
  inferRecommendedOutcomeOffer,
  normalizeDomain,
  normalizeEmail,
  normalizeServiceLine,
} from '@/lib/constants';
import { inquiryDb, deliverEmail, retryInquiries } from '@/lib/inquiries';
import { z } from 'zod';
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

const serviceCodes = new Map<string, ServiceLine>([
  ['speech-collection', 'data_collection'], ['data-collection', 'data_collection'],
  ['robotics', 'data_collection'], ['rlhf', 'model_evaluation'], ['llm', 'model_evaluation'],
  ['safety', 'model_evaluation'], ['annotation', 'annotation_data'], ['music', 'annotation_data'],
  ['vlm', 'annotation_data'], ['speech', 'model_evaluation'], ['legal', 'domain_expert_pods'],
  ['medical', 'domain_expert_pods'], ['pod', 'domain_expert_pods'],
]);

const optionalText = z.string().trim().max(600).optional();
const inquiry = z.object({
  submissionId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,120}$/),
  sourceSite: z.enum(['acesintelligence.xyz','agents.acesintelligence.xyz','business.acesintelligence.xyz']),
  sourcePage: optionalText, campaign: optionalText, name: z.string().trim().min(1).max(120),
  email: z.string().trim().max(254), companyName: optionalText, website: optionalText,
  industry: optionalText, region: optionalText, serviceFocus: optionalText,
  serviceLine: optionalText, serviceCode: z.string().regex(/^[a-z0-9-]{1,64}$/),
  message: z.string().trim().max(6000).optional(), budgetRange: optionalText,
  facebookUrl: optionalText, instagramUrl: optionalText, consent: z.literal(true),
  notifyEmail: z.boolean().default(false), metadata: z.record(z.string().max(60), optionalText).optional(),
});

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
  explicit?: string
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

  const parsed = inquiry.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError('Invalid inquiry or missing consent.', 400);
  const body = parsed.data;
  const name = (body.name || '').trim().slice(0, 120);
  const email = normalizeEmail(body.email);
  const message = (body.message || '').trim().slice(0, 6000);
  const sourceSite = body.sourceSite;
  const sourcePage = (body.sourcePage || '/').trim().slice(0, 200);
  const serviceFocus = (body.serviceFocus || '').trim().slice(0, 400);
  const campaign = (body.campaign || '').trim().slice(0, 150);
  const submissionId = body.submissionId;

  if (!name || !email || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(email)) {
    return jsonError('Valid contact name and email are required.', 400);
  }

  try {
    const client = inquiryDb();
    const serviceLines = inferServiceLines(sourceSite, serviceFocus, message,
      body.serviceLine || (sourceSite === 'acesintelligence.xyz' ? serviceCodes.get(body.serviceCode) : undefined));
    const primaryServiceLine = serviceLines[0];
    const corpDomain = extractCorporateDomain(body.website || '', email);
    const companyName = inferCompanyName(body.companyName || '', name, corpDomain);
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

    const buyingSignal = `Inbound website inquiry (${sourceSite}): ${serviceFocus || primaryServiceLine}${
      body.budgetRange ? ` · Budget: ${body.budgetRange.trim()}` : ''
    }`;

    const { data, error } = await client.rpc('capture_inquiry', { p: {
      submissionId, sourceSite, sourcePage, serviceCode: body.serviceCode, serviceFocus,
      consent: body.consent, notifyEmail: body.notifyEmail, name, email, message,
      companyName, serviceLines, domain: corpDomain, sourceUrl, buyingSignal, notes: fullNotes,
      website: body.website || (corpDomain ? `https://${corpDomain}` : ''),
      industry: body.industry || '', region: body.region || '',
      instagramUrl: normalizeSocialUrl(body.instagramUrl || '', 'instagram'),
      facebookUrl: normalizeSocialUrl(body.facebookUrl || '', 'facebook'),
      pitch: primaryServiceLine === 'business_systems' || primaryServiceLine === 'ai_agents'
        ? 'Schedule discovery call & share interactive ACES workflow prototype'
        : inferRecommendedOutcomeOffer(serviceLines, `${serviceFocus} ${message}`).pitchLine,
    } });
    if (error || !data?.ok || !data.opportunityId || data.submissionId !== submissionId) {
      return jsonError('Could not confirm CRM capture. Retry with the same submission ID.', 500);
    }
    if (data.emailQueued) {
      after(async () => {
        try {
          await deliverEmail(data.id);
          // Also drain older due work between scheduled runs on the Hobby plan.
          if (process.env.INQUIRY_NOTIFICATION_SECRET) await retryInquiries();
        }
        catch { console.error('Inquiry email worker unavailable. Retry scheduled.'); }
      });
    }
    return jsonOk(data, data.duplicate ? 200 : 201);
  } catch {
    return jsonError('Inbound lead storage unavailable.', 503);
  }
}
