import { GoogleGenAI } from '@google/genai';
import { normalizeDomain } from './constants';
import { formatEmailBody, resolveRecipientGreeting } from './email-format';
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
  platform: 'website' | 'instagram' | 'facebook' | 'x';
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
  if (input.phones.length === 0 && input.platform !== 'website' && input.platform !== 'x') {
    missingFields.push('WhatsApp or business phone number');
  }
  if (!input.region || input.region === 'Global') missingFields.push('HQ location / timezone');

  const bestChannel: OutreachChannel =
    input.emails.length > 0
      ? 'email'
      : input.phones.length > 0 && input.platform !== 'website' && input.platform !== 'x'
        ? 'whatsapp'
        : input.linkedinUrls.length > 0
          ? 'linkedin'
          : 'email';

  const sourceLabel =
    input.platform === 'instagram'
      ? 'Instagram profile'
      : input.platform === 'facebook'
        ? 'Facebook page'
        : input.platform === 'x'
          ? 'X (Twitter) post/profile'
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
  platform: 'website' | 'instagram' | 'facebook' | 'x' = 'website'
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

const JOSHUA_OUTREACH_WRITING_INSTRUCTIONS = `PURPOSE
Write a short, personal email asking whether the recipient has a current or upcoming project that an external ACES team could support. Write on behalf of a founder offering a managed team. Make that clear enough that the recipient won't mistake the message for an individual job application, a request for a product demo, or a vague invitation to collaborate.

JOSHUA'S VOICE
Use first person. Use "I" for the introduction and the reason for reaching out, and "we" for the work ACES can deliver. Sound warm, direct, and comfortable discussing the actual work. Use plain English, contractions, short paragraphs, and vocabulary the recipient uses. Aim for 75–130 words before the signature. A shorter email is fine.

Choose the opening based on why this lead is in the CRM:
- If someone posted a vendor request, team opening, or project brief, lead with that. Example: "I saw your post looking for a team of video annotators. Are you still considering annotation partners for the project?"
- For cold outreach with a verified company detail, mention one relevant detail briefly, then connect it to the service. Example: "I saw your team's update on rescoring completed traces. Are you looking for an external team to review any of those rollouts?"
- If the only reliable information is the company name and its area of work, ask a straightforward question. Example: "I'm Joshua, founder of ACES Intelligence. Does your team work with external partners on data annotation or model evaluation?"
- If this is a reply or an existing relationship, use the last exchange. Skip the cold introduction when the recipient already knows Joshua.

MAKE THE OFFER CONCRETE
Pick one service that fits the lead. Describe what ACES would actually hand back. For speech evaluation, that might be A/B ratings with timestamped reasons. For agent evaluation, it might be scored traces with the action that explains each disagreement. For a business prospect, describe the relevant website, booking system, or workflow we could build. Avoid inserting the full ACES service list.

Use a pilot size, turnaround, rate, headcount, language, client name, or availability claim ONLY if it is approved for this campaign or explicitly supplied by Joshua for this lead. Never copy "100 traces in three days" or "50-sample pilot" into a lead just because it appeared in an example. Offer to share a sample when appropriate. Only say a sample is attached if an attachment is present.

USE RESEARCH HONESTLY
Use company details supported by a source in the lead record or explicitly supplied by Joshua. A published feature is a reason to reach out. It does not establish that the company has quality problems, outsources the work, or is hiring vendors. Ask about those points. If research is missing, use the direct opening above. NEVER output a placeholder such as "[specific detail you noticed]" or "[insert detail]".

ADDRESS THE ACTUAL RECIPIENT
Use "Hi Vincent," for a named recipient and "Hi Prime Intellect team," for a general inbox. With a founder, make the email easy to forward. With a project owner, ask about the project directly. Use one main ask. A brief offer to send a sample can support it without adding a meeting request.

SUBJECT AND SIGNATURE
Write a short subject that names the work, such as "Human review for Lab rollouts" or "Annotation team for your video project." Avoid generic subjects like "Potential partnership opportunity."

Sign with:
Best,
Joshua Dela Cruz
Founder, ACES Intelligence
https://acesintelligence.xyz

BEFORE RETURNING THE EMAIL
Silently revise any sentence that sounds like a sales template, flatters the recipient without saying anything specific, diagnoses a problem we haven't verified, or repeats the offer. Avoid phrases such as "I was impressed by," "that caught my attention because," "explore synergies," and "backed by 200 SMEs." Use the lead's concrete details in their place.

When Joshua asks for a revision, preserve the facts and any wording he explicitly wants to keep. If he says "ask if they have an opening for a team," move that question near the top. If he says "make it warmer," make the phrasing more conversational while keeping the offer specific. If he says "just ask if they have other projects," narrow the email to that question.

Keep research notes and drafting commentary completely out of the recipient-facing email.`;

const DIRECT_INQUIRY_MODE_INSTRUCTIONS = `EMAIL MODE: DIRECT INQUIRY (ACTIVE — FOLLOW THIS EXACT STRUCTURE)
Pick ONE service that fits the company and ask ONE direct question about it. Keep the entire email ultra-short (2 crisp body paragraphs, roughly 45–80 words before the signature).

STRUCTURE:
Subject: Short, direct question naming the work (e.g. "Do you work with outside annotation teams?" or "Do you need help evaluating generated speech?").

Hi [First name or Company team],

[Paragraph 1: One brief, honest sentence on how/why you came across them + ONE direct question asking if their team needs help with that specific task right now.]

I run ACES Intelligence. [Paragraph 2: One concrete, plain-English example of what ACES can actually hand back for their team — never a full service list, never unapproved pilot/rate/headcount claims.]

Best,
Joshua Dela Cruz
Founder, ACES Intelligence
https://acesintelligence.xyz

HONESTY RULE FOR THE OPENING (CRITICAL):
- Use a specific detail ONLY when it is verified in the lead record or explicitly supplied by Joshua.
- Example: "I found your website while trying out your text-to-speech demo." works ONLY if Joshua explicitly said he tried their demo. NEVER claim you tried a demo, signed up, or used a product unless Joshua explicitly supplied that fact!
- If all we know is what's on the website / company profile, use a simpler, completely honest opening such as: "I came across [Company] and saw you build [what they build]. Do you need any help with [relevant task] right now?"
- Never output bracketed placeholders such as "[specific project or product]" or "[relevant task]".

REFERENCE EXAMPLE (for a speech AI company — adapt the concrete example to fit this lead's actual work, do NOT copy speech evaluation onto non-speech companies):
Subject: Do you need help evaluating generated speech?

Hi Maya,

I found your website while trying out your text-to-speech demo. Do you need any help reviewing the audio your models generate?

I run ACES Intelligence. Our evaluators can listen to two versions of the same line, flag where the delivery sounds off, and explain which version they’d choose and why.

Best,
Joshua Dela Cruz
Founder, ACES Intelligence
https://acesintelligence.xyz`;

function ensureRecipientGreeting(
  body: string,
  companyName: string,
  channel: OutreachChannel,
  recipientName?: string
): string {
  const trimmed = (body || '').trim();
  if (!trimmed) return trimmed;
  if (channel !== 'email' && channel !== 'meeting') return trimmed;

  const { greetingTarget } = resolveRecipientGreeting(companyName, recipientName);
  const greetingRe = /^(Hi|Hello|Hey|Dear)\s+([^\n,!:;—–-]{1,65})([,!:;]|\s*$)/i;
  const match = trimmed.match(greetingRe);
  if (match) {
    const punctuation = match[3];
    const normalizedPunct = punctuation.trim() === '' ? ',' : punctuation;
    return `${match[1]} ${greetingTarget}${normalizedPunct}${trimmed.slice(match[0].length)}`;
  }

  return `Hi ${greetingTarget},\n\n${trimmed}`;
}

export async function generateOutreachWithGemini(
  apiKey: string,
  model: string,
  params: {
    companyName: string;
    website?: string;
    industry?: string;
    source?: string;
    sourceUrl?: string;
    sourcePostTitle?: string;
    sourcePostExcerpt?: string;
    recentFunding?: string;
    fundingDate?: string;
    buyingSignal?: string;
    proposedPitch?: string;
    notes?: string;
    contactName?: string;
    contactRole?: string;
    lastOutreachSummary?: string;
    serviceLine: string;
    channel: OutreachChannel;
    tone: OutreachTone;
    senderName: string;
    senderTitle?: string;
    templateBody?: string;
    extraInstructions?: string;
    previousSubject?: string;
    previousBody?: string;
    isRegenerate?: boolean;
  }
): Promise<{ subject: string; body: string; pitch_summary: string }> {
  const ai = getClient(apiKey);
  const resolvedModel = normalizeGeminiModel(model);
  const { greetingTarget, isNamedPerson } = resolveRecipientGreeting(
    params.companyName,
    params.contactName
  );
  const isDirectInquiry = params.tone === 'direct_inquiry';
  const isJoshuaPrimaryMode =
    params.tone === 'founder_pitch' || params.tone === 'direct_inquiry';
  const isFounderVoice = isJoshuaPrimaryMode || params.channel === 'email';
  const effectiveSenderName = isJoshuaPrimaryMode
    ? 'Joshua Dela Cruz'
    : params.senderName?.trim() || 'Joshua Dela Cruz';
  const effectiveSenderTitle = isJoshuaPrimaryMode
    ? 'Founder'
    : params.senderTitle?.trim() || 'Founder';

  const toneAdjustment = isDirectInquiry
    ? 'ACTIVE MODE: Direct inquiry — ultra-short 2-paragraph email (roughly 45–80 words before signature). Pick ONE service, ask ONE direct question, start paragraph 2 with "I run ACES Intelligence." plus ONE concrete example of what ACES can do for their team. Use specific details ONLY if verified.'
    : params.tone === 'founder_pitch'
      ? 'Primary voice: Joshua Dela Cruz (Founder, ACES Intelligence) exactly as specified above.'
      : `Apply Joshua's exact structure, honesty rules, and managed-team positioning above, leaning slightly "${params.tone}" in phrasing while staying warm, direct, and plain-English.`;

  const channelGuidance: Record<OutreachChannel, string> = {
    email: isDirectInquiry
      ? `Direct inquiry email (roughly 45–80 words before signature — exactly 2 short body paragraphs). Open with "Hi ${greetingTarget},". Use real \\n\\n paragraph breaks between greeting, the 2 short paragraphs, and signature.`
      : `First-contact or follow-up email (75–130 words before signature; shorter is fine). Open with "Hi ${greetingTarget},". Use real \\n\\n paragraph breaks between greeting, short paragraphs, and signature.`,
    linkedin: `LinkedIn message (45–80 words), warm and direct in Joshua's voice, opening with "Hi ${greetingTarget},", no formal email signature.`,
    whatsapp: `WhatsApp message (35–65 words), polite and direct in Joshua's voice, easy to answer on mobile.`,
    call: 'Short call opener in Joshua’s plain-English voice + 3 concise talking points.',
    vendor_application:
      'Clear, concrete vendor application note from Joshua Dela Cruz on behalf of a managed ACES team (110–180 words), sticking strictly to verified facts and one concrete deliverable.',
    meeting: `Follow-up email in Joshua's voice opening with "Hi ${greetingTarget},", referencing the prior conversation directly and skipping any cold intro.`,
  };

  const regenerateBlock =
    params.isRegenerate && params.previousBody?.trim()
      ? `
REGENERATION / REVISION CONTEXT:
Joshua is regenerating or revising this existing draft. Preserve verified facts and any wording he wants to keep, and apply any extra instructions below cleanly while strictly following Joshua's writing instructions:
- Previous Subject: ${params.previousSubject || '(none)'}
- Previous Draft:
"""
${params.previousBody.trim()}
"""`
      : '';

  const prompt = `You write outreach messages in the exact voice of Joshua Dela Cruz, Founder of ACES Intelligence (https://acesintelligence.xyz).

${JOSHUA_OUTREACH_WRITING_INSTRUCTIONS}
${isDirectInquiry ? `\n${DIRECT_INQUIRY_MODE_INSTRUCTIONS}\n` : ''}
ADDITIONAL CHANNEL & TONE GUIDANCE:
- ${toneAdjustment}
- Channel (${params.channel}): ${channelGuidance[params.channel]}
- Greeting to use: "Hi ${greetingTarget}," (${
    isNamedPerson
      ? `named recipient: ${params.contactName}${params.contactRole ? `, ${params.contactRole}` : ''}`
      : 'general company inbox'
  })
- Signature to use for emails:
Best,
${effectiveSenderName}
${effectiveSenderTitle ? `${effectiveSenderTitle}, ACES Intelligence` : 'ACES Intelligence'}
https://acesintelligence.xyz
- Formatting: Use real blank-line paragraph breaks (\\n\\n). Never return a single wall of text. Never include placeholders like "[specific detail]" or any drafting commentary.

LEAD RECORD CONTEXT (ONLY use details explicitly supported here or supplied by Joshua below — do not invent or assume anything else):
- Company: ${params.companyName}${params.website ? ` (${params.website})` : ''}
- Industry / Area of Work: ${params.industry || 'Not specified'}
- Lead Source: ${params.source || 'Not specified'}${params.sourceUrl ? ` (${params.sourceUrl})` : ''}
${params.sourcePostTitle ? `- Source Post / Brief Title: ${params.sourcePostTitle}` : ''}
${params.sourcePostExcerpt ? `- Source Post / Brief Excerpt: ${params.sourcePostExcerpt}` : ''}
${params.recentFunding ? `- Recent Funding: ${params.recentFunding}${params.fundingDate ? ` (${params.fundingDate})` : ''}` : ''}
- Recipient: ${
    isNamedPerson
      ? `${params.contactName}${params.contactRole ? ` (${params.contactRole})` : ''}`
      : `General inbox (${greetingTarget})`
  }
- Target Service Line: ${params.serviceLine}
- CRM Buying Signal / Verified Note: ${params.buyingSignal || 'None recorded — use the direct opening if no verified detail is supplied'}
- Proposed Angle in CRM: ${params.proposedPitch || 'None recorded'}
${params.notes ? `- CRM Notes: ${params.notes.slice(0, 600)}` : ''}
${params.lastOutreachSummary ? `- Previous Exchange / Existing Relationship: ${params.lastOutreachSummary}` : '- Relationship: First contact (no prior exchange logged)'}
${params.templateBody ? `- Reference template to adapt:\n${params.templateBody}` : ''}
${params.extraInstructions ? `- Explicit instructions or details supplied by Joshua: ${params.extraInstructions}` : ''}${regenerateBlock}

Return ONLY valid JSON:
{
  "subject": "Short subject naming the work (never generic)",
  "body": "Finished recipient-facing email with real \\n\\n paragraph breaks and zero placeholders or commentary",
  "pitch_summary": "1-sentence summary for CRM timeline"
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

  const rawBody = ensureRecipientGreeting(
    parsed.body?.trim() || '',
    params.companyName,
    params.channel,
    params.contactName
  );
  const formattedBody = formatEmailBody(rawBody, {
    companyName: params.companyName,
    recipientName: params.contactName,
    channel: params.channel,
    senderName: isFounderVoice ? effectiveSenderName : params.senderName,
    senderTitle: isFounderVoice ? effectiveSenderTitle : params.senderTitle,
  });

  return {
    subject: parsed.subject?.trim() || `External team for ${params.companyName}`,
    body: formattedBody,
    pitch_summary:
      parsed.pitch_summary?.trim() ||
      `First-contact ${params.channel} outreach to ${params.companyName} (${params.serviceLine}).`,
  };
}

export async function rephraseOutreachWithGemini(
  apiKey: string,
  model: string,
  params: {
    companyName: string;
    website?: string;
    industry?: string;
    source?: string;
    sourcePostTitle?: string;
    sourcePostExcerpt?: string;
    buyingSignal?: string;
    contactName?: string;
    contactRole?: string;
    lastOutreachSummary?: string;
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
  const { greetingTarget, isNamedPerson } = resolveRecipientGreeting(
    params.companyName,
    params.contactName
  );
  const isDirectInquiry = params.tone === 'direct_inquiry';
  const isJoshuaPrimaryMode =
    params.tone === 'founder_pitch' || params.tone === 'direct_inquiry';
  const effectiveSenderName = isJoshuaPrimaryMode
    ? 'Joshua Dela Cruz'
    : params.senderName?.trim() || 'Joshua Dela Cruz';
  const effectiveSenderTitle = isJoshuaPrimaryMode
    ? 'Founder'
    : params.senderTitle?.trim() || 'Founder';

  const toneNote = isDirectInquiry
    ? 'Revise into Email Mode: Direct Inquiry — 2 ultra-short paragraphs (roughly 45–80 words before signature): one honest opening + one direct question, followed by "I run ACES Intelligence." and one concrete example of what ACES can hand back. Only keep verified facts.'
    : params.tone === 'founder_pitch'
      ? 'Revise in the exact voice of Joshua Dela Cruz (Founder, ACES Intelligence) following all rules above.'
      : `Revise in Joshua's clear, direct, plain-English founder voice with a "${params.tone}" tilt, keeping all facts and honest-research rules above.`;

  const prompt = `You are revising and polishing an outreach email written or drafted by Joshua Dela Cruz, Founder of ACES Intelligence (https://acesintelligence.xyz).

${JOSHUA_OUTREACH_WRITING_INSTRUCTIONS}
${isDirectInquiry ? `\n${DIRECT_INQUIRY_MODE_INSTRUCTIONS}\n` : ''}
REVISION RULES (CRITICAL):
- Preserve the facts, observations, numbers, links, and any wording Joshua explicitly wants to keep in his draft below.
- ${toneNote}
- Greeting to use: "Hi ${greetingTarget}," (${
    isNamedPerson
      ? `named recipient: ${params.contactName}${params.contactRole ? `, ${params.contactRole}` : ''}`
      : 'general company inbox'
  })
- Formatting: Use clean \\n\\n paragraph breaks between the greeting, short body paragraphs, and sign-off footer. NEVER output a single wall of text, placeholders, or drafting commentary.
- Sign off emails cleanly with:
Best,
${effectiveSenderName}
${effectiveSenderTitle ? `${effectiveSenderTitle}, ACES Intelligence` : 'ACES Intelligence'}
https://acesintelligence.xyz

LEAD RECORD CONTEXT:
- Target Company: ${params.companyName}${params.website ? ` (${params.website})` : ''}${params.industry ? ` · ${params.industry}` : ''}
- Recipient: ${
    isNamedPerson
      ? `${params.contactName}${params.contactRole ? ` (${params.contactRole})` : ''}`
      : `General inbox (${greetingTarget})`
  }
- Channel: ${params.channel}
- Service Line: ${params.serviceLine}
${params.source ? `- Lead Source: ${params.source}` : ''}
${params.sourcePostTitle ? `- Source Post / Brief: ${params.sourcePostTitle}` : ''}
${params.sourcePostExcerpt ? `- Source Excerpt: ${params.sourcePostExcerpt}` : ''}
${params.buyingSignal ? `- CRM Buying Signal: ${params.buyingSignal}` : ''}
${params.lastOutreachSummary ? `- Prior Exchange: ${params.lastOutreachSummary}` : ''}
- Current Subject: ${params.draftSubject || '(none — write a short subject that names the work)'}
${params.extraInstructions ? `- Explicit revision instructions from Joshua: ${params.extraInstructions}` : ''}

DRAFT TO REVISE / REGENERATE:
"""
${params.draftBody.trim()}
"""

Return ONLY valid JSON:
{
  "subject": "Short subject naming the work (keep user's intent if already strong)",
  "body": "Finished recipient-facing message with \\n\\n paragraph breaks and zero placeholders or commentary",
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

  const rawBody = ensureRecipientGreeting(
    parsed.body?.trim() || params.draftBody.trim(),
    params.companyName,
    params.channel,
    params.contactName
  );
  const formattedBody = formatEmailBody(rawBody, {
    companyName: params.companyName,
    recipientName: params.contactName,
    channel: params.channel,
    senderName: effectiveSenderName,
    senderTitle: effectiveSenderTitle,
  });

  return {
    subject:
      parsed.subject?.trim() ||
      params.draftSubject?.trim() ||
      `External team for ${params.companyName}`,
    body: formattedBody,
    pitch_summary:
      parsed.pitch_summary?.trim() ||
      `Revised ${params.channel} outreach to ${params.companyName}.`,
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
