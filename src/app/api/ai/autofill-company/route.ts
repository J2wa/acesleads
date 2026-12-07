import { NextRequest } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { LEAD_SOURCES, normalizeDomain, normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import { DEFAULT_GEMINI_MODEL, normalizeGeminiModel } from '@/lib/gemini';
import { scrapeWebsiteUrl, type RawScrapedSite } from '@/lib/scraper';
import { parseSocialTarget } from '@/lib/social-scraper';
import type { FitTier, ServiceLine } from '@/lib/types';

export const maxDuration = 120;

const VALID_SERVICE_LINES: ServiceLine[] = [
  'annotation_data',
  'model_evaluation',
  'business_systems',
  'ai_agents',
];

const VALID_FIT_TIERS: FitTier[] = ['high', 'medium', 'exploratory'];

const VALID_SOURCES = new Set<string>(LEAD_SOURCES);

function extractJsonObject(raw: string): Record<string, unknown> {
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');
  if (first < 0 || last <= first) {
    throw new Error('Could not parse JSON object from AI response.');
  }
  return JSON.parse(cleaned.slice(first, last + 1)) as Record<string, unknown>;
}

function extractInteractionCitations(
  interaction: unknown
): Array<{ title: string; url: string }> {
  const seen = new Set<string>();
  const citations: Array<{ title: string; url: string }> = [];
  const resp = interaction as {
    steps?: Array<{
      type?: string;
      content?: Array<{
        annotations?: Array<{ type?: string; title?: string; url?: string }>;
      }>;
    }>;
  };
  for (const step of resp?.steps || []) {
    if (step?.type !== 'model_output') continue;
    for (const part of step.content || []) {
      for (const ann of part.annotations || []) {
        if (ann?.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
          seen.add(ann.url);
          citations.push({ title: ann.title || ann.url, url: ann.url });
        }
      }
    }
  }
  return citations.slice(0, 6);
}

function cleanHttpUrl(raw?: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.includes('.') && !s.includes(' ')) return `https://${s}`;
  return '';
}

function normalizeSocial(raw: unknown, kind: 'instagram' | 'facebook' | 'x'): string {
  const url = cleanHttpUrl(raw);
  if (!url) return '';
  if (kind === 'instagram' && /instagram\.com|instagr\.am/i.test(url)) return url;
  if (kind === 'facebook' && /facebook\.com|fb\.com|fb\.me/i.test(url)) return url;
  if (kind === 'x' && /(?:x\.com|twitter\.com)\//i.test(url)) {
    return url.replace(/^https?:\/\/(?:www\.|mobile\.)?twitter\.com/i, 'https://x.com');
  }
  return '';
}

function extractSocialFromRawText(text: string): {
  instagram: string;
  facebook: string;
  x: string;
} {
  const ig = text.match(/https?:\/\/(?:www\.)?instagram\.com\/[a-zA-Z0-9._-]+/i)?.[0] || '';
  const fb = text.match(/https?:\/\/(?:www\.|m\.)?facebook\.com\/[a-zA-Z0-9._/?=&-]+/i)?.[0] || '';
  const xRaw = text.match(/https?:\/\/(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\/[a-zA-Z0-9_]+/i)?.[0] || '';
  const x = xRaw
    ? xRaw.replace(/^https?:\/\/(?:www\.|mobile\.)?twitter\.com/i, 'https://x.com')
    : '';
  return { instagram: ig, facebook: fb, x };
}

async function fetchXOEmbedSnippet(postUrl: string): Promise<{ author: string; text: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://publish.twitter.com/oembed?url=${encodeURIComponent(postUrl)}&omit_script=true&dnt=true`,
      { signal: controller.signal, cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { author_name?: string; html?: string };
    const pMatch = (json.html || '').match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const text = pMatch
      ? pMatch[1]
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<[^>]+>/g, ' ')
          .replace(/&amp;/g, '&')
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\s+/g, ' ')
          .trim()
      : '';
    return { author: (json.author_name || '').trim(), text };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      company_name?: string;
      url?: string;
    };

    const inputName = (body.company_name || '').trim();
    const inputUrl = cleanHttpUrl(body.url);

    if (!inputName && !inputUrl) {
      return jsonError('Enter a company name or link (website, X, Instagram, Facebook, or LinkedIn) to autofill.', 400);
    }

    const { apiKey, model } = await db.getEffectiveGeminiConfig();
    if (!apiKey) {
      return jsonError(
        'Configure a Gemini API key in Team & Settings to use AI Search Autofill.',
        400
      );
    }

    const parsedTarget = inputUrl ? parseSocialTarget(inputUrl) : null;
    const isLinkedIn = inputUrl ? /linkedin\.com\//i.test(inputUrl) : false;

    // Step 1: Fast live crawl / oEmbed when user provides a link (bounded to ~7s so Autofill stays snappy)
    let crawledSite: RawScrapedSite | null = null;
    let xOEmbed: { author: string; text: string } | null = null;

    if (inputUrl) {
      if (parsedTarget?.platform === 'x' && parsedTarget.postUrl) {
        xOEmbed = await fetchXOEmbedSnippet(parsedTarget.postUrl);
      } else if (parsedTarget?.platform === 'website' && !isLinkedIn) {
        crawledSite = await Promise.race([
          scrapeWebsiteUrl(inputUrl).catch(() => null),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 7000)),
        ]);
      }
    }

    const crawledSocials = crawledSite
      ? extractSocialFromRawText(`${crawledSite.text}\n${crawledSite.description}`)
      : { instagram: '', facebook: '', x: '' };

    // Step 2: Live Gemini Google Search Grounding to research and autofill all fields
    const ai = new GoogleGenAI({ apiKey: apiKey.trim() });
    const resolvedModel = normalizeGeminiModel(model || DEFAULT_GEMINI_MODEL);

    const crawlContext = crawledSite
      ? [
          `LIVE CRAWLED PAGE (${crawledSite.url}):`,
          `Title: ${crawledSite.title}`,
          `Meta Description: ${crawledSite.description}`,
          crawledSite.publishedAt ? `Published Date: ${crawledSite.publishedAt}` : '',
          crawledSite.emails.length > 0 ? `Emails found on page: ${crawledSite.emails.join(', ')}` : '',
          crawledSite.phones.length > 0 ? `Phones found on page: ${crawledSite.phones.join(', ')}` : '',
          crawledSite.linkedinUrls.length > 0
            ? `LinkedIn URLs found: ${crawledSite.linkedinUrls.slice(0, 4).join(', ')}`
            : '',
          `Page Excerpt:\n${crawledSite.text.slice(0, 3600)}`,
        ]
          .filter(Boolean)
          .join('\n')
      : xOEmbed
        ? `LIVE X POST (via oEmbed):\nAuthor: ${xOEmbed.author}\nPost URL: ${parsedTarget?.postUrl || inputUrl}\nPost Text: ${xOEmbed.text}`
        : 'No direct page crawl available — rely on Google Search results.';

    const prompt = `You are a B2B lead research analyst for ACES Intelligence (acesintelligence.xyz).
ACES Intelligence offers 4 service lines:
1. "annotation_data": Multimodal data annotation & collection (speech, Tagalog/SEA multilingual, video, egocentric robotics capture, audio/music QA, SFT datasets).
2. "model_evaluation": RLHF, VLM reasoning, rubric co-design, domain-expert model evaluation (medical/PT, legal, finance, engineering, education).
3. "business_systems": Internal business web systems, workflow tooling, QA dashboards, operational automation.
4. "ai_agents": Custom AI agents / digital employees for inbox triage, research, reporting, and follow-ups.

Use live Google Search to research this company and autofill an ACES Leads CRM intake form:
- User-entered Company Name: ${inputName || '(not provided — infer official name from link)'}
- User-entered Link: ${inputUrl || '(not provided — find official website via search)'}

${crawlContext}

Strict Honesty Rules:
- Return ONLY publicly verifiable facts from Google Search or the crawled page above.
- NEVER invent fake emails, fake people, fake funding amounts, or fake dates. Leave any unverified field as an empty string "".
- For "source", choose one of: ${LEAD_SOURCES.join(', ')}.
- For "service_fit", pick 1-2 fitting IDs from ["annotation_data","model_evaluation","business_systems","ai_agents"].
- Keep buying_signal and proposed_pitch crisp, specific, and grounded in what this company actually builds.

Return ONLY valid JSON matching this exact schema:
{
  "name": "Clean official company name",
  "website": "https://official-website.com (NOT a social link unless no official website exists)",
  "instagram_url": "https://www.instagram.com/... or empty string",
  "facebook_url": "https://www.facebook.com/... or empty string",
  "x_url": "https://x.com/... or empty string",
  "industry": "Concise vertical e.g. Voice AI, Robotics / Physical AI, Healthcare AI, Developer Tools",
  "region": "HQ City, State/Country e.g. San Francisco, CA or Singapore",
  "company_size": "1-10 | 11-50 | 51-200 | 201-500 | 500+ | Unknown",
  "priority": "P0 | P1 | P2",
  "recent_funding": "Verified funding round e.g. $18M Series A, or empty string if unverified",
  "funding_date": "e.g. Nov 2026, or empty string if unverified",
  "source": "Outbound Research",
  "source_url": "Best source URL (user link, hiring post, product launch, or official site)",
  "source_post_title": "Short title of the relevant page/post/announcement",
  "source_post_excerpt": "Concise factual snippet (max 220 chars) summarizing what they build or announced",
  "source_posted_at": "YYYY-MM-DD or visible date if from a dated post/announcement, else empty string",
  "service_fit": ["annotation_data"],
  "fit_tier": "high | medium | exploratory",
  "buying_signal": "1-2 grounded sentences on what they build and why ACES could help",
  "proposed_pitch": "1 concrete ACES pilot/deliverable idea tailored to their product",
  "primary_contact": {
    "full_name": "Verified public founder / CEO / Head of AI / Data name, or empty string",
    "role": "Their verified title, or empty string",
    "email": "Publicly verified contact email if found, else empty string",
    "linkedin_url": "Verified LinkedIn profile URL if found, else empty string",
    "whatsapp": "Public business phone/WhatsApp if found, else empty string"
  },
  "recommended_opp_title": "<Company> — ACES <specific pilot>",
  "recommended_opp_value": 25000
}`;

    let rawText = '';
    let citations: Array<{ title: string; url: string }> = [];
    let grounded = false;

    try {
      const groundedRes = await ai.interactions.create({
        model: resolvedModel,
        input: prompt,
        tools: [{ type: 'google_search' }],
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      rawText = groundedRes.output_text || '';
      citations = extractInteractionCitations(groundedRes);
      grounded = true;
    } catch {
      const fallbackRes = await ai.interactions.create({
        model: resolvedModel,
        input: prompt,
        generation_config: { thinking_level: 'low' },
        store: false,
      });
      rawText = fallbackRes.output_text || '';
      grounded = false;
    }

    const parsed = extractJsonObject(rawText);

    const resolvedWebsite =
      cleanHttpUrl(parsed.website) ||
      (parsedTarget?.platform === 'website' && !isLinkedIn ? inputUrl : '') ||
      crawledSite?.url ||
      '';

    const resolvedXUrl =
      normalizeSocial(parsed.x_url, 'x') ||
      (parsedTarget?.platform === 'x' ? parsedTarget.canonicalUrl : '') ||
      crawledSocials.x;

    const resolvedIgUrl =
      normalizeSocial(parsed.instagram_url, 'instagram') ||
      (parsedTarget?.platform === 'instagram' ? parsedTarget.canonicalUrl : '') ||
      crawledSocials.instagram;

    const resolvedFbUrl =
      normalizeSocial(parsed.facebook_url, 'facebook') ||
      (parsedTarget?.platform === 'facebook' ? parsedTarget.canonicalUrl : '') ||
      crawledSocials.facebook;

    const resolvedSourceDefault =
      parsedTarget?.platform === 'x'
        ? 'X (Twitter)'
        : parsedTarget?.platform === 'instagram'
          ? 'Instagram'
          : parsedTarget?.platform === 'facebook'
            ? 'Facebook'
            : isLinkedIn
              ? 'LinkedIn Signal'
              : 'Outbound Research';

    const rawSource = typeof parsed.source === 'string' ? parsed.source.trim() : '';
    const resolvedSource = VALID_SOURCES.has(rawSource) ? rawSource : resolvedSourceDefault;

    const rawServiceFit = Array.isArray(parsed.service_fit)
      ? parsed.service_fit.filter((s): s is ServiceLine =>
          VALID_SERVICE_LINES.includes(s as ServiceLine)
        )
      : [];
    const serviceFit: ServiceLine[] =
      rawServiceFit.length > 0 ? rawServiceFit.slice(0, 3) : ['annotation_data'];

    const fitTier: FitTier = VALID_FIT_TIERS.includes(parsed.fit_tier as FitTier)
      ? (parsed.fit_tier as FitTier)
      : 'medium';

    const rawPriority = typeof parsed.priority === 'string' ? parsed.priority.trim().toUpperCase() : '';
    const priority: '' | 'P0' | 'P1' | 'P2' =
      rawPriority === 'P0' || rawPriority === 'P1' || rawPriority === 'P2'
        ? rawPriority
        : fitTier === 'high'
          ? 'P0'
          : fitTier === 'medium'
            ? 'P1'
            : 'P2';

    const pc = (parsed.primary_contact || {}) as Record<string, unknown>;
    const rawEmail = normalizeEmail(
      typeof pc.email === 'string' ? pc.email : crawledSite?.emails[0] || ''
    );
    const validEmail =
      rawEmail &&
      rawEmail.includes('@') &&
      !rawEmail.includes('example.com') &&
      !rawEmail.includes('yourdomain.com')
        ? rawEmail
        : '';

    const rawLinkedin = cleanHttpUrl(
      typeof pc.linkedin_url === 'string' && /linkedin\.com/i.test(pc.linkedin_url)
        ? pc.linkedin_url
        : isLinkedIn
          ? inputUrl
          : crawledSite?.linkedinUrls[0] || ''
    );

    const resolvedName =
      (typeof parsed.name === 'string' && parsed.name.trim()) ||
      inputName ||
      xOEmbed?.author ||
      crawledSite?.siteName ||
      normalizeDomain(resolvedWebsite).split('.')[0] ||
      '';

    const resolvedDomain = normalizeDomain(resolvedWebsite);
    const duplicate = resolvedDomain ? await db.findCompanyByDomain(resolvedDomain) : null;

    const oppValNum = Number(parsed.recommended_opp_value);
    const recommendedOppValue =
      Number.isFinite(oppValNum) && oppValNum >= 1000 && oppValNum <= 500000
        ? Math.round(oppValNum)
        : fitTier === 'high'
          ? 35000
          : 20000;

    return jsonOk({
      autofill: {
        name: resolvedName,
        website: resolvedWebsite,
        instagram_url: resolvedIgUrl,
        facebook_url: resolvedFbUrl,
        x_url: resolvedXUrl,
        industry: typeof parsed.industry === 'string' ? parsed.industry.trim() : '',
        region: typeof parsed.region === 'string' ? parsed.region.trim() : '',
        company_size: typeof parsed.company_size === 'string' ? parsed.company_size.trim() : '',
        priority,
        recent_funding:
          typeof parsed.recent_funding === 'string' ? parsed.recent_funding.trim() : '',
        funding_date: typeof parsed.funding_date === 'string' ? parsed.funding_date.trim() : '',
        source: resolvedSource,
        source_url:
          cleanHttpUrl(parsed.source_url) ||
          (parsedTarget?.postUrl || inputUrl || resolvedWebsite),
        source_post_title:
          (typeof parsed.source_post_title === 'string' && parsed.source_post_title.trim()) ||
          crawledSite?.title?.slice(0, 140) ||
          '',
        source_post_excerpt:
          (typeof parsed.source_post_excerpt === 'string' && parsed.source_post_excerpt.trim()) ||
          xOEmbed?.text?.slice(0, 240) ||
          crawledSite?.description?.slice(0, 240) ||
          '',
        source_posted_at:
          (typeof parsed.source_posted_at === 'string' && parsed.source_posted_at.trim()) ||
          crawledSite?.publishedAt ||
          '',
        service_fit: serviceFit,
        fit_tier: fitTier,
        buying_signal:
          typeof parsed.buying_signal === 'string' ? parsed.buying_signal.trim() : '',
        proposed_pitch:
          typeof parsed.proposed_pitch === 'string' ? parsed.proposed_pitch.trim() : '',
        primary_contact: {
          full_name: typeof pc.full_name === 'string' ? pc.full_name.trim() : '',
          role: typeof pc.role === 'string' ? pc.role.trim() : '',
          email: validEmail,
          linkedin_url: rawLinkedin,
          whatsapp:
            (typeof pc.whatsapp === 'string' && pc.whatsapp.trim()) ||
            crawledSite?.phones[0] ||
            '',
        },
        recommended_opp_title:
          (typeof parsed.recommended_opp_title === 'string' &&
            parsed.recommended_opp_title.trim()) ||
          `${resolvedName || 'Prospect'} — ACES Pilot`,
        recommended_opp_value: recommendedOppValue,
      },
      citations,
      grounded,
      live_crawled: Boolean(crawledSite || xOEmbed),
      model: resolvedModel,
      duplicate_company: duplicate
        ? { id: duplicate.id, name: duplicate.name, domain: duplicate.domain }
        : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI autofill failed.';
    return jsonError(message, 500);
  }
}
