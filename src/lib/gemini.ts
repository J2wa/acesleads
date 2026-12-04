import { GoogleGenAI } from '@google/genai';
import { normalizeDomain } from './constants';
import { formatEmailBody } from './email-format';
import type { RawScrapedSite } from './scraper';
import type { FitTier, OutreachChannel, OutreachTone, ServiceLine } from './types';

const VALID_SERVICE_LINES: ServiceLine[] = [
  'annotation_data',
  'model_evaluation',
  'business_systems',
  'ai_agents',
];

const VALID_FIT_TIERS: FitTier[] = ['high', 'medium', 'exploratory'];

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';
export const FAST_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export function normalizeGeminiModel(model?: string | null): string {
  const clean = (model || '').trim();
  if (!clean) return DEFAULT_GEMINI_MODEL;
  const lower = clean.toLowerCase();
  if (lower.includes('flash-lite') && (lower.startsWith('gemini-2.5') || lower.startsWith('gemini-2.0') || lower.startsWith('gemini-3.1'))) {
    return FAST_GEMINI_MODEL;
  }
  if (
    lower.startsWith('gemini-2.5') ||
    lower.startsWith('gemini-2.0') ||
    lower.startsWith('gemini-1.5') ||
    lower === 'gemini-3.5-flash' ||
    lower === 'gemini-3.7-flash'
  ) {
    return DEFAULT_GEMINI_MODEL;
  }
  return clean;
}

export function extractJsonBlock<T>(raw: string): T {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1)) as T;
    }
    const firstBracket = cleaned.indexOf('[');
    const lastBracket = cleaned.lastIndexOf(']');
    if (firstBracket >= 0 && lastBracket > firstBracket) {
      return JSON.parse(cleaned.slice(firstBracket, lastBracket + 1)) as T;
    }
    throw new Error('Gemini returned non-JSON output.');
  }
}

function getClient(apiKey: string): GoogleGenAI {
  if (!apiKey.trim()) {
    throw new Error('Gemini API key is not configured. Add it in Settings or GEMINI_API_KEY.');
  }
  return new GoogleGenAI({ apiKey: apiKey.trim() });
}

export interface GeminiModelOption {
  id: string;
  displayName: string;
  description: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
}

interface RawGeminiModel {
  name?: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
}

export async function listAvailableGeminiModels(apiKey: string): Promise<GeminiModelOption[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    throw new Error('Gemini API key is required to fetch available models.');
  }

  const collected: GeminiModelOption[] = [];
  let pageToken = '';

  for (let page = 0; page < 5; page++) {
    const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
    url.searchParams.set('key', cleanKey);
    url.searchParams.set('pageSize', '200');
    if (pageToken) url.searchParams.set('pageToken', pageToken);

    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });

    const data = (await res.json().catch(() => ({}))) as {
      models?: RawGeminiModel[];
      nextPageToken?: string;
      error?: { message?: string };
    };

    if (!res.ok) {
      throw new Error(data.error?.message || `Failed to list Gemini models (HTTP ${res.status}).`);
    }

    for (const m of data.models || []) {
      const methods = m.supportedGenerationMethods || [];
      if (!methods.includes('generateContent') && !methods.includes('createInteraction')) continue;
      const rawName = (m.name || '').trim();
      const id = rawName.replace(/^models\//, '');
      if (!id) continue;
      const lower = id.toLowerCase();
      // Skip deprecated/legacy generations so Settings highlights current Gemini 4 & 3.5+ models
      if (lower.startsWith('gemini-1.5') || lower.startsWith('gemini-2.0') || lower.startsWith('gemini-2.5')) {
        continue;
      }
      collected.push({
        id,
        displayName: (m.displayName || id).trim(),
        description: (m.description || '').trim(),
        inputTokenLimit: m.inputTokenLimit,
        outputTokenLimit: m.outputTokenLimit,
      });
    }

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  // Ensure recommended Gemini 4 / 3.5 Flash-Lite models are always selectable
  const recommendedModels: GeminiModelOption[] = [
    {
      id: 'gemini-4-hydrogen',
      displayName: 'Gemini 4 Hydrogen',
      description: 'Fast, balanced Gemini 4 model for agentic and multimodal tasks',
      inputTokenLimit: 1_048_576,
    },
    {
      id: 'gemini-4-argon',
      displayName: 'Gemini 4 Argon',
      description: 'Efficient frontier reasoning model for fast production loops',
      inputTokenLimit: 1_048_576,
    },
    {
      id: 'gemini-4-neon',
      displayName: 'Gemini 4 Neon',
      description: 'Frontier intelligence with fast end-to-end task completion',
      inputTokenLimit: 1_048_576,
    },
    {
      id: 'gemini-4-carbon',
      displayName: 'Gemini 4 Carbon',
      description: 'Strongest frontier reasoning model for sustained deep analysis',
      inputTokenLimit: 1_048_576,
    },
    {
      id: 'gemini-3.5-flash-lite',
      displayName: 'Gemini 3.5 Flash-Lite',
      description: 'Fastest, lowest-cost 3.5 model for high-throughput execution',
      inputTokenLimit: 1_048_576,
    },
  ];
  const seen = new Set(collected.map((m) => m.id));
  for (const rec of recommendedModels) {
    if (!seen.has(rec.id)) collected.push(rec);
  }

  // Sort newest Gemini 4 models first, then 3.5+, then alphabetical
  const rank = (id: string): number => {
    const l = id.toLowerCase();
    if (l === 'gemini-4-hydrogen') return 1;
    if (l === 'gemini-4-argon') return 2;
    if (l === 'gemini-4-neon') return 3;
    if (l === 'gemini-4-carbon') return 4;
    if (l.startsWith('gemini-4')) return 5;
    if (l === 'gemini-3.5-flash-lite') return 8;
    if (l.startsWith('gemini-3')) return 12;
    if (l.startsWith('gemini-')) return 50;
    return 80;
  };

  return collected.sort((a, b) => {
    const diff = rank(a.id) - rank(b.id);
    if (diff !== 0) return diff;
    return a.id.localeCompare(b.id);
  });
}

export async function testGeminiConnection(
  apiKey: string,
  model = DEFAULT_GEMINI_MODEL
): Promise<{ ok: boolean; model: string; reply: string }> {
  const ai = getClient(apiKey);
  const resolvedModel = normalizeGeminiModel(model);
  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: 'Reply with exactly: ACES_GEMINI_READY',
    store: false,
  });
  const reply = (interaction.output_text || '').trim();
  return { ok: reply.length > 0, model: resolvedModel, reply };
}

const VALID_CHANNELS: OutreachChannel[] = [
  'email',
  'linkedin',
  'whatsapp',
  'call',
  'vendor_application',
  'meeting',
];

export interface EnrichedCompanyExtract {
  company_name: string;
  industry: string;
  region: string;
  company_size: string;
  priority: '' | 'P0' | 'P1' | 'P2';
  recent_funding: string;
  funding_date: string;
  source_post_title: string;
  source_post_excerpt: string;
  source_posted_at: string;
  buying_signal: string;
  proposed_pitch: string;
  service_fit: ServiceLine[];
  fit_tier: FitTier;
  recommended_opp_title: string;
  recommended_opp_value: number;
  recommended_next_action: string;
  scraping_requirements: {
    target_roles: string[];
    data_needs_summary: string;
    follow_up_research: string[];
    missing_fields: string[];
  };
  draft_outreach: {
    channel: OutreachChannel;
    subject: string;
    body: string;
    pitch_summary: string;
  };
  contacts: Array<{
    full_name: string;
    role: string;
    email: string;
    linkedin_url?: string;
    whatsapp?: string;
  }>;
}

export function buildFallbackScrapeDraft(input: {
  companyName: string;
  platform: 'website' | 'instagram' | 'facebook';
  url: string;
  industry: string;
  region: string;
  buyingSignal: string;
  proposedPitch: string;
  serviceFit: ServiceLine[];
  fitTier: FitTier;
  emails: string[];
  phones: string[];
  linkedinUrls: string[];
}): Pick<
  EnrichedCompanyExtract,
  | 'priority'
  | 'recent_funding'
  | 'funding_date'
  | 'recommended_opp_title'
  | 'recommended_opp_value'
  | 'recommended_next_action'
  | 'scraping_requirements'
  | 'draft_outreach'
> {
  const priority: '' | 'P0' | 'P1' | 'P2' =
    input.fitTier === 'high' ? 'P0' : input.fitTier === 'medium' ? 'P1' : 'P2';
  const defaultPitch =
    input.proposedPitch ||
    'Propose a focused 50-sample ACES Intelligence calibration pilot matched to their domain.';
  const missingFields: string[] = [];
  if (input.emails.length === 0) missingFields.push('Direct work email of decision-maker');
  if (input.linkedinUrls.length === 0) missingFields.push('Founder / Head of Data LinkedIn URL');
  if (input.phones.length === 0 && input.platform !== 'website') {
    missingFields.push('WhatsApp or business phone number');
  }
  if (!input.region || input.region === 'Global') missingFields.push('HQ location / timezone');

  const bestChannel: OutreachChannel =
    input.emails.length > 0
      ? 'email'
      : input.phones.length > 0 && input.platform !== 'website'
        ? 'whatsapp'
        : input.linkedinUrls.length > 0
          ? 'linkedin'
          : 'email';

  const sourceLabel =
    input.platform === 'instagram'
      ? 'Instagram profile'
      : input.platform === 'facebook'
        ? 'Facebook page'
        : 'website';

  const subject = `${input.companyName} × ACES Intelligence — Quick Pilot Idea`;
  const body =
    bestChannel === 'whatsapp'
      ? `Hi ${input.companyName} team — saw your ${sourceLabel} and noticed ${input.buyingSignal.slice(0, 140)}. At ACES Intelligence we help teams with vetted data annotation, model evaluation, and custom AI workflows. ${defaultPitch} Open to a quick 10-min chat this week?`
      : `Hi ${input.companyName} team,\n\nI came across your ${sourceLabel} (${input.url}) and noticed: ${input.buyingSignal.slice(0, 180)}.\n\nAt ACES Intelligence (acesintelligence.xyz), we partner with teams on multimodal data annotation, domain-expert model evaluation, internal workflow systems, and custom AI agents.\n\n${defaultPitch}\n\nWould you be open to a quick 15-minute intro or a small 50-sample calibration pilot?\n\nBest,\nACES Intelligence Team`;

  return {
    priority,
    recent_funding: '',
    funding_date: '',
    recommended_opp_title: `${input.companyName} — ACES Pilot`,
    recommended_opp_value: input.fitTier === 'high' ? 35000 : input.fitTier === 'medium' ? 20000 : 12000,
    recommended_next_action: `Send ${bestChannel} outreach & confirm decision-maker`,
    scraping_requirements: {
      target_roles: ['Founder / CEO', 'CTO / Head of AI', 'Head of Data / Operations'],
      data_needs_summary: input.buyingSignal || `Evaluate ACES service fit based on ${sourceLabel}.`,
      follow_up_research: [
        `Check LinkedIn for ${input.companyName} Founders, CTO, or Head of Data`,
        'Verify active hiring posts or product launches for data/eval/automation bottlenecks',
        input.emails.length > 0
          ? `Confirm best contact from extracted emails (${input.emails.slice(0, 2).join(', ')})`
          : 'Find verified work email or LinkedIn profile before sending outreach',
      ],
      missing_fields: missingFields,
    },
    draft_outreach: {
      channel: bestChannel,
      subject,
      body,
      pitch_summary: `Initial ${bestChannel} outreach to ${input.companyName}: ${defaultPitch.slice(0, 120)}`,
    },
  };
}

export async function enrichScrapedWebsiteWithGemini(
  apiKey: string,
  model: string,
  site: RawScrapedSite,
  platform: 'website' | 'instagram' | 'facebook' = 'website'
): Promise<EnrichedCompanyExtract> {
  const ai = getClient(apiKey);

  const prompt = `You are a senior B2B lead research analyst & outbound strategist for ACES Intelligence (acesintelligence.xyz).
ACES Intelligence provides 4 core service lines:
1. "annotation_data": Multimodal data annotation & collection (speech, Tagalog/SEA multilingual, video, egocentric robotics capture, audio/music QA, SFT datasets).
2. "model_evaluation": RLHF, VLM reasoning, rubric co-design, and domain-expert model evaluation (medical/PT, legal, finance, engineering, education).
3. "business_systems": Internal business web systems, workflow tooling, QA dashboards, operational automation.
4. "ai_agents": Custom AI agents / digital employees for inbox triage, research, reporting, and follow-ups.

You are analyzing a scraped ${platform.toUpperCase()} lead. Produce BOTH:
(A) Complete structured CRM + pipeline qualification data
(B) Complete scraping / research requirements (target roles, data needs, follow-up checklist, missing fields)
(C) A ready-to-send personalized outreach draft connected to the best available contact channel (email, whatsapp, or linkedin)

Return ONLY valid JSON matching this exact schema:
{
  "company_name": "Clean official company name",
  "industry": "Concise industry category (e.g., Speech & Voice AI, Healthcare AI, Robotics, E-commerce, Agency)",
  "region": "Headquarters city/country if visible, otherwise Global",
  "company_size": "Estimated band like 1-10, 11-50, 51-200, 201-500, 500+, or Unknown",
  "priority": "P0" | "P1" | "P2",
  "recent_funding": "Detected funding round e.g. $12M Series A, or empty string if none",
  "funding_date": "Detected funding date if any, else empty string",
  "source_post_title": "Short title of the exact job post, social post, announcement, or webpage scraped (e.g. 'Careers Post: CRM Developer')",
  "source_post_excerpt": "Exact verbatim quote or key snippet (1-2 sentences, max 260 chars) directly from the scraped post/page proving the buying signal",
  "source_posted_at": "Exact date the post/job/article was published (YYYY-MM-DD or visible text like 'Nov 2026' / '3 days ago'); empty string if not visible — NEVER fabricate",
  "buying_signal": "1-2 concrete sentences explaining why this company is a promising prospect for ACES based on scraped evidence",
  "proposed_pitch": "1-2 specific sentences on the exact ACES pilot or capability to pitch them",
  "service_fit": ["annotation_data" | "model_evaluation" | "business_systems" | "ai_agents"],
  "fit_tier": "high" | "medium" | "exploratory",
  "recommended_opp_title": "Specific project/pilot title e.g. '<Company> — 50-Sample Calibration Pilot'",
  "recommended_opp_value": 25000,
  "recommended_next_action": "Concrete dated next step for the pipeline",
  "scraping_requirements": {
    "target_roles": ["Top 3-4 decision-maker titles to target or scrape on LinkedIn"],
    "data_needs_summary": "2-3 sentence requirements brief summarizing what data, evaluation, systems, or AI agent scope ACES should prepare",
    "follow_up_research": ["3-4 specific follow-up scraping/verification steps (e.g. careers page, LinkedIn CTO search, product demo check)"],
    "missing_fields": ["Specific missing lead fields to collect next (e.g. CTO email, pricing tier, headcount)"]
  },
  "draft_outreach": {
    "channel": "email" | "whatsapp" | "linkedin",
    "subject": "Crisp subject line (<55 chars) or opener title",
    "body": "Ready-to-send personalized message referencing the scraped ${platform} evidence, zero fluff, clear low-friction CTA. ALWAYS open by addressing the company as a team (e.g. 'Hi <Company> team,') — NEVER address an individual person by name.",
    "pitch_summary": "1-sentence summary for CRM timeline"
  },
  "contacts": [
    { "full_name": "Person name or Team inbox", "role": "Title if found", "email": "email@domain", "linkedin_url": "", "whatsapp": "" }
  ]
}

Platform: ${platform}
URL: ${site.url}
Domain: ${site.domain}
Title: ${site.title}
Site Name: ${site.siteName}
Description: ${site.description}
Detected Page/Post Published Date: ${site.publishedAt || 'not detected in metadata'}
Discovered Emails: ${JSON.stringify(site.emails)}
Discovered LinkedIn URLs: ${JSON.stringify(site.linkedinUrls)}
Discovered Phones / WhatsApp: ${JSON.stringify(site.phones)}

Scraped Content Excerpt:
${site.text.slice(0, 7500)}`;

  const resolvedModel = normalizeGeminiModel(model);
  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: prompt,
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = extractJsonBlock<Partial<EnrichedCompanyExtract>>(interaction.output_text || '{}');
  const serviceFit = Array.isArray(parsed.service_fit)
    ? parsed.service_fit.filter((s): s is ServiceLine => VALID_SERVICE_LINES.includes(s as ServiceLine))
    : [];
  const fitTier = VALID_FIT_TIERS.includes(parsed.fit_tier as FitTier)
    ? (parsed.fit_tier as FitTier)
    : 'medium';

  const companyName = parsed.company_name?.trim() || site.siteName || site.title || site.domain || 'Prospect';
  const industry = parsed.industry?.trim() || 'Technology / AI';
  const region = parsed.region?.trim() || 'Global';
  const buyingSignal =
    parsed.buying_signal?.trim() ||
    site.description ||
    `Sourced from ${site.url} for ACES qualification.`;
  const proposedPitch =
    parsed.proposed_pitch?.trim() ||
    'Propose a focused 50-sample ACES Intelligence pilot matched to their domain.';
  const finalServiceFit: ServiceLine[] = serviceFit.length > 0 ? serviceFit : ['annotation_data'];

  const fallback = buildFallbackScrapeDraft({
    companyName,
    platform,
    url: site.url,
    industry,
    region,
    buyingSignal,
    proposedPitch,
    serviceFit: finalServiceFit,
    fitTier,
    emails: site.emails,
    phones: site.phones,
    linkedinUrls: site.linkedinUrls,
  });

  const rawPriority = (parsed.priority || '').toUpperCase();
  const priority: '' | 'P0' | 'P1' | 'P2' =
    rawPriority === 'P0' || rawPriority === 'P1' || rawPriority === 'P2'
      ? rawPriority
      : fallback.priority;

  const rawReq = parsed.scraping_requirements;
  const scraping_requirements = {
    target_roles:
      Array.isArray(rawReq?.target_roles) && rawReq.target_roles.length > 0
        ? rawReq.target_roles.map((r) => String(r).trim()).filter(Boolean).slice(0, 6)
        : fallback.scraping_requirements.target_roles,
    data_needs_summary:
      rawReq?.data_needs_summary?.trim() || fallback.scraping_requirements.data_needs_summary,
    follow_up_research:
      Array.isArray(rawReq?.follow_up_research) && rawReq.follow_up_research.length > 0
        ? rawReq.follow_up_research.map((r) => String(r).trim()).filter(Boolean).slice(0, 6)
        : fallback.scraping_requirements.follow_up_research,
    missing_fields:
      Array.isArray(rawReq?.missing_fields)
        ? rawReq.missing_fields.map((r) => String(r).trim()).filter(Boolean).slice(0, 6)
        : fallback.scraping_requirements.missing_fields,
  };

  const rawDraft = parsed.draft_outreach;
  const draftChannel =
    rawDraft?.channel && VALID_CHANNELS.includes(rawDraft.channel)
      ? rawDraft.channel
      : fallback.draft_outreach.channel;

  const draft_outreach = {
    channel: draftChannel,
    subject: rawDraft?.subject?.trim() || fallback.draft_outreach.subject,
    body: ensureTeamGreeting(
      rawDraft?.body?.trim() || fallback.draft_outreach.body,
      companyName,
      draftChannel
    ),
    pitch_summary: rawDraft?.pitch_summary?.trim() || fallback.draft_outreach.pitch_summary,
  };

  const oppValNum = Number(parsed.recommended_opp_value);

  return {
    company_name: companyName,
    industry,
    region,
    company_size: parsed.company_size?.trim() || 'Unknown',
    priority,
    recent_funding: parsed.recent_funding?.trim() || '',
    funding_date: parsed.funding_date?.trim() || '',
    source_post_title: parsed.source_post_title?.trim() || site.title?.trim() || '',
    source_post_excerpt:
      parsed.source_post_excerpt?.trim() || site.description?.trim() || site.text.slice(0, 260).trim(),
    source_posted_at: parsed.source_posted_at?.trim() || site.publishedAt || '',
    buying_signal: buyingSignal,
    proposed_pitch: proposedPitch,
    service_fit: finalServiceFit,
    fit_tier: fitTier,
    recommended_opp_title:
      parsed.recommended_opp_title?.trim() || fallback.recommended_opp_title,
    recommended_opp_value:
      Number.isFinite(oppValNum) && oppValNum > 0 ? oppValNum : fallback.recommended_opp_value,
    recommended_next_action:
      parsed.recommended_next_action?.trim() || fallback.recommended_next_action,
    scraping_requirements,
    draft_outreach,
    contacts: Array.isArray(parsed.contacts)
      ? parsed.contacts
          .filter((c) => c && (c.email || c.full_name))
          .slice(0, 8)
          .map((c) => ({
            full_name: c.full_name?.trim() || 'Team Contact',
            role: c.role?.trim() || '',
            email: (c.email || '').trim().toLowerCase(),
            linkedin_url: c.linkedin_url?.trim() || '',
            whatsapp: c.whatsapp?.trim() || '',
          }))
      : [],
  };
}

export function ensureTeamGreeting(
  body: string,
  companyName: string,
  channel: OutreachChannel
): string {
  const trimmed = body.trim();
  const cleanCompany = companyName.trim();
  if (!trimmed || !cleanCompany) return trimmed;
  if (channel === 'call' || channel === 'vendor_application') return trimmed;

  const teamLabel = /\bteam$/i.test(cleanCompany) ? cleanCompany : `${cleanCompany} team`;
  const greetingRe = /^(Hi|Hello|Hey|Dear)\s+([^\n,!:;—–-]{1,60})([,!:;]|(?:\s+[—–-]\s+))/i;
  const match = trimmed.match(greetingRe);
  if (match) {
    const addressee = match[2].trim();
    const punctuation = match[3];
    if (
      addressee.toLowerCase().includes(cleanCompany.toLowerCase()) &&
      /\bteam\b/i.test(addressee)
    ) {
      return trimmed;
    }
    const normalizedPunct = punctuation.trim() === '' ? ',' : punctuation;
    return `${match[1]} ${teamLabel}${normalizedPunct}${trimmed.slice(match[0].length)}`;
  }

  if (channel === 'email' || channel === 'meeting') {
    return `Hi ${teamLabel},\n\n${trimmed}`;
  }
  return trimmed;
}

export async function generateOutreachWithGemini(
  apiKey: string,
  model: string,
  params: {
    companyName: string;
    website?: string;
    industry?: string;
    recentFunding?: string;
    fundingDate?: string;
    buyingSignal?: string;
    proposedPitch?: string;
    contactName?: string;
    contactRole?: string;
    serviceLine: string;
    channel: OutreachChannel;
    tone: OutreachTone;
    senderName: string;
    senderTitle?: string;
    templateBody?: string;
    extraInstructions?: string;
  }
): Promise<{ subject: string; body: string; pitch_summary: string }> {
  const ai = getClient(apiKey);
  const resolvedModel = normalizeGeminiModel(model);
  const teamLabel = /\bteam$/i.test(params.companyName.trim())
    ? params.companyName.trim()
    : `${params.companyName.trim()} team`;
  const isFounderPitch = params.tone === 'founder_pitch';
  const effectiveSenderName = isFounderPitch ? 'Joshua Dela Cruz' : params.senderName;
  const effectiveSenderTitle = isFounderPitch ? 'Founder' : params.senderTitle || '';

  const channelGuidance: Record<OutreachChannel, string> = {
    email: isFounderPitch
      ? `Founder Pitch email: 80–120 words, natural conversational subject line (e.g. "A question about your Tagalog voice demo"), ALWAYS open with "Hi ${teamLabel},", warm direct founder voice, one specific detail noticed in their work, one plain-language task our team can help with, close with ONE easy question they can answer in a single sentence.`
      : `Cold/warm B2B email: 90–140 words, crisp subject line (<55 chars), ALWAYS open with "Hi ${teamLabel}," (address the company as a team, never an individual person), concrete buying signal hook, clear low-friction CTA (15-min call or 50-sample pilot).`,
    linkedin: `LinkedIn message: 45–80 words, conversational and direct, address as "${teamLabel}", no formal email sign-off, short subject/hook.`,
    whatsapp: `WhatsApp business message: 35–65 words, polite, direct, address as "${teamLabel}", easy to reply on mobile.`,
    call: 'Short cold/warm call opener & 3 bullet talking points + objection pivot.',
    vendor_application: 'Structured vendor application pitch: crisp capability summary, QA methodology, turnaround SLA, and pilot readiness (130–200 words).',
    meeting: `Meeting follow-up recap email: ALWAYS open with "Hi ${teamLabel},", clear summary of alignment, next steps, and proposed timeline.`,
  };

  const founderPitchDirective = isFounderPitch
    ? `
FOUNDER PITCH VOICE & RULES (HIGHEST PRIORITY):
- Write in the voice of Joshua Dela Cruz, founder of ACES Intelligence.
- Keep it warm, direct, and conversational — like a founder reaching out to someone whose work genuinely caught their attention. The warmth comes from paying attention to their work, NOT from flattery.
- Open with ONE concrete detail actually observed in ${params.companyName}'s work (from Buying Signal or Extra User Instructions) and explain why it caught your attention. If no specific observable product/demo detail was supplied, use the closest factual detail from context or place a clean bracketed cue like [one specific detail you noticed in their demo/product] so Joshua can fill it in before sending — NEVER invent fake things you saw.
- Connect that detail to ONE concrete task our team can help with, using plain, visual language you'd actually use on a call (e.g., for robotics say "We can record how an upholstery worker handles fabric with both hands" instead of "We provide high-quality egocentric data collection"; for speech say "whether a line sounds like something someone would actually say, even when every word is pronounced correctly").
- Use "I" for Joshua's own experience/perspective and "we" for the ACES team's work.
- SKIP generic praise ("impressive work", "huge fan"), SKIP buzzwords, and NEVER list multiple services or capabilities. Focus on ONE task only.
- Close with ONE easy question they can answer in a single sentence (plus a low-pressure offer to share a short concrete example if helpful).
- Target length: 80–120 words for email.

STYLE BENCHMARK (Speech AI example — adapt naturally to ${params.companyName}'s actual domain, do NOT copy speech details unless they are a speech company):
Subject: A question about your Tagalog voice demo

Hi ${teamLabel},

I listened to your Tagalog demo and noticed [one specific detail about how the voice delivered a line]. That caught my ear because I lead English and Tagalog speech evaluations at ACES Intelligence. One thing we listen for is whether a line sounds like something someone would actually say, even when every word is pronounced correctly.

Do you already have native Tagalog reviewers comparing different versions of the same line? I'd be happy to share a short example of how our team scores two clips and explains the difference.

Best,
Joshua Dela Cruz
Founder, ACES Intelligence
https://acesintelligence.xyz
`
    : '';

  const prompt = `You write high-converting, zero-fluff B2B outreach for ACES Intelligence (acesintelligence.xyz).
About ACES Intelligence:
- Philippines-based with global delivery, connecting vetted domain experts (medical/PT, legal, finance, engineering, multilingual/Tagalog, audio/video QA) with AI labs and enterprises.
- Known for rubric co-design, multi-stage senior review, 50-sample calibration pilots, business workflow systems, and custom AI agents.
- Tone requested: ${params.tone}. Avoid buzzwords like "synergy", "revolutionary", "delve", or "I hope this email finds you well".
- MANDATORY SALUTATION RULE: Always address the company as a team (e.g., "Hi ${teamLabel},"). NEVER address an individual person by first name or full name in the greeting or body, even if a contact is listed for context.
- MANDATORY FORMATTING RULE (EMAILS): Format with clean paragraph line breaks using \\n\\n — NEVER output a single wall-of-text paragraph. Structure every email as:
  1) Greeting on its own line ("Hi ${teamLabel},") followed by a blank line
  2) Opening hook / observed detail (1–2 short sentences) followed by a blank line
  3) Concrete ACES task or pilot offer (1–2 short sentences) followed by a blank line
  4) Easy closing question / CTA (1–2 short sentences) followed by a blank line
  5) Clean sign-off footer with "Best," on its own line, sender name, role + ACES Intelligence, and https://acesintelligence.xyz
${founderPitchDirective}
Channel requirement (${params.channel}): ${channelGuidance[params.channel]}

Prospect context:
- Company: ${params.companyName} (${params.website || 'no website'})
- Industry / Vertical: ${params.industry || 'AI / Tech'}
${params.recentFunding ? `- Recent Funding: ${params.recentFunding}${params.fundingDate ? ` (${params.fundingDate})` : ''}` : ''}
- Recipient role context (address the whole "${teamLabel}", not the individual name): ${params.contactRole || 'Decision-makers'}
- Service line to pitch: ${params.serviceLine}
- Buying signal / Annotation need: ${params.buyingSignal || 'Relevant AI data / evaluation / automation need'}
- Recommended pilot offer / pitch angle: ${params.proposedPitch || 'Start with a focused 50-sample calibration pilot'}
- Sender: ${effectiveSenderName}${effectiveSenderTitle ? `, ${effectiveSenderTitle}` : ''}, ACES Intelligence (https://acesintelligence.xyz)
${params.templateBody ? `- Reference template to adapt (keep greeting addressed to "${teamLabel}"):\n${params.templateBody}` : ''}
${params.extraInstructions ? `- Extra user instructions / observed detail: ${params.extraInstructions}` : ''}

Return ONLY valid JSON:
{
  "subject": "Subject line or short message title",
  "body": "Full formatted message text with real \\n\\n paragraph breaks, ready to send",
  "pitch_summary": "1-sentence summary of what was pitched (for CRM timeline)"
}`;

  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          subject: { type: 'string' },
          body: { type: 'string' },
          pitch_summary: { type: 'string' },
        },
        required: ['subject', 'body', 'pitch_summary'],
      },
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = extractJsonBlock<{ subject?: string; body?: string; pitch_summary?: string }>(
    interaction.output_text || '{}'
  );

  const rawBody = ensureTeamGreeting(parsed.body?.trim() || '', params.companyName, params.channel);
  const formattedBody = formatEmailBody(rawBody, {
    companyName: params.companyName,
    channel: params.channel,
    senderName: effectiveSenderName,
    senderTitle: effectiveSenderTitle,
  });

  return {
    subject: parsed.subject?.trim() || `${params.companyName} × ACES Intelligence`,
    body: formattedBody,
    pitch_summary:
      parsed.pitch_summary?.trim() ||
      `Pitched ACES ${params.serviceLine} via ${params.channel} to ${params.companyName}.`,
  };
}

export async function rephraseOutreachWithGemini(
  apiKey: string,
  model: string,
  params: {
    companyName: string;
    industry?: string;
    serviceLine: string;
    channel: OutreachChannel;
    tone: OutreachTone;
    senderName: string;
    senderTitle?: string;
    draftSubject?: string;
    draftBody: string;
    extraInstructions?: string;
  }
): Promise<{ subject: string; body: string; pitch_summary: string }> {
  const ai = getClient(apiKey);
  const resolvedModel = normalizeGeminiModel(model);
  const teamLabel = /\bteam$/i.test(params.companyName.trim())
    ? params.companyName.trim()
    : `${params.companyName.trim()} team`;
  const isFounderPitch = params.tone === 'founder_pitch';
  const effectiveSenderName = isFounderPitch ? 'Joshua Dela Cruz' : params.senderName;
  const effectiveSenderTitle = isFounderPitch ? 'Founder' : params.senderTitle || '';

  const toneNote = isFounderPitch
    ? `Apply the Founder Pitch voice of Joshua Dela Cruz (Founder, ACES Intelligence): warm, direct, conversational, plain spoken language you'd use on a call, "I" for Joshua's own perspective and "we" for the team's work, skip generic praise and buzzwords, end with one easy single-sentence question, 80–120 words.`
    : `Apply a crisp, natural "${params.tone}" B2B tone with zero buzzwords or fluff.`;

  const prompt = `You are an expert B2B email editor for ACES Intelligence (acesintelligence.xyz).
The user wrote their own personalized outreach draft below. Rephrase and polish it so it reads naturally, cleanly, and persuasively in the requested tone — WITHOUT erasing their specific observations, facts, numbers, links, or intent.

RULES:
- PRESERVE every real detail, observation, and personal point from the user's draft.
- ${toneNote}
- MANDATORY SALUTATION: Always open with "Hi ${teamLabel}," (address the company as a team, never an individual person's name).
- MANDATORY FORMATTING (EMAILS): Use clean \\n\\n paragraph breaks between the greeting, 2–3 short readable body paragraphs, closing question/CTA, and sign-off footer. NEVER output a single wall of text.
- Sign off emails cleanly with:
Best,
${effectiveSenderName}
${effectiveSenderTitle ? `${effectiveSenderTitle}, ACES Intelligence` : 'ACES Intelligence'}
https://acesintelligence.xyz

Context:
- Target Company: ${params.companyName}${params.industry ? ` (${params.industry})` : ''}
- Channel: ${params.channel}
- Service Line: ${params.serviceLine}
- Current Subject: ${params.draftSubject || '(none — suggest a crisp, natural subject line)'}
${params.extraInstructions ? `- Extra polish instructions: ${params.extraInstructions}` : ''}

USER'S PERSONALIZED DRAFT TO REPHRASE:
"""
${params.draftBody.trim()}
"""

Return ONLY valid JSON:
{
  "subject": "Polished subject line (keep user's intent if already strong)",
  "body": "Rephrased, cleanly formatted message with \\n\\n paragraph breaks",
  "pitch_summary": "1-sentence summary of what was pitched (for CRM timeline)"
}`;

  const interaction = await ai.interactions.create({
    model: resolvedModel,
    input: prompt,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          subject: { type: 'string' },
          body: { type: 'string' },
          pitch_summary: { type: 'string' },
        },
        required: ['subject', 'body', 'pitch_summary'],
      },
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = extractJsonBlock<{ subject?: string; body?: string; pitch_summary?: string }>(
    interaction.output_text || '{}'
  );

  const rawBody = ensureTeamGreeting(
    parsed.body?.trim() || params.draftBody.trim(),
    params.companyName,
    params.channel
  );
  const formattedBody = formatEmailBody(rawBody, {
    companyName: params.companyName,
    channel: params.channel,
    senderName: effectiveSenderName,
    senderTitle: effectiveSenderTitle,
  });

  return {
    subject:
      parsed.subject?.trim() ||
      params.draftSubject?.trim() ||
      `${params.companyName} × ACES Intelligence`,
    body: formattedBody,
    pitch_summary:
      parsed.pitch_summary?.trim() ||
      `Personalized ${params.channel} outreach to ${params.companyName}.`,
  };
}

export interface DiscoveredLeadCandidate {
  company_name: string;
  website: string;
  domain: string;
  source_url: string;
  snippet: string;
  buying_signal: string;
}

export async function runDiscoveryScanWithGemini(
  apiKey: string,
  model: string,
  alert: { name: string; query_keywords: string; service_line: ServiceLine },
  existingDomains: string[]
): Promise<{ matches: DiscoveredLeadCandidate[]; grounded: boolean }> {
  const ai = getClient(apiKey);
  const resolvedModel = normalizeGeminiModel(model);
  const excludeList = existingDomains.slice(0, 30).join(', ');

  const prompt = `Find 3 to 5 real companies or organizations currently relevant to this B2B lead discovery alert for ACES Intelligence (AI data annotation, RLHF/model evaluation, business systems, AI agents):
Alert Name: ${alert.name}
Search Keywords / Buying Signals: ${alert.query_keywords}
Target ACES Service Line: ${alert.service_line}
Exclude already-tracked domains: ${excludeList || 'none'}

Return ONLY valid JSON array of 3 to 5 objects:
[
  {
    "company_name": "Company Name",
    "website": "https://companydomain.com",
    "source_url": "https://companydomain.com/careers-or-blog-or-home",
    "snippet": "Brief factual description of what the company builds",
    "buying_signal": "Concrete reason they match '${alert.query_keywords}'"
  }
]`;

  let text = '';
  let grounded = false;

  // Attempt Google Search grounding via Interactions API first; gracefully fallback if unavailable
  try {
    const groundedRes = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      tools: [{ type: 'google_search' }],
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    text = groundedRes.output_text || '';
    grounded = true;
  } catch {
    const standardRes = await ai.interactions.create({
      model: resolvedModel,
      input: prompt,
      generation_config: { thinking_level: 'low' },
      store: false,
    });
    text = standardRes.output_text || '';
    grounded = false;
  }

  const parsed = extractJsonBlock<Array<Partial<DiscoveredLeadCandidate>>>(text);
  const rows = Array.isArray(parsed) ? parsed : [];
  const existingSet = new Set(existingDomains.map((d) => normalizeDomain(d)));

  const matches: DiscoveredLeadCandidate[] = [];
  for (const row of rows) {
    if (!row?.company_name) continue;
    const website = row.website?.trim() || '';
    const domain = normalizeDomain(website);
    if (domain && existingSet.has(domain)) continue;
    matches.push({
      company_name: row.company_name.trim(),
      website: website || (domain ? `https://${domain}` : ''),
      domain,
      source_url: row.source_url?.trim() || website,
      snippet: row.snippet?.trim() || '',
      buying_signal: row.buying_signal?.trim() || `Matched alert: ${alert.name}`,
    });
  }

  return { matches, grounded };
}
