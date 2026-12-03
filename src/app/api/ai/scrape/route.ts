import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import { enrichScrapedWebsiteWithGemini } from '@/lib/gemini';
import { scrapeWebsiteUrl } from '@/lib/scraper';
import type { ScrapedWebsiteResult } from '@/lib/types';

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as { url?: string; apiKeyOverride?: string };
    const rawUrl = (body.url || '').trim();
    if (!rawUrl) return jsonError('Please paste a valid website or vendor-call URL.', 400);

    const scraped = await scrapeWebsiteUrl(rawUrl);

    const [dupCompany, allContacts, geminiCfg] = await Promise.all([
      db.findCompanyByDomain(scraped.domain),
      db.listContacts(),
      db.getEffectiveGeminiConfig(),
    ]);

    const existingEmailSet = new Set(
      allContacts.filter((c) => c.email).map((c) => normalizeEmail(c.email))
    );

    const effectiveKey = body.apiKeyOverride?.trim() || geminiCfg.apiKey;
    let usedGemini = false;
    let companyName = scraped.siteName || scraped.title.split(/[|–—-]/)[0]?.trim() || scraped.domain;
    let industry = '';
    let region = '';
    let companySize = '';
    let buyingSignal = scraped.description || `Sourced via web scraper from ${scraped.url}`;
    let proposedPitch = '';
    let serviceFit: ScrapedWebsiteResult['service_fit'] = [];
    let fitTier: ScrapedWebsiteResult['fit_tier'] = 'medium';
    let contacts: ScrapedWebsiteResult['contacts'] = scraped.emails.map((email) => ({
      full_name: email.split('@')[0].replace(/[._-]+/g, ' '),
      role: 'Discovered Website Contact',
      email,
      linkedin_url: scraped.linkedinUrls[0] || '',
    }));

    if (effectiveKey) {
      try {
        const enriched = await enrichScrapedWebsiteWithGemini(
          effectiveKey,
          geminiCfg.model,
          scraped
        );
        usedGemini = true;
        companyName = enriched.company_name || companyName;
        industry = enriched.industry;
        region = enriched.region;
        companySize = enriched.company_size;
        buyingSignal = enriched.buying_signal;
        proposedPitch = enriched.proposed_pitch;
        serviceFit = enriched.service_fit;
        fitTier = enriched.fit_tier;

        // Merge Gemini-extracted contacts with raw scraped emails so none are lost
        const byEmail = new Map<string, ScrapedWebsiteResult['contacts'][number]>();
        for (const c of enriched.contacts) {
          const key = normalizeEmail(c.email) || c.full_name.toLowerCase();
          byEmail.set(key, c);
        }
        for (const email of scraped.emails) {
          if (!byEmail.has(email)) {
            byEmail.set(email, {
              full_name: email.split('@')[0].replace(/[._-]+/g, ' '),
              role: 'Website Contact',
              email,
              linkedin_url: '',
            });
          }
        }
        contacts = Array.from(byEmail.values());
      } catch {
        // Keep Cheerio extraction if Gemini call fails
      }
    }

    const duplicateContactEmails = scraped.emails.filter((e) => existingEmailSet.has(e));

    const result: ScrapedWebsiteResult = {
      url: scraped.url,
      domain: scraped.domain,
      company_name: companyName,
      industry,
      region,
      company_size: companySize,
      buying_signal: buyingSignal,
      proposed_pitch: proposedPitch,
      service_fit: serviceFit,
      fit_tier: fitTier,
      emails: scraped.emails,
      linkedin_urls: scraped.linkedinUrls,
      phones: scraped.phones,
      contacts,
      raw_excerpt: scraped.text.slice(0, 600),
      pages_fetched: scraped.pagesFetched,
      used_gemini: usedGemini,
      duplicate_company: dupCompany
        ? { id: dupCompany.id, name: dupCompany.name, domain: dupCompany.domain }
        : null,
      duplicate_contact_emails: duplicateContactEmails,
    };

    return jsonOk({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Website scrape failed.';
    return jsonError(message, 400);
  }
}
