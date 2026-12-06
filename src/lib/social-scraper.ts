import { GoogleGenAI } from '@google/genai';
import { normalizeDomain, normalizeEmail } from './constants';
import { normalizeGeminiModel } from './gemini';
import { scrapeWebsiteUrl, type RawScrapedSite } from './scraper';
import type {
  ScrapedPostItem,
  ScrapePlatform,
  SocialScrapeProviderPreference,
} from './types';

export interface ParsedSocialTarget {
  platform: ScrapePlatform;
  handle: string;
  canonicalUrl: string;
  postUrl?: string;
  tweetId?: string;
}

export interface SocialExtractionBundle {
  platform: 'instagram' | 'facebook' | 'x';
  handle: string;
  canonicalUrl: string;
  companyName: string;
  bio: string;
  category: string;
  region: string;
  externalWebsite: string;
  followersCount?: number;
  recentPosts: string[];
  recentPostItems: ScrapedPostItem[];
  emails: string[];
  phones: string[];
  linkedinUrls: string[];
  providersUsed: string[];
  providerNotes: string[];
  rawText: string;
  pagesFetched: string[];
}

export interface ScraperProviderKeys {
  geminiApiKey: string;
  geminiModel: string;
  metaAccessToken: string;
  metaIgBusinessId: string;
  apifyApiKey: string;
  firecrawlApiKey: string;
}

const IGNORED_EXTERNAL_HOSTS = new Set([
  'instagram.com',
  'facebook.com',
  'fb.com',
  'fb.me',
  'm.facebook.com',
  'l.instagram.com',
  'l.facebook.com',
  'meta.com',
  'wa.me',
  'api.whatsapp.com',
  'whatsapp.com',
  'x.com',
  'twitter.com',
  'mobile.x.com',
  'mobile.twitter.com',
  't.co',
  'pic.twitter.com',
  'pic.x.com',
]);

export function parseSocialTarget(
  rawInput: string,
  hintPlatform?: ScrapePlatform
): ParsedSocialTarget {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { platform: hintPlatform || 'website', handle: '', canonicalUrl: '' };
  }

  // Direct handle like "@brandname" or bare username when IG/FB/X tab is selected
  if (!trimmed.includes('://') && !trimmed.includes('.')) {
    const handle = trimmed.replace(/^@+/, '').replace(/\/+$/, '').trim();
    if (hintPlatform === 'facebook') {
      return {
        platform: 'facebook',
        handle,
        canonicalUrl: `https://www.facebook.com/${handle}`,
      };
    }
    if (hintPlatform === 'x') {
      return {
        platform: 'x',
        handle,
        canonicalUrl: `https://x.com/${handle}`,
      };
    }
    return {
      platform: 'instagram',
      handle,
      canonicalUrl: `https://www.instagram.com/${handle}/`,
    };
  }

  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withProto);
    const host = parsed.hostname.replace(/^www\.|^m\.|^mobile\./i, '').toLowerCase();

    if (host === 'x.com' || host === 'twitter.com') {
      const segs = parsed.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      const reserved = new Set(['i', 'intent', 'search', 'explore', 'home', 'hashtag', 'share']);
      const handle =
        segs[0] && !reserved.has(segs[0].toLowerCase()) ? segs[0].replace(/^@/, '') : '';
      const statusIdx = segs.findIndex((s) => s.toLowerCase() === 'status' || s.toLowerCase() === 'statuses');
      const tweetId =
        statusIdx >= 0 && segs[statusIdx + 1] && /^\d+$/.test(segs[statusIdx + 1])
          ? segs[statusIdx + 1]
          : undefined;
      const canonicalUrl = handle ? `https://x.com/${handle}` : parsed.toString();
      const postUrl =
        tweetId && handle
          ? `https://x.com/${handle}/status/${tweetId}`
          : tweetId
            ? `https://x.com/i/status/${tweetId}`
            : undefined;
      return {
        platform: 'x',
        handle,
        canonicalUrl,
        postUrl,
        tweetId,
      };
    }

    if (host === 'instagram.com' || host === 'instagr.am') {
      const segs = parsed.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      const handle = (segs[0] || '').replace(/^@/, '');
      return {
        platform: 'instagram',
        handle,
        canonicalUrl: handle
          ? `https://www.instagram.com/${handle}/`
          : 'https://www.instagram.com/',
      };
    }

    if (host === 'facebook.com' || host === 'fb.com' || host === 'fb.me') {
      const idParam = parsed.searchParams.get('id');
      const segs = parsed.pathname
        .split('/')
        .map((s) => s.trim())
        .filter(Boolean);
      let handle = '';
      if (segs[0] === 'profile.php' && idParam) {
        handle = idParam;
      } else if (segs[0] === 'p' || segs[0] === 'pages') {
        handle = segs[segs.length - 1] || '';
      } else {
        handle = segs[0] || '';
      }
      return {
        platform: 'facebook',
        handle,
        canonicalUrl:
          segs[0] === 'profile.php' && idParam
            ? `https://www.facebook.com/profile.php?id=${encodeURIComponent(idParam)}`
            : `https://www.facebook.com/${handle}`,
      };
    }

    return {
      platform: 'website',
      handle: '',
      canonicalUrl: parsed.toString(),
    };
  } catch {
    return {
      platform: hintPlatform || 'website',
      handle: trimmed.replace(/^@/, ''),
      canonicalUrl: trimmed,
    };
  }
}

export function extractSignalsFromText(text: string): {
  emails: string[];
  phones: string[];
  linkedinUrls: string[];
  externalUrls: string[];
} {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const linkedinUrls = new Set<string>();
  const externalUrls = new Set<string>();

  const emailMatches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}/g) || [];
  for (const m of emailMatches) {
    const clean = normalizeEmail(m);
    if (clean && !/\.(png|jpg|jpeg|svg|webp)$/i.test(clean)) emails.add(clean);
  }

  const phoneMatches =
    text.match(/(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)?\d{3,4}[\s.-]?\d{3,5}/g) || [];
  for (const m of phoneMatches) {
    const digits = m.replace(/\D/g, '');
    if (digits.length >= 9 && digits.length <= 15) {
      phones.add(m.trim());
    }
  }

  const waMatches = text.match(/https?:\/\/(?:wa\.me|api\.whatsapp\.com)\/[^\s"'<>)]+/gi) || [];
  for (const w of waMatches) phones.add(w.trim());

  const urlMatches = text.match(/https?:\/\/[^\s"'<>)]+/gi) || [];
  for (const u of urlMatches) {
    const cleaned = u.replace(/[.,;!?]+$/, '');
    if (/linkedin\.com\/(in|company)\//i.test(cleaned)) {
      linkedinUrls.add(cleaned.split('?')[0]);
      continue;
    }
    try {
      const parsed = new URL(cleaned);
      const host = normalizeDomain(parsed.hostname);
      if (host && !IGNORED_EXTERNAL_HOSTS.has(host)) {
        externalUrls.add(cleaned);
      }
    } catch {
      // ignore
    }
  }

  return {
    emails: Array.from(emails).slice(0, 15),
    phones: Array.from(phones).slice(0, 8),
    linkedinUrls: Array.from(linkedinUrls).slice(0, 8),
    externalUrls: Array.from(externalUrls).slice(0, 6),
  };
}

// ============================================================================
// Provider 1 (FREE): Official Meta Graph API
// ============================================================================
async function fetchViaMetaGraph(
  target: ParsedSocialTarget,
  accessToken: string,
  igBusinessId: string
): Promise<Partial<SocialExtractionBundle> | null> {
  if (!accessToken || !target.handle) return null;

  if (target.platform === 'instagram') {
    if (!igBusinessId) {
      throw new Error('Meta IG Business Account ID is required for Instagram Business Discovery.');
    }
    const fields = `business_discovery.username(${target.handle}){username,name,biography,website,followers_count,media_count,media.limit(5){caption,timestamp,permalink}}`;
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(igBusinessId)}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetch(url, { cache: 'no-store' });
    const json = (await res.json().catch(() => ({}))) as {
      business_discovery?: {
        username?: string;
        name?: string;
        biography?: string;
        website?: string;
        followers_count?: number;
        media?: { data?: Array<{ caption?: string; timestamp?: string; permalink?: string }> };
      };
      error?: { message?: string };
    };
    if (!res.ok || !json.business_discovery) {
      throw new Error(
        json.error?.message ||
          'Instagram Business Discovery only works on public Business/Creator accounts.'
      );
    }
    const bd = json.business_discovery;
    const postItems: ScrapedPostItem[] = (bd.media?.data || [])
      .filter((m) => (m.caption || '').trim().length > 0)
      .slice(0, 5)
      .map((m) => ({
        text: (m.caption || '').trim(),
        url: (m.permalink || '').trim() || undefined,
        posted_at: (m.timestamp || '').trim() || undefined,
      }));
    const posts = postItems.map((p) => p.text);
    const bio = bd.biography || '';
    const extracted = extractSignalsFromText(`${bio}\n${posts.join('\n')}`);
    return {
      companyName: bd.name || bd.username || target.handle,
      bio,
      externalWebsite: bd.website || extracted.externalUrls[0] || '',
      followersCount: bd.followers_count,
      recentPosts: posts,
      recentPostItems: postItems,
      emails: extracted.emails,
      phones: extracted.phones,
      linkedinUrls: extracted.linkedinUrls,
    };
  }

  if (target.platform === 'facebook') {
    const fields = 'name,about,description,category,emails,website,phone,location,fan_count,link';
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(target.handle)}?fields=${encodeURIComponent(fields)}&access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetch(url, { cache: 'no-store' });
    const json = (await res.json().catch(() => ({}))) as {
      name?: string;
      about?: string;
      description?: string;
      category?: string;
      emails?: string[];
      website?: string;
      phone?: string;
      fan_count?: number;
      location?: { city?: string; country?: string };
      error?: { message?: string };
    };
    if (!res.ok || !json.name) {
      throw new Error(json.error?.message || 'Meta Graph API could not access this Facebook Page.');
    }
    const bio = [json.about, json.description].filter(Boolean).join('\n');
    const extracted = extractSignalsFromText(bio);
    const emails = Array.from(
      new Set([...(json.emails || []).map(normalizeEmail), ...extracted.emails])
    ).filter(Boolean);
    const phones = Array.from(new Set([json.phone || '', ...extracted.phones])).filter(Boolean);
    const region = [json.location?.city, json.location?.country].filter(Boolean).join(', ');
    return {
      companyName: json.name,
      bio,
      category: json.category || '',
      region,
      externalWebsite: json.website || extracted.externalUrls[0] || '',
      followersCount: json.fan_count,
      emails,
      phones,
      linkedinUrls: extracted.linkedinUrls,
    };
  }

  return null;
}

// ============================================================================
// Provider 1B (100% FREE, no key): Public X / Twitter oEmbed for Post URLs
// ============================================================================
function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&nbsp;/g, ' ');
}

async function fetchViaXOEmbed(
  target: ParsedSocialTarget
): Promise<Partial<SocialExtractionBundle> | null> {
  if (target.platform !== 'x' || !target.postUrl) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const oembedUrl = `https://publish.twitter.com/oembed?url=${encodeURIComponent(target.postUrl)}&omit_script=true&dnt=true`;
    const res = await fetch(oembedUrl, { signal: controller.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      author_name?: string;
      author_url?: string;
      html?: string;
      url?: string;
    };
    const rawHtml = json.html || '';
    const pMatch = rawHtml.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
    const tweetText = pMatch
      ? decodeBasicHtmlEntities(
          pMatch[1]
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        )
      : '';
    // Extract trailing date inside last <a> tag of blockquote (e.g. "December 4, 2026")
    const anchorMatches = Array.from(rawHtml.matchAll(/<a[^>]*>([^<]+)<\/a>/gi));
    const lastAnchorText = anchorMatches[anchorMatches.length - 1]?.[1]?.trim() || '';
    const postedAt = /\b20\d{2}\b/.test(lastAnchorText) ? lastAnchorText : '';

    const extracted = extractSignalsFromText(tweetText);
    const postItem: ScrapedPostItem | null = tweetText
      ? {
          text: tweetText,
          url: json.url || target.postUrl,
          posted_at: postedAt || undefined,
        }
      : null;

    return {
      companyName: (json.author_name || '').trim(),
      recentPosts: tweetText ? [tweetText] : [],
      recentPostItems: postItem ? [postItem] : [],
      externalWebsite: extracted.externalUrls[0] || '',
      emails: extracted.emails,
      phones: extracted.phones,
      linkedinUrls: extracted.linkedinUrls,
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// Provider 2 (FREE with existing Gemini API Key): Google Search Grounding
// ============================================================================
async function fetchViaGeminiSearchGrounding(
  target: ParsedSocialTarget,
  apiKey: string,
  model: string
): Promise<Partial<SocialExtractionBundle> | null> {
  if (!apiKey) return null;

  const ai = new GoogleGenAI({ apiKey });
  const platformLabel =
    target.platform === 'instagram'
      ? 'Instagram'
      : target.platform === 'x'
        ? 'X (Twitter)'
        : 'Facebook';

  const prompt = `Research this public ${platformLabel} profile${target.postUrl ? ' and specific post' : ''} using Google Search:
Profile URL: ${target.canonicalUrl}
${target.postUrl ? `Specific Post URL: ${target.postUrl}\n` : ''}Handle / Page Slug: ${target.handle}

Return ONLY valid JSON with publicly verifiable facts found in search results (leave empty string/array if unknown — NEVER invent emails, dates, or URLs):
{
  "company_name": "Official business, startup, or founder/company name",
  "category": "Business category or industry",
  "region": "City / Country if publicly listed",
  "bio": "Summary of their public ${platformLabel} bio / About description",
  "external_website": "Official company website URL (not instagram.com, facebook.com, x.com, twitter.com, or t.co)",
  "emails": ["publicly listed contact email if found"],
  "phones": ["publicly listed phone or WhatsApp if found"],
  "recent_posts": ["brief summary of recent public posts, product launches, vendor calls, or hiring signals"],
  "recent_post_items": [
    { "text": "exact post snippet or announcement", "url": "exact post/page URL if found", "posted_at": "YYYY-MM-DD or visible post date if found, else empty string" }
  ]
}`;

  const interaction = await ai.interactions.create({
    model: normalizeGeminiModel(model),
    input: prompt,
    tools: [{ type: 'google_search' }],
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const text = (interaction.output_text || '')
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```\s*$/i, '')
    .trim();
  const first = text.indexOf('{');
  const last = text.lastIndexOf('}');
  if (first < 0 || last <= first) return null;

  const parsed = JSON.parse(text.slice(first, last + 1)) as {
    company_name?: string;
    category?: string;
    region?: string;
    bio?: string;
    external_website?: string;
    emails?: string[];
    phones?: string[];
    recent_posts?: string[];
    recent_post_items?: Array<{ text?: string; url?: string; posted_at?: string }>;
  };

  const extHost = normalizeDomain(parsed.external_website);
  const externalWebsite =
    parsed.external_website && extHost && !IGNORED_EXTERNAL_HOSTS.has(extHost)
      ? parsed.external_website.trim()
      : '';

  const recentPostItems: ScrapedPostItem[] = Array.isArray(parsed.recent_post_items)
    ? parsed.recent_post_items
        .filter((item) => item && (item.text || '').trim())
        .slice(0, 5)
        .map((item) => ({
          text: (item.text || '').trim(),
          url: (item.url || '').trim() || undefined,
          posted_at: (item.posted_at || '').trim() || undefined,
        }))
    : [];

  const recentPosts = Array.from(
    new Set([
      ...(Array.isArray(parsed.recent_posts) ? parsed.recent_posts.filter(Boolean) : []),
      ...recentPostItems.map((p) => p.text),
    ])
  ).slice(0, 6);

  return {
    companyName: parsed.company_name?.trim() || '',
    category: parsed.category?.trim() || '',
    region: parsed.region?.trim() || '',
    bio: parsed.bio?.trim() || '',
    externalWebsite,
    emails: Array.isArray(parsed.emails)
      ? parsed.emails.map(normalizeEmail).filter((e) => e.includes('@'))
      : [],
    phones: Array.isArray(parsed.phones) ? parsed.phones.filter(Boolean) : [],
    recentPosts,
    recentPostItems,
  };
}

// ============================================================================
// Provider 3 (FREE $5/mo tier): Apify Instagram, Facebook & X Scrapers
// ============================================================================
async function fetchViaApify(
  target: ParsedSocialTarget,
  apifyToken: string
): Promise<Partial<SocialExtractionBundle> | null> {
  if (!apifyToken || (!target.handle && !target.postUrl)) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35000);

  try {
    if (target.platform === 'x') {
      const url = `https://api.apify.com/v2/acts/apidojo~tweet-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(apifyToken)}&timeout=30`;
      const actorInput = target.postUrl
        ? { startUrls: [target.postUrl], maxItems: 3 }
        : { twitterHandles: [target.handle], maxItems: 5 };
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(actorInput),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Apify X scraper failed (${res.status}): ${errText.slice(0, 140)}`);
      }
      const items = (await res.json()) as Array<Record<string, unknown>>;
      if (!Array.isArray(items) || items.length === 0) return null;

      const firstItem = items[0];
      const author = (firstItem.author || {}) as Record<string, unknown>;
      const bio = String(author.description || author.bio || '');
      const recentPostItems: ScrapedPostItem[] = items
        .filter((p) => String(p.text || p.fullText || '').trim().length > 0)
        .slice(0, 5)
        .map((p) => ({
          text: String(p.text || p.fullText || '').trim(),
          url: String(p.url || p.twitterUrl || '').trim() || undefined,
          posted_at: String(p.createdAt || '').trim() || undefined,
        }));
      const recentPosts = recentPostItems.map((p) => p.text);
      const authorWebsite = String(
        author.website || author.url || ''
      ).trim();
      const extracted = extractSignalsFromText(`${bio}\n${recentPosts.join('\n')}`);
      const authorHost = normalizeDomain(authorWebsite);
      const externalWebsite =
        authorWebsite && authorHost && !IGNORED_EXTERNAL_HOSTS.has(authorHost)
          ? authorWebsite
          : extracted.externalUrls[0] || '';

      return {
        companyName: String(author.name || author.userName || target.handle || ''),
        bio,
        region: String(author.location || ''),
        externalWebsite,
        followersCount:
          typeof author.followers === 'number' ? author.followers : undefined,
        recentPosts,
        recentPostItems,
        emails: extracted.emails,
        phones: extracted.phones,
        linkedinUrls: extracted.linkedinUrls,
      };
    }

    if (target.platform === 'instagram') {
      const url = `https://api.apify.com/v2/acts/apify~instagram-profile-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(apifyToken)}&timeout=30`;
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usernames: [target.handle] }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Apify Instagram scraper failed (${res.status}): ${errText.slice(0, 140)}`);
      }
      const items = (await res.json()) as Array<Record<string, unknown>>;
      const item = items[0];
      if (!item) return null;

      const bio = String(item.biography || '');
      const latestPostsRaw = Array.isArray(item.latestPosts)
        ? (item.latestPosts as Array<Record<string, unknown>>)
        : [];
      const recentPostItems: ScrapedPostItem[] = latestPostsRaw
        .filter((p) => String(p.caption || '').trim().length > 0)
        .slice(0, 5)
        .map((p) => {
          const postUrl =
            String(p.url || '').trim() ||
            (p.shortCode ? `https://www.instagram.com/p/${String(p.shortCode).trim()}/` : '');
          const ts = String(p.timestamp || p.takenAtTimestamp || '').trim();
          return {
            text: String(p.caption || '').trim(),
            url: postUrl || undefined,
            posted_at: ts || undefined,
          };
        });
      const recentPosts = recentPostItems.map((p) => p.text);
      const extracted = extractSignalsFromText(`${bio}\n${recentPosts.join('\n')}`);
      const emails = Array.from(
        new Set([normalizeEmail(String(item.businessEmail || '')), ...extracted.emails])
      ).filter(Boolean);
      const phones = Array.from(
        new Set([String(item.businessPhoneNumber || '').trim(), ...extracted.phones])
      ).filter(Boolean);

      return {
        companyName: String(item.fullName || item.username || target.handle),
        bio,
        category: String(item.businessCategoryName || ''),
        externalWebsite: String(item.externalUrl || extracted.externalUrls[0] || ''),
        followersCount:
          typeof item.followersCount === 'number' ? item.followersCount : undefined,
        recentPosts,
        recentPostItems,
        emails,
        phones,
        linkedinUrls: extracted.linkedinUrls,
      };
    }

    if (target.platform === 'facebook') {
      const url = `https://api.apify.com/v2/acts/apify~facebook-pages-scraper/run-sync-get-dataset-items?token=${encodeURIComponent(apifyToken)}&timeout=30`;
      const res = await fetch(url, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ startUrls: [{ url: target.canonicalUrl }] }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`Apify Facebook scraper failed (${res.status}): ${errText.slice(0, 140)}`);
      }
      const items = (await res.json()) as Array<Record<string, unknown>>;
      const item = items[0];
      if (!item) return null;

      const bio = [item.intro, item.info, item.about]
        .filter((v) => typeof v === 'string' && v.trim())
        .join('\n');
      const extracted = extractSignalsFromText(bio);
      const emails = Array.from(
        new Set([normalizeEmail(String(item.email || '')), ...extracted.emails])
      ).filter(Boolean);
      const phones = Array.from(
        new Set([String(item.phone || '').trim(), ...extracted.phones])
      ).filter(Boolean);
      const categories = Array.isArray(item.categories)
        ? (item.categories as string[]).join(', ')
        : String(item.category || '');

      return {
        companyName: String(item.title || item.pageName || target.handle),
        bio,
        category: categories,
        region: String(item.address || ''),
        externalWebsite: String(item.website || extracted.externalUrls[0] || ''),
        followersCount:
          typeof item.followers === 'number'
            ? item.followers
            : typeof item.likes === 'number'
              ? item.likes
              : undefined,
        emails,
        phones,
        linkedinUrls: extracted.linkedinUrls,
      };
    }

    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// Provider 4 (FREE 500 credits): Firecrawl API
// ============================================================================
export async function fetchViaFirecrawl(
  urlToScrape: string,
  firecrawlKey: string
): Promise<{ title: string; description: string; markdown: string } | null> {
  if (!firecrawlKey) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${firecrawlKey}`,
      },
      body: JSON.stringify({
        url: urlToScrape,
        formats: ['markdown'],
      }),
    });
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      data?: {
        markdown?: string;
        metadata?: { title?: string; description?: string };
      };
      error?: string;
    };
    if (!res.ok || !json.data?.markdown) {
      throw new Error(json.error || `Firecrawl returned HTTP ${res.status}`);
    }
    return {
      title: json.data.metadata?.title || '',
      description: json.data.metadata?.description || '',
      markdown: json.data.markdown.slice(0, 9000),
    };
  } finally {
    clearTimeout(timeout);
  }
}

// ============================================================================
// Unified Free-First Social Waterfall
// ============================================================================
export async function extractSocialProfile(params: {
  target: ParsedSocialTarget;
  pastedText?: string;
  providerPreference?: SocialScrapeProviderPreference;
  keys: ScraperProviderKeys;
}): Promise<{
  bundle: SocialExtractionBundle;
  websiteCrawl: RawScrapedSite | null;
}> {
  const { target, pastedText = '', providerPreference = 'auto_free_first', keys } = params;
  const platform: SocialExtractionBundle['platform'] =
    target.platform === 'facebook'
      ? 'facebook'
      : target.platform === 'x'
        ? 'x'
        : 'instagram';

  const bundle: SocialExtractionBundle = {
    platform,
    handle: target.handle,
    canonicalUrl: target.canonicalUrl,
    companyName: '',
    bio: '',
    category: '',
    region: '',
    externalWebsite: '',
    recentPosts: [],
    recentPostItems: [],
    emails: [],
    phones: [],
    linkedinUrls: [],
    providersUsed: [],
    providerNotes: [],
    rawText: '',
    pagesFetched: [],
  };

  const mergePartial = (partial: Partial<SocialExtractionBundle> | null, providerLabel: string) => {
    if (!partial) return false;
    let added = false;
    if (partial.companyName && !bundle.companyName) {
      bundle.companyName = partial.companyName;
      added = true;
    }
    if (partial.bio && partial.bio.length > bundle.bio.length) {
      bundle.bio = partial.bio;
      added = true;
    }
    if (partial.category && !bundle.category) {
      bundle.category = partial.category;
      added = true;
    }
    if (partial.region && !bundle.region) {
      bundle.region = partial.region;
      added = true;
    }
    if (partial.externalWebsite && !bundle.externalWebsite) {
      bundle.externalWebsite = partial.externalWebsite;
      added = true;
    }
    if (partial.followersCount !== undefined && bundle.followersCount === undefined) {
      bundle.followersCount = partial.followersCount;
      added = true;
    }
    if (partial.recentPosts?.length) {
      bundle.recentPosts = Array.from(new Set([...bundle.recentPosts, ...partial.recentPosts])).slice(0, 6);
      added = true;
    }
    if (partial.recentPostItems?.length) {
      const seenTexts = new Set(bundle.recentPostItems.map((p) => p.text.slice(0, 80)));
      for (const item of partial.recentPostItems) {
        const key = item.text.slice(0, 80);
        if (!seenTexts.has(key)) {
          bundle.recentPostItems.push(item);
          seenTexts.add(key);
        }
      }
      bundle.recentPostItems = bundle.recentPostItems.slice(0, 6);
      added = true;
    }
    if (partial.emails?.length) {
      bundle.emails = Array.from(new Set([...bundle.emails, ...partial.emails]));
      added = true;
    }
    if (partial.phones?.length) {
      bundle.phones = Array.from(new Set([...bundle.phones, ...partial.phones]));
      added = true;
    }
    if (partial.linkedinUrls?.length) {
      bundle.linkedinUrls = Array.from(new Set([...bundle.linkedinUrls, ...partial.linkedinUrls]));
      added = true;
    }
    if (added && !bundle.providersUsed.includes(providerLabel)) {
      bundle.providersUsed.push(providerLabel);
    }
    return added;
  };

  // Always extract signals from user-pasted bio / post text first (100% Free!)
  if (pastedText.trim()) {
    const sig = extractSignalsFromText(pastedText);
    mergePartial(
      {
        bio: pastedText.trim(),
        externalWebsite: sig.externalUrls[0] || '',
        emails: sig.emails,
        phones: sig.phones,
        linkedinUrls: sig.linkedinUrls,
      },
      'Pasted Bio / Post Text (Free)'
    );
  }

  const shouldTry = (name: SocialScrapeProviderPreference) =>
    providerPreference === 'auto_free_first' || providerPreference === name;

  // 1A. Official Meta Graph API (100% Free, IG/FB only)
  if (platform !== 'x' && shouldTry('meta_graph') && keys.metaAccessToken && target.handle) {
    try {
      const metaRes = await fetchViaMetaGraph(target, keys.metaAccessToken, keys.metaIgBusinessId);
      if (mergePartial(metaRes, 'Meta Graph API (Free)')) {
        bundle.pagesFetched.push(`meta-graph://${platform}/${target.handle}`);
      }
    } catch (err) {
      bundle.providerNotes.push(
        `Meta Graph: ${err instanceof Error ? err.message : 'unavailable'}`
      );
    }
  }

  // 1B. Public X oEmbed (100% Free, no API key — extracts exact tweet text & author for status URLs)
  if (platform === 'x' && target.postUrl) {
    try {
      const oembedRes = await fetchViaXOEmbed(target);
      if (mergePartial(oembedRes, 'X Public oEmbed (Free)')) {
        bundle.pagesFetched.push(target.postUrl);
      }
    } catch (err) {
      bundle.providerNotes.push(
        `X oEmbed: ${err instanceof Error ? err.message : 'unavailable'}`
      );
    }
  }

  // 2. Gemini Google Search Grounding (Free with existing Gemini API key)
  if (
    shouldTry('gemini_search') &&
    keys.geminiApiKey &&
    (target.handle || target.postUrl) &&
    (providerPreference === 'gemini_search' || !bundle.bio || !bundle.externalWebsite)
  ) {
    try {
      const gemRes = await fetchViaGeminiSearchGrounding(
        target,
        keys.geminiApiKey,
        keys.geminiModel
      );
      if (mergePartial(gemRes, 'Gemini Search Grounding (Free)')) {
        bundle.pagesFetched.push(`gemini-search://${platform}/${target.handle || target.tweetId || 'profile'}`);
      }
    } catch (err) {
      bundle.providerNotes.push(
        `Gemini Search: ${err instanceof Error ? err.message : 'unavailable'}`
      );
    }
  }

  // 3. Apify Free-Tier Scraper (only if still missing data or explicitly chosen)
  const needsMoreData =
    !bundle.companyName ||
    (!bundle.emails.length && !bundle.externalWebsite) ||
    providerPreference === 'apify';

  if (shouldTry('apify') && keys.apifyApiKey && (target.handle || target.postUrl) && needsMoreData) {
    try {
      const apifyRes = await fetchViaApify(target, keys.apifyApiKey);
      if (mergePartial(apifyRes, 'Apify Scraper (Free Tier)')) {
        bundle.pagesFetched.push(target.postUrl || target.canonicalUrl);
      }
    } catch (err) {
      bundle.providerNotes.push(`Apify: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  // 4. Firecrawl Free-Tier Fallback
  const stillMissing =
    (!bundle.bio && !bundle.externalWebsite) || providerPreference === 'firecrawl';
  if (shouldTry('firecrawl') && keys.firecrawlApiKey && (target.postUrl || target.canonicalUrl) && stillMissing) {
    try {
      const fcUrl = target.postUrl || target.canonicalUrl;
      const fc = await fetchViaFirecrawl(fcUrl, keys.firecrawlApiKey);
      if (fc?.markdown) {
        const sig = extractSignalsFromText(fc.markdown);
        mergePartial(
          {
            companyName: fc.title.split(/[|•–—-]/)[0]?.trim() || '',
            bio: fc.description || fc.markdown.slice(0, 800),
            externalWebsite: sig.externalUrls[0] || '',
            emails: sig.emails,
            phones: sig.phones,
            linkedinUrls: sig.linkedinUrls,
          },
          'Firecrawl (Free Tier)'
        );
        bundle.pagesFetched.push(fcUrl);
      }
    } catch (err) {
      bundle.providerNotes.push(`Firecrawl: ${err instanceof Error ? err.message : 'failed'}`);
    }
  }

  // 5. Automatic FREE Linked Website Crawl whenever an external website was discovered!
  let websiteCrawl: RawScrapedSite | null = null;
  if (bundle.externalWebsite) {
    try {
      websiteCrawl = await scrapeWebsiteUrl(bundle.externalWebsite);
      bundle.emails = Array.from(new Set([...bundle.emails, ...websiteCrawl.emails]));
      bundle.phones = Array.from(new Set([...bundle.phones, ...websiteCrawl.phones]));
      bundle.linkedinUrls = Array.from(
        new Set([...bundle.linkedinUrls, ...websiteCrawl.linkedinUrls])
      );
      bundle.pagesFetched.push(...websiteCrawl.pagesFetched);
      if (!bundle.providersUsed.includes('Linked Website Crawl (Free)')) {
        bundle.providersUsed.push('Linked Website Crawl (Free)');
      }
    } catch {
      bundle.providerNotes.push(`Linked site ${bundle.externalWebsite} could not be fetched directly.`);
    }
  }

  if (!bundle.companyName) {
    bundle.companyName = websiteCrawl?.siteName || target.handle || 'Social Prospect';
  }

  bundle.rawText = [
    `Platform: ${platform.toUpperCase()} (${target.canonicalUrl})`,
    bundle.companyName ? `Name: ${bundle.companyName}` : '',
    bundle.category ? `Category: ${bundle.category}` : '',
    bundle.region ? `Location: ${bundle.region}` : '',
    bundle.followersCount !== undefined ? `Followers/Likes: ${bundle.followersCount}` : '',
    bundle.bio ? `Bio / About:\n${bundle.bio}` : '',
    bundle.recentPosts.length ? `Recent Posts / Signals:\n${bundle.recentPosts.join('\n- ')}` : '',
    websiteCrawl?.text ? `Official Website Content:\n${websiteCrawl.text.slice(0, 4500)}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  return { bundle, websiteCrawl };
}

// ============================================================================
// Live Provider Connection Testers (for Team & Settings)
// ============================================================================
export async function testMetaGraphConnection(
  accessToken: string,
  igBusinessId?: string
): Promise<{ ok: boolean; reply: string }> {
  if (!accessToken.trim()) throw new Error('Meta Access Token is required.');
  const meRes = await fetch(
    `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(accessToken.trim())}`,
    { cache: 'no-store' }
  );
  const meJson = (await meRes.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    error?: { message?: string };
  };
  if (!meRes.ok || !meJson.id) {
    throw new Error(meJson.error?.message || `Meta Graph rejected token (HTTP ${meRes.status}).`);
  }

  if (igBusinessId?.trim()) {
    const igRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(igBusinessId.trim())}?fields=id,username&access_token=${encodeURIComponent(accessToken.trim())}`,
      { cache: 'no-store' }
    );
    const igJson = (await igRes.json().catch(() => ({}))) as {
      username?: string;
      error?: { message?: string };
    };
    if (!igRes.ok) {
      throw new Error(
        `Token valid (${meJson.name}), but IG Business ID failed: ${igJson.error?.message || igRes.status}`
      );
    }
    return {
      ok: true,
      reply: `Connected as ${meJson.name} · IG Business @${igJson.username || igBusinessId}`,
    };
  }

  return { ok: true, reply: `Meta Graph token valid for ${meJson.name || meJson.id}` };
}

export async function testApifyConnection(apiKey: string): Promise<{ ok: boolean; reply: string }> {
  const token = apiKey.trim();
  if (!token) throw new Error('Apify API Token is required.');
  const options = {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store' as const,
  };
  // A scoped token can run the configured Actors without access to private account details.
  const account = await fetch('https://api.apify.com/v2/users/me', options);
  if (!account.ok) {
    const result = await account.json().catch(() => ({}));
    if (account.status !== 403 || result.error?.type !== 'insufficient-permissions') {
      throw new Error(result.error?.message || `Apify authentication failed (HTTP ${account.status}).`);
    }
  }

  const actors = ['instagram-profile-scraper', 'facebook-pages-scraper'];
  await Promise.all(actors.map(async (actor) => {
    const res = await fetch(`https://api.apify.com/v2/acts/apify~${actor}`, options);
    const result = await res.json().catch(() => ({}));
    if (!res.ok || !result.data?.id) {
      throw new Error(result.error?.message || `Could not read Apify Actor ${actor} (HTTP ${res.status}).`);
    }
  }));

  return {
    ok: true,
    reply: 'Apify token recognized. Instagram Profile Scraper and Facebook Pages Scraper are reachable. Run permissions are checked during enrichment.',
  };
}

export async function testFirecrawlConnection(
  apiKey: string
): Promise<{ ok: boolean; reply: string }> {
  if (!apiKey.trim()) throw new Error('Firecrawl API Key is required.');
  const res = await fetch('https://api.firecrawl.dev/v1/team/credit-usage', {
    headers: { Authorization: `Bearer ${apiKey.trim()}` },
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    data?: { remaining_credits?: number; plan_credits?: number };
    error?: string;
  };
  if (!res.ok) {
    throw new Error(json.error || `Firecrawl API key rejected (HTTP ${res.status}).`);
  }
  const rem = json.data?.remaining_credits;
  return {
    ok: true,
    reply:
      rem !== undefined
        ? `Firecrawl connected (${rem.toLocaleString()} credits remaining)`
        : 'Firecrawl API key verified',
  };
}
