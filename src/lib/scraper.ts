import * as cheerio from 'cheerio';
import { normalizeDomain, normalizeEmail } from './constants';

export interface RawScrapedSite {
  url: string;
  domain: string;
  title: string;
  siteName: string;
  description: string;
  text: string;
  emails: string[];
  linkedinUrls: string[];
  phones: string[];
  pagesFetched: string[];
  publishedAt?: string;
}

const BLOCKED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'sentry.io',
  'wixpress.com',
  'w3.org',
  'schema.org',
  'googleapis.com',
  'gravatar.com',
  'yourdomain.com',
]);

function isPrivateOrBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === '::1' ||
    h === '0.0.0.0'
  ) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validatePublicUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withProto);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.');
  }
  if (isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('Private or local network URLs cannot be scraped.');
  }
  return parsed;
}

async function fetchHtml(url: string): Promise<string | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8500);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (compatible; ACESLeadsResearchBot/1.0; +https://acesintelligence.xyz)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
      },
    });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (
      !contentType.includes('text/html') &&
      !contentType.includes('text/plain') &&
      !contentType.includes('application/xhtml')
    ) {
      return null;
    }
    const text = await res.text();
    return text.slice(0, 1_500_000);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

function extractEmails(text: string): string[] {
  const regex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}/g;
  const matches = text.match(regex) || [];
  const results = new Set<string>();
  for (const m of matches) {
    const email = normalizeEmail(m);
    if (!email || email.length > 100) continue;
    if (/\.(png|jpg|jpeg|gif|svg|webp|ico|css|js)$/i.test(email)) continue;
    const domain = email.split('@')[1] || '';
    if (BLOCKED_EMAIL_DOMAINS.has(domain)) continue;
    results.add(email);
  }
  return Array.from(results);
}

function extractPublishedDate($: cheerio.CheerioAPI): string {
  const candidates: string[] = [];

  const metaSelectors = [
    'meta[property="article:published_time"]',
    'meta[name="article:published_time"]',
    'meta[name="pubdate"]',
    'meta[name="publishdate"]',
    'meta[name="publish_date"]',
    'meta[name="date"]',
    'meta[name="DC.date.issued"]',
    'meta[property="og:published_time"]',
    'meta[property="og:updated_time"]',
    'meta[itemprop="datePosted"]',
    'meta[itemprop="datePublished"]',
  ];
  for (const sel of metaSelectors) {
    const val = $(sel).attr('content')?.trim();
    if (val) candidates.push(val);
  }

  // Extract datePosted / datePublished from JSON-LD (very common on job boards, LinkedIn, Greenhouse, Lever, blogs)
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text();
    if (!raw) return;
    const match = /"(?:datePosted|datePublished|uploadDate)"\s*:\s*"([^"]{6,40})"/i.exec(raw);
    if (match?.[1]) candidates.push(match[1].trim());
  });

  // Fallback to <time datetime="...">
  const timeAttr = $('time[datetime]').first().attr('datetime')?.trim();
  if (timeAttr) candidates.push(timeAttr);

  for (const c of candidates) {
    const clean = c.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 10);
    const dt = new Date(clean);
    if (!Number.isNaN(dt.getTime()) && dt.getUTCFullYear() >= 2015) {
      return dt.toISOString().slice(0, 10);
    }
  }
  return '';
}

function parsePage(html: string, baseUrl: URL) {
  const $ = cheerio.load(html);
  const title = $('title').first().text().trim();
  const siteName =
    $('meta[property="og:site_name"]').attr('content')?.trim() ||
    $('meta[name="application-name"]').attr('content')?.trim() ||
    '';
  const description =
    $('meta[name="description"]').attr('content')?.trim() ||
    $('meta[property="og:description"]').attr('content')?.trim() ||
    '';
  const publishedAt = extractPublishedDate($);

  const emails = new Set<string>();
  const linkedinUrls = new Set<string>();
  const phones = new Set<string>();
  const interestingSubpages: string[] = [];

  $('a[href]').each((_, el) => {
    const href = ($(el).attr('href') || '').trim();
    if (!href) return;
    if (href.toLowerCase().startsWith('mailto:')) {
      const cleaned = href.slice(7).split('?')[0];
      for (const e of extractEmails(cleaned)) emails.add(e);
      return;
    }
    if (href.toLowerCase().startsWith('tel:')) {
      const tel = href.slice(4).trim();
      if (tel.length >= 7) phones.add(tel);
      return;
    }
    if (/linkedin\.com\/(in|company)\//i.test(href)) {
      linkedinUrls.add(href.split('?')[0]);
      return;
    }
    if (/wa\.me\/|api\.whatsapp\.com/i.test(href)) {
      phones.add(href);
      return;
    }
    try {
      const resolved = new URL(href, baseUrl);
      if (
        normalizeDomain(resolved.hostname) === normalizeDomain(baseUrl.hostname) &&
        resolved.pathname !== baseUrl.pathname &&
        /^\/(contact|about|team|careers|jobs|vendors|partners|company)/i.test(resolved.pathname)
      ) {
        interestingSubpages.push(resolved.toString());
      }
    } catch {
      // ignore invalid relative href
    }
  });

  $('script, style, noscript, svg, iframe').remove();
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  for (const e of extractEmails(bodyText)) emails.add(e);

  return {
    title,
    siteName,
    description,
    publishedAt,
    bodyText: bodyText.slice(0, 6500),
    emails: Array.from(emails),
    linkedinUrls: Array.from(linkedinUrls),
    phones: Array.from(phones),
    interestingSubpages: Array.from(new Set(interestingSubpages)),
  };
}

export async function scrapeWebsiteUrl(rawUrl: string): Promise<RawScrapedSite> {
  const parsedUrl = validatePublicUrl(rawUrl);
  const domain = normalizeDomain(parsedUrl.hostname);

  const mainHtml = await fetchHtml(parsedUrl.toString());
  if (!mainHtml) {
    throw new Error(
      `Could not retrieve HTML from ${parsedUrl.toString()}. The site may block automated requests or be unreachable.`
    );
  }

  const main = parsePage(mainHtml, parsedUrl);
  const pagesFetched = [parsedUrl.toString()];
  const allEmails = new Set<string>(main.emails);
  const allLinkedIn = new Set<string>(main.linkedinUrls);
  const allPhones = new Set<string>(main.phones);
  let publishedAt = main.publishedAt;
  let combinedText = [main.title, main.description, main.bodyText].filter(Boolean).join('\n\n');

  // Optionally check up to 1 contact/about/careers subpage on the same domain to capture contact emails
  const contactCandidate =
    main.interestingSubpages.find((u) => /contact/i.test(u)) ||
    main.interestingSubpages.find((u) => /about|team|careers|vendors/i.test(u));

  if (contactCandidate) {
    const subHtml = await fetchHtml(contactCandidate);
    if (subHtml) {
      pagesFetched.push(contactCandidate);
      const sub = parsePage(subHtml, new URL(contactCandidate));
      for (const e of sub.emails) allEmails.add(e);
      for (const li of sub.linkedinUrls) allLinkedIn.add(li);
      for (const p of sub.phones) allPhones.add(p);
      if (!publishedAt && sub.publishedAt) publishedAt = sub.publishedAt;
      combinedText = `${combinedText}\n\n--- Secondary Page (${contactCandidate}) ---\n${sub.bodyText.slice(0, 3000)}`;
    }
  }

  return {
    url: parsedUrl.toString(),
    domain,
    title: main.title,
    siteName: main.siteName,
    description: main.description,
    text: combinedText.slice(0, 9500),
    emails: Array.from(allEmails).slice(0, 20),
    linkedinUrls: Array.from(allLinkedIn).slice(0, 12),
    phones: Array.from(allPhones).slice(0, 8),
    pagesFetched,
    publishedAt,
  };
}
