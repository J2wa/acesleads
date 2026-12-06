import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import {
  ALL_SERVICE_LINE_IDS,
  inferRecommendedOutcomeOffer,
  normalizeDomain,
  normalizeEmail,
  normalizeServiceLine,
} from './constants';
import { inferServiceFitFromBatchRow } from './csv-batch';
import { buildFallbackScrapeDraft, FAST_GEMINI_MODEL, normalizeGeminiModel } from './gemini';
import { scrapeWebsiteUrl, type RawScrapedSite } from './scraper';
import type {
  AutoHuntChannel,
  AutoHuntChannelOutcome,
  AutoHuntedLead,
  AutoHuntPlan,
  AutoHuntTimings,
  Company,
  FitTier,
  OutreachChannel,
  ServiceLine,
} from './types';

const VALID_SERVICE_LINES: ServiceLine[] = ALL_SERVICE_LINE_IDS;

const VALID_FIT_TIERS: FitTier[] = ['high', 'medium', 'exploratory'];

const VALID_OUTREACH_CHANNELS: OutreachChannel[] = [
  'email',
  'linkedin',
  'whatsapp',
  'call',
  'vendor_application',
  'meeting',
];

const CHANNEL_DISPLAY: Record<AutoHuntChannel, string> = {
  google: 'Google Search',
  facebook: 'Facebook',
  instagram: 'Instagram',
  x: 'X (Twitter)',
};

export interface AutoHuntBudgets {
  /** Overall run ceiling before reserving time to save & return (default 240s inside 300s Fluid Compute limit). */
  totalBudgetMs?: number;
  /** Time reserved at the end for saving & response serialization (default 25s). */
  reserveForSaveMs?: number;
  /** Cancellable deadline for Gemini query planning (default 20s; falls back to deterministic queries). */
  planningTimeoutMs?: number;
  /** Cancellable deadline for each individual channel (Google / Facebook / Instagram) (default 55s). */
  channelTimeoutMs?: number;
  /** Per-site crawl timeout (default 6s). */
  websiteCrawlPerSiteMs?: number;
  /** Total ceiling for parallel website crawling phase (default 20s). */
  websiteCrawlBudgetMs?: number;
}

const DEFAULT_BUDGETS: Required<AutoHuntBudgets> = {
  totalBudgetMs: 240_000,
  reserveForSaveMs: 25_000,
  planningTimeoutMs: 12_000,
  channelTimeoutMs: 95_000,
  websiteCrawlPerSiteMs: 6_000,
  websiteCrawlBudgetMs: 20_000,
};

function getFastThinkingLevel(model: string): 'minimal' | 'low' {
  const m = model.toLowerCase();
  // gemini-4-* rejects "minimal"; gemini-3.5-flash-lite supports "minimal"
  if (m.includes('flash-lite')) return 'minimal';
  return 'low';
}

export class DeadlineExceededError extends Error {
  readonly timeoutMs: number;
  readonly phase: string;
  constructor(phase: string, timeoutMs: number) {
    super(`${phase} timed out after ${(timeoutMs / 1000).toFixed(1)}s`);
    this.name = 'DeadlineExceededError';
    this.phase = phase;
    this.timeoutMs = timeoutMs;
  }
}

export async function withCancellableDeadline<T>(
  timeoutMs: number,
  phaseLabel: string,
  fn: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  const safeTimeout = Math.max(50, timeoutMs);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort(new DeadlineExceededError(phaseLabel, safeTimeout));
      reject(new DeadlineExceededError(phaseLabel, safeTimeout));
    }, safeTimeout);
  });

  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function isAbortOrDeadlineError(err: unknown): boolean {
  if (err instanceof DeadlineExceededError) return true;
  if (err && typeof err === 'object') {
    const name = (err as { name?: string }).name || '';
    const msg = (err as { message?: string }).message || '';
    if (name === 'AbortError' || name === 'DeadlineExceededError') return true;
    if (/abort|timed out|timeout/i.test(msg)) return true;
  }
  return false;
}

function tryParseJson<T>(str: string): T | null {
  try {
    return JSON.parse(str) as T;
  } catch {
    return null;
  }
}

/**
 * Extracts balanced JSON objects/arrays from prose that may contain citation brackets like [1], [2],
 * markdown fences, or truncated trailing objects.
 */
function findBalancedJsonSegments(text: string, openChar: '[' | '{'): string[] {
  const closeChar = openChar === '[' ? ']' : '}';
  const segments: string[] = [];

  for (let start = 0; start < text.length; start++) {
    if (text[start] !== openChar) continue;
    // Skip obvious citation brackets like [1] or [source] when searching for JSON arrays
    if (openChar === '[') {
      const nextNonWs = text.slice(start + 1).match(/^\s*(.)/)?.[1];
      if (nextNonWs !== '{' && nextNonWs !== ']') continue;
    }

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === openChar) {
        depth++;
      } else if (ch === closeChar) {
        depth--;
        if (depth === 0) {
          segments.push(text.slice(start, i + 1));
          start = i;
          break;
        }
      }
    }
  }
  return segments;
}

export function extractJson<T>(raw: string): T {
  const trimmed = (raw || '').trim();
  if (!trimmed) throw new Error('Gemini returned empty output.');

  // 1. Direct parse
  const direct = tryParseJson<T>(trimmed);
  if (direct !== null) return direct;

  // 2. Try every fenced ```json ... ``` block
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(trimmed)) !== null) {
    const inside = (match[1] || '').trim();
    const parsed = tryParseJson<T>(inside);
    if (parsed !== null) return parsed;
  }

  // 3. Scan for balanced JSON arrays ([{...}]) ignoring citation brackets like [1]
  for (const seg of findBalancedJsonSegments(trimmed, '[')) {
    const parsed = tryParseJson<T>(seg);
    if (parsed !== null) return parsed;
  }

  // 4. Scan for balanced JSON objects ({...})
  const objSegments = findBalancedJsonSegments(trimmed, '{');

  // If multiple company objects exist (e.g. truncated JSON array), salvage all complete ones as an array
  if (objSegments.length > 1) {
    const salvaged: unknown[] = [];
    for (const seg of objSegments) {
      const parsed = tryParseJson<Record<string, unknown>>(seg);
      if (parsed && typeof parsed === 'object' && 'company_name' in parsed) {
        salvaged.push(parsed);
      }
    }
    if (salvaged.length > 0) {
      return salvaged as unknown as T;
    }
  }

  for (const seg of objSegments) {
    const parsed = tryParseJson<T>(seg);
    if (parsed !== null) return parsed;
  }

  throw new Error('Gemini returned non-JSON output.');
}

function parseCandidateArraySafe(raw: string): RawCandidateFromGemini[] {
  try {
    const parsed = extractJson<
      RawCandidateFromGemini[] | { leads?: RawCandidateFromGemini[]; companies?: RawCandidateFromGemini[] }
    >(raw);
    if (Array.isArray(parsed)) return parsed.filter((x) => x && typeof x === 'object');
    if (parsed && Array.isArray(parsed.leads)) return parsed.leads.filter((x) => x && typeof x === 'object');
    if (parsed && Array.isArray(parsed.companies)) {
      return parsed.companies.filter((x) => x && typeof x === 'object');
    }
    return [];
  } catch {
    return [];
  }
}

function extractGroundingChunkLines(interaction: unknown): string[] {
  try {
    const resp = interaction as {
      steps?: Array<{
        type?: string;
        content?: Array<{
          type?: string;
          annotations?: Array<{ type?: string; title?: string; url?: string }>;
        }>;
      }>;
    };
    const seen = new Set<string>();
    const lines: string[] = [];
    for (const step of resp?.steps || []) {
      if (step?.type !== 'model_output') continue;
      for (const part of step.content || []) {
        for (const ann of part.annotations || []) {
          if (ann?.type === 'url_citation' && ann.url && !seen.has(ann.url)) {
            seen.add(ann.url);
            lines.push(`${ann.title || 'Source'}: ${ann.url}`);
          }
        }
      }
    }
    return lines.slice(0, 15);
  } catch {
    return [];
  }
}

async function runInteractionSafeThinking(
  ai: GoogleGenAI,
  model: string,
  prompt: string,
  options: {
    useGoogleSearch?: boolean;
    abortSignal: AbortSignal;
  }
) {
  const resolvedModel = normalizeGeminiModel(model);
  const thinkingLevel = getFastThinkingLevel(resolvedModel);
  const tools = options.useGoogleSearch ? ([{ type: 'google_search' }] as const) : undefined;
  const reqOptions = { fetchOptions: { signal: options.abortSignal } };

  try {
    return await ai.interactions.create(
      {
        model: resolvedModel,
        input: prompt,
        ...(tools ? { tools: [...tools] } : {}),
        generation_config: { thinking_level: thinkingLevel },
        store: false,
      },
      reqOptions
    );
  } catch (err) {
    if (!options.abortSignal.aborted && !isAbortOrDeadlineError(err)) {
      const msg = err instanceof Error ? err.message : '';
      if (/thinking|level|config|invalid/i.test(msg)) {
        return ai.interactions.create(
          {
            model: resolvedModel,
            input: prompt,
            ...(tools ? { tools: [...tools] } : {}),
            store: false,
          },
          reqOptions
        );
      }
    }
    throw err;
  }
}

async function generateCandidatesWithGrounding(
  ai: GoogleGenAI,
  model: string,
  prompt: string,
  schemaExample: string,
  count: number,
  abortSignal: AbortSignal,
  channelDeadlineMs: number
): Promise<{ candidates: RawCandidateFromGemini[]; grounded: boolean }> {
  if (abortSignal.aborted) {
    throw abortSignal.reason || new DeadlineExceededError('Channel search', 0);
  }

  // Reserve ~28% of the channel deadline for guaranteed structured JSON conversion / rescue
  const groundedBudgetMs = Math.max(15_000, Math.floor(channelDeadlineMs * 0.72));
  const groundedController = new AbortController();
  const onParentAbort = () => groundedController.abort(abortSignal.reason);
  abortSignal.addEventListener('abort', onParentAbort, { once: true });
  const groundedTimer = setTimeout(
    () => groundedController.abort(new DeadlineExceededError('Google Search grounding', groundedBudgetMs)),
    groundedBudgetMs
  );

  let groundedText = '';
  let groundingSources: string[] = [];

  try {
    const groundedRes = await runInteractionSafeThinking(ai, model, prompt, {
      useGoogleSearch: true,
      abortSignal: groundedController.signal,
    });
    groundedText = (groundedRes.output_text || '').trim();
    groundingSources = extractGroundingChunkLines(groundedRes);

    // Best case: grounded search already returned parseable JSON candidates
    if (groundedText) {
      const directList = parseCandidateArraySafe(groundedText);
      if (directList.length > 0) {
        return { candidates: directList, grounded: true };
      }
    }
  } catch (err) {
    // Only abort the whole channel if the PARENT channel deadline expired
    if (abortSignal.aborted) {
      throw err;
    }
    // Otherwise fall through to guaranteed JSON formatting / rescue within remaining channel budget
  } finally {
    clearTimeout(groundedTimer);
    abortSignal.removeEventListener('abort', onParentAbort);
  }

  if (abortSignal.aborted) {
    throw abortSignal.reason || new DeadlineExceededError('Channel search', 0);
  }

  // Stage 2: Fast structured JSON pass with Gemini 3.5 Flash-Lite
  const hasGroundedContext = groundedText.length > 0 || groundingSources.length > 0;
  const formatPrompt = hasGroundedContext
    ? `Convert the live research notes and discovered URLs below into a strict JSON array of ${count} REAL companies matching the requirement.
Preserve the exact source_url (specific post, job listing, or webpage URL from DISCOVERED SOURCE URLS when available), source_post_title, source_post_excerpt (exact post quote/snippet), and source_posted_at (date posted if mentioned, else "").
If the notes contain fewer than ${count} real companies (or said search results were limited), supplement with other real, verifiable companies matching the requirement so the array has ${count} valid items.

ORIGINAL REQUIREMENT:
${prompt}

LIVE RESEARCH NOTES:
${groundedText.slice(0, 4500)}

DISCOVERED SOURCE URLS:
${groundingSources.join('\n') || 'none'}

Return ONLY a valid JSON array matching:
${schemaExample}`
    : prompt;

  const stdRes = await runInteractionSafeThinking(ai, FAST_GEMINI_MODEL, formatPrompt, {
    useGoogleSearch: false,
    abortSignal,
  });

  const stdText = (stdRes.output_text || '').trim();
  const rescuedList = parseCandidateArraySafe(stdText);
  if (rescuedList.length > 0) {
    return { candidates: rescuedList, grounded: hasGroundedContext };
  }

  throw new Error('Gemini returned no valid company records for this channel.');
}

function cleanUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.includes('.')) return `https://${trimmed}`;
  return '';
}

function cleanSocialUrl(raw: string | undefined, platform: 'instagram' | 'facebook' | 'x'): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) {
    if (platform === 'instagram' && /instagram\.com|instagr\.am/i.test(trimmed)) return trimmed;
    if (platform === 'facebook' && /facebook\.com|fb\.com|fb\.me/i.test(trimmed)) return trimmed;
    if (platform === 'x' && /(?:^https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\//i.test(trimmed)) {
      return trimmed.replace(/^https?:\/\/(?:www\.|mobile\.)?twitter\.com/i, 'https://x.com');
    }
    return '';
  }
  const handle = trimmed.replace(/^@+/, '').replace(/^\/+|\/+$/g, '');
  if (!handle || handle.includes(' ')) return '';
  if (platform === 'instagram') return `https://www.instagram.com/${handle}/`;
  if (platform === 'x') return `https://x.com/${handle}`;
  return `https://www.facebook.com/${handle}`;
}

export function buildDeterministicPlan(
  requirementPrompt: string,
  options: {
    channels: AutoHuntChannel[];
    region: string;
  }
): AutoHuntPlan {
  const regionSuffix = options.region && options.region !== 'Global' ? ` ${options.region}` : '';
  return {
    summary: `AI-native multi-channel prospect hunt for "${requirementPrompt}" targeting Seed–Series C AI teams, recent model/agent launches, and AI Eval/Data Ops/RLHF/Clinical Safety hiring across ${options.channels.join(', ')} (${options.region || 'Global'}).`,
    ideal_customer_profile: `Seed–Series C AI companies matching "${requirementPrompt}" across Voice & Conversational AI, Clinical/Healthcare AI, Legal/Compliance AI, or Multimodal VLM/Document AI & Robotics/VLA needing ACES Data Collection, Annotation & Gold Datasets, Managed Model Evaluation (<24h Manila overnight SLA), or Domain Expert Pods.`,
    google_queries: options.channels.includes('google')
      ? [
          `${requirementPrompt}${regionSuffix} ("Seed" OR "Series A" OR "Series B" OR "Series C") ("AI Evaluation Engineer" OR "Data Ops" OR "RLHF" OR "Clinical Safety")`,
          `${requirementPrompt}${regionSuffix} (launch OR release OR careers) AI model evaluation OR dataset partner`,
        ]
      : [],
    facebook_queries: options.channels.includes('facebook')
      ? [
          `site:facebook.com ${requirementPrompt}${regionSuffix} AI startup`,
          `site:facebook.com "${requirementPrompt}" launch OR hiring`,
        ]
      : [],
    instagram_queries: options.channels.includes('instagram')
      ? [
          `site:instagram.com ${requirementPrompt}${regionSuffix} AI`,
          `site:instagram.com "${requirementPrompt}" startup OR robotics OR voice`,
        ]
      : [],
    x_queries: options.channels.includes('x')
      ? [
          `site:x.com ${requirementPrompt}${regionSuffix} ("Seed" OR "Series A" OR "Series B" OR "hiring" OR "launching") ("RLHF" OR "evals" OR "AI Evaluation" OR "Data Ops" OR "VLA" OR "VLM" OR "voice agent")`,
          `site:x.com "${requirementPrompt}" (founder OR CTO OR "Clinical Safety" OR "annotation" OR "benchmark")`,
        ]
      : [],
  };
}

export async function planAutoHuntStrategy(
  apiKey: string,
  model: string,
  requirementPrompt: string,
  options: {
    channels: AutoHuntChannel[];
    serviceLine: ServiceLine | 'auto';
    region: string;
    timeoutMs?: number;
  }
): Promise<AutoHuntPlan> {
  const fallback = buildDeterministicPlan(requirementPrompt, options);
  const ai = new GoogleGenAI({ apiKey: apiKey.trim() });

  try {
    const prompt = `You are an AI-native lead-sourcing strategist for ACES Intelligence (acesintelligence.xyz).
ACES 4 Flagship AI Pillars:
1. data_collection — Data Collection (Multimodal & VLA): 30fps egocentric video & manipulation demos, GUI agent trajectories, Taglish/SEA & multilingual speech capture.
2. annotation_data — Annotation & Gold Datasets: AI-pre-labeled + structured disagreement adjudication for chart/OCR series-swap grounding, ASR diarization, video action tags & SFT Gold Dataset Packs.
3. model_evaluation — Managed Model Evaluation: MOS/CMOS voice evals, accents/code-switching & turn-taking latency, clinical/legal hallucination & citation audits, pre-release regressions (<24h Manila Overnight SLA).
4. domain_expert_pods — Domain Expert Pods: PRC-licensed MD/RN/PT clinicians, Bar-admitted attorneys, and STEM/multimodal specialists.

4 Priority 2026 Modalities & High-Intent Buying Signals:
- Voice & Conversational AI (MOS/CMOS, accents, Taglish/multilingual code-switching, acoustic noise, turn-taking latency)
- Clinical & Healthcare AI (PRC-licensed MD/RN/PT safety audits, SOAP hallucination QA, medical VLM reasoning)
- Legal & Compliance AI (Bar-admitted attorney citation grounding, contract redlining evals, regulatory policy red-teaming)
- Multimodal VLM, Document AI & Robotics/VLA (chart/OCR series-swap grounding, GUI agent trajectories, 30fps egocentric manipulation demos)
- High-intent triggers: Seed–Series C funding, recent model/voice/agent launch, hiring AI Evaluation Engineer / Data Ops / RLHF / Clinical Safety Lead.

User prompt / pipeline requirement: "${requirementPrompt}"
Target region: ${options.region || 'Global'}
Target service pillar: ${options.serviceLine === 'auto' ? 'Auto-match best ACES AI pillar' : options.serviceLine}
Enabled scraping channels: ${options.channels.join(', ')}

Construct a crisp multi-channel scraping plan. Return ONLY valid JSON:
{
  "summary": "1-2 sentence strategy summary explaining how we will source high-intent AI teams for this prompt",
  "ideal_customer_profile": "1 sentence defining the exact target AI company profile & buying signals",
  "google_queries": ["2-3 high-intent Google Search queries targeting Seed–Series C AI startups, launches, RFPs, or AI Eval/Data Ops/RLHF/Clinical Safety hiring"],
  "facebook_queries": ["2-3 site:facebook.com queries to find relevant AI/tech company pages"],
  "instagram_queries": ["2-3 site:instagram.com queries to find relevant AI/robotics/voice startup accounts"],
  "x_queries": ["2-3 site:x.com queries to find founders, CTOs, or AI labs posting about Seed–Series C rounds, model/voice/agent launches, or hiring AI Eval/Data Ops/RLHF leads"]
}`;

    const res = await withCancellableDeadline(
      options.timeoutMs ?? DEFAULT_BUDGETS.planningTimeoutMs,
      'Query planning',
      (signal) =>
        ai.interactions.create(
          {
            model: FAST_GEMINI_MODEL || normalizeGeminiModel(model),
            input: prompt,
            generation_config: { thinking_level: 'minimal' },
            store: false,
          },
          { fetchOptions: { signal } }
        )
    );

    const parsed = extractJson<Partial<AutoHuntPlan>>(res.output_text || '{}');
    return {
      summary: parsed.summary?.trim() || fallback.summary,
      ideal_customer_profile:
        parsed.ideal_customer_profile?.trim() || fallback.ideal_customer_profile,
      google_queries:
        options.channels.includes('google') &&
        Array.isArray(parsed.google_queries) &&
        parsed.google_queries.length > 0
          ? parsed.google_queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : fallback.google_queries,
      facebook_queries:
        options.channels.includes('facebook') &&
        Array.isArray(parsed.facebook_queries) &&
        parsed.facebook_queries.length > 0
          ? parsed.facebook_queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : fallback.facebook_queries,
      instagram_queries:
        options.channels.includes('instagram') &&
        Array.isArray(parsed.instagram_queries) &&
        parsed.instagram_queries.length > 0
          ? parsed.instagram_queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : fallback.instagram_queries,
      x_queries:
        options.channels.includes('x') &&
        Array.isArray(parsed.x_queries) &&
        parsed.x_queries.length > 0
          ? parsed.x_queries.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
          : fallback.x_queries,
    };
  } catch {
    return fallback;
  }
}

export interface RawCandidateFromGemini {
  company_name?: string;
  website?: string;
  instagram_url?: string;
  facebook_url?: string;
  x_url?: string;
  source_url?: string;
  source_post_title?: string;
  source_post_excerpt?: string;
  source_posted_at?: string;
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
    abortSignal: AbortSignal;
    channelDeadlineMs: number;
  }
): Promise<{ candidates: RawCandidateFromGemini[]; grounded: boolean }> {
  const channelDirective: Record<AutoHuntChannel, string> = {
    google:
      'Find real companies, AI labs, or startups via Google Search matching the requirement. Prefer exact job postings, hiring posts, RFPs, blog announcements, or specific web pages as source_url.',
    facebook:
      'Find real companies, AI labs, or businesses with an active Facebook presence or public Facebook post/page matching the requirement. Put the exact Facebook post/page URL in source_url and facebook_url (if found), plus their official website.',
    instagram:
      'Find real companies, AI labs, or businesses with an active Instagram presence or public Instagram post/account matching the requirement. Put the exact Instagram post/profile URL in source_url and instagram_url (if found), plus their official website.',
    x:
      'Find real companies, AI labs, startups, or founders on X (Twitter) posting about launches, hiring, vendor calls, data annotation/evaluation, or AI workflows matching the requirement. Put the exact X post or profile URL (https://x.com/...) in source_url and x_url, plus their official website.',
  };

  const serviceNote =
    options.serviceLine === 'auto'
      ? 'Pick fitting service_fit from ["data_collection","annotation_data","model_evaluation","domain_expert_pods"] (only use legacy "business_systems"/"ai_agents" if strictly non-AI ops).'
      : `Prioritize "${options.serviceLine}".`;

  const schemaExample =
    '[{"company_name":"","website":"https://...","instagram_url":"","facebook_url":"","x_url":"","source_url":"exact URL of the post, job listing, or webpage where signal was found","source_post_title":"short title of the exact post/job/page","source_post_excerpt":"exact key quote/snippet from that post (max 220 chars)","source_posted_at":"YYYY-MM-DD or visible post date if found else empty string","industry":"","region":"","priority":"P0|P1|P2","recent_funding":"e.g. $15M Series A","buying_signal":"1 concise sentence citing Seed–Series C funding, recent model/voice/agent launch, or AI Eval/Data Ops/RLHF/Clinical Safety hiring","proposed_pitch":"1 concise outcome-first ACES offer (50-Sample Proof Before Scale in 3 days, Managed Pre-Release Eval Retainer <24h Manila overnight SLA, Gold Dataset Pack, or Dedicated Specialist Pod) — NEVER pitch hourly annotators or generic SMB chatbots","service_fit":["model_evaluation"],"fit_tier":"high|medium","emails":[],"phones":[]}]';

  const prompt = `AI-native B2B lead researcher for ACES Intelligence (acesintelligence.xyz — 4 flagship AI pillars: Data Collection [Multimodal & VLA], Annotation & Gold Datasets, Managed Model Evaluation [<24h Manila Overnight SLA], Domain Expert Pods [PRC-licensed MD/RN/PT & Bar-admitted attorneys]).
Requirement: "${requirementPrompt}" | Region: ${options.region || 'Global'} | Channel: ${channel.toUpperCase()}
${channelDirective[channel]}
Queries: ${queries.join(' ; ')}
${serviceNote}
Target 2026 modalities: Voice & Conversational AI (MOS/CMOS, accents, Taglish/code-switching, acoustic noise, turn-taking latency), Clinical & Healthcare AI (MD/RN/PT safety audits, SOAP hallucination QA, medical VLM), Legal & Compliance AI (Bar-admitted citation grounding, contract redlining, regulatory policy red-teaming), Multimodal VLM / Document AI & Robotics/VLA (chart/OCR series-swap grounding, GUI trajectories, 30fps egocentric manipulation demos).
Prioritize high-intent buying signals: Seed–Series C funding, recent model/voice/agent launch, or hiring AI Evaluation Engineer / Data Ops / RLHF / Clinical Safety Lead.
Exclude direct data-labeling competitors (Scale AI, Surge, Toloka, Appen, Sama, Mercor, Turing) and exclude domains: ${options.excludeDomains.slice(0, 25).join(', ') || 'none'}
Evidence rules: For every company, provide source_url (the EXACT post, job listing, or page URL the signal came from), source_post_title, source_post_excerpt (exact post quote/details), and source_posted_at (exact date posted if visible, otherwise "" — NEVER invent a fake date).

Important: NEVER reply with an apology or explanation. ALWAYS return ONLY a valid JSON array of ${count} REAL companies (leave instagram_url/facebook_url/x_url/emails/source_posted_at empty if unverified):
${schemaExample}`;

  const { candidates, grounded } = await generateCandidatesWithGrounding(
    ai,
    model,
    prompt,
    schemaExample,
    count,
    options.abortSignal,
    options.channelDeadlineMs
  );
  return { candidates: candidates.slice(0, count + 2), grounded };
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
  const xUrl = cleanSocialUrl(
    raw.x_url || (channel === 'x' ? raw.source_url : ''),
    'x'
  );
  const sourceUrl =
    cleanUrl(raw.source_url) ||
    (channel === 'instagram'
      ? instagramUrl
      : channel === 'facebook'
        ? facebookUrl
        : channel === 'x'
          ? xUrl
          : website) ||
    website ||
    instagramUrl ||
    facebookUrl ||
    xUrl;

  if (!website && !instagramUrl && !facebookUrl && !xUrl && !sourceUrl) return null;

  const buyingSignal =
    (raw.buying_signal || '').trim() || `Discovered via ${channel} matching pipeline requirement.`;
  const industry = (raw.industry || '').trim() || 'AI & Machine Learning';

  const serviceFit = Array.isArray(raw.service_fit)
    ? Array.from(
        new Set(
          raw.service_fit
            .map((s) => normalizeServiceLine(String(s)))
            .filter((s): s is ServiceLine => Boolean(s && VALID_SERVICE_LINES.includes(s)))
        )
      )
    : [];
  const inferredFit =
    serviceFit.length > 0
      ? serviceFit
      : inferServiceFitFromBatchRow({
          industry,
          buying_signal: buyingSignal,
          proposed_pitch: raw.proposed_pitch || '',
        });
  const finalServiceFit: ServiceLine[] =
    inferredFit.length > 0 ? inferredFit : ['model_evaluation'];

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

  const outcomeOffer = inferRecommendedOutcomeOffer(
    finalServiceFit,
    `${industry} ${buyingSignal} ${raw.proposed_pitch || ''}`
  );
  const proposedPitch = (raw.proposed_pitch || '').trim() || outcomeOffer.pitchLine;
  const sourcePostTitle = (raw.source_post_title || '').trim();
  const sourcePostExcerpt = (raw.source_post_excerpt || '').trim();
  const sourcePostedAt = (raw.source_posted_at || '').trim();

  const fallback = buildFallbackScrapeDraft({
    companyName,
    platform: channel === 'google' ? 'website' : channel,
    url: website || sourceUrl,
    industry,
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
    x_url: xUrl,
    source_url: sourceUrl,
    source_post_title: sourcePostTitle,
    source_post_excerpt: sourcePostExcerpt,
    source_posted_at: sourcePostedAt,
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

async function crawlWithDeadline(
  url: string,
  timeoutMs: number,
  crawler: (targetUrl: string) => Promise<RawScrapedSite | null>
): Promise<RawScrapedSite | null> {
  return Promise.race([
    crawler(url).catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), Math.max(100, timeoutMs))),
  ]);
}

export interface AutoHuntHooks {
  planExecutor?: (
    prompt: string,
    options: { channels: AutoHuntChannel[]; serviceLine: ServiceLine | 'auto'; region: string; timeoutMs: number }
  ) => Promise<AutoHuntPlan>;
  channelExecutor?: (input: {
    channel: AutoHuntChannel;
    queries: string[];
    count: number;
    abortSignal: AbortSignal;
  }) => Promise<{ candidates: RawCandidateFromGemini[]; grounded: boolean }>;
  crawlExecutor?: (url: string) => Promise<RawScrapedSite | null>;
}

export async function runMultiChannelAutoHunt(params: {
  runId?: string;
  apiKey: string;
  model: string;
  prompt: string;
  channels: AutoHuntChannel[];
  serviceLine: ServiceLine | 'auto';
  region: string;
  targetCount: number;
  deepScrapeWebsites: boolean;
  existingCompanies: Company[];
  budgets?: AutoHuntBudgets;
  hooks?: AutoHuntHooks;
}): Promise<{
  run_id: string;
  partial: boolean;
  warnings: string[];
  plan: AutoHuntPlan;
  leads: AutoHuntedLead[];
  grounded: boolean;
  channel_outcomes: AutoHuntChannelOutcome[];
  channel_stats: {
    google: number;
    facebook: number;
    instagram: number;
    x: number;
    websites_crawled: number;
    live_emails_found: number;
  };
  timings: AutoHuntTimings;
}> {
  const runId = params.runId || `hunt_${crypto.randomUUID().slice(0, 8)}`;
  const runStart = Date.now();
  const budgets: Required<AutoHuntBudgets> = {
    ...DEFAULT_BUDGETS,
    ...(params.budgets || {}),
  };

  const remainingBeforeReserve = () =>
    budgets.totalBudgetMs - budgets.reserveForSaveMs - (Date.now() - runStart);

  const ai = params.apiKey ? new GoogleGenAI({ apiKey: params.apiKey.trim() }) : null;
  const channels: AutoHuntChannel[] =
    params.channels.length > 0 ? params.channels : ['google', 'facebook', 'instagram', 'x'];

  const existingByDomain = new Map(
    params.existingCompanies
      .filter((c) => c.domain)
      .map((c) => [normalizeDomain(c.domain), c])
  );
  const excludeDomains = Array.from(existingByDomain.keys());

  // 1. Planning phase — instant deterministic query expansion so all channels launch at t=0ms
  const planStart = Date.now();
  const planBudget = Math.min(budgets.planningTimeoutMs, Math.max(1000, remainingBeforeReserve() * 0.25));
  const plan = params.hooks?.planExecutor
    ? await withCancellableDeadline(planBudget, 'Query planning', () =>
        params.hooks!.planExecutor!(params.prompt, {
          channels,
          serviceLine: params.serviceLine,
          region: params.region,
          timeoutMs: planBudget,
        })
      ).catch(() => buildDeterministicPlan(params.prompt, { channels, region: params.region }))
    : buildDeterministicPlan(params.prompt, { channels, region: params.region });
  const planningMs = Date.now() - planStart;
  console.info(
    '[auto-hunt]',
    JSON.stringify({ run_id: runId, phase: 'planning', elapsed_ms: planningMs, channels })
  );

  // 2. Multi-channel parallel scraping — each channel has its own cancellable deadline
  const channelsStart = Date.now();
  const perChannelCount = Math.max(2, Math.ceil(params.targetCount / channels.length));
  const effectiveChannelDeadlineMs = Math.min(
    budgets.channelTimeoutMs,
    Math.max(500, remainingBeforeReserve() - (params.deepScrapeWebsites ? Math.min(budgets.websiteCrawlBudgetMs, 12_000) : 0))
  );

  const channelTasks = channels.map(async (ch) => {
    const chStart = Date.now();
    const queries =
      ch === 'google'
        ? plan.google_queries
        : ch === 'facebook'
          ? plan.facebook_queries
          : ch === 'x'
            ? plan.x_queries
            : plan.instagram_queries;

    try {
      const res = await withCancellableDeadline(
        effectiveChannelDeadlineMs,
        CHANNEL_DISPLAY[ch],
        async (signal) => {
          if (params.hooks?.channelExecutor) {
            return params.hooks.channelExecutor({
              channel: ch,
              queries,
              count: perChannelCount,
              abortSignal: signal,
            });
          }
          if (!ai) {
            throw new Error('Gemini API key is not configured.');
          }
          return huntSingleChannel(ai, params.model, ch, params.prompt, queries, perChannelCount, {
            serviceLine: params.serviceLine,
            region: params.region,
            excludeDomains,
            abortSignal: signal,
            channelDeadlineMs: effectiveChannelDeadlineMs,
          });
        }
      );

      const elapsedMs = Date.now() - chStart;
      console.info(
        '[auto-hunt]',
        JSON.stringify({
          run_id: runId,
          phase: 'channel',
          channel: ch,
          status: 'completed',
          raw_candidates: res.candidates.length,
          grounded: res.grounded,
          elapsed_ms: elapsedMs,
        })
      );

      return {
        channel: ch,
        status: 'completed' as const,
        candidates: res.candidates,
        grounded: res.grounded,
        elapsed_ms: elapsedMs,
      };
    } catch (err) {
      const elapsedMs = Date.now() - chStart;
      const timedOut = isAbortOrDeadlineError(err);
      const errMsg = timedOut
        ? `${CHANNEL_DISPLAY[ch]} timed out after ${(elapsedMs / 1000).toFixed(1)}s`
        : err instanceof Error
          ? err.message
          : `${CHANNEL_DISPLAY[ch]} scrape failed`;

      console.warn(
        '[auto-hunt]',
        JSON.stringify({
          run_id: runId,
          phase: 'channel',
          channel: ch,
          status: timedOut ? 'timed_out' : 'failed',
          elapsed_ms: elapsedMs,
          error: errMsg,
        })
      );

      return {
        channel: ch,
        status: timedOut ? ('timed_out' as const) : ('failed' as const),
        candidates: [] as RawCandidateFromGemini[],
        grounded: false,
        elapsed_ms: elapsedMs,
        error: errMsg,
      };
    }
  });

  const channelResults = await Promise.all(channelTasks);
  const channelsMs = Date.now() - channelsStart;

  let anyGrounded = false;
  const mergedMap = new Map<string, AutoHuntedLead>();
  const channelCounts = { google: 0, facebook: 0, instagram: 0, x: 0 };
  const channelOutcomes: AutoHuntChannelOutcome[] = [];
  const channelTimingMap: Partial<Record<AutoHuntChannel, AutoHuntChannelOutcome>> = {};

  for (const res of channelResults) {
    if (res.grounded) anyGrounded = true;
    let validForChannel = 0;

    for (const raw of res.candidates) {
      const normalized = normalizeLeadFromCandidate(raw, res.channel, existingByDomain);
      if (!normalized) continue;

      validForChannel++;
      channelCounts[res.channel]++;
      const dedupeKey =
        normalized.domain ||
        normalized.company_name.toLowerCase().replace(/[^a-z0-9]/g, '');

      const existing = mergedMap.get(dedupeKey);
      if (existing) {
        if (!existing.discovered_via.includes(res.channel)) {
          existing.discovered_via.push(res.channel);
        }
        if (!existing.website && normalized.website) existing.website = normalized.website;
        if (!existing.domain && normalized.domain) existing.domain = normalized.domain;
        if (!existing.instagram_url && normalized.instagram_url) {
          existing.instagram_url = normalized.instagram_url;
        }
        if (!existing.facebook_url && normalized.facebook_url) {
          existing.facebook_url = normalized.facebook_url;
        }
        if (!existing.x_url && normalized.x_url) {
          existing.x_url = normalized.x_url;
        }
        if (!existing.source_post_title && normalized.source_post_title) {
          existing.source_post_title = normalized.source_post_title;
        }
        if (!existing.source_post_excerpt && normalized.source_post_excerpt) {
          existing.source_post_excerpt = normalized.source_post_excerpt;
        }
        if (!existing.source_posted_at && normalized.source_posted_at) {
          existing.source_posted_at = normalized.source_posted_at;
        }
        if (
          normalized.source_url &&
          (!existing.source_url || existing.source_url === existing.website) &&
          normalized.source_url !== normalized.website
        ) {
          existing.source_url = normalized.source_url;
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

    const outcome: AutoHuntChannelOutcome = {
      channel: res.channel,
      status: res.status,
      count: validForChannel,
      elapsed_ms: res.elapsed_ms,
      grounded: res.grounded,
      error: res.error,
    };
    channelOutcomes.push(outcome);
    channelTimingMap[res.channel] = outcome;
  }

  const leads = Array.from(mergedMap.values()).slice(0, params.targetCount);

  // 3. Live parallel website crawl — strictly bounded by remaining budget before reserveForSaveMs
  const crawlStart = Date.now();
  let websitesCrawled = 0;
  let liveEmailsFound = 0;
  const warnings: string[] = [];

  const crawlTimeAvailable = Math.min(budgets.websiteCrawlBudgetMs, remainingBeforeReserve());
  if (params.deepScrapeWebsites && leads.length > 0 && crawlTimeAvailable >= 250) {
    const toCrawl = leads.filter((l) => (l.website || l.source_url) && !l.is_duplicate).slice(0, 6);
    const perSiteMs = Math.min(budgets.websiteCrawlPerSiteMs, crawlTimeAvailable);
    const crawler = params.hooks?.crawlExecutor || scrapeWebsiteUrl;

    await Promise.race([
      Promise.allSettled(
        toCrawl.map(async (lead) => {
          const isSocialUrl = /facebook\.com|fb\.com|instagram\.com|instagr\.am|(?:^https?:\/\/)?(?:www\.|mobile\.)?(?:x\.com|twitter\.com)\//i.test(
            lead.source_url || ''
          );
          const crawlTarget =
            lead.source_url && !isSocialUrl ? lead.source_url : lead.website;
          if (!crawlTarget) return;
          const crawled = await crawlWithDeadline(crawlTarget, perSiteMs, crawler);
          if (!crawled) return;
          websitesCrawled++;
          lead.live_crawled = true;

          if (!lead.source_posted_at && crawled.publishedAt) {
            lead.source_posted_at = crawled.publishedAt;
          }
          if (!lead.source_post_title && crawled.title) {
            lead.source_post_title = crawled.title.slice(0, 140);
          }
          if (!lead.source_post_excerpt && (crawled.description || crawled.text)) {
            lead.source_post_excerpt = (crawled.description || crawled.text).slice(0, 240).trim();
          }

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
      ),
      new Promise<void>((resolve) => setTimeout(resolve, crawlTimeAvailable)),
    ]);
  } else if (params.deepScrapeWebsites && leads.length > 0 && crawlTimeAvailable < 250) {
    warnings.push(
      'Skipped live website crawling to reserve time for returning leads already found.'
    );
  }
  const websiteCrawlMs = Date.now() - crawlStart;
  console.info(
    '[auto-hunt]',
    JSON.stringify({
      run_id: runId,
      phase: 'website_crawl',
      websites_crawled: websitesCrawled,
      live_emails_found: liveEmailsFound,
      elapsed_ms: websiteCrawlMs,
    })
  );

  // Build explicit partial-result warnings identifying stalled / failed channels
  const failedOrTimedOut = channelOutcomes.filter((c) => c.status !== 'completed');
  const completedChannels = channelOutcomes.filter((c) => c.status === 'completed');
  const partial = failedOrTimedOut.length > 0;

  for (const ch of failedOrTimedOut) {
    const completedNames = completedChannels.map((c) => CHANNEL_DISPLAY[c.channel]).join(' & ');
    if (ch.status === 'timed_out') {
      warnings.push(
        completedNames
          ? `${CHANNEL_DISPLAY[ch.channel]} stalled and timed out after ${(ch.elapsed_ms / 1000).toFixed(1)}s — showing completed results from ${completedNames}.`
          : `${CHANNEL_DISPLAY[ch.channel]} timed out after ${(ch.elapsed_ms / 1000).toFixed(1)}s.`
      );
    } else {
      warnings.push(
        `${CHANNEL_DISPLAY[ch.channel]} failed (${ch.error || 'unknown error'})${completedNames ? ` — showing completed results from ${completedNames}` : ''}.`
      );
    }
  }

  const timings: AutoHuntTimings = {
    planning_ms: planningMs,
    channels_ms: channelsMs,
    website_crawl_ms: websiteCrawlMs,
    saving_ms: 0,
    total_ms: Date.now() - runStart,
    channels: channelTimingMap,
  };

  return {
    run_id: runId,
    partial,
    warnings,
    plan,
    leads,
    grounded: anyGrounded,
    channel_outcomes: channelOutcomes,
    channel_stats: {
      ...channelCounts,
      websites_crawled: websitesCrawled,
      live_emails_found: liveEmailsFound,
    },
    timings,
  };
}
