import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { normalizeDomain, normalizeEmail } from '@/lib/constants';
import { db } from '@/lib/db';
import { buildFallbackScrapeDraft, enrichScrapedWebsiteWithGemini } from '@/lib/gemini';
import { scrapeWebsiteUrl, type RawScrapedSite } from '@/lib/scraper';
import {
  extractSignalsFromText,
  extractSocialProfile,
  fetchViaFirecrawl,
  parseSocialTarget,
} from '@/lib/social-scraper';
import type {
  ScrapedWebsiteResult,
  ScrapePlatform,
  SocialScrapeProviderPreference,
} from '@/lib/types';

// Vercel Hobby & Pro with Fluid Compute support up to 300s
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json()) as {
      url?: string;
      platform?: ScrapePlatform;
      pastedText?: string;
      providerPreference?: SocialScrapeProviderPreference;
      apiKeyOverride?: string;
    };

    const rawUrl = (body.url || '').trim();
    const pastedText = (body.pastedText || '').trim();

    if (!rawUrl && !pastedText) {
      return jsonError(
        'Paste a website URL, X (Twitter) / Instagram / Facebook link or @handle, or public bio/post text.',
        400
      );
    }

    const keys = await db.getEffectiveScraperConfig();
    const effectiveGeminiKey = body.apiKeyOverride?.trim() || keys.geminiApiKey;
    const target = parseSocialTarget(rawUrl, body.platform);

    const allContacts = await db.listContacts();
    const existingEmailSet = new Set(
      allContacts.filter((c) => c.email).map((c) => normalizeEmail(c.email))
    );

    // ========================================================================
    // BRANCH A: INSTAGRAM, FACEBOOK, OR X (TWITTER) EXTRACTION (Free-First Waterfall)
    // ========================================================================
    if (
      target.platform === 'instagram' ||
      target.platform === 'facebook' ||
      target.platform === 'x'
    ) {
      const platformLabel =
        target.platform === 'instagram'
          ? 'Instagram'
          : target.platform === 'x'
            ? 'X (Twitter)'
            : 'Facebook';

      const { bundle, websiteCrawl } = await extractSocialProfile({
        target,
        pastedText,
        providerPreference: body.providerPreference || 'auto_free_first',
        keys: { ...keys, geminiApiKey: effectiveGeminiKey },
      });

      if (
        bundle.providersUsed.length === 0 &&
        !bundle.bio &&
        !bundle.externalWebsite &&
        bundle.recentPosts.length === 0
      ) {
        return jsonError(
          `Could not automatically extract public data for ${target.postUrl || target.canonicalUrl}. Configure a free Gemini API key or Apify token in Team & Settings — or paste the profile bio / X post text directly in the box below (always free).`,
          400,
          { provider_notes: bundle.providerNotes }
        );
      }

      const externalDomain = normalizeDomain(bundle.externalWebsite);
      const dupCompany = externalDomain ? await db.findCompanyByDomain(externalDomain) : null;

      let usedGemini = false;
      let companyName = bundle.companyName || target.handle;
      let industry = bundle.category || '';
      let region = bundle.region || '';
      let companySize = '';
      let buyingSignal =
        bundle.recentPosts[0] ||
        bundle.bio ||
        `Sourced from ${platformLabel} (${target.postUrl || target.canonicalUrl})`;
      let proposedPitch = '';
      let serviceFit: ScrapedWebsiteResult['service_fit'] = [];
      let fitTier: ScrapedWebsiteResult['fit_tier'] = 'medium';
      let contacts: ScrapedWebsiteResult['contacts'] = bundle.emails.map((email) => ({
        full_name: email.split('@')[0].replace(/[._-]+/g, ' '),
        role: `${platformLabel} Contact`,
        email,
        linkedin_url: bundle.linkedinUrls[0] || '',
        whatsapp: bundle.phones[0] || '',
      }));

      let draftExtras = buildFallbackScrapeDraft({
        companyName,
        platform: target.platform,
        url: bundle.externalWebsite || target.postUrl || target.canonicalUrl,
        industry,
        region,
        buyingSignal,
        proposedPitch,
        serviceFit: serviceFit.length > 0 ? serviceFit : ['annotation_data'],
        fitTier,
        emails: bundle.emails,
        phones: bundle.phones,
        linkedinUrls: bundle.linkedinUrls,
      });

      const topPost = bundle.recentPostItems[0];
      let sourcePostTitle = topPost
        ? `${platformLabel} Post · ${companyName}`
        : `${platformLabel} Profile · ${companyName}`;
      let sourcePostExcerpt = topPost?.text || bundle.recentPosts[0] || bundle.bio.slice(0, 260) || '';
      let sourcePostedAt = topPost?.posted_at || websiteCrawl?.publishedAt || '';
      const resolvedSourceUrl = topPost?.url || target.postUrl || target.canonicalUrl;

      if (effectiveGeminiKey && (bundle.rawText.trim() || bundle.bio.trim())) {
        try {
          const syntheticSite: RawScrapedSite = {
            url: resolvedSourceUrl,
            domain: externalDomain || `${target.platform === 'x' ? 'x' : target.platform}.com/${target.handle}`,
            title: companyName,
            siteName: companyName,
            description: bundle.bio.slice(0, 400),
            text: (bundle.rawText || bundle.bio).slice(0, 9000),
            emails: bundle.emails,
            linkedinUrls: bundle.linkedinUrls,
            phones: bundle.phones,
            pagesFetched: bundle.pagesFetched,
            publishedAt: sourcePostedAt,
          };
          const enriched = await enrichScrapedWebsiteWithGemini(
            effectiveGeminiKey,
            keys.geminiModel,
            syntheticSite,
            target.platform
          );
          usedGemini = true;
          if (!bundle.providersUsed.includes('Gemini AI Auto-Draft')) {
            bundle.providersUsed.push('Gemini AI Auto-Draft');
          }
          companyName = enriched.company_name || companyName;
          industry = enriched.industry || industry;
          region = enriched.region || region;
          companySize = enriched.company_size;
          buyingSignal = enriched.buying_signal || buyingSignal;
          proposedPitch = enriched.proposed_pitch;
          serviceFit = enriched.service_fit;
          fitTier = enriched.fit_tier;
          sourcePostTitle = enriched.source_post_title || sourcePostTitle;
          sourcePostExcerpt = enriched.source_post_excerpt || sourcePostExcerpt;
          sourcePostedAt = enriched.source_posted_at || sourcePostedAt;
          draftExtras = {
            priority: enriched.priority,
            recent_funding: enriched.recent_funding,
            funding_date: enriched.funding_date,
            recommended_opp_title: enriched.recommended_opp_title,
            recommended_opp_value: enriched.recommended_opp_value,
            recommended_next_action: enriched.recommended_next_action,
            scraping_requirements: enriched.scraping_requirements,
            draft_outreach: enriched.draft_outreach,
          };

          const byKey = new Map<string, ScrapedWebsiteResult['contacts'][number]>();
          for (const c of enriched.contacts) {
            const k = normalizeEmail(c.email) || c.full_name.toLowerCase();
            byKey.set(k, { ...c, whatsapp: c.whatsapp || bundle.phones[0] || '' });
          }
          for (const email of bundle.emails) {
            if (!byKey.has(email)) {
              byKey.set(email, {
                full_name: email.split('@')[0].replace(/[._-]+/g, ' '),
                role: 'Discovered Contact',
                email,
                linkedin_url: '',
                whatsapp: bundle.phones[0] || '',
              });
            }
          }
          contacts = Array.from(byKey.values());
        } catch {
          // keep extracted social bundle + deterministic fallback draft
        }
      }

      const duplicateContactEmails = bundle.emails.filter((e) => existingEmailSet.has(e));

      const result: ScrapedWebsiteResult = {
        url: target.postUrl || target.canonicalUrl,
        source_url: resolvedSourceUrl,
        source_post_title: sourcePostTitle,
        source_post_excerpt: sourcePostExcerpt,
        source_posted_at: sourcePostedAt,
        domain: externalDomain,
        platform: target.platform,
        instagram_url: target.platform === 'instagram' ? target.canonicalUrl : '',
        facebook_url: target.platform === 'facebook' ? target.canonicalUrl : '',
        x_url: target.platform === 'x' ? target.canonicalUrl : '',
        external_website: bundle.externalWebsite || websiteCrawl?.url || '',
        company_name: companyName,
        industry,
        region,
        company_size: companySize,
        priority: draftExtras.priority,
        recent_funding: draftExtras.recent_funding,
        funding_date: draftExtras.funding_date,
        buying_signal: buyingSignal,
        proposed_pitch: proposedPitch,
        service_fit: serviceFit.length > 0 ? serviceFit : ['annotation_data'],
        fit_tier: fitTier,
        recommended_opp_title: draftExtras.recommended_opp_title,
        recommended_opp_value: draftExtras.recommended_opp_value,
        recommended_next_action: draftExtras.recommended_next_action,
        scraping_requirements: draftExtras.scraping_requirements,
        draft_outreach: draftExtras.draft_outreach,
        emails: bundle.emails,
        linkedin_urls: bundle.linkedinUrls,
        phones: bundle.phones,
        contacts,
        social_profile: {
          platform: target.platform,
          handle: target.handle,
          bio: bundle.bio,
          category: bundle.category,
          followers_count: bundle.followersCount,
          recent_posts: bundle.recentPosts,
          recent_post_items: bundle.recentPostItems,
        },
        providers_used: bundle.providersUsed,
        provider_notes: bundle.providerNotes,
        raw_excerpt: bundle.rawText.slice(0, 900),
        pages_fetched: bundle.pagesFetched,
        used_gemini: usedGemini,
        duplicate_company: dupCompany
          ? { id: dupCompany.id, name: dupCompany.name, domain: dupCompany.domain }
          : null,
        duplicate_contact_emails: duplicateContactEmails,
      };

      return jsonOk({ result });
    }

    // ========================================================================
    // BRANCH B: STANDARD WEBSITE / VENDOR CALL SCRAPE (Free Cheerio + Firecrawl Fallback)
    // ========================================================================
    const providersUsed: string[] = [];
    const providerNotes: string[] = [];
    let scraped: RawScrapedSite | null = null;

    if (rawUrl) {
      try {
        scraped = await scrapeWebsiteUrl(rawUrl);
        providersUsed.push('Direct HTML Crawl (Free)');
      } catch (err) {
        providerNotes.push(
          `Direct crawl: ${err instanceof Error ? err.message : 'blocked'}`
        );
        // Optional Firecrawl fallback for JS-rendered sites
        if (keys.firecrawlApiKey) {
          try {
            const fc = await fetchViaFirecrawl(target.canonicalUrl, keys.firecrawlApiKey);
            if (fc) {
              const sig = extractSignalsFromText(fc.markdown);
              scraped = {
                url: target.canonicalUrl,
                domain: normalizeDomain(target.canonicalUrl),
                title: fc.title,
                siteName: fc.title.split(/[|–—-]/)[0]?.trim() || '',
                description: fc.description,
                text: fc.markdown,
                emails: sig.emails,
                linkedinUrls: sig.linkedinUrls,
                phones: sig.phones,
                pagesFetched: [target.canonicalUrl],
              };
              providersUsed.push('Firecrawl (Free Tier)');
            }
          } catch (fcErr) {
            providerNotes.push(
              `Firecrawl: ${fcErr instanceof Error ? fcErr.message : 'failed'}`
            );
          }
        }
      }
    }

    if (!scraped && pastedText) {
      const sig = extractSignalsFromText(pastedText);
      const extUrl = sig.externalUrls[0] || target.canonicalUrl || '';
      scraped = {
        url: extUrl,
        domain: normalizeDomain(extUrl),
        title: '',
        siteName: '',
        description: pastedText.slice(0, 300),
        text: pastedText.slice(0, 9000),
        emails: sig.emails,
        linkedinUrls: sig.linkedinUrls,
        phones: sig.phones,
        pagesFetched: ['pasted-text'],
      };
      providersUsed.push('Pasted Text (Free)');
    }

    if (!scraped) {
      return jsonError(
        `Could not retrieve ${rawUrl}. Try pasting the page's text directly or adding a free Firecrawl API key in Team & Settings.`,
        400,
        { provider_notes: providerNotes }
      );
    }

    const dupCompany = scraped.domain ? await db.findCompanyByDomain(scraped.domain) : null;

    let usedGemini = false;
    let companyName =
      scraped.siteName || scraped.title.split(/[|–—-]/)[0]?.trim() || scraped.domain || 'Prospect';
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
      whatsapp: scraped.phones[0] || '',
    }));

    let draftExtras = buildFallbackScrapeDraft({
      companyName,
      platform: 'website',
      url: scraped.url,
      industry,
      region,
      buyingSignal,
      proposedPitch,
      serviceFit: serviceFit.length > 0 ? serviceFit : ['annotation_data'],
      fitTier,
      emails: scraped.emails,
      phones: scraped.phones,
      linkedinUrls: scraped.linkedinUrls,
    });

    let sourcePostTitle = scraped.title || `${companyName} — Scraped Page`;
    let sourcePostExcerpt = scraped.description || scraped.text.slice(0, 260).trim();
    let sourcePostedAt = scraped.publishedAt || '';

    if (effectiveGeminiKey) {
      try {
        const enriched = await enrichScrapedWebsiteWithGemini(
          effectiveGeminiKey,
          keys.geminiModel,
          scraped,
          'website'
        );
        usedGemini = true;
        providersUsed.push('Gemini AI Auto-Draft');
        companyName = enriched.company_name || companyName;
        industry = enriched.industry;
        region = enriched.region;
        companySize = enriched.company_size;
        buyingSignal = enriched.buying_signal;
        proposedPitch = enriched.proposed_pitch;
        serviceFit = enriched.service_fit;
        fitTier = enriched.fit_tier;
        sourcePostTitle = enriched.source_post_title || sourcePostTitle;
        sourcePostExcerpt = enriched.source_post_excerpt || sourcePostExcerpt;
        sourcePostedAt = enriched.source_posted_at || sourcePostedAt;
        draftExtras = {
          priority: enriched.priority,
          recent_funding: enriched.recent_funding,
          funding_date: enriched.funding_date,
          recommended_opp_title: enriched.recommended_opp_title,
          recommended_opp_value: enriched.recommended_opp_value,
          recommended_next_action: enriched.recommended_next_action,
          scraping_requirements: enriched.scraping_requirements,
          draft_outreach: enriched.draft_outreach,
        };

        const byEmail = new Map<string, ScrapedWebsiteResult['contacts'][number]>();
        for (const c of enriched.contacts) {
          const key = normalizeEmail(c.email) || c.full_name.toLowerCase();
          byEmail.set(key, { ...c, whatsapp: c.whatsapp || scraped.phones[0] || '' });
        }
        for (const email of scraped.emails) {
          if (!byEmail.has(email)) {
            byEmail.set(email, {
              full_name: email.split('@')[0].replace(/[._-]+/g, ' '),
              role: 'Website Contact',
              email,
              linkedin_url: '',
              whatsapp: scraped.phones[0] || '',
            });
          }
        }
        contacts = Array.from(byEmail.values());
      } catch {
        // Keep Cheerio extraction + deterministic fallback draft if Gemini call fails
      }
    }

    const duplicateContactEmails = scraped.emails.filter((e) => existingEmailSet.has(e));

    const result: ScrapedWebsiteResult = {
      url: scraped.url,
      source_url: scraped.url,
      source_post_title: sourcePostTitle,
      source_post_excerpt: sourcePostExcerpt,
      source_posted_at: sourcePostedAt,
      domain: scraped.domain,
      platform: 'website',
      external_website: scraped.url,
      company_name: companyName,
      industry,
      region,
      company_size: companySize,
      priority: draftExtras.priority,
      recent_funding: draftExtras.recent_funding,
      funding_date: draftExtras.funding_date,
      buying_signal: buyingSignal,
      proposed_pitch: proposedPitch,
      service_fit: serviceFit.length > 0 ? serviceFit : ['annotation_data'],
      fit_tier: fitTier,
      recommended_opp_title: draftExtras.recommended_opp_title,
      recommended_opp_value: draftExtras.recommended_opp_value,
      recommended_next_action: draftExtras.recommended_next_action,
      scraping_requirements: draftExtras.scraping_requirements,
      draft_outreach: draftExtras.draft_outreach,
      emails: scraped.emails,
      linkedin_urls: scraped.linkedinUrls,
      phones: scraped.phones,
      contacts,
      social_profile: null,
      providers_used: providersUsed,
      provider_notes: providerNotes,
      raw_excerpt: scraped.text.slice(0, 900),
      pages_fetched: scraped.pagesFetched,
      used_gemini: usedGemini,
      duplicate_company: dupCompany
        ? { id: dupCompany.id, name: dupCompany.name, domain: dupCompany.domain }
        : null,
      duplicate_contact_emails: duplicateContactEmails,
    };

    return jsonOk({ result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Scrape failed.';
    return jsonError(message, 400);
  }
}
