import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { normalizeDomain, normalizeEmail } from './constants';
import { buildFallbackScrapeDraft } from './gemini';
import { scrapeWebsiteUrl } from './scraper';
import type {
  AutoHuntChannel,
  AutoHuntedLead,
  AutoHuntPlan,
  Company,
  FitTier,
  OutreachChannel,
  ServiceLine,
} from './types';

const VALID_SERVICE_LINES: ServiceLine[] = [
  'annotation_data',
  'model_evaluation',
  'business_systems',
  'ai_agents',
];

const VALID_FIT_TIERS: FitTier[] = ['high', 'medium', 'exploratory'];

const VALID_OUTREACH_CHANNELS: OutreachChannel[] = [
  'email',
  'linkedin',
  'whatsapp',
  'call',
  'vendor_application',
  'meeting',
];

function extractJson<T>(raw: string): T {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const firstObj = cleaned.indexOf('{');
    const lastObj = cleaned.lastIndexOf('}');
    const firstArr = cleaned.indexOf('[');
    const lastArr = cleaned.lastIndexOf(']');

    if (firstArr >= 0 && lastArr > firstArr && (firstObj < 0 || firstArr < firstObj)) {
      return JSON.parse(cleaned.slice(firstArr, lastArr + 1)) as T;
    }
    if (firstObj >= 0 && lastObj > firstObj) {
      return JSON.parse(cleaned.slice(firstObj, lastObj + 1)) as T;
    }
    throw new Error('Gemini returned non-JSON output.');
  }
}

async function generateWithGroundingFallback(
  ai: GoogleGenAI,
  model: string,
  prompt: string
): Promise<{ text: string; grounded: boolean }> {
  try {
    const groundedRes = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    const text = (groundedRes.text || '').trim();
    if (text) return { text, grounded: true };
  } catch {
    // Fallback to standard structured JSON generation if Google Search grounding is unavailable
  }

  const stdRes = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
    },
  });
  return { text: (stdRes.text || '').trim(), grounded: false };
}

function cleanUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.includes('.')) return `https://${trimmed}`;
  return '';
}

function cleanSocialUrl(raw: string | undefined, platform: 'instagram' | 'facebook'): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    if (platform === 'instagram' && /instagram\.com|instagr\.am/i.test(trimmed)) return trimmed;
    if (platform === 'facebook' && /facebook\.com|fb\.com|fb\.me/i.test(trimmed)) return trimmed;
    return '';
  }
  const handle = trimmed.replace(/^@+/, '').replace(/^\/+|\/+$/g, '');
  if (!handle || handle.includes(' ')) return '';
  return platform === 'instagram'
    ? `https://www.instagram.com/${handle}/`
    : `https://www.facebook.com/${handle}`;
}

export async function planAutoHuntStrategy(
  apiKey: string,
  model: string,
  requirementPrompt: string,
  options: {
    channels: AutoHuntChannel[];
    serviceLine: ServiceLine | 'auto';
    region: string;
  }
): Promise<AutoHuntPlan> {
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });

  const fallback: AutoHuntPlan = {
    summary: `Multi-channel prospect hunt for "${requirementPrompt}" across ${options.channels.join(', ')} (${options.region || 'Global'}).`,
    ideal_customer_profile: `Companies & organizations matching "${requirementPrompt}" that benefit from ACES Intelligence data annotation, model evaluation, business systems, or AI agents.`,
    google_queries: options.channels.includes('google')
      ? [
          `${requirementPrompt} ${options.region !== 'Global' ? options.region : ''} companies partnership`,
          `${requirementPrompt} AI startup vendor RFP contact`,
        ]
      : [],
    facebook_queries: options.channels.includes('facebook')
      ? [
          `site:facebook.com ${requirementPrompt} ${options.region !== 'Global' ? options.region : ''}`,
          `site:facebook.com "${requirementPrompt}" official page`,
        ]
      : [],
    instagram_queries: options.channels.includes('instagram')
      ? [
          `site:instagram.com ${requirementPrompt} ${options.region !== 'Global' ? options.region : ''}`,
          `site:instagram.com "${requirementPrompt}" startup OR company`,
        ]
      : [],
  };

  try {
    const prompt = `You are a lead-sourcing strategist for ACES Intelligence (acesintelligence.xyz — multimodal data annotation, RLHF/model evaluation, business systems, AI agents).
User prompt / pipeline requirement: "${requirementPrompt}"
Target region: ${options.region || 'Global'}
Target service line: ${options.serviceLine === 'auto' ? 'Auto-match best ACES service lines' : options.serviceLine}
Enabled scraping channels: ${options.channels.join(', ')}

Construct a crisp multi-channel scraping plan. Return ONLY valid JSON:
{
  "summary": "1-2 sentence strategy summary explaining how we will source companies for this prompt",
  "ideal_customer_profile": "1 sentence defining the exact target business profile",
  "google_queries": ["2-3 high-intent Google Search queries for websites/partnerships/RFPs"],
  "facebook_queries": ["2-3 site:facebook.com queries to find relevant Facebook business pages"],
  "instagram_queries": ["2-3 site:instagram.com queries to find relevant Instagram business accounts"]
}`;

    const res = await ai.models.generateContent({
      model,
      contents: prompt,
      config: { responseMimeType: 'application/json' },
    });
    const parsed = extractJson<Partial<AutoHuntPlan>>(res.text || '{}');
    return {
      summary: parsed.summary?.trim() || fallback.summary,
      ideal_customer_profile:
        parsed.ideal_customer_profile?.trim() || fallback.ideal_customer_profile,
      google_queries:
        options.channels.includes('google') && Array.isArray(parsed.google_queries) && parsed.google_queries.length > 0
          ? parsed.google_queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : fallback.google_queries,
      facebook_queries:
        options.channels.includes('facebook') && Array.isArray(parsed.facebook_queries) && parsed.facebook_queries.length > 0
          ? parsed.facebook_queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : fallback.facebook_queries,
      instagram_queries:
        options.channels.includes('instagram') && Array.isArray(parsed.instagram_queries) && parsed.instagram_queries.length > 0
          ? parsed.instagram_queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : fallback.instagram_queries,
    };
  } catch {
    return fallback;
  }
}

interface RawCandidateFromGemini {
  company_name?: string;
  website?: string;
  instagram_url?: string;
  facebook_url?: string;
  source_url?: string;
  industry?: string;
  region?: string;
  company_size?: string;
  priority?: string;
  recent_funding?: string;
  funding_date?: string;
  buying_signal?: string;
  proposed_pitch?: string;
  service_fit?: string[];
  fit_tier?: string;
  recommended_opp_title?: string;
  recommended_opp_value?: number;
  recommended_next_action?: string;
  emails?: string[];
  phones?: string[];
  linkedin_urls?: string[];
  contacts?: Array<{
    full_name?: string;
    role?: string;
    email?: string;
    linkedin_url?: string;
    whatsapp?: string;
  }>;
  draft_outreach?: {
    channel?: string;
    subject?: string;
    body?: string;
    pitch_summary?: string;
  };
}

async function huntSingleChannel(
  ai: GoogleGenAI,
  model: string,
  channel: AutoHuntChannel,
  requirementPrompt: string,
  queries: string[],
  count: number,
  options: {
    serviceLine: ServiceLine | 'auto';
    region: string;
    excludeDomains: string[];
  }
): Promise<{ candidates: RawCandidateFromGemini[]; grounded: boolean }> {
  const channelDirective: Record<AutoHuntChannel, string> = {
    google:
      'Use Google Search to find real companies, AI labs, startups, or enterprises with official websites, partnership pages, funding news, or active hiring/RFPs matching the requirement. Always include their real official website URL.',
    facebook:
      'Use Google Search targeting public Facebook business pages (site:facebook.com) matching the requirement. Include their real facebook_url (https://www.facebook.com/...) AND their official website URL if listed on their Facebook page, plus any public contact email or WhatsApp/phone.',
    instagram:
      'Use Google Search targeting public Instagram business/company accounts (site:instagram.com) matching the requirement. Include their real instagram_url (https://www.instagram.com/...) AND their official website URL from their bio if available, plus any public email or WhatsApp/phone.',
  };

  const serviceNote =
    options.serviceLine === 'auto'
      ? 'Match each company to the best ACES Intelligence service_fit from ["annotation_data", "model_evaluation", "business_systems", "ai_agents"].'
      : `Prioritize companies needing "${options.serviceLine}" (and include any other fitting ACES service lines).`;

  const prompt = `You are an autonomous B2B lead researcher for ACES Intelligence (acesintelligence.xyz).
ACES Intelligence offers:
- "annotation_data": Multimodal data annotation & collection (speech, Tagalog/SEA multilingual, video, robotics/egocentric, audio QA, SFT datasets)
- "model_evaluation": RLHF, VLM reasoning, rubric co-design, domain-expert evaluation (medical, legal, finance, engineering)
- "business_systems": Internal business web systems, workflow tooling, QA dashboards, automation
- "ai_agents": Custom AI agents / digital employees for triage, research, ops, follow-ups

USER REQUIREMENT / PROMPT: "${requirementPrompt}"
TARGET REGION: ${options.region || 'Global'}
CHANNEL FOCUS (${channel.toUpperCase()}): ${channelDirective[channel]}
SUGGESTED QUERIES: ${JSON.stringify(queries)}
${serviceNote}
EXCLUDE ALREADY-TRACKED DOMAINS: ${options.excludeDomains.slice(0, 40).join(', ') || 'none'}

Find ${count} REAL, VERIFIABLE companies or organizations (never invent fake domains or placeholder emails — only include emails/links if publicly real).
Return ONLY a valid JSON array of objects matching this exact schema:
[
  {
    "company_name": "Official Company Name",
    "website": "https://officialdomain.com",
    "instagram_url": "https://www.instagram.com/handle/ or empty string",
    "facebook_url": "https://www.facebook.com/pagename or empty string",
    "source_url": "URL where this lead was discovered (website, facebook page, instagram profile, or news/RFP)",
    "industry": "Concise vertical e.g. AI Research Lab, Robotics AI, Voice AI",
    "region": "City, Country",
    "company_size": "1-10 | 11-50 | 51-200 | 201-500 | 500+ | Unknown",
    "priority": "P0" | "P1" | "P2",
    "recent_funding": "e.g. $25M Series A or empty string",
    "funding_date": "e.g. Oct 2026 or empty string",
    "buying_signal": "1-2 concrete sentences on why they fit '${requirementPrompt}'",
    "proposed_pitch": "1-2 specific sentences on the exact ACES pilot or partnership offer to pitch",
    "service_fit": ["annotation_data" | "model_evaluation" | "business_systems" | "ai_agents"],
    "fit_tier": "high" | "medium" | "exploratory",
    "recommended_opp_title": "<Company> — Specific ACES Pilot / Partnership",
    "recommended_opp_value": 30000,
    "recommended_next_action": "Concrete first step to engage them",
    "emails": [],
    "phones": [],
    "linkedin_urls": [],
    "contacts": [
      { "full_name": "Name or Team", "role": "Title", "email": "", "linkedin_url": "", "whatsapp": "" }
    ],
    "draft_outreach": {
      "channel": "email" | "whatsapp" | "linkedin",
      "subject": "Crisp subject (<55 chars)",
      "body": "Tailored 70-120 word outreach message referencing their work and ACES Intelligence partnership/pilot value",
      "pitch_summary": "1-sentence CRM summary"
    }
  }
]`;

  const { text, grounded } = await generateWithGroundingFallback(ai, model, prompt);
  const parsed = extractJson<RawCandidateFromGemini[] | { leads?: RawCandidateFromGemini[] }>(text);
  const list = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed?.leads)
      ? parsed.leads
      : [];
  return { candidates: list.slice(0, count + 2), grounded };
}

function normalizeLeadFromCandidate(
  raw: RawCandidateFromGemini,
  channel: AutoHuntChannel,
  existingByDomain: Map<string, Company>
): AutoHuntedLead | null {
  const companyName = (raw.company_name || '').trim();
  if (!companyName) return null;

  const website = cleanUrl(raw.website);
  const domain = normalizeDomain(website);
  const instagramUrl = cleanSocialUrl(
    raw.instagram_url || (channel === 'instagram' ? raw.source_url : ''),
    'instagram'
  );
  const facebookUrl = cleanSocialUrl(
    raw.facebook_url || (channel === 'facebook' ? raw.source_url : ''),
    'facebook'
  );
  const sourceUrl =
    cleanUrl(raw.source_url) ||
    (channel === 'instagram' ? instagramUrl : channel === 'facebook' ? facebookUrl : website) ||
    website ||
    instagramUrl ||
    facebookUrl;

  if (!website && !instagramUrl && !facebookUrl && !sourceUrl) return null;

  const serviceFit = Array.isArray(raw.service_fit)
    ? raw.service_fit.filter((s): s is ServiceLine =>
        VALID_SERVICE_LINES.includes(s as ServiceLine)
      )
    : [];
  const finalServiceFit: ServiceLine[] =
    serviceFit.length > 0 ? serviceFit : ['annotation_data'];

  const fitTier: FitTier = VALID_FIT_TIERS.includes(raw.fit_tier as FitTier)
    ? (raw.fit_tier as FitTier)
    : 'medium';

  const emails = Array.from(
    new Set(
      (Array.isArray(raw.emails) ? raw.emails : [])
        .map((e) => normalizeEmail(e))
        .filter((e) => e && !e.includes('example.com') && !e.includes('yourdomain.com'))
    )
  );
  const phones = Array.from(
    new Set((Array.isArray(raw.phones) ? raw.phones : []).map((p) => String(p).trim()).filter(Boolean))
  );
  const linkedinUrls = Array.from(
    new Set(
      (Array.isArray(raw.linkedin_urls) ? raw.linkedin_urls : [])
        .map((u) => cleanUrl(u))
        .filter((u) => /linkedin\.com/i.test(u))
    )
  );

  const contacts: AutoHuntedLead['contacts'] = (Array.isArray(raw.contacts) ? raw.contacts : [])
    .filter((c) => c && (c.full_name || c.email))
    .map((c) => {
      const em = normalizeEmail(c.email);
      const validEmail = em && !em.includes('example.com') ? em : '';
      if (validEmail && !emails.includes(validEmail)) emails.push(validEmail);
      return {
        full_name: (c.full_name || '').trim() || validEmail || 'Team Contact',
        role: (c.role || '').trim(),
        email: validEmail,
        linkedin_url: cleanUrl(c.linkedin_url),
        whatsapp: (c.whatsapp || '').trim(),
      };
    });

  const buyingSignal =
    (raw.buying_signal || '').trim() || `Discovered via ${channel} matching pipeline requirement.`;
  const proposedPitch =
    (raw.proposed_pitch || '').trim() ||
    'Propose a focused 50-sample ACES Intelligence pilot or partnership evaluation.';

  const fallback = buildFallbackScrapeDraft({
    companyName,
    platform: channel === 'google' ? 'website' : channel,
    url: website || sourceUrl,
    industry: (raw.industry || '').trim(),
    region: (raw.region || '').trim() || 'Global',
    buyingSignal,
    proposedPitch,
    serviceFit: finalServiceFit,
    fitTier,
    emails,
    phones,
    linkedinUrls,
  });

  const rawPriority = (raw.priority || '').toUpperCase();
  const priority: '' | 'P0' | 'P1' | 'P2' =
    rawPriority === 'P0' || rawPriority === 'P1' || rawPriority === 'P2'
      ? rawPriority
      : fallback.priority;

  const oppValNum = Number(raw.recommended_opp_value);
  const draftChannel =
    raw.draft_outreach?.channel &&
    VALID_OUTREACH_CHANNELS.includes(raw.draft_outreach.channel as OutreachChannel)
      ? (raw.draft_outreach.channel as OutreachChannel)
      : fallback.draft_outreach.channel;

  const dupCompany = domain ? existingByDomain.get(domain) || null : null;

  return {
    id: crypto.randomUUID(),
    company_name: companyName,
    website: website || (domain ? `https://${domain}` : ''),
    domain,
    instagram_url: instagramUrl,
    facebook_url: facebookUrl,
    source_url: sourceUrl,
    discovered_via: [channel],
    industry: (raw.industry || '').trim() || 'Technology / AI',
    region: (raw.region || '').trim() || 'Global',
    company_size: (raw.company_size || '').trim() || 'Unknown',
    priority,
    recent_funding: (raw.recent_funding || '').trim(),
    funding_date: (raw.funding_date || '').trim(),
    buying_signal: buyingSignal,
    proposed_pitch: proposedPitch,
    service_fit: finalServiceFit,
    fit_tier: fitTier,
    recommended_opp_title:
      (raw.recommended_opp_title || '').trim() || fallback.recommended_opp_title,
    recommended_opp_value:
      Number.isFinite(oppValNum) && oppValNum > 0 ? oppValNum : fallback.recommended_opp_value,
    recommended_next_action:
      (raw.recommended_next_action || '').trim() || fallback.recommended_next_action,
    emails,
    phones,
    linkedin_urls: linkedinUrls,
    contacts,
    draft_outreach: {
      channel: draftChannel,
      subject: (raw.draft_outreach?.subject || '').trim() || fallback.draft_outreach.subject,
      body: (raw.draft_outreach?.body || '').trim() || fallback.draft_outreach.body,
      pitch_summary:
        (raw.draft_outreach?.pitch_summary || '').trim() || fallback.draft_outreach.pitch_summary,
    },
    live_crawled: false,
    is_duplicate: Boolean(dupCompany),
    duplicate_company: dupCompany
      ? { id: dupCompany.id, name: dupCompany.name, domain: dupCompany.domain }
      : null,
  };
}

async function crawlWithTimeout(url: string, timeoutMs = 5500) {
  return Promise.race([
    scrapeWebsiteUrl(url).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

export async function runMultiChannelAutoHunt(params: {
  apiKey: string;
  model: string;
  prompt: string;
  channels: AutoHuntChannel[];
  serviceLine: ServiceLine | 'auto';
  region: string;
  targetCount: number;
  deepScrapeWebsites: boolean;
  existingCompanies: Company[];
}): Promise<{
  plan: AutoHuntPlan;
  leads: AutoHuntedLead[];
  grounded: boolean;
  channel_stats: {
    google: number;
    facebook: number;
    instagram: number;
    websites_crawled: number;
    live_emails_found: number;
  };
}> {
  const ai = new GoogleGenAI({ apiKey: params.apiKey.trim() });
  const channels: AutoHuntChannel[] =
    params.channels.length > 0 ? params.channels : ['google', 'facebook', 'instagram'];

  const existingByDomain = new Map(
    params.existingCompanies
      .filter((c) => c.domain)
      .map((c) => [normalizeDomain(c.domain), c])
  );
  const excludeDomains = Array.from(existingByDomain.keys());

  // 1. Construct multi-channel scraping strategy & queries
  const plan = await planAutoHuntStrategy(params.apiKey, params.model, params.prompt, {
    channels,
    serviceLine: params.serviceLine,
    region: params.region,
  });

  // 2. Hunt all selected channels (Google Search, Facebook, Instagram) in parallel
  const perChannelCount = Math.max(2, Math.ceil(params.targetCount / channels.length));
  const channelResults = await Promise.allSettled(
    channels.map(async (ch) => {
      const queries =
        ch === 'google'
          ? plan.google_queries
          : ch === 'facebook'
            ? plan.facebook_queries
            : plan.instagram_queries;
      const res = await huntSingleChannel(ai, params.model, ch, params.prompt, queries, perChannelCount, {
        serviceLine: params.serviceLine,
        region: params.region,
        excludeDomains,
      });
      return { channel: ch, ...res };
    })
  );

  let anyGrounded = false;
  const mergedMap = new Map<string, AutoHuntedLead>();
  const channelCounts = { google: 0, facebook: 0, instagram: 0 };

  for (const settled of channelResults) {
    if (settled.status !== 'fulfilled') continue;
    const { channel, candidates, grounded } = settled.value;
    if (grounded) anyGrounded = true;

    for (const raw of candidates) {
      const normalized = normalizeLeadFromCandidate(raw, channel, existingByDomain);
      if (!normalized) continue;

      channelCounts[channel]++;
      const dedupeKey =
        normalized.domain ||
        normalized.company_name.toLowerCase().replace(/[^a-z0-9]/g, '');

      const existing = mergedMap.get(dedupeKey);
      if (existing) {
        if (!existing.discovered_via.includes(channel)) {
          existing.discovered_via.push(channel);
        }
        if (!existing.website && normalized.website) existing.website = normalized.website;
        if (!existing.domain && normalized.domain) existing.domain = normalized.domain;
        if (!existing.instagram_url && normalized.instagram_url) {
          existing.instagram_url = normalized.instagram_url;
        }
        if (!existing.facebook_url && normalized.facebook_url) {
          existing.facebook_url = normalized.facebook_url;
        }
        existing.emails = Array.from(new Set([...existing.emails, ...normalized.emails]));
        existing.phones = Array.from(new Set([...existing.phones, ...normalized.phones]));
        existing.linkedin_urls = Array.from(
          new Set([...existing.linkedin_urls, ...normalized.linkedin_urls])
        );
        existing.service_fit = Array.from(
          new Set([...existing.service_fit, ...normalized.service_fit])
        );
      } else {
        mergedMap.set(dedupeKey, normalized);
      }
    }
  }

  const leads = Array.from(mergedMap.values()).slice(0, params.targetCount);

  // 3. Live parallel website crawl to pull real verified emails, phones & LinkedIn URLs
  let websitesCrawled = 0;
  let liveEmailsFound = 0;

  if (params.deepScrapeWebsites) {
    const toCrawl = leads.filter((l) => l.website && !l.is_duplicate).slice(0, 6);
    await Promise.allSettled(
      toCrawl.map(async (lead) => {
        const crawled = await crawlWithTimeout(lead.website, 5500);
        if (!crawled) return;
        websitesCrawled++;
        lead.live_crawled = true;

        if (crawled.emails.length > 0) {
          const before = lead.emails.length;
          lead.emails = Array.from(new Set([...lead.emails, ...crawled.emails])).slice(0, 10);
          liveEmailsFound += Math.max(0, lead.emails.length - before);
          for (const em of crawled.emails.slice(0, 3)) {
            if (!lead.contacts.some((c) => normalizeEmail(c.email) === em)) {
              lead.contacts.push({
                full_name: em.split('@')[0].replace(/[._-]+/g, ' '),
                role: 'Live Website Contact',
                email: em,
                linkedin_url: crawled.linkedinUrls[0] || '',
                whatsapp: crawled.phones[0] || '',
              });
            }
          }
        }
        if (crawled.phones.length > 0) {
          lead.phones = Array.from(new Set([...lead.phones, ...crawled.phones])).slice(0, 6);
        }
        if (crawled.linkedinUrls.length > 0) {
          lead.linkedin_urls = Array.from(
            new Set([...lead.linkedin_urls, ...crawled.linkedinUrls])
          ).slice(0, 6);
        }
      })
    );
  }

  return {
    plan,
    leads,
    grounded: anyGrounded,
    channel_stats: {
      ...channelCounts,
      websites_crawled: websitesCrawled,
      live_emails_found: liveEmailsFound,
    },
  };
}
