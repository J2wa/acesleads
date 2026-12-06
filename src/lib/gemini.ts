import { GoogleGenAI } from '@google/genai';
import {
  ALL_SERVICE_LINE_IDS,
  inferRecommendedOutcomeOffer,
  normalizeDomain,
  normalizeServiceLine,
} from './constants';
import { inferServiceFitFromBatchRow } from './csv-batch';
import { formatEmailBody, resolveRecipientGreeting } from './email-format';
import type { RawScrapedSite } from './scraper';
import type { FitTier, OutreachChannel, OutreachTone, ServiceLine } from './types';

const VALID_SERVICE_LINES: ServiceLine[] = ALL_SERVICE_LINE_IDS;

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
  const inferredFit =
    input.serviceFit.length > 0
      ? input.serviceFit
      : inferServiceFitFromBatchRow({
          industry: input.industry,
          buying_signal: input.buyingSignal,
          proposed_pitch: input.proposedPitch,
        });
  const outcomeOffer = inferRecommendedOutcomeOffer(
    inferredFit,
    `${input.industry} ${input.buyingSignal} ${input.proposedPitch}`
  );
  const defaultPitch = input.proposedPitch || outcomeOffer.pitchLine;
  const missingFields: string[] = [];
  if (input.emails.length === 0) missingFields.push('Direct work email of decision-maker');
  if (input.linkedinUrls.length === 0) missingFields.push('Founder / Head of AI / Eval Lead LinkedIn URL');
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

  const subject = `50-sample proof for ${input.companyName} (3-day SLA)`;
  const body =
    bestChannel === 'whatsapp'
      ? `Hi ${input.companyName} team — saw your ${sourceLabel} and noticed ${input.buyingSignal.slice(0, 140)}. At ACES Intelligence we deliver finished AI data & evaluation outcomes (AI-pre-labeled + structured disagreement adjudication, <24h Manila overnight SLA). ${defaultPitch} Open to a 3-day 50-Sample Proof Before Scale?`
      : `Hi ${input.companyName} team,\n\nI came across your ${sourceLabel} (${input.url}) and noticed: ${input.buyingSignal.slice(0, 180)}.\n\nAt ACES Intelligence (https://acesintelligence.xyz), we deliver finished AI data & model evaluation outcomes—using AI-pre-labeled first passes plus structured human disagreement adjudication and <24h Manila overnight turnaround.\n\n${defaultPitch}\n\nOpen to running a 50-Sample Proof Before Scale in 3 business days so your team can benchmark our quality directly?\n\nBest,\nJoshua Dela Cruz\nFounder, ACES Intelligence\nhttps://acesintelligence.xyz`;

  return {
    priority,
    recent_funding: '',
    funding_date: '',
    recommended_opp_title: `${input.companyName} — ${outcomeOffer.offerName}`,
    recommended_opp_value: input.fitTier === 'high' ? 42000 : input.fitTier === 'medium' ? 24000 : 12000,
    recommended_next_action: `Send ${bestChannel} outreach pitching ${outcomeOffer.offerName}`,
    scraping_requirements: {
      target_roles: [
        'Founder / CEO / CTO',
        'Head of AI / ML / Post-Training',
        'AI Evaluation Engineer / Data Ops / RLHF Lead',
        'Clinical Safety Lead / Head of Legal AI (if vertical)',
      ],
      data_needs_summary: input.buyingSignal || `Evaluate ACES AI pillar fit based on ${sourceLabel}.`,
      follow_up_research: [
        `Check LinkedIn for ${input.companyName} CTO, Head of Post-Training, AI Evaluation Engineer, or Data Ops Lead`,
        'Check careers & changelog for Seed–Series C funding, recent model/voice/agent launch, or RLHF/eval hiring',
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
      pitch_summary: `Initial ${bestChannel} outreach to ${input.companyName}: ${outcomeOffer.offerName}`,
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

  const prompt = `You are a senior AI-native B2B lead research analyst & outbound strategist for ACES Intelligence (acesintelligence.xyz).
ACES Intelligence delivers 4 flagship AI pillars with outcome-based SLAs (NEVER pitch raw hourly annotators or generic SMB chatbots):
1. "data_collection" — Data Collection (Multimodal & VLA): 30fps egocentric video & manipulation demos, verified GUI agent trajectories, Taglish/SEA & multilingual speech capture, acoustic noise recordings. Outcome offer: 50-Sample Proof Before Scale (3 business days).
2. "annotation_data" — Annotation & Gold Datasets: AI-pre-labeled + structured disagreement adjudication (>98% IAA) for chart/OCR series-swap grounding, ASR transcription/diarization, temporal video action tags & SFT Gold Dataset Packs. Outcome offer: Gold Dataset Pack + 50-Sample Proof Before Scale (3 days).
3. "model_evaluation" — Managed Model Evaluation: MOS/CMOS voice evals, accents/code-switching & turn-taking latency QA, hallucination & citation grounding audits, VLM reasoning benchmarks & pre-release regression suites. Outcome offer: Managed Pre-Release Eval Retainer (<24h Manila Overnight SLA).
4. "domain_expert_pods" — Domain Expert Pods: Dedicated PRC-licensed MD/RN/PT clinicians (SOAP/clinical safety audits, medical VLM reasoning), Bar-admitted attorneys (citation grounding, contract redlining evals, regulatory policy red-teaming), and senior STEM specialists. Outcome offer: Dedicated Specialist Pod + 50-Sample Proof Before Scale (3 days).
(Legacy IDs "business_systems" and "ai_agents" exist ONLY for non-AI legacy ops inquiries — prefer the 4 flagship AI pillars above for all AI labs, robotics/VLA, voice AI, clinical AI, legal AI, and VLM/document AI companies.)

HIGH-INTENT 2026 BUYING SIGNALS TO FLAG:
- Seed–Series C funding rounds
- Recent model, voice agent, VLM, clinical scribe, legal copilot, or GUI/VLA policy launch
- Active hiring for AI Evaluation Engineer, Data Ops, RLHF, or Clinical Safety Lead

You are analyzing a scraped ${platform.toUpperCase()} lead. Produce:
(A) Complete structured CRM + pipeline qualification data matched to the right AI pillar & outcome offer
(B) Complete scraping / research requirements (target roles, data/eval needs, follow-up checklist, missing fields)
(C) A ready-to-send outcome-first outreach draft pitching finished outcomes (AI-pre-labeled + structured disagreement adjudication, 50-Sample Proof Before Scale in 3 business days, <24h Manila overnight turnaround) — NEVER raw hourly annotators or generic SMB chatbots.

Return ONLY valid JSON matching this exact schema:
{
  "company_name": "Clean official company name",
  "industry": "Concise AI modality/vertical (e.g., Voice & Conversational AI, Clinical & Healthcare AI, Legal & Compliance AI, Multimodal VLM / Document AI, Robotics & VLA)",
  "region": "Headquarters city/country if visible, otherwise Global",
  "company_size": "Estimated band like 1-10, 11-50, 51-200, 201-500, 500+, or Unknown",
  "priority": "P0" | "P1" | "P2",
  "recent_funding": "Detected funding round e.g. $18M Series A, or empty string if none",
  "funding_date": "Detected funding date if any, else empty string",
  "source_post_title": "Short title of the exact job post, social post, launch announcement, or webpage scraped",
  "source_post_excerpt": "Exact verbatim quote or key snippet (1-2 sentences, max 260 chars) directly from the scraped post/page proving the buying signal",
  "source_posted_at": "Exact date the post/job/article was published (YYYY-MM-DD or visible text like 'Nov 2026' / '3 days ago'); empty string if not visible — NEVER fabricate",
  "buying_signal": "1-2 concrete sentences highlighting Seed–Series C funding, recent model/voice/agent launch, or AI Eval/Data Ops/RLHF/Clinical Safety hiring based on scraped evidence",
  "proposed_pitch": "1-2 specific sentences naming the exact outcome offer (e.g., 50-Sample Proof Before Scale in 3 days, Managed Pre-Release Eval Retainer with <24h Manila Overnight SLA, Gold Dataset Pack, or Dedicated Specialist Pod)",
  "service_fit": ["data_collection" | "annotation_data" | "model_evaluation" | "domain_expert_pods"],
  "fit_tier": "high" | "medium" | "exploratory",
  "recommended_opp_title": "Specific outcome offer title e.g. '<Company> — 50-Sample Proof Before Scale (3 days)' or '<Company> — Managed Pre-Release Eval Retainer'",
  "recommended_opp_value": 42000,
  "recommended_next_action": "Concrete dated next step for the pipeline",
  "scraping_requirements": {
    "target_roles": ["Top 3-4 decision-maker titles (e.g. CTO, Head of Post-Training, AI Evaluation Engineer, Data Ops Lead, Clinical Safety Lead)"],
    "data_needs_summary": "2-3 sentence brief summarizing their modality-specific data/eval bottleneck and what ACES hands back",
    "follow_up_research": ["3-4 specific verification steps (careers page for RLHF/Eval roles, recent changelog/launch, LinkedIn buyer check)"],
    "missing_fields": ["Specific missing lead fields to collect next (e.g. CTO email, funding round, model modality)"]
  },
  "draft_outreach": {
    "channel": "email" | "whatsapp" | "linkedin",
    "subject": "Crisp subject line (<55 chars) naming the concrete eval/data work",
    "body": "Ready-to-send personalized message referencing the scraped ${platform} evidence, pitching finished outcomes (AI-pre-labeled + structured disagreement adjudication, 50-Sample Proof Before Scale in 3 business days, <24h Manila overnight turnaround), zero fluff, NEVER pitching raw hourly annotators or generic SMB chatbots. ALWAYS open by addressing the company as a team (e.g. 'Hi <Company> team,').",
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
    ? Array.from(
        new Set(
          parsed.service_fit
            .map((s) => normalizeServiceLine(String(s)))
            .filter((s): s is ServiceLine => Boolean(s && VALID_SERVICE_LINES.includes(s)))
        )
      )
    : [];
  const fitTier = VALID_FIT_TIERS.includes(parsed.fit_tier as FitTier)
    ? (parsed.fit_tier as FitTier)
    : 'medium';

  const companyName = parsed.company_name?.trim() || site.siteName || site.title || site.domain || 'Prospect';
  const industry = parsed.industry?.trim() || 'AI & Machine Learning';
  const region = parsed.region?.trim() || 'Global';
  const buyingSignal =
    parsed.buying_signal?.trim() ||
    site.description ||
    `Sourced from ${site.url} for ACES qualification.`;
  const inferredFit =
    serviceFit.length > 0
      ? serviceFit
      : inferServiceFitFromBatchRow({
          industry,
          buying_signal: buyingSignal,
          proposed_pitch: parsed.proposed_pitch || '',
        });
  const finalServiceFit: ServiceLine[] = inferredFit.length > 0 ? inferredFit : ['model_evaluation'];
  const outcomeOffer = inferRecommendedOutcomeOffer(
    finalServiceFit,
    `${industry} ${buyingSignal} ${parsed.proposed_pitch || ''}`
  );
  const proposedPitch = parsed.proposed_pitch?.trim() || outcomeOffer.pitchLine;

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
Write a short, personal founder-to-founder email asking whether the recipient has a current or upcoming AI data or evaluation bottleneck that a managed ACES Intelligence pod can solve. Make it unmistakably clear that Joshua runs an outcome-driven AI data & evaluation partner—NOT an individual job applicant, NOT a staffing agency pitching raw hourly annotators, and NOT a generic SMB chatbot agency.

OUTCOME-FIRST POSITIONING (NON-NEGOTIABLE)
- NEVER pitch raw hourly annotators, generic crowdsourcing, BPO headcount, or generic SMB chatbots/websites.
- ALWAYS pitch FINISHED OUTCOMES built through our hybrid workflow: AI-pre-labeled first passes + structured human disagreement adjudication.
- Highlight ACES Intelligence's approved flagship offers when relevant to the lead's modality:
  1. 50-Sample Proof Before Scale delivered in 3 business days (low-friction proof of quality before any large commitment).
  2. <24h Manila overnight turnaround SLA (US/EU teams ship model runs before EOD and wake up to adjudicated evals / Managed Pre-Release Eval Retainer).
  3. Gold Dataset Packs (>98% adjudicated IAA) and Dedicated Specialist Pods (PRC-licensed MD/RN/PT clinicians, Bar-admitted attorneys, and multimodal/VLA specialists).
- Pick ONE pillar & concrete deliverable matched to the company's modality—never paste the full service catalog:
  * Voice & Conversational AI: MOS/CMOS perceptual evals, regional accents & Taglish/multilingual code-switching QA, acoustic noise testing, and turn-taking latency timestamps returned <24h overnight.
  * Clinical & Healthcare AI: PRC-licensed MD/RN/PT safety audits, clinical note/SOAP hallucination QA, and medical VLM reasoning with senior clinician disagreement adjudication.
  * Legal & Compliance AI: Bar-admitted attorney citation grounding, contract redlining evals, and regulatory policy red-teaming with structured error taxonomies.
  * Multimodal VLM, Document AI & Robotics/VLA: chart/OCR series-swap grounding Gold Dataset Packs, verified GUI agent trajectories, and 30fps egocentric video & manipulation demos.

JOSHUA'S VOICE
Use first person. Use "I" for the introduction and reason for reaching out, and "we" for the work ACES delivers. Sound warm, technically fluent, direct, and grounded in the actual ML/eval workflow. Use plain English, contractions, short paragraphs, and vocabulary the recipient uses. Aim for 75–135 words before the signature. A shorter email is fine.

Choose the opening based on why this lead is in the CRM:
- If someone posted a vendor request, hiring post (AI Evaluation Engineer / Data Ops / RLHF / Clinical Safety Lead), funding round, or model launch, lead with that verified signal. Example: "I saw you're hiring an AI Evaluation Engineer after the Series A—are you also using an external pod for pre-release evals?"
- For cold outreach with a verified company detail, mention one relevant detail briefly, then connect it to the finished outcome. Example: "I saw your team's new voice agent release. Are you running external MOS/CMOS or turn-taking latency evals ahead of updates?"
- If the only reliable information is the company name and modality, ask a straightforward question. Example: "I'm Joshua, founder of ACES Intelligence. Does your team work with external partners on pre-release model evaluation or gold datasets?"
- If this is a reply or an existing relationship, use the last exchange and skip the cold intro.

USE RESEARCH HONESTLY
Only reference company details explicitly present in the lead record or supplied by Joshua. A published launch or funding round is a reason to reach out—it does not prove the company has quality failures. Ask rather than assume. NEVER output bracketed placeholders like "[specific detail]" or invent unverified client names, rates, or claims. Only say a sample is attached if an attachment is present.

ADDRESS THE ACTUAL RECIPIENT
Use "Hi Vincent," for a named recipient and "Hi VoxSEA Labs team," for a general inbox. With a founder, make the email easy to forward to their Head of AI/Data/Eval. With a project owner, ask about the workflow directly. Use one low-friction ask (e.g. a 50-Sample Proof Before Scale in 3 business days or sending a redacted sample rubric/scorecard).

SUBJECT AND SIGNATURE
Write a short subject (<55 chars) that names the finished outcome or modality, such as "50-sample voice eval proof (<24h SLA)" or "Bar-admitted citation evals for LexBridge". Avoid generic subjects like "Potential partnership opportunity."

Sign with:
Best,
Joshua Dela Cruz
Founder, ACES Intelligence
https://acesintelligence.xyz

BEFORE RETURNING THE EMAIL
Silently revise any sentence that sounds like a staffing agency ("hourly annotators", "labelers on demand"), pitches generic SMB chatbots, flatters without specifics ("I was impressed by"), diagnoses an unverified failure, or uses buzzwords ("synergies", "revolutionary", "delve"). Keep research notes and drafting commentary completely out of the recipient-facing email.`;

const DIRECT_INQUIRY_MODE_INSTRUCTIONS = `EMAIL MODE: DIRECT INQUIRY (ACTIVE — FOLLOW THIS EXACT STRUCTURE)
Pick ONE flagship AI pillar & finished outcome that fits the company and ask ONE direct question about it. Keep the entire email ultra-short (2 crisp body paragraphs, roughly 50–85 words before the signature).

STRUCTURE:
Subject: Short, direct question naming the work (e.g. "Overnight voice evals for your releases?" or "External MD/RN/PT pod for SOAP safety QA?").

Hi [First name or Company team],

[Paragraph 1: One brief, honest sentence on how/why you came across them + ONE direct question asking if their team needs help with that specific eval/data outcome right now.]

I run ACES Intelligence. [Paragraph 2: One concrete, plain-English outcome ACES hands back—highlighting AI-pre-labeled + structured disagreement adjudication and either our 50-Sample Proof Before Scale (3 business days) or <24h Manila overnight turnaround. NEVER pitch raw hourly annotators or generic SMB chatbots.]

Best,
Joshua Dela Cruz
Founder, ACES Intelligence
https://acesintelligence.xyz

HONESTY RULE FOR THE OPENING (CRITICAL):
- Use a specific detail ONLY when it is verified in the lead record or explicitly supplied by Joshua.
- NEVER claim you tried a demo or signed up unless Joshua explicitly supplied that fact.
- Never output bracketed placeholders.

REFERENCE EXAMPLE (for a Voice AI company — adapt the concrete outcome to match this lead's actual modality):
Subject: Overnight MOS/CMOS evals for your voice releases?

Hi Maya,

I came across VoxSEA and saw you're shipping multilingual voice agents. Are you working with an external eval pod for accent, code-switching, or turn-taking latency checks before releases?

I run ACES Intelligence. We combine AI-pre-labeled passes with structured human disagreement adjudication and return scored MOS/CMOS & turn-taking reports in <24h Manila overnight—starting with a 50-Sample Proof Before Scale in 3 business days.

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

  const prompt = `Find 3 to 5 real AI companies currently matching this high-intent B2B discovery alert for ACES Intelligence (4 flagship AI pillars: Data Collection [Multimodal & VLA], Annotation & Gold Datasets, Managed Model Evaluation [<24h Manila Overnight SLA], Domain Expert Pods [PRC-licensed MD/RN/PT & Bar-admitted attorneys]):
Alert Name: ${alert.name}
Search Keywords / Modality Signals: ${alert.query_keywords}
Target ACES Pillar: ${alert.service_line}
High-Intent Buying Signals to Prioritize: Seed–Series C funding rounds, recent model/voice/agent/VLM launches, or active hiring for AI Evaluation Engineer / Data Ops / RLHF / Clinical Safety Lead.
Exclude already-tracked domains: ${excludeList || 'none'}
Exclude direct data-labeling competitors (Scale AI, Surge, Toloka, Sama, Appen, Mercor, Turing).

Return ONLY valid JSON array of 3 to 5 objects:
[
  {
    "company_name": "Company Name",
    "website": "https://companydomain.com",
    "source_url": "https://companydomain.com/careers-or-blog-or-announcement",
    "snippet": "Brief factual description of what AI model/agent/modality they build",
    "buying_signal": "Concrete Seed–Series C funding, recent launch, or AI Eval/Data Ops/RLHF/Clinical Safety hiring signal matching '${alert.query_keywords}'"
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
