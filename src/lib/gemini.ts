import { GoogleGenAI } from '@google/genai';
import { normalizeDomain } from './constants';
import type { RawScrapedSite } from './scraper';
import type { FitTier, OutreachChannel, ServiceLine } from './types';

const VALID_SERVICE_LINES: ServiceLine[] = [
  'annotation_data',
  'model_evaluation',
  'business_systems',
  'ai_agents',
];

const VALID_FIT_TIERS: FitTier[] = ['high', 'medium', 'exploratory'];

function extractJsonBlock<T>(raw: string): T {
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
      if (!methods.includes('generateContent')) continue;
      const rawName = (m.name || '').trim();
      const id = rawName.replace(/^models\//, '');
      if (!id) continue;
      // Exclude embedding-only or image/audio-only non-text models if needed, keep all generateContent models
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

  // Sort newest Gemini versions first, then flash/pro cleanly, then alphabetical
  const rank = (id: string): number => {
    const l = id.toLowerCase();
    if (l.startsWith('gemini-3')) return 10;
    if (l.startsWith('gemini-2.5-flash') && !l.includes('lite')) return 20;
    if (l.startsWith('gemini-2.5-pro')) return 21;
    if (l.startsWith('gemini-2.5')) return 22;
    if (l.startsWith('gemini-2.0')) return 30;
    if (l.startsWith('gemini-1.5')) return 40;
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
  model = 'gemini-2.5-flash'
): Promise<{ ok: boolean; model: string; reply: string }> {
  const ai = getClient(apiKey);
  const response = await ai.models.generateContent({
    model,
    contents: 'Reply with exactly: ACES_GEMINI_READY',
  });
  const reply = (response.text || '').trim();
  return { ok: reply.length > 0, model, reply };
}

export interface EnrichedCompanyExtract {
  company_name: string;
  industry: string;
  region: string;
  company_size: string;
  buying_signal: string;
  proposed_pitch: string;
  service_fit: ServiceLine[];
  fit_tier: FitTier;
  contacts: Array<{
    full_name: string;
    role: string;
    email: string;
    linkedin_url?: string;
  }>;
}

export async function enrichScrapedWebsiteWithGemini(
  apiKey: string,
  model: string,
  site: RawScrapedSite
): Promise<EnrichedCompanyExtract> {
  const ai = getClient(apiKey);

  const prompt = `You are a B2B lead research analyst for ACES Intelligence (acesintelligence.xyz).
ACES Intelligence provides 4 core service lines:
1. "annotation_data": Multimodal data annotation & collection (speech, Tagalog/SEA multilingual, video, egocentric robotics capture, audio/music QA, SFT datasets).
2. "model_evaluation": RLHF, VLM reasoning, rubric co-design, and domain-expert model evaluation (medical/PT, legal, finance, engineering, education).
3. "business_systems": Internal business web systems, workflow tooling, QA dashboards, operational automation.
4. "ai_agents": Custom AI agents / digital employees for inbox triage, research, reporting, and follow-ups.

Analyze this scraped website content and extract a structured lead record. Return ONLY valid JSON matching this schema:
{
  "company_name": "Clean official company name",
  "industry": "Concise industry category (e.g., Speech & Voice AI, Healthcare AI, Robotics, LegalTech, SaaS)",
  "region": "Headquarters city/country if visible, otherwise Global",
  "company_size": "Estimated band like 1-10, 11-50, 51-200, 201-500, 500+, or Unknown",
  "buying_signal": "1-2 concrete sentences explaining why this company is a promising prospect for ACES based on page evidence (hiring, product, RFP, data/eval needs, ops complexity)",
  "proposed_pitch": "1-2 specific sentences on the exact ACES pilot or capability to pitch them (e.g., 50-sample calibration pilot)",
  "service_fit": ["annotation_data" | "model_evaluation" | "business_systems" | "ai_agents"],
  "fit_tier": "high" | "medium" | "exploratory",
  "contacts": [
    { "full_name": "Person name or Team inbox", "role": "Title if found", "email": "email@domain", "linkedin_url": "" }
  ]
}

URL: ${site.url}
Domain: ${site.domain}
Title: ${site.title}
Site Name: ${site.siteName}
Description: ${site.description}
Discovered Emails: ${JSON.stringify(site.emails)}
Discovered LinkedIn URLs: ${JSON.stringify(site.linkedinUrls)}
Discovered Phones: ${JSON.stringify(site.phones)}

Page Text Excerpt:
${site.text.slice(0, 7000)}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
    },
  });

  const parsed = extractJsonBlock<Partial<EnrichedCompanyExtract>>(response.text || '{}');
  const serviceFit = Array.isArray(parsed.service_fit)
    ? parsed.service_fit.filter((s): s is ServiceLine => VALID_SERVICE_LINES.includes(s as ServiceLine))
    : [];
  const fitTier = VALID_FIT_TIERS.includes(parsed.fit_tier as FitTier)
    ? (parsed.fit_tier as FitTier)
    : 'medium';

  return {
    company_name: parsed.company_name?.trim() || site.siteName || site.title || site.domain,
    industry: parsed.industry?.trim() || 'Technology / AI',
    region: parsed.region?.trim() || 'Global',
    company_size: parsed.company_size?.trim() || 'Unknown',
    buying_signal:
      parsed.buying_signal?.trim() ||
      site.description ||
      `Sourced from ${site.url} for ACES qualification.`,
    proposed_pitch:
      parsed.proposed_pitch?.trim() ||
      'Propose a focused 50-sample ACES Intelligence pilot matched to their domain.',
    service_fit: serviceFit.length > 0 ? serviceFit : ['annotation_data'],
    fit_tier: fitTier,
    contacts: Array.isArray(parsed.contacts)
      ? parsed.contacts
          .filter((c) => c && (c.email || c.full_name))
          .slice(0, 8)
          .map((c) => ({
            full_name: c.full_name?.trim() || 'Team Contact',
            role: c.role?.trim() || '',
            email: (c.email || '').trim().toLowerCase(),
            linkedin_url: c.linkedin_url?.trim() || '',
          }))
      : [],
  };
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
    tone: 'executive' | 'warm' | 'concise' | 'technical';
    senderName: string;
    templateBody?: string;
    extraInstructions?: string;
  }
): Promise<{ subject: string; body: string; pitch_summary: string }> {
  const ai = getClient(apiKey);

  const channelGuidance: Record<OutreachChannel, string> = {
    email: 'Cold/warm B2B email: 90–140 words, crisp subject line (<55 chars), concrete buying signal hook, clear low-friction CTA (15-min call or 50-sample pilot).',
    linkedin: 'LinkedIn message: 45–80 words, conversational and direct, no formal email sign-off, short subject/hook.',
    whatsapp: 'WhatsApp business message: 35–65 words, polite, direct, easy to reply on mobile.',
    call: 'Short cold/warm call opener & 3 bullet talking points + objection pivot.',
    vendor_application: 'Structured vendor application pitch: crisp capability summary, QA methodology, turnaround SLA, and pilot readiness (130–200 words).',
    meeting: 'Meeting follow-up recap email: clear summary of alignment, next steps, and proposed timeline.',
  };

  const prompt = `You write high-converting, zero-fluff B2B outreach for ACES Intelligence (acesintelligence.xyz).
About ACES Intelligence:
- Philippines-based with global delivery, connecting vetted domain experts (medical/PT, legal, finance, engineering, multilingual/Tagalog, audio/video QA) with AI labs and enterprises.
- Known for rubric co-design, multi-stage senior review, 50-sample calibration pilots, business workflow systems, and custom AI agents.
- Tone requested: ${params.tone}. Avoid buzzwords like "synergy", "revolutionary", "delve", or "I hope this email finds you well".

Channel requirement (${params.channel}): ${channelGuidance[params.channel]}

Prospect context:
- Company: ${params.companyName} (${params.website || 'no website'})
- Industry / Vertical: ${params.industry || 'AI / Tech'}
${params.recentFunding ? `- Recent Funding: ${params.recentFunding}${params.fundingDate ? ` (${params.fundingDate})` : ''}` : ''}
- Contact: ${params.contactName || 'Team'} (${params.contactRole || 'Decision-maker'})
- Service line to pitch: ${params.serviceLine}
- Buying signal / Annotation need: ${params.buyingSignal || 'Relevant AI data / evaluation / automation need'}
- Recommended pilot offer / pitch angle: ${params.proposedPitch || 'Start with a focused 50-sample calibration pilot'}
- Sender: ${params.senderName}, ACES Intelligence
${params.templateBody ? `- Reference template to adapt:\n${params.templateBody}` : ''}
${params.extraInstructions ? `- Extra user instructions: ${params.extraInstructions}` : ''}

Return ONLY valid JSON:
{
  "subject": "Subject line or short message title",
  "body": "Full message text ready to send",
  "pitch_summary": "1-sentence summary of what was pitched (for CRM timeline)"
}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      responseMimeType: 'application/json',
    },
  });

  const parsed = extractJsonBlock<{ subject?: string; body?: string; pitch_summary?: string }>(
    response.text || '{}'
  );

  return {
    subject: parsed.subject?.trim() || `${params.companyName} × ACES Intelligence`,
    body: parsed.body?.trim() || '',
    pitch_summary:
      parsed.pitch_summary?.trim() ||
      `Pitched ACES ${params.serviceLine} via ${params.channel} to ${params.companyName}.`,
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

  // Attempt Google Search grounding first; gracefully fallback if not enabled on model/account
  try {
    const groundedRes = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
      },
    });
    text = groundedRes.text || '';
    grounded = true;
  } catch {
    const standardRes = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });
    text = standardRes.text || '';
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
