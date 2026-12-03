import { NextRequest } from 'next/server';
import { jsonError, jsonOk, requireUser } from '@/lib/api-helpers';
import { canManageTeam } from '@/lib/auth';
import { db, toSafeSettings } from '@/lib/db';
import { testGeminiConnection } from '@/lib/gemini';
import {
  testApifyConnection,
  testFirecrawlConnection,
  testMetaGraphConnection,
} from '@/lib/social-scraper';

export async function PATCH(req: NextRequest) {
  const { user, errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;
  if (!canManageTeam(user)) {
    return jsonError('Only admins can update workspace and API settings.', 403);
  }

  try {
    const body = (await req.json()) as {
      gemini_api_key?: string;
      clear_gemini_key?: boolean;
      gemini_model?: string;
      meta_access_token?: string;
      clear_meta_token?: boolean;
      meta_ig_business_id?: string;
      apify_api_key?: string;
      clear_apify_key?: boolean;
      firecrawl_api_key?: string;
      clear_firecrawl_key?: boolean;
      stale_stage_days?: number;
      allowed_domain?: string;
    };

    const patch: Record<string, unknown> = { updated_by: user.id };

    if (body.clear_gemini_key) patch.gemini_api_key = '';
    else if (body.gemini_api_key?.trim()) patch.gemini_api_key = body.gemini_api_key.trim();

    if (body.gemini_model?.trim()) patch.gemini_model = body.gemini_model.trim();

    if (body.clear_meta_token) patch.meta_access_token = '';
    else if (body.meta_access_token?.trim()) patch.meta_access_token = body.meta_access_token.trim();

    if (body.meta_ig_business_id !== undefined) {
      patch.meta_ig_business_id = body.meta_ig_business_id.trim();
    }

    if (body.clear_apify_key) patch.apify_api_key = '';
    else if (body.apify_api_key?.trim()) patch.apify_api_key = body.apify_api_key.trim();

    if (body.clear_firecrawl_key) patch.firecrawl_api_key = '';
    else if (body.firecrawl_api_key?.trim()) patch.firecrawl_api_key = body.firecrawl_api_key.trim();

    if (body.stale_stage_days !== undefined) {
      const days = Math.max(2, Math.min(60, Number(body.stale_stage_days) || 10));
      patch.stale_stage_days = days;
    }
    if (body.allowed_domain?.trim()) {
      patch.allowed_domain = body.allowed_domain.trim().toLowerCase().replace(/^@/, '');
    }

    const updated = await db.updateSettings(patch);
    return jsonOk({ settings: toSafeSettings(updated) });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update settings.';
    return jsonError(message, 500);
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await requireUser();
  if (errorResponse) return errorResponse;

  try {
    const body = (await req.json().catch(() => ({}))) as {
      provider?: 'gemini' | 'meta' | 'apify' | 'firecrawl';
      gemini_api_key?: string;
      gemini_model?: string;
      meta_access_token?: string;
      meta_ig_business_id?: string;
      apify_api_key?: string;
      firecrawl_api_key?: string;
    };

    const provider = body.provider || 'gemini';
    const effective = await db.getEffectiveScraperConfig();

    if (provider === 'meta') {
      const token = body.meta_access_token?.trim() || effective.metaAccessToken;
      const igId = body.meta_ig_business_id?.trim() || effective.metaIgBusinessId;
      if (!token) return jsonError('Enter or save a Meta Access Token first.', 400);
      const res = await testMetaGraphConnection(token, igId);
      return jsonOk(res);
    }

    if (provider === 'apify') {
      const key = body.apify_api_key?.trim() || effective.apifyApiKey;
      if (!key) return jsonError('Enter or save an Apify API Token first.', 400);
      const res = await testApifyConnection(key);
      return jsonOk(res);
    }

    if (provider === 'firecrawl') {
      const key = body.firecrawl_api_key?.trim() || effective.firecrawlApiKey;
      if (!key) return jsonError('Enter or save a Firecrawl API Key first.', 400);
      const res = await testFirecrawlConnection(key);
      return jsonOk(res);
    }

    // Default: Gemini test
    const apiKey = body.gemini_api_key?.trim() || effective.geminiApiKey;
    const model = body.gemini_model?.trim() || effective.geminiModel;
    if (!apiKey) {
      return jsonError('No Gemini API key entered or configured in environment.', 400);
    }
    const result = await testGeminiConnection(apiKey, model);
    return jsonOk(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Connection test failed.';
    return jsonError(message, 400);
  }
}
